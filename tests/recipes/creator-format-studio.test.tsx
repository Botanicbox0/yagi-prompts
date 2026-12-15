import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { AppHeader } from '@/components/app/app-header';
import { FormatList } from '@/components/creators/workspace';
import { RecipeEditor, fromRecipe, toRecipe, type EditorFile } from '@/components/recipes/recipe-editor';
import { administerPlatform } from '@/lib/creator-platform/admin';
import { saveSelfie } from '@/lib/identity/selfie-service';
import { sanitizeMakerCopilotPatch } from '@/lib/makers/format-ai-contract';
import { saveMakerProfile } from '@/lib/makers/profile';
import { loadPromptLook } from '@/lib/prompts/repo';
import { loadPublicRecipe } from '@/lib/recipes/public';
import {
  completeMakerFormatUpload,
  loadMakerDraft,
  makerAction,
  presignMakerFormatUpload,
  uploadMakerFile,
} from '@/lib/recipes/maker';
import { parseRecipe } from '@/lib/recipes/schema';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { en } from '@/messages/en';
import { ko } from '@/messages/ko';
import { ADMIN_VIEWER, viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const maker = viewerOf('free');
const stranger = viewerOf('pro');
const customer = ADMIN_VIEWER;
const open = { creators: true };

const label = {
  selfie: '[내 사진]',
  reference: (n: number) => `[참조 ${n}]`,
  step: (n: number) => `[${n}단계 결과]`,
};

const png = (side = 320, bg = { r: 220, g: 140, b: 120 }) =>
  sharp({ create: { width: side, height: side, channels: 3, background: bg } })
    .png()
    .toBuffer()
    .then((b) => new Uint8Array(b));

const wav = () => new Uint8Array(Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00'));

const baseRecipe = {
  version: 2,
  slots: { selfie: { kind: 'image', source: 'user', required: true } },
  steps: [
    {
      id: 'step1',
      kind: 'image',
      engine: 'gpt-image-2',
      inputs: ['selfie'],
      prompt: 'Editorial portrait of {{selfie}} in daylight.',
      params: { aspect: '4:5' },
    },
  ],
  output: { from: 'step1' },
  notes: { intro: 'Initial intro line.' },
};

const engines = [
  { id: 'gpt-image-2', label: 'GPT IMAGE 2', kind: 'image' as const },
  {
    id: 'seedance-2.5',
    label: 'SEEDANCE 2.5',
    kind: 'video' as const,
    minDuration: 4,
    maxDuration: 30,
    resolutions: ['720p', '1080p'],
  },
];

describe('Creator Format Studio (Phase 1 + Phase 2)', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-creator-studio-'));
    store = createLocalRenderStore(root);
    await administerPlatform(h.sql, ADMIN_VIEWER, {
      action: 'creator',
      id: maker.userId,
      active: true,
      contract: 'pilot-v1',
      reason: 'Approved maker',
    });
    await saveMakerProfile(h.sql, maker.userId!, { handle: 'studio_maker', publicProfile: true });
    await administerPlatform(h.sql, ADMIN_VIEWER, {
      action: 'creator',
      id: stranger.userId,
      active: true,
      contract: 'pilot-v1',
      reason: 'Another maker',
    });
  });

  afterEach(async () => {
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  const deps = () => ({ sql: h.sql, store, storage: h.storage });

  it('auto-creates a draft on fresh file upload without prior title/save', async () => {
    const id = randomUUID();
    const example = await uploadMakerFile(deps(), maker, { formatId: id, role: 'example', bytes: await png(480) }, open);
    expect(example.role).toBe('example');
    const draft = await loadMakerDraft(h.sql, maker, id, open);
    expect(draft).not.toBeNull();
    expect(draft?.status).toBe('draft');
    expect(draft?.files.map((f) => f.id)).toContain(example.id);
  });

  it('completes presigned upload with magic-byte check, lease claim, and object cleanup', async () => {
    const id = randomUUID();
    const putObjects = new Map<string, { bytes: Uint8Array; mime: string }>();
    const presignStore: RenderStore = {
      ...store,
      async signedUploadUrl(key, mime) {
        return `https://upload.example.test/${key}?mime=${encodeURIComponent(mime)}`;
      },
      async head(key) {
        const obj = putObjects.get(key);
        return obj ? { bytes: obj.bytes.byteLength, contentType: obj.mime } : null;
      },
      async readRange(key, start, endInclusive) {
        const obj = putObjects.get(key);
        if (!obj) throw new Error('missing');
        return obj.bytes.subarray(start, endInclusive + 1);
      },
      async read(key) {
        const obj = putObjects.get(key);
        if (obj) return obj.bytes;
        return store.read(key);
      },
      async delete(key) {
        putObjects.delete(key);
        await store.delete?.(key);
      },
    };

    const bytes = await png(512);
    const presigned = await presignMakerFormatUpload(
      { sql: h.sql, store: presignStore },
      maker,
      { formatId: id, role: 'example', mime: 'image/png', bytes: bytes.byteLength },
      open,
    );
    expect(presigned.mode).toBe('presigned');
    if (presigned.mode !== 'presigned') throw new Error('expected presigned');
    const leaseRow = (
      await h.sql.query<{ storage_key: string; completed_at: unknown }>(
        'select storage_key, completed_at from maker_work_uploads where upload_id = $1',
        [presigned.uploadId],
      )
    ).rows[0]!;
    expect(leaseRow.completed_at).toBeNull();
    putObjects.set(leaseRow.storage_key, { bytes, mime: 'image/png' });

    const asset = await completeMakerFormatUpload(
      { sql: h.sql, store: presignStore },
      maker,
      { formatId: id, uploadId: presigned.uploadId, role: 'example', mime: 'image/png' },
      open,
    );
    expect(asset.role).toBe('example');
    expect(putObjects.has(leaseRow.storage_key)).toBe(false);
    const claimed = (
      await h.sql.query<{ completed_at: unknown }>(
        'select completed_at from maker_work_uploads where upload_id = $1',
        [presigned.uploadId],
      )
    ).rows[0]!;
    expect(claimed.completed_at).not.toBeNull();
  });

  it('persists audience look and safe postProcessSpec through save, publish, and updatePublished while enforcing all security guards', async () => {
    const id = randomUUID();
    const refImg = await uploadMakerFile(deps(), maker, { formatId: id, role: 'reference', bytes: await png(240, { r: 20, g: 30, b: 40 }) }, open);
    const extraUnused = await uploadMakerFile(deps(), maker, { formatId: id, role: 'reference', bytes: await png(240, { r: 80, g: 90, b: 100 }) }, open);
    const example = await uploadMakerFile(deps(), maker, { formatId: id, role: 'example', bytes: await png(640) }, open);

    const refRecipe = {
      version: 2,
      slots: {
        selfie: { kind: 'image', source: 'user', required: true },
        ref1: { kind: 'image', source: 'creator', asset: refImg.id },
      },
      steps: [
        {
          id: 'step1',
          kind: 'image',
          engine: 'gpt-image-2',
          inputs: ['selfie', 'ref1'],
          prompt: 'Portrait of {{selfie}} wearing {{ref1}}.',
          params: { aspect: '4:5' },
        },
      ],
      output: { from: 'step1' },
      notes: { intro: 'Dress look v1' },
    };

    const unsafeSpec = {
      version: 1,
      enabled: true,
      renderer: 'hyperframes',
      letterboxBlack: true,
      audioLoudness: 'reels_music_9lufs',
      logo: { assetId: `ast_${'a'.repeat(32)}`, position: 'bottom_center', widthPct: 18, opacity: 0.9, timing: 'full', endingSeconds: 2.5, fadeInSec: 0.35 },
      subtitles: [{ id: 's1', text: 'Opening look', startSec: 0, endSec: 2, position: 'safe_bottom', style: 'clean_sans', animation: 'fade' }],
      motionTemplateHtml: '<script>alert(1)</script>',
    };

    await makerAction(
      deps(),
      maker,
      {
        action: 'save',
        id,
        title: 'Runway Flash',
        titleKo: '런웨이 플래시',
        look: 'female',
        recipe: refRecipe,
        example: '',
        disclosure: { prompts: false, assets: false },
        presentation: 'make-first',
        royalty: 1500,
        postProcessSpec: unsafeSpec,
      },
      open,
    );

    const saved = await loadMakerDraft(h.sql, maker, id, open);
    expect(saved?.look).toBe('female');
    expect(saved?.postProcessSpec).toMatchObject({
      enabled: true,
      renderer: 'ffmpeg',
      logo: null,
      motionTemplateHtml: null,
      audioLoudness: 'reels_music_9lufs',
    });

    await saveSelfie({ sql: h.sql, store }, maker.userId!, { bytes: await png(300), mime: 'image/png', consent: true });
    const { renderId } = await makerAction(deps(), maker, { action: 'test', id }, open);
    await h.sql.query(
      "update render_jobs set status='succeeded', result_key=$2, result_mime='image/jpeg', share_token=id::text, share_expires_at=now(), finished_at=now() where id=$1",
      [renderId, `${renderId}/result.jpg`],
    );

    const published = await makerAction(deps(), maker, { action: 'publish', id, rights: true }, open);
    const templateId = published.templateId!;
    expect(await loadPromptLook(h.sql, templateId)).toBe('female');

    // Security check: direct prompt_items SQL edit remains locked down after 0220.
    await expect(
      h.sql.query("update prompt_items set recipe = $2::jsonb where id = $1", [templateId, JSON.stringify(baseRecipe)]),
    ).rejects.toThrow(/platform private format contract/);
    await expect(
      h.sql.query("update prompt_items set disclosure = '{\"prompts\":true,\"assets\":true}'::jsonb where id = $1", [templateId]),
    ).rejects.toThrow(/platform private format contract/);

    // Security check: stranger cannot updatePublished.
    await expect(
      makerAction(
        deps(),
        stranger,
        {
          action: 'updatePublished',
          id,
          title: 'Hijacked',
          titleKo: '탈취',
          look: 'male',
          recipe: refRecipe,
          example: '',
          disclosure: { prompts: false, assets: false },
          presentation: 'make-first',
          royalty: 1500,
          postProcessSpec: null,
        },
        open,
      ),
    ).rejects.toThrow('not_found');

    // Accepted format cannot delete an in-use reference OR the example asset, AND cannot delete an old asset still needed by an active snapshotted job.
    await expect(makerAction(deps(), maker, { action: 'deleteFile', id, file: refImg.id }, open)).rejects.toThrow('conflict');
    await expect(makerAction(deps(), maker, { action: 'deleteFile', id, file: example.id }, open)).rejects.toThrow('conflict');
    const snapJobId = randomUUID();
    await h.sql.query(
      "insert into render_jobs (id, user_id, template_id, template_slug, medium, engine, aspect, status) values ($1, $2, $3, $4, 'image', 'gpt-image-2', '4:5', 'running')",
      [snapJobId, customer.userId, templateId, published.slug],
    );
    await h.sql.query(
      "insert into render_job_recipes (render_id, purpose, format_id, recipe) values ($1, 'customer', null, $2::jsonb)",
      [snapJobId, JSON.stringify({ version: 2, slots: { selfie: { kind: 'image', source: 'user', required: true }, ref2: { kind: 'image', source: 'creator', asset: extraUnused.id } }, steps: [{ id: 'step1', kind: 'image', engine: 'gpt-image-2', inputs: ['selfie', 'ref2'], prompt: 'Snap {{selfie}} {{ref2}}', params: { aspect: '4:5' } }], output: { from: 'step1' } })],
    );
    await expect(makerAction(deps(), maker, { action: 'deleteFile', id, file: extraUnused.id }, open)).rejects.toThrow('conflict');
    await h.sql.query("update render_jobs set status='failed', error_code='fixture', finished_at=now() where id=$1", [snapJobId]);
    await makerAction(deps(), maker, { action: 'deleteFile', id, file: extraUnused.id }, open);

    // Owner updates published format cleanly.
    const nextRecipe = {
      ...refRecipe,
      steps: [
        {
          ...refRecipe.steps[0]!,
          prompt: 'Updated night runway portrait of {{selfie}} holding {{ref1}}.',
        },
      ],
    };
    const updated = await makerAction(
      deps(),
      maker,
      {
        action: 'updatePublished',
        id,
        title: 'Runway Flash v2',
        titleKo: '런웨이 플래시 v2',
        look: 'male',
        recipe: nextRecipe,
        example: '',
        disclosure: { prompts: true, assets: false },
        presentation: 'story-first',
        royalty: 2000,
        postProcessSpec: null,
      },
      open,
    );
    expect(updated.templateId).toBe(templateId);
    expect(await loadPromptLook(h.sql, templateId)).toBe('male');
    const afterUpdate = await loadMakerDraft(h.sql, maker, id, open);
    expect(afterUpdate).toMatchObject({
      title: 'Runway Flash v2',
      titleKo: '런웨이 플래시 v2',
      look: 'male',
      presentation: 'story-first',
      royaltyKrw: 2000,
      disclosure: { prompts: true, assets: false },
      postProcessSpec: null,
    });
    const publicRec = await loadPublicRecipe(h.sql, templateId, { selfie: 'My photo', reference: 'Ref {n}', step: 'Step {n}' });
    expect(publicRec?.steps?.[0]?.prompt).toContain('Updated night runway portrait');

    const auditCount = await h.sql.query<{ n: number }>(
      "select count(*)::int n from platform_audit where entity_id=$1 and action='maker.updatePublished'",
      [templateId],
    );
    expect(auditCount.rows[0]?.n).toBe(1);
    const revCount = await h.sql.query<{ n: number }>(
      'select count(*)::int n from platform_format_revisions where template_id=$1',
      [templateId],
    );
    expect(revCount.rows[0]?.n).toBe(1);

    // Unsnapshotted active render job blocks updatePublished with conflict.
    await h.sql.query(
      "insert into render_jobs (user_id, template_id, template_slug, medium, engine, aspect, status) values ($1, $2, $3, 'image', 'gpt-image-2', '4:5', 'running')",
      [customer.userId, templateId, updated.slug],
    );
    await expect(
      makerAction(
        deps(),
        maker,
        {
          action: 'updatePublished',
          id,
          title: 'Blocked edit',
          titleKo: '차단 수정',
          look: 'any',
          recipe: nextRecipe,
          example: '',
          disclosure: { prompts: true, assets: false },
          presentation: 'story-first',
          royalty: 2000,
          postProcessSpec: null,
        },
        open,
      ),
    ).rejects.toThrow('conflict');
  });

  it('round-trips multi-clip stitched video with BGM audio slot through toRecipe and fromRecipe', () => {
    const files: EditorFile[] = [
      { id: `ast_${'1'.repeat(32)}`, role: 'reference', kind: 'audio', mime: 'audio/mpeg' },
      { id: `ast_${'2'.repeat(32)}`, role: 'reference', kind: 'image', mime: 'image/jpeg' },
    ];
    const refs = files;
    const steps = [
      { kind: 'video' as const, engine: 'seedance-2.5', text: '[내 사진]의 인물이 [참조 2] 앞에서 등장한다.', aspect: '9:16', duration: 6, resolution: '720p' as const },
      { kind: 'video' as const, engine: 'seedance-2.5', text: '[내 사진]의 인물이 돌아보며 미소 짓는다.', aspect: '9:16', duration: 6, resolution: '720p' as const },
    ];
    const recipe = toRecipe(steps, 'video', refs, label, undefined, 'solo', undefined, {
      useStitchedSegments: true,
      audioRefIndex: 1,
      audioStartSeconds: 3.5,
    });
    const checked = parseRecipe(recipe);
    expect(checked.ok, JSON.stringify(checked)).toBe(true);
    expect(recipe.output).toEqual({
      segments: [{ from: 'step1' }, { from: 'step2' }],
      audio: 'ref1',
      audioStartSeconds: 3.5,
    });
    expect(recipe.slots.ref1).toMatchObject({ kind: 'audio', source: 'creator', asset: files[0]!.id });

    const back = fromRecipe(recipe, files, label)!;
    expect(back.useStitchedSegments).toBe(true);
    expect(back.audioRefIndex).toBe(1);
    expect(back.audioStartSeconds).toBe(3.5);
  });

  it('sanitizes copilot patches strictly to allowed maker engines, audio refs, and safe post-processing', () => {
    const sanitized = sanitizeMakerCopilotPatch(
      {
        title: 'Night Neon Cut',
        medium: 'video',
        look: 'female',
        steps: [
          { kind: 'video', engine: 'nonexistent-engine', text: 'A shot of [My photo] walking.', aspect: '9:16', duration: 99, resolution: '1080p' },
          { kind: 'video', engine: 'seedance-2.5', text: 'Second cut of [My photo] turning.', aspect: '9:16', duration: 99, resolution: '1080p' },
        ],
        audioRefIndex: 2,
        audioStartSeconds: 15,
        postProcessSpec: {
          version: 1,
          enabled: true,
          renderer: 'hyperframes',
          letterboxBlack: true,
          audioLoudness: 'dialogue_14lufs',
          logo: { assetId: `ast_${'f'.repeat(32)}`, position: 'bottom_center', widthPct: 18, opacity: 0.9, timing: 'full', endingSeconds: 2.5, fadeInSec: 0.35 },
          subtitles: [],
          motionTemplateHtml: '<div>evil</div>',
        },
      },
      2,
      [1],
    );
    expect(sanitized?.steps?.[0]?.engine).toBe('happywan');
    expect(sanitized?.steps?.[0]?.duration).toBe(45);
    expect(sanitized?.steps?.[1]?.engine).toBe('seedance-2.5');
    expect(sanitized?.steps?.[1]?.duration).toBe(30);
    expect(sanitized?.audioRefIndex).toBeNull();
    expect(sanitized?.postProcessSpec).toMatchObject({
      renderer: 'ffmpeg',
      logo: null,
      motionTemplateHtml: null,
      audioLoudness: 'dialogue_14lufs',
    });
  });

  it('renders unified AppHeader, hides audience switch when signedIn, keeps Twing Studio inactive on /creators/*, and renders 3-step studio RecipeEditor', () => {
    const headerHtml = renderToString(<AppHeader locale="ko" dict={ko} rest="/creators/workspace/formats/new" />);
    expect(headerHtml).toContain('data-app-header');
    expect(headerHtml).toContain('data-audience-switch');
    expect(headerHtml).toContain('href="/ko/video"');
    expect(headerHtml).toContain('href="/ko/image"');
    expect(headerHtml).toContain('href="/ko/campaigns"');
    expect(headerHtml).toContain('href="/ko/direct"');
    expect(headerHtml).toContain('href="/ko/pricing"');
    expect(headerHtml).toContain('href="/renders"');
    expect(headerHtml).toContain('data-nav-results');
    expect(headerHtml).not.toMatch(/href="\/ko\/direct"[^>]*aria-current="page"/);
    expect(headerHtml).not.toMatch(/#3875c5|#3063a7|#0033ff|#ed1e1e/i);

    const signedInHeaderHtml = renderToString(<AppHeader locale="ko" dict={ko} rest="/creators/workspace" signedIn />);
    expect(signedInHeaderHtml).not.toContain('data-audience-switch');
    expect(signedInHeaderHtml).not.toMatch(/href="\/ko\/direct"[^>]*aria-current="page"/);

    const workspaceHtml = renderToString(
      <FormatList
        formats={[
          {
            id: randomUUID(),
            title: 'Live Runway',
            medium: 'video',
            status: 'accepted',
            createdAt: new Date().toISOString(),
            reviewedAt: null,
            exampleUrl: null,
            reviewNote: null,
            revisionOf: null,
            template: { state: 'published', slug: 'live-runway' },
          },
        ]}
        dict={en}
        locale="en"
        canRevise
        recipeEditor
      />,
    );
    expect(workspaceHtml).toContain('data-recipe-edit');
    expect(workspaceHtml).toContain(en.makerRecipe.editPublishedCta);

    const acceptedDraft = {
      status: 'accepted' as const,
      title: 'Live Film',
      titleKo: '라이브 필름',
      look: 'female' as const,
      recipe: {
        version: 2,
        slots: { selfie: { kind: 'image', source: 'user', required: true } },
        steps: [
          {
            id: 'step1',
            kind: 'video',
            engine: 'seedance-2.5',
            inputs: ['selfie'],
            prompt: 'Slow pan around {{selfie}} in rain.',
            params: { aspect: '9:16', duration: 10, resolution: '720p' },
          },
        ],
        output: { from: 'step1' },
      },
      exampleUrl: null,
      disclosure: { prompts: false, assets: false },
      presentation: 'make-first' as const,
      royaltyKrw: 500,
      testRendersUsed: 0,
      files: [{ id: `ast_${'e'.repeat(32)}`, role: 'example' as const, kind: 'video' as const, mime: 'video/mp4' }],
      tests: [],
      revisionOf: null,
      postProcessSpec: null,
      templateSlug: 'live-film',
    };
    const editorHtml = renderToString(
      <RecipeEditor
        copy={ko.makerRecipe}
        formatId="11111111-1111-4111-8111-111111111111"
        draft={acceptedDraft}
        engines={engines}
        aspects={{ image: ['4:5'], video: ['9:16'] }}
        hasSelfie
        selfieHref="/identity/selfie"
        workspaceHref="/creators/workspace"
        testLimit={3}
        selfPublish
        locale="ko"
      />,
    );
    for (const marker of [
      'data-studio-step="1"',
      'data-studio-step="2"',
      'data-studio-step="3"',
      'data-recipe-look="female"',
      'data-recipe-look="male"',
      'data-recipe-look="any"',
      'data-recipe-primary-title',
      'data-example-dropzone',
      'data-recipe-copilot',
      'data-recipe-post-process',
      'data-recipe-update-published',
      'data-recipe-more-menu',
    ]) {
      expect(editorHtml).toContain(marker);
    }
    expect(wav().length).toBeGreaterThan(12);
  });
});
