import { randomUUID } from 'node:crypto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({
  revalidatePath: () => undefined,
  revalidateTag: () => undefined,
  unstable_cache: <T,>(fn: T) => fn,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/prompts/qc',
  useSearchParams: () => new URLSearchParams(),
}));

import { QcRunCard } from '@/components/admin/qc-run-card';
import {
  buildStudioA2UiSurface,
  StudioQuoteRequestSchema,
} from '@/lib/a2ui/studio-catalog';
import { DEFAULT_FREESTYLE_SETTINGS } from '@/lib/freestyle/contracts';
import { buildRecreateFeed } from '@/lib/freestyle/recreate-feed';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { activateOpenMaker } from '@/lib/makers/self-activate';
import { listPublicWorks, makerMediaObject } from '@/lib/makers/works';
import { insertOrReplaceSlashBlock } from '@/lib/posts/editor-helpers';
import type { PublicFeedPost } from '@/lib/posts/public';
import type { PromptCard, PromptCatalog } from '@/lib/prompts/catalog';
import { insertPrompt } from '@/lib/prompts/repo';
import { upsertTemplateQcReview } from '@/lib/prompts/qc-versions';
import { ADMIN_VIEWER, adminHarness, viewerOf, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

const USER = viewerOf('free');

describe('Astra 5-track adversarial polish regressions', () => {
  let harness: AdminHarness | null = null;

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (harness) {
      await harness.close();
      harness = null;
    }
  });

  it('allows up to 15,000 chars in StudioQuoteRequestSchema and honors explicit image mode in a video session', () => {
    expect(
      StudioQuoteRequestSchema.safeParse({
        medium: 'video',
        note: 'a'.repeat(15_000),
        prompt: 'b'.repeat(15_000),
      }).success,
    ).toBe(true);

    expect(
      StudioQuoteRequestSchema.safeParse({
        medium: 'video',
        note: 'a'.repeat(15_001),
      }).success,
    ).toBe(false);

    expect(
      StudioQuoteRequestSchema.safeParse({
        medium: 'video',
        prompt: 'b'.repeat(15_001),
      }).success,
    ).toBe(false);

    const surface = buildStudioA2UiSurface({
      savedSelfieAvailable: false,
      assets: [],
      settings: {
        ...DEFAULT_FREESTYLE_SETTINGS,
        medium: 'video',
        imageModelMode: 'auto',
        selectedImageModel: 'seedream-5.5',
      },
      balance: null,
      mode: 'single',
      note: 'poster typography title card ' + 'x'.repeat(2_500),
    });

    expect(surface.costCard.medium).toBe('image');
    expect(surface.costCard.mode).toBe('single');
    expect(surface.costCard.modelId).toBe('gpt-image-2.6-sunburst');
    expect(surface.steps[2].note.length).toBeLessThanOrEqual(2_000);
  });

  it('isolates draft-post-only maker_works from public listPublicWorks and anonymous makerMediaObject', async () => {
    harness = await adminHarness();
    const sql = runner(harness.db);
    const ownerId = USER.userId!;

    await sql.query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [ownerId]);
    await sql.query(
      `insert into profiles (id, email, display_name, locale, plan, is_admin)
       values ($1, $2, 'Dana Test', 'ko', 'free', false) on conflict (id) do nothing`,
      [ownerId, USER.email],
    );
    await activateOpenMaker(sql, USER, { rightsAgreed: true });
    await sql.query(
      `update platform_creators set handle = 'dana_test', public_profile = true where user_id = $1`,
      [ownerId],
    );

    const workStandalone = `wrk_${'1'.repeat(32)}`;
    const workDraftOnly = `wrk_${'2'.repeat(32)}`;
    const workPublished = `wrk_${'3'.repeat(32)}`;

    for (const [idx, [workId, shaSeed]] of (
      [
        [workStandalone, '1'],
        [workDraftOnly, '2'],
        [workPublished, '3'],
      ] as const
    ).entries()) {
      await sql.query(
        `insert into maker_works (id, user_id, position, kind, storage_key, mime, bytes, sha256)
         values ($1, $2, $3, 'image', $4, 'image/jpeg', 1024, $5)`,
        [workId, ownerId, idx, `${ownerId}/${workId}.jpg`, shaSeed.repeat(64)],
      );
    }

    await sql.query(
      `insert into creator_posts (user_id, slug, title, cover_work_id, blocks, status)
       values ($1, 'draft-only-post', 'Draft Post Title', $2, $3::jsonb, 'draft')`,
      [ownerId, workDraftOnly, JSON.stringify([{ type: 'media', workId: workDraftOnly }])],
    );
    await sql.query(
      `insert into creator_posts (user_id, slug, title, cover_work_id, blocks, status, published_at)
       values ($1, 'published-post', 'Published Post Title', $2, $3::jsonb, 'published', now())`,
      [ownerId, workPublished, JSON.stringify([{ type: 'media', workId: workPublished }])],
    );

    const publicIds = (await listPublicWorks(sql, 'dana_test')).map((w) => w.id);
    expect(publicIds).toContain(workStandalone);
    expect(publicIds).toContain(workPublished);
    expect(publicIds).not.toContain(workDraftOnly);

    expect(await makerMediaObject(sql, null, workDraftOnly)).toBeNull();
    expect(await makerMediaObject(sql, ownerId, workDraftOnly)).toEqual({
      key: `${ownerId}/${workDraftOnly}.jpg`,
      mime: 'image/jpeg',
      publicCache: false,
    });
    expect(await makerMediaObject(sql, null, workPublished)).toEqual({
      key: `${ownerId}/${workPublished}.jpg`,
      mime: 'image/jpeg',
      publicCache: true,
    });
    expect(await makerMediaObject(sql, null, workStandalone)).toEqual({
      key: `${ownerId}/${workStandalone}.jpg`,
      mime: 'image/jpeg',
      publicCache: true,
    });
  });

  it('rejects QC pass verdict on failed/unready renders and disables pass in QcRunCard SSR', async () => {
    harness = await adminHarness();
    const sql = runner(harness.db);

    await sql.query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [
      ADMIN_VIEWER.userId,
    ]);
    await sql.query(
      `insert into profiles (id, email, display_name, locale, is_admin)
       values ($1, $2, 'Admin Reviewer', 'ko', true) on conflict (id) do nothing`,
      [ADMIN_VIEWER.userId, ADMIN_VIEWER.email],
    );

    const promptId = randomUUID();
    await insertPrompt(sql, {
      id: promptId,
      slug: 'qc-guard-demo',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'QC Guard Demo',
      titleKo: '검수 가드 데모',
      promptText: 'Test studio prompt for QC review verification.',
      textVisibility: 'pro',
      media: {
        poster: { staging_key: 'qc/poster.png', sha256: 'a'.repeat(64), mime: 'image/png' },
        video: { staging_key: 'qc/video.mp4', sha256: 'b'.repeat(64), mime: 'video/mp4' },
      },
      useCase: ['editorial'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 10,
      priceCents: 690,
      priceKrw: 9900,
    });

    const renderId = randomUUID();
    await sql.query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, error_code, input_key, input_mime, result_key, is_internal_test, template_version
       )
       values ($1, $2, $3, 'qc-guard-demo', 'video', 'seedance-2.5', '9:16', '480p', 'ko',
               'failed', 'provider_failed', 'qc/input.jpg', 'image/jpeg', null, true, 1)`,
      [renderId, ADMIN_VIEWER.userId, promptId],
    );

    const passRes = await upsertTemplateQcReview(sql, {
      renderId,
      verdict: 'pass',
      note: 'Should be blocked',
      reviewerId: ADMIN_VIEWER.userId,
    });
    expect(passRes).toEqual({ ok: false, code: 'result_not_ready' });

    const failRes = await upsertTemplateQcReview(sql, {
      renderId,
      verdict: 'fail',
      note: 'Confirmed failure',
      reviewerId: ADMIN_VIEWER.userId,
    });
    expect(failRes.ok).toBe(true);

    const html = renderToStaticMarkup(
      createElement(QcRunCard, {
        run: {
          renderId,
          promptId,
          templateSlug: 'qc-guard-demo',
          templateVersion: 1,
          medium: 'video',
          engine: 'seedance-2.5',
          aspect: '9:16',
          resolution: '480p',
          status: 'failed',
          costUsd: null,
          errorCode: 'provider_failed',
          errorMessage: 'Generation error',
          testerId: ADMIN_VIEWER.userId!,
          testerName: 'Admin Reviewer',
          testerEmail: ADMIN_VIEWER.email,
          hasInput: true,
          hasResult: false,
          hasPoster: false,
          resultMime: null,
          outputs: [],
          directorSpec: null,
          slots: [],
          createdAt: new Date().toISOString(),
          finishedAt: null,
          verdict: null,
          note: '',
          reviewerId: null,
          reviewerName: null,
          reviewerEmail: null,
          reviewedAt: null,
          reviewNotes: [],
        },
        templateTitle: 'QC Guard Demo',
        templateStatus: 'pending',
        currentVersion: 1,
        templateVideoUrl: null,
        templatePosterUrl: null,
        locale: 'ko',
        dict: getDictionary('ko'),
        backUrl: '/admin/prompts/qc',
        op: 'prompt.qcReview',
      }),
    );

    expect(html).toMatch(/<option value="pass"[^>]*disabled=""/i);
    expect(html).toMatch(/<option value="fail"[^>]*selected=""/i);
  });

  it('filters video/avatar/duplicate-poster URLs from buildRecreateFeed referenceThumbs and replaces /command in-place', () => {
    const post: PublicFeedPost = {
      slug: 'lookbook-notes',
      title: 'Street Lookbook',
      summary: 'Crisp flash lighting setup.',
      publishedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      readingMinutes: 1,
      cover: {
        id: `wrk_${'a'.repeat(32)}`,
        kind: 'image',
        src: '/api/makers/media/wrk_cover.jpg',
        width: 800,
        height: 1000,
      },
      author: {
        handle: 'dana',
        displayName: 'Dana',
        headline: null,
        avatar: '/api/makers/media/avatar-dana',
      },
    };

    const card: PromptCard = {
      id: randomUUID(),
      slug: 'editorial-frame-set',
      title: 'Editorial Frame Set',
      titleKo: '에디토리얼 세트',
      authorHandle: 'dana',
      origin: 'maker',
      makerProfile: true,
      source: 'yagi',
      models: ['seedream-5.5'],
      modelLabels: ['Seedream 5.5'],
      useCase: ['editorial'],
      medium: 'image',
      priceCents: 300,
      priceKrw: 3900,
      price1080Cents: 0,
      price1080Krw: 0,
      runtimeSeconds: null,
      engine: null,
      aspectDefault: '3:4',
      poster: { source: 'route', src: '/api/prompts/media/demo-poster.jpg', mime: 'image/jpeg' },
      video: null,
      gallery: [
        { source: 'route', src: '/api/prompts/media/demo-clip.mp4', mime: 'video/mp4' },
        { source: 'route', src: '/api/prompts/media/demo-clip.mov', mime: 'video/quicktime' },
        { source: 'route', src: '/api/prompts/media/demo-poster.jpg', mime: 'image/jpeg' },
        { source: 'route', src: '/api/prompts/media/demo-frame-1.jpg', mime: 'image/jpeg' },
      ],
      lock: null,
      featured: false,
      publishedAt: new Date().toISOString(),
    };

    const catalog: PromptCatalog = {
      yagi: [],
      community: [card],
      video: [],
      image: [card],
      makers: [],
      totals: { yagi: 0, community: 1, published: 1, useCases: [], modelLabel: '' },
    };

    const items = buildRecreateFeed({ posts: [post], catalog, locale: 'ko' });
    const blogItem = items.find((i) => i.kind === 'blog')!;
    const templateItem = items.find((i) => i.kind === 'template')!;

    expect(blogItem.referenceThumbs).toEqual(['/api/makers/media/wrk_cover.jpg']);
    expect(blogItem.referenceThumbs).not.toContain('/api/makers/media/avatar-dana');
    expect(templateItem.referenceThumbs).toEqual(['/api/prompts/media/demo-frame-1.jpg']);
    expect(templateItem.referenceThumbs).not.toContain('/api/prompts/media/demo-poster.jpg');

    const slashResult = insertOrReplaceSlashBlock(
      [{ type: 'text', text: '/prompt' }],
      0,
      'prompt',
    );
    expect(slashResult.blocks).toHaveLength(1);
    expect(slashResult.blocks[0]!.type).toBe('prompt');
    expect(slashResult.nextIndex).toBe(0);
  });
});
