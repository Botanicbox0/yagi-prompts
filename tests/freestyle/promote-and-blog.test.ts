import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({
  revalidatePath: () => undefined,
  revalidateTag: () => undefined,
  unstable_cache: <T,>(fn: T) => fn,
}));

import { createMemoryMediaStore } from '@/lib/brand-studio/media-store';
import { createFakeStudioProvider } from '@/lib/brand-studio/provider/fake';
import { FAKE_CLIP_MP4_BASE64 } from '@/lib/brand-studio/provider/fake-clip';
import { createFakeTossGateway } from '@/lib/billing/toss-fake';
import {
  confirmCreditPackOrder,
  createCreditPackOrder,
  recordCreditPackConsent,
} from '@/lib/freestyle/pack-payments';
import {
  createBlogDraftFromSession,
  promoteSessionToTemplateDraft,
} from '@/lib/freestyle/promote';
import {
  attachSavedSelfieAsset,
  createFreestyleSession,
  pollFreestyleRun,
  startFreestyleGeneration,
  uploadFreestyleAsset,
} from '@/lib/freestyle/runner';
import { saveSelfie } from '@/lib/identity/selfie-service';
import { listMakerFiles } from '@/lib/recipes/assets';
import { parseRecipe } from '@/lib/recipes/schema';
import { createLocalRenderStore } from '@/lib/renders/store';
import { viewerOf } from '@/tests/helpers/admin';
import { emptyPromptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const MAKER = viewerOf('free');

async function makePngBytes(): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width: 320, height: 400, channels: 3, background: { r: 60, g: 70, b: 80 } },
    })
      .png()
      .toBuffer(),
  );
}

