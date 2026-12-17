import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import type { StudioMediaStore } from '@/lib/brand-studio/media-store';
import { newStudioMediaKey } from '@/lib/brand-studio/media-store';
import {
  createFreestylePreset,
  loadPublicFreestylePreset,
  loadPublicPresetSlotMedia,
  materializeSessionFromPreset,
} from '@/lib/freestyle/presets';
import {
  createFreestyleSession,
  deleteFreestyleAsset,
  loadFreestyleSession,
  uploadFreestyleAsset,
} from '@/lib/freestyle/runner';
import { promoteSessionToTemplateDraft } from '@/lib/freestyle/promote';
import { parsePostBlocks, extractStudioPresetSlugs } from '@/lib/posts/schema';
import { toPublicBlock } from '@/lib/posts/public';
import { PostBlocks } from '@/components/posts/post-blocks';
import { RenderIterateAndMonetize } from '@/components/renders/render-iterate-and-monetize';
import { CreatorEcosystemBento, CreatorHowItWorks } from '@/components/audience/creator-home';
import VariantD from '@/components/loom/studies/render-result-and-iterate-loop/variant-d';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { promptLabels } from '@/components/prompts/labels';
import { promptHarness } from '@/tests/helpers/prompts';
import { viewerOf } from '@/tests/helpers/admin';

vi.mock('server-only', () => ({}));

function createMemoryMediaStore(): StudioMediaStore & {
  files: Map<string, { bytes: Uint8Array; mime: string }>;
} {
  const files = new Map<string, { bytes: Uint8Array; mime: string }>();
  return {
    kind: 'memory',
    files,
    async put(bytes, mime) {
      const key = newStudioMediaKey(mime);
      files.set(key, { bytes: new Uint8Array(bytes), mime });
      return { key };
    },
    async read(key) {
      const entry = files.get(key);
      if (!entry) throw new Error(`missing key ${key}`);
      return entry.bytes;
    },
    async delete(key) {
      files.delete(key);
    },
    url(key) {
      return `/api/freestyle/media/${key}`;
    },
  };
}

async function tinyPng(r: number, g: number, b: number): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({ create: { width: 120, height: 150, channels: 3, background: { r, g, b } } })
      .png()
      .toBuffer(),
  );
}

describe('SPEC-TWING-STUDIO-BLOG-RECREATE-PRESET — 7 Guardrails', () => {
  it('enforces Guard 1 (slot_index @image1 ordering), Guard 2 (creator face strip + outfit mask check), and Guard 3 (shared storage_key delete protection)', async () => {
    const h = await promptHarness();
    const media = createMemoryMediaStore();
    try {
      const maker = viewerOf('pro');
      const buyer = viewerOf('free');
      await h.sql.query(
        'insert into profiles(id, email) values($1, $2), ($3, $4) on conflict (id) do nothing',
        [maker.userId, 'maker@example.test', buyer.userId, 'buyer@example.test'],
      );

      const makerSession = await createFreestyleSession(h.sql, maker.userId!, {
        locale: 'en',
        title: 'Giant Brawl Original',
      }, media);
      expect(makerSession).not.toBeNull();

      const faceBytes = await tinyPng(210, 170, 150);
      const propBytes = await tinyPng(40, 110, 180);
      const outfitBytes = await tinyPng(180, 30, 80);

      const faceUpload = await uploadFreestyleAsset(
        { sql: h.sql, media },
        maker.userId!,
        makerSession!.id,
        { bytes: faceBytes, filename: 'maker-face.png', role: 'person', rightsConfirmed: true },
      );
      expect(faceUpload.ok).toBe(true);

      const propUpload = await uploadFreestyleAsset(
        { sql: h.sql, media },
        maker.userId!,
        makerSession!.id,
        { bytes: propBytes, filename: 'city-prop.png', role: 'prop', rightsConfirmed: true },
      );
      expect(propUpload.ok).toBe(true);

      const unmaskedOutfit = await uploadFreestyleAsset(
        { sql: h.sql, media },
        maker.userId!,
        makerSession!.id,
        { bytes: outfitBytes, filename: 'outfit-uncertain.png', role: 'outfit', rightsConfirmed: true },
      );
      expect(unmaskedOutfit.ok).toBe(true);

      // Guard 2a: unmasked/uncertain outfit asset must be blocked from preset creation
      const blocked = await createFreestylePreset(
        { sql: h.sql, media },
        maker.userId!,
        {
          sessionId: makerSession!.id,
          title: 'Blocked Outfit Preset',
          medium: 'video',
          modelId: 'happywan',
          aspect: '16:9',
          durationSeconds: 20,
          promptTemplate: 'A 20-second HappyWan scene featuring @image1 wearing @image2.',
          rightsAgreed: true,
        },
      );
      expect(blocked).toEqual({ ok: false, code: 'outfit_mask_required' });

      // Remove uncertain outfit and upload auto-masked outfit
      if (unmaskedOutfit.ok) {
        await deleteFreestyleAsset({ sql: h.sql, media }, maker.userId!, makerSession!.id, unmaskedOutfit.asset.id);
      }
      const maskedOutfit = await uploadFreestyleAsset(
        { sql: h.sql, media },
        maker.userId!,
        makerSession!.id,
        {
          bytes: outfitBytes,
          filename: 'outfit-masked.png',
          role: 'outfit',
          autoMaskFashion: true,
          rightsConfirmed: true,
        },
      );
      expect(maskedOutfit.ok).toBe(true);

      // Create preset from maker session
      const created = await createFreestylePreset(
        { sql: h.sql, media },
        maker.userId!,
        {
          slug: 'giant-brawl-test',
          sessionId: makerSession!.id,
          title: '60m Giant Brawl Test',
          medium: 'video',
          modelId: 'happywan',
          aspect: '16:9',
          durationSeconds: 20,
          defaultResolution: '1080p', // Guard 6: server must coerce video default to 480p!
          promptTemplate: 'THE HUMAN GIANT faithful to @image1 next to @image2 and @image3.',
          rightsAgreed: true,
        },
      );
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      // Guard 2b: creator face storage_key MUST be stripped; slot 1 is placeholder only
      expect(created.preset.defaultResolution).toBe('480p');
      expect(created.preset.requiresPersonSlot).toBe(true);
      expect(created.preset.slots[0]).toEqual({
        slotIndex: 1,
        role: 'person',
        kind: 'image',
        placeholder: true,
        required: true,
        label: '@image1',
      });
      const nonPersonSlots = created.preset.slots.filter((s) => !s.placeholder);
      expect(nonPersonSlots).toHaveLength(2);
      expect(nonPersonSlots.every((s) => s.url.startsWith('/api/freestyle/presets/giant-brawl-test/media/'))).toBe(true);

      // Anonymous public read works (Guard 5) and never exposes person media
      const loadedPublic = await loadPublicFreestylePreset(h.sql, 'giant-brawl-test', null, media);
      expect(loadedPublic?.slug).toBe('giant-brawl-test');
      expect(await loadPublicPresetSlotMedia(h.sql, 'giant-brawl-test', 1, null)).toBeNull();
      const slot2Media = await loadPublicPresetSlotMedia(h.sql, 'giant-brawl-test', 2, null);
      expect(slot2Media).not.toBeNull();

      // Guard 5 + Guard 1: buyer materializes session lazily (gets non-person assets at slot_index >= 2),
      // THEN uploads their face at T+15s — face MUST appear FIRST (`@image1`)!
      const materialized = await materializeSessionFromPreset(
        { sql: h.sql, media },
        buyer.userId!,
        { presetSlugOrId: 'giant-brawl-test', locale: 'en' },
      );
      expect(materialized.ok).toBe(true);
      if (!materialized.ok) return;
      expect(materialized.session.settings.videoResolution).toBe('480p');
      expect(materialized.session.settings.selectedVideoModel).toBe('happywan');
      expect(materialized.session.settings.durationSeconds).toBe(20);
      expect(materialized.session.assets).toHaveLength(2);
      expect(materialized.session.assets[0]?.slotIndex).toBe(2);

      const buyerFaceBytes = await tinyPng(90, 200, 120);
      const buyerFace = await uploadFreestyleAsset(
        { sql: h.sql, media },
        buyer.userId!,
        materialized.session.id,
        { bytes: buyerFaceBytes, filename: 'buyer-face.png', role: 'person', rightsConfirmed: true },
      );
      expect(buyerFace.ok).toBe(true);

      const reloaded = await loadFreestyleSession({ sql: h.sql, media }, buyer.userId!, materialized.session.id);
      expect(reloaded?.assets).toHaveLength(3);
      // Guard 1 verified: buyer's later-uploaded face is index 0 (`slotIndex = 1` -> `@image1`)!
      expect(reloaded?.assets[0]?.role).toBe('person');
      expect(reloaded?.assets[0]?.slotIndex).toBe(1);
      expect(reloaded?.assets[1]?.slotIndex).toBe(2);
      expect(reloaded?.assets[2]?.slotIndex).toBe(3);

      // Guard 3: Deleting preloaded asset in buyer's session MUST NOT delete preset's snapshot key from storage!
      const preloadedBuyerAsset = reloaded!.assets[1]!;
      const deleted = await deleteFreestyleAsset(
        { sql: h.sql, media },
        buyer.userId!,
        materialized.session.id,
        preloadedBuyerAsset.id,
      );
      expect(deleted).toBe(true);
      expect(media.files.has(slot2Media!.storageKey)).toBe(true);
    } finally {
      await h.close();
    }
  });

  it('enforces Guard 7 (promote.ts maps happywan video runs to happywan engine with 20s duration, not seedance-2.5)', async () => {
    const h = await promptHarness();
    const media = createMemoryMediaStore();
    try {
      const maker = viewerOf('pro');
      await h.sql.query(
        'insert into profiles(id, email) values($1, $2) on conflict (id) do nothing',
        [maker.userId, 'happywan-maker@example.test'],
      );
      const session = await createFreestyleSession(h.sql, maker.userId!, { locale: 'ko', title: 'HappyWan 20s' }, media);
      const mp4Key = (await media.put(new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109]), 'video/mp4')).key;
      const runId = randomUUID();
      await h.sql.query(
        `insert into freestyle_runs(
           id, session_id, user_id, medium, kind, model_id, video_mode, aspect, resolution,
           duration_seconds, user_prompt, compiled_prompt, input_asset_ids, status,
           estimated_credits, output_storage_key, output_mime, created_at, updated_at, finished_at
         ) values(
           $1, $2, $3, 'video', 'video_text', 'happywan', 'text_to_video', '16:9', '720p',
           20, 'Giant brawl 20s scene', 'A 20-second eyewitness multi-cam scene starring @Image1.',
           '[]'::jsonb, 'succeeded', 260, $4, 'video/mp4', now(), now(), now()
         )`,
        [runId, session!.id, maker.userId, mp4Key],
      );

      const promoted = await promoteSessionToTemplateDraft(
        { sql: h.sql, media },
        maker,
        session!.id,
        {
          runId,
          title: '60m Giant Brawl HappyWan 20s',
          royaltyKrw: 500,
          catalogListed: true,
          lockOutfit: false,
          lockBackdrop: false,
          includeReferenceVideo: false,
          rightsAgreed: true,
        },
      );
      expect(promoted.ok).toBe(true);
      if (!promoted.ok) return;

      const formatRes = await h.sql.query<{ recipe_v2: { steps: Array<{ engine: string; params: { duration?: number } }> } }>(
        'select recipe_v2 from platform_formats where id = $1',
        [promoted.formatId],
      );
      const step = formatRes.rows[0]?.recipe_v2?.steps[0];
      expect(step?.engine).toBe('happywan');
      expect(step?.params?.duration).toBe(20);
    } finally {
      await h.close();
    }
  });

  it('supports studio_preset blog block schema, public projection, and PostBlocks rendering', () => {
    const parsed = parsePostBlocks([
      { type: 'heading', text: 'Try it yourself' },
      {
        type: 'studio_preset',
        slug: 'giant-brawl-60m-happywan-20s',
        title: '60m Giant Brawl — Drop Your Photo (@image1)',
        badge: 'HappyWan · 16:9 · 20s · 480p Draft',
      },
    ]);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(extractStudioPresetSlugs(parsed.blocks)).toEqual(['giant-brawl-60m-happywan-20s']);
    const projected = toPublicBlock(parsed.blocks[1]!);
    expect(projected).toEqual({
      type: 'studio_preset',
      slug: 'giant-brawl-60m-happywan-20s',
      title: '60m Giant Brawl — Drop Your Photo (@image1)',
      badge: 'HappyWan · 16:9 · 20s · 480p Draft',
    });

    const dict = getDictionary('ko');
    const html = renderToStaticMarkup(
      <PostBlocks
        blocks={[projected]}
        works={{}}
        templatesBySlug={new Map()}
        locale="ko"
        promptLabels={promptLabels(dict)}
        blogCopy={dict.makerBlog}
        recipeCopy={dict.makerRecipe}
        signinHref="/auth/choose"
      />,
    );
    expect(html).toContain('data-maker-blog-studio-preset="giant-brawl-60m-happywan-20s"');
    expect(html).toContain('href="/ko/direct?preset=giant-brawl-60m-happywan-20s"');
    expect(html).toContain('HappyWan · 16:9 · 20s · 480p Draft');
    expect(html).toContain('Create this video in TWING STUDIO');
  });

  it('renders promoted render v2 loop + template hover popover, LOOM Variant D waiting state, and Home visual bento cleanly', () => {
    const renderHtml = renderToStaticMarkup(
      <RenderIterateAndMonetize renderId="11111111-1111-4111-8111-111111111111" locale="ko" showWritePost={true} />,
    );
    expect(renderHtml).toContain('data-render-v2-refine');
    expect(renderHtml).toContain('수정이 필요하신가요? 대화로 v2 다듬기');
    expect(renderHtml).toContain('data-template-monetize-popover');
    expect(renderHtml).toContain('1. 내 얼굴 사진 자동 제외:');
    expect(renderHtml).toContain('2. 연출·프롬프트만 포맷화:');
    expect(renderHtml).toContain('3. 사용할 때마다 수익 적립:');

    const variantDWaiting = renderToStaticMarkup(<VariantD state="waiting" />);
    expect(variantDWaiting).toContain('약 3~5분 남음');
    expect(variantDWaiting).toContain('완성되면 바로 푸시 알림 받기');
    expect(variantDWaiting).toContain('푸시 알림 켜짐');

    const dict = getDictionary('ko');
    const howHtml = renderToStaticMarkup(<CreatorHowItWorks dict={dict} locale="ko" />);
    const bentoHtml = renderToStaticMarkup(<CreatorEcosystemBento dict={dict} locale="ko" showCampaignCard={true} />);
    expect(howHtml).toContain('data-creator-journey');
    expect(bentoHtml).toContain('Twing Studio 연출과 수익화');
    expect(bentoHtml).toContain('글로벌 AI 플랫폼 협업 검증 · 영상 9편 · 200만 뷰+');
    expect(bentoHtml).not.toContain('bg-[#FF58AE]');
  });
});