describe('Freestyle Studio promotion -> Recipe v2 template & blog post draft', () => {
  let h: PromptHarness;
  const now = new Date('2026-12-08T12:00:00.000Z');
  const prevMakerBlog = process.env.TWINGS_MAKER_BLOG;

  beforeEach(async () => {
    h = await emptyPromptHarness();
    process.env.TWINGS_MAKER_BLOG = 'on';

    const gateway = createFakeTossGateway();
    const order = await createCreditPackOrder(
      { sql: h.sql, gateway, now: () => now },
      MAKER,
      { units: 5, locale: 'ko' },
    );
    if (!order.ok) throw new Error('order failed');
    await recordCreditPackConsent(h.sql, MAKER, order.order.id, now);
    gateway.authorize(order.order.id, order.order.amountKrw);
    await confirmCreditPackOrder(
      { sql: h.sql, gateway, now: () => now },
      MAKER,
      {
        orderId: order.order.id,
        paymentKey: gateway.keyFor(order.order.id),
        amount: order.order.amountKrw,
      },
    );
  });

  afterEach(async () => {
    if (prevMakerBlog === undefined) delete process.env.TWINGS_MAKER_BLOG;
    else process.env.TWINGS_MAKER_BLOG = prevMakerBlog;
    await h.close();
  });

  it('promotes an image creation to Recipe v2 while excluding personal selfie & supporting blog draft with bottom template card', async () => {
    const media = createMemoryMediaStore();
    const renderStore = createLocalRenderStore(h.root);
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const deps = {
      sql: h.sql,
      media,
      renderStore,
      provider,
      env: { PLAYBOOK_MODE: 'local', TWINGS_MAKER_BLOG: 'on' },
      now: () => now,
    };

    const session = await createFreestyleSession(h.sql, MAKER.userId!, { locale: 'ko' }, media);
    const sessionId = session!.id;

    // Upload person selfie (MUST be excluded on template promotion!) + outfit look (MUST be kept!)
    await saveSelfie({ sql: h.sql, store: renderStore, now }, MAKER.userId, {
      bytes: await makePngBytes(),
      mime: 'image/png',
      consent: true,
    });
    const selfieRes = await attachSavedSelfieAsset(deps, MAKER.userId!, sessionId);
    expect(selfieRes.ok).toBe(true);

    const outfitRes = await uploadFreestyleAsset(deps, MAKER.userId!, sessionId, {
      bytes: await makePngBytes(),
      filename: 'trench-look.png',
      role: 'outfit',
      autoMaskFashion: true,
      locale: 'ko',
    });
    expect(outfitRes.ok).toBe(true);

    const gen = await startFreestyleGeneration(deps, MAKER.userId!, sessionId, {
      medium: 'image',
      mode: 'single',
      modelId: 'nano-banana-2.1',
      prompt: '@Image1 wearing @Image2 trench coat in rainy night alley',
      costConfirmed: true,
    });
    expect(gen.ok).toBe(true);
    if (!gen.ok) return;

    const polled = await pollFreestyleRun(deps, MAKER.userId!, gen.runs[0]!.id);
    expect(polled?.status).toBe('succeeded');

    // Promote to template (unlisted blog-only mode)
    const promoted = await promoteSessionToTemplateDraft(deps, MAKER, sessionId, {
      runId: polled!.id,
      title: 'Rainy Night Trench Editorial',
      titleKo: '비 오는 야간 트렌치 화보',
      royaltyKrw: 1000,
      catalogListed: false,
      lockOutfit: true,
      lockBackdrop: false,
      includeReferenceVideo: false,
      rightsAgreed: true,
    });
    expect(promoted.ok).toBe(true);
    if (!promoted.ok) return;
    expect(promoted.editorUrl).toBe(`/creators/workspace/formats/${promoted.formatId}`);

    // Verify stored Recipe v2 passes parseRecipe strictly, binds {{selfie}}, strips @Image handles, and excludes person selfie
    const formatRow = (
      await h.sql.query<{ recipe_v2: unknown; royalty_krw: number; catalog_listed: boolean }>(
        'select recipe_v2, royalty_krw, catalog_listed from platform_formats where id = $1',
        [promoted.formatId],
      )
    ).rows[0]!;
    expect(formatRow.royalty_krw).toBe(1000);
    expect(formatRow.catalog_listed).toBe(false);

    const parsed = parseRecipe(formatRow.recipe_v2);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.recipe.slots.selfie?.source).toBe('user');
      expect(parsed.recipe.steps[0]!.prompt).toContain('{{selfie}}');
      expect(parsed.recipe.steps[0]!.prompt).toContain('{{selfie}} wearing {{ref_look_1}} trench coat');
      expect(parsed.recipe.steps[0]!.prompt).toContain('{{ref_look_1}}');
      expect(parsed.recipe.steps[0]!.prompt).not.toMatch(/@Image\s*1/i);
    }

    const formatFiles = await listMakerFiles(h.sql, promoted.formatId);
    // Only 1 example + 1 non-person outfit reference file (NEVER the saved selfie!)
    expect(formatFiles.filter((f) => f.role === 'example')).toHaveLength(1);
    expect(formatFiles.filter((f) => f.role === 'reference')).toHaveLength(1);

    // Insert a published template owned by maker and create blog post draft linked at bottom
    await h.sql.query(
      `insert into prompt_items(id, slug, source, author_id, status, models, title, title_ko, prompt_text, text_visibility, use_case, featured, medium, price_cents, price_krw, audience, published_at)
       values(gen_random_uuid(), 'rainy-trench-look', 'yagi', $1, 'published', '{seedream-5.5}', 'Rainy Trench', '비 오는 트렌치', 'prompt', 'hidden', '{}', false, 'image', 400, 1900, 'public', now())`,
      [MAKER.userId],
    );

    const blog = await createBlogDraftFromSession(deps, MAKER, sessionId, {
      runId: polled!.id,
      title: '을지로 야간 룩북 제작기',
      summary: 'Freestyle Studio로 만든 화보와 프롬프트',
      templateSlug: 'rainy-trench-look',
      includePromptBlock: true,
      rightsAgreed: true,
    });
    expect(blog.ok).toBe(true);
    if (!blog.ok) return;
    expect(blog.editorUrl).toBe(`/creators/workspace/posts/${blog.postId}`);

    const postRow = (
      await h.sql.query<{ blocks: Array<{ type: string; slug?: string }> }>(
        'select blocks from creator_posts where id = $1',
        [blog.postId],
      )
    ).rows[0]!;
    expect(postRow.blocks.map((b) => b.type)).toEqual([
      'heading',
      'media',
      'text',
      'prompt',
      'template',
    ]);
    expect(postRow.blocks[4]?.slug).toBe('rainy-trench-look');
  });

  it('preserves reference video slot in direct_reference promotion and omits it in blueprint promotion', async () => {
    const media = createMemoryMediaStore();
    const renderStore = createLocalRenderStore(h.root);
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const deps = {
      sql: h.sql,
      media,
      renderStore,
      provider,
      env: { PLAYBOOK_MODE: 'local' },
      now: () => now,
    };

    const session = await createFreestyleSession(h.sql, MAKER.userId!, { locale: 'ko' }, media);
    const sessionId = session!.id;

    await uploadFreestyleAsset(deps, MAKER.userId!, sessionId, {
      bytes: new Uint8Array(Buffer.from(FAKE_CLIP_MP4_BASE64, 'base64')),
      filename: 'motion.mp4',
      rightsConfirmed: true,
      locale: 'ko',
    });

    // 1. Direct reference run -> promoted template includes CreatorSlot(kind: 'video')
    const directRun = await startFreestyleGeneration(deps, MAKER.userId!, sessionId, {
      medium: 'video',
      mode: 'video',
      videoMode: 'direct_reference',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Follow @Video1 framing rhythm',
      rightsConfirmed: true,
      costConfirmed: true,
    });
    expect(directRun.ok).toBe(true);
    if (!directRun.ok) return;
    const polledDirect = await pollFreestyleRun(deps, MAKER.userId!, directRun.runs[0]!.id);

    const promoDirect = await promoteSessionToTemplateDraft(deps, MAKER, sessionId, {
      runId: polledDirect!.id,
      title: 'Direct Motion Template',
      royaltyKrw: 1500,
      catalogListed: true,
      lockOutfit: true,
      lockBackdrop: true,
      includeReferenceVideo: true,
      rightsAgreed: true,
    });
    expect(promoDirect.ok).toBe(true);
    if (!promoDirect.ok) return;

    const directRecipeRow = (
      await h.sql.query<{ recipe_v2: unknown }>(
        'select recipe_v2 from platform_formats where id = $1',
        [promoDirect.formatId],
      )
    ).rows[0]!;
    const parsedDirect = parseRecipe(directRecipeRow.recipe_v2);
    expect(parsedDirect.ok).toBe(true);
    if (parsedDirect.ok) {
      expect(
        Object.values(parsedDirect.recipe.slots).some(
          (slot) => slot.source === 'creator' && slot.kind === 'video',
        ),
      ).toBe(true);
    }

    // 2. Blueprint run -> promoted template omits reference video completely
    const bpRun = await startFreestyleGeneration(deps, MAKER.userId!, sessionId, {
      medium: 'video',
      mode: 'video',
      videoMode: 'blueprint',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Clean blueprint remake motion',
      costConfirmed: true,
    });
    expect(bpRun.ok).toBe(true);
    if (!bpRun.ok) return;
    const polledBp = await pollFreestyleRun(deps, MAKER.userId!, bpRun.runs[0]!.id);

    const promoBp = await promoteSessionToTemplateDraft(deps, MAKER, sessionId, {
      runId: polledBp!.id,
      title: 'Blueprint Remake Template',
      royaltyKrw: 500,
      catalogListed: true,
      lockOutfit: true,
      lockBackdrop: true,
      includeReferenceVideo: true,
      rightsAgreed: true,
    });
    expect(promoBp.ok).toBe(true);
    if (!promoBp.ok) return;

    const bpRecipeRow = (
      await h.sql.query<{ recipe_v2: unknown }>(
        'select recipe_v2 from platform_formats where id = $1',
        [promoBp.formatId],
      )
    ).rows[0]!;
    const parsedBp = parseRecipe(bpRecipeRow.recipe_v2);
    expect(parsedBp.ok).toBe(true);
    if (parsedBp.ok) {
      expect(
        Object.values(parsedBp.recipe.slots).some(
          (slot) => slot.source === 'creator' && slot.kind === 'video',
        ),
      ).toBe(false);
    }
  });
});
