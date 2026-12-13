import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prerender } from 'react-dom/static';
import { insertPrompt } from '@/lib/prompts/repo';
import { insertJobOutputs } from '@/lib/recipes/repo';
import { recordPromptVersionOnEdit, upsertTemplateQcReview } from '@/lib/prompts/qc-versions';
import { storeStudioReferenceBytes, replacePromptReferences } from '@/lib/renders/studio-references';
import { createLocalRenderStore } from '@/lib/renders/store';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { ADMIN_VIEWER, adminHarness, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

const mocks = vi.hoisted(() => ({
  sql: vi.fn(),
  viewer: vi.fn(),
  locale: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/admin/prompts/qc',
  useRouter: () => ({ refresh: () => {} }),
}));
vi.mock('@/lib/auth/viewer', () => ({
  requireAdmin: async () => mocks.viewer(),
}));
vi.mock('@/lib/db/connect', () => ({
  getSqlRunner: async () => mocks.sql(),
}));
vi.mock('@/lib/i18n/server', () => ({
  getLocaleFromHeaders: async () => mocks.locale(),
}));
vi.mock('@/lib/routing/request-surface', () => ({
  requestSurface: async () => ({ admin: true, origin: 'https://admin.twings.app' }),
  publicHref: (path: string) => `https://twings.app${path}`,
}));

import TemplateQcBoardPage from '@/app/(admin)/admin/prompts/qc/page';
import InspectPromptPage from '@/app/(admin)/admin/prompts/[id]/inspect/page';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

describe('Admin QC Board & Read-Only Inspector pages SSR', () => {
  let harness: AdminHarness;
  let promptId: string;
  let render480Id: string;
  let assetId: string;

  beforeEach(async () => {
    harness = await adminHarness();
    const sql = runner(harness.db);
    mocks.sql.mockResolvedValue(sql);
    mocks.viewer.mockResolvedValue(ADMIN_VIEWER);
    mocks.locale.mockResolvedValue('ko');

    await sql.query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [ADMIN_VIEWER.userId]);
    await sql.query(
      `insert into profiles (id, email, locale, is_admin) values ($1, $2, 'ko', true) on conflict (id) do nothing`,
      [ADMIN_VIEWER.userId, ADMIN_VIEWER.email],
    );

    const store = createLocalRenderStore(harness.root);
    const refRes = await storeStudioReferenceBytes(sql, store, {
      bytes: new Uint8Array(PNG_1X1),
      role: 'prop',
      label: 'Silk ribbon prop',
      containsPerson: false,
      reusable: true,
      createdBy: ADMIN_VIEWER.userId,
    });
    if (!refRes.ok) throw new Error('failed to seed studio reference');
    assetId = refRes.asset.id;

    promptId = randomUUID();
    await insertPrompt(sql, {
      id: promptId,
      slug: 'qc-inspect-demo',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'QC Inspect Demo',
      titleKo: '검수 상세 데모',
      promptText: `V1 initial prompt with @Image2.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: {
        poster: { staging_key: 'demo/poster.png', sha256: 'a'.repeat(64), mime: 'image/png', w: 1080, h: 1920 },
        video: { staging_key: 'demo/example.mp4', sha256: 'c'.repeat(64), mime: 'video/mp4', w: 1080, h: 1920 },
        audio: { staging_key: 'demo/legacy.mp3', sha256: 'b'.repeat(64), mime: 'audio/mpeg' },
      },
      useCase: ['brand-ad'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 10,
      priceCents: 690,
      priceKrw: 9900,
    });
    await replacePromptReferences(sql, promptId, [
      { assetId, role: 'prop', mode: 'reference', usageNote: 'Hold silk ribbon' },
    ]);

    render480Id = randomUUID();
    await sql.query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes, share_token,
         share_expires_at, started_at, finished_at, cost_usd, is_internal_test, template_version, director_spec
       )
       values ($1, $2, $3, 'qc-inspect-demo', 'video', 'seedance-2.5', '9:16', '480p', 'ko',
               'succeeded', 'r1/input.jpg', 'image/jpeg', 'r1/result.mp4', 'video/mp4', 1024, 'share-tok-1',
               now() + interval '7 days', now() - interval '1 minute', now(), 0.45, true, 1,
               '{"userMessage":"검은색 드레스로 변경해줘","audioMode":"ambient","own":["makeup"]}'::jsonb)`,
      [render480Id, ADMIN_VIEWER.userId, promptId],
    );

    await sql.query(
      `insert into render_slot_inputs (
         render_id, slot, user_id, template_id, storage_key, mime, expires_at
       )
       values ($1, 'look_ref', $2, $3, 'r1/slot-look_ref.jpg', 'image/jpeg', now() + interval '7 days')`,
      [render480Id, ADMIN_VIEWER.userId, promptId],
    );

    await upsertTemplateQcReview(sql, {
      renderId: render480Id,
      verdict: 'fail',
      note: 'Ribbon color shifts mid-clip',
      reviewerId: ADMIN_VIEWER.userId,
    });
    await sql.query(
      `update prompt_items set prompt_text = $2 where id = $1`,
      [promptId, `V2 refined prompt with @Image2.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`],
    );
    await recordPromptVersionOnEdit(sql, {
      promptId,
      before: {
        versionNumber: 1,
        title: 'QC Inspect Demo',
        titleKo: '검수 상세 데모',
        promptText: `V1 initial prompt with @Image2.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        medium: 'video',
        engine: 'seedance-2.5',
        runtimeSeconds: 10,
        aspectDefault: '9:16',
        recipe: null,
        fixedReferences: [],
        postProcessSpec: null,
      },
      after: {
        versionNumber: 1,
        title: 'QC Inspect Demo',
        titleKo: '검수 상세 데모',
        promptText: `V2 refined prompt with @Image2.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        medium: 'video',
        engine: 'seedance-2.5',
        runtimeSeconds: 10,
        aspectDefault: '9:16',
        recipe: null,
        fixedReferences: [],
        postProcessSpec: null,
      },
      actorId: ADMIN_VIEWER.userId,
      changeNote: 'Fixed silk ribbon color prompt',
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await harness.close();
  });

  it('renders /admin/prompts/qc with live vs unlisted separation, 480p test runs, media gateways, inline verdict form, and v(N+1) revise link', async () => {
    const sql = runner(harness.db);
    const livePromptId = randomUUID();
    await insertPrompt(sql, {
      id: livePromptId,
      slug: 'qc-live-demo',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['seedance-2.5'],
      title: 'QC Live Demo',
      titleKo: '라이브 데모',
      promptText: `V2 live prompt.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: {
        poster: {
          bucket: 'public-content',
          staging_key: 'live/poster.jpg',
          published_key: 'live-poster.jpg',
          sha256: 'd'.repeat(64),
          mime: 'image/jpeg',
          w: 1080,
          h: 1920,
        },
      },
      useCase: ['brand-ad'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 10,
      priceCents: 690,
      priceKrw: 9900,
    });
    await sql.query(`update prompt_items set version_number = 2 where id = $1`, [livePromptId]);
    const liveRenderId = randomUUID();
    await sql.query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes, share_token,
         share_expires_at, started_at, finished_at, cost_usd, is_internal_test, template_version
       )
       values ($1, $2, $3, 'qc-live-demo', 'video', 'seedance-2.5', '9:16', '720p', 'ko',
               'succeeded', 'r2/input.jpg', 'image/jpeg', 'r2/result.mp4', 'video/mp4', 1024, 'share-tok-2',
               now() + interval '7 days', now() - interval '1 minute', now(), 0.72, true, 2)`,
      [liveRenderId, ADMIN_VIEWER.userId, livePromptId],
    );

    const untestedArchivedId = randomUUID();
    await insertPrompt(sql, {
      id: untestedArchivedId,
      slug: 'qc-untested-archived',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'archived',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Untested Archived',
      titleKo: '미테스트 보관 템플릿',
      promptText: `Archived untested prompt.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: null,
      useCase: ['brand-ad'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 5,
      priceCents: 0,
      priceKrw: 0,
    });

    const failedLiveRunId = randomUUID();
    await sql.query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, error_code, error_message, finished_at, is_internal_test, template_version
       )
       values ($1, $2, $3, 'qc-live-demo', 'video', 'seedance-2.5', '9:16', '480p', 'ko',
               'failed', 'failed/in.jpg', 'image/jpeg', 'provider_timeout', 'Result file not ready yet.', now(), true, 1)`,
      [failedLiveRunId, ADMIN_VIEWER.userId, livePromptId],
    );

    const jsx = await TemplateQcBoardPage({ searchParams: Promise.resolve({}) });
    const { prelude } = await prerender(jsx);
    const html = await new Response(prelude).text();

    expect(html).toContain('data-prompt-qc-board');
    expect(html).toContain('data-qc-test-runner');
    expect(html).toContain('data-qc-external-import');
    expect(html).toContain('data-qc-section="live"');
    expect(html).toContain('data-qc-section="unlisted"');
    expect(html).toContain('data-qc-template="qc-live-demo"');
    expect(html).toContain('data-qc-template-live="true"');
    expect(html).toContain('data-qc-template="qc-inspect-demo"');
    expect(html).toContain('data-qc-template-live="false"');
    expect(html).toContain('data-qc-version-state="live"');
    expect(html).toContain('data-qc-version-state="unlisted"');
    expect(html).toContain('data-qc-untested-template="qc-untested-archived"');
    expect(html).toContain(`data-qc-run="${render480Id}"`);
    expect(html).not.toContain(`data-qc-run="${failedLiveRunId}"`);
    expect(html).not.toContain(`data-qc-delete-run="${failedLiveRunId}"`);
    expect(html).toContain('data-qc-failed-toggle');
    expect(html).toContain('실패 이력 1건 보기');
    expect(html).toContain('failed=1');
    expect(html).toContain('480p 드래프트');
    expect(html).toContain('admin@yagiworkshop.xyz');
    expect(html).toContain(`/api/admin/renders/${render480Id}/media?kind=input`);
    expect(html).toContain(`/api/admin/renders/${render480Id}/media?kind=slot&amp;slot=look_ref`);
    expect(html).toContain(`/api/admin/renders/${render480Id}/media?kind=result`);
    expect(html).toContain('data-qc-inputs');
    expect(html).toContain('data-qc-input-slots');
    expect(html).toContain('data-qc-director-spec');
    expect(html).toContain('검은색 드레스로 변경해줘');
    expect(html).toContain('내 메이크업 유지');
    expect(html).toContain('data-qc-compare');
    expect(html).toContain('data-qc-compare-original');
    expect(html).toContain('data-qc-compare-result');
    expect(html).toContain('/api/admin/media/');
    expect(html).toContain('value="prompt.qcReview"');
    expect(html).toContain('data-qc-inspect="qc-inspect-demo"');
    expect(html).toContain('admin-btn-primary');
    expect(html).not.toContain('#FF58AE');

    const failedExpandedHtml = await new Response(
      (await prerender(await TemplateQcBoardPage({ searchParams: Promise.resolve({ failed: '1' }) }))).prelude,
    ).text();
    expect(failedExpandedHtml).toContain(`data-qc-run="${failedLiveRunId}"`);
    expect(failedExpandedHtml).toContain('provider_timeout');
    expect(failedExpandedHtml).toContain('Result file not ready yet.');
    expect(failedExpandedHtml).toContain(`data-qc-delete-run="${failedLiveRunId}"`);
    expect(failedExpandedHtml).toContain('data-qc-purge-failed');
    expect(failedExpandedHtml).toContain('실패 이력 숨기기 (1건)');
    expect(failedExpandedHtml).not.toContain('#FF58AE');

    const liveOnlyHtml = await new Response(
      (await prerender(await TemplateQcBoardPage({ searchParams: Promise.resolve({ live: 'live' }) }))).prelude,
    ).text();
    expect(liveOnlyHtml).toContain('data-qc-section="live"');
    expect(liveOnlyHtml).not.toContain('data-qc-section="unlisted"');

    // Multi-shot image set + medium separation + slide lightbox strip assertions.
    const imageSetId = randomUUID();
    await insertPrompt(sql, {
      id: imageSetId,
      slug: 'qc-image-lightbox-demo',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['nano-banana-pro'],
      title: 'Image Lightbox Demo',
      titleKo: '이미지 슬라이드 데모',
      promptText: `Image prompt.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: {
        poster: {
          bucket: 'public-content',
          staging_key: 'set/poster.jpg',
          published_key: 'set-poster.jpg',
          sha256: 'a'.repeat(64),
          mime: 'image/jpeg',
          w: 900,
          h: 1200,
        },
        gallery: [
          {
            bucket: 'public-content',
            staging_key: 'set/g1.jpg',
            published_key: 'set-g1.jpg',
            sha256: 'b'.repeat(64),
            mime: 'image/jpeg',
            w: 900,
            h: 1200,
          },
          {
            bucket: 'public-content',
            staging_key: 'set/g2.jpg',
            published_key: 'set-g2.jpg',
            sha256: 'c'.repeat(64),
            mime: 'image/jpeg',
            w: 900,
            h: 1200,
          },
          {
            bucket: 'public-content',
            staging_key: 'set/g3.jpg',
            published_key: 'set-g3.jpg',
            sha256: 'd'.repeat(64),
            mime: 'image/jpeg',
            w: 900,
            h: 1200,
          },
        ],
      },
      useCase: ['brand-ad'],
      featured: false,
      medium: 'image',
      engine: 'nano-banana-pro',
      aspectDefault: '3:4',
      runtimeSeconds: null,
      priceCents: 200,
      priceKrw: 2500,
    });
    const imageRenderId = randomUUID();
    await sql.query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes, share_token,
         share_expires_at, started_at, finished_at, cost_usd, is_internal_test, template_version
       )
       values ($1, $2, $3, 'qc-image-lightbox-demo', 'image', 'nano-banana-pro', '3:4', null, 'ko',
               'succeeded', 'img/in.jpg', 'image/jpeg', 'img/out1.jpg', 'image/jpeg', 1024, 'img-share-1',
               now() + interval '7 days', now() - interval '1 minute', now(), 1.375, true, 1)`,
      [imageRenderId, ADMIN_VIEWER.userId, imageSetId],
    );
    await insertJobOutputs(sql, imageRenderId, [
      { stepId: 'shot1', key: 'img/out1.jpg', mime: 'image/jpeg', bytes: 1024 },
      { stepId: 'shot2', key: 'img/out2.jpg', mime: 'image/jpeg', bytes: 1024 },
      { stepId: 'shot3', key: 'img/out3.jpg', mime: 'image/jpeg', bytes: 1024 },
    ]);

    const imageOnlyHtml = await new Response(
      (await prerender(await TemplateQcBoardPage({ searchParams: Promise.resolve({ medium: 'image' }) }))).prelude,
    ).text();
    expect(imageOnlyHtml).toContain('data-qc-medium-tabs');
    expect(imageOnlyHtml).toContain('data-qc-filter-bar');
    expect(imageOnlyHtml).toContain('data-qc-template="qc-image-lightbox-demo"');
    expect(imageOnlyHtml).not.toContain('data-qc-template="qc-live-demo"');
    expect(imageOnlyHtml).not.toContain('name="resolution"');
    expect(imageOnlyHtml).toContain('data-qc-open-lightbox');
    expect(imageOnlyHtml).toContain('data-qc-output-strip');
    expect(imageOnlyHtml).toContain('data-qc-output-frame="0"');
    expect(imageOnlyHtml).toContain('data-qc-output-frame="1"');
    expect(imageOnlyHtml).toContain('data-qc-output-frame="2"');
    expect(imageOnlyHtml).toContain(`/api/admin/renders/${imageRenderId}/media?kind=result&amp;frame=2`);
    expect(imageOnlyHtml).not.toContain('#FF58AE');
  });

  it('renders /admin/prompts/[id]/inspect with full prompt, fixed references, inline QC input/output compare, legacy audio warning, and version switching', async () => {
    const currentJsx = await InspectPromptPage({
      params: Promise.resolve({ id: promptId }),
      searchParams: Promise.resolve({}),
    });
    const currentHtml = await new Response((await prerender(currentJsx)).prelude).text();

    expect(currentHtml).toContain('data-prompt-inspect="qc-inspect-demo"');
    expect(currentHtml).toContain('data-inspect-version="2"');
    expect(currentHtml).toContain('V2 refined prompt with @Image2.');
    expect(currentHtml).toContain(`data-inspect-ref="${assetId}"`);
    expect(currentHtml).toContain(`/api/admin/reference-assets/${assetId}/media`);
    expect(currentHtml).toContain('표시 전용 레거시 오디오');
    expect(currentHtml).toContain('data-inspect-ver-link="1"');
    expect(currentHtml).toContain('data-qc-inputs');
    expect(currentHtml).toContain('data-qc-compare');
    expect(currentHtml).toContain(`/api/admin/renders/${render480Id}/media?kind=input`);
    expect(currentHtml).toContain(`/api/admin/renders/${render480Id}/media?kind=result`);

    const v1Jsx = await InspectPromptPage({
      params: Promise.resolve({ id: promptId }),
      searchParams: Promise.resolve({ v: '1' }),
    });
    const v1Html = await new Response((await prerender(v1Jsx)).prelude).text();
    expect(v1Html).toContain('data-inspect-version="1"');
    expect(v1Html).toContain('V1 initial prompt with @Image2.');
    expect(v1Html).toContain('Ribbon color shifts mid-clip');
    expect(v1Html).toContain('data-qc-inputs');
    expect(v1Html).toContain('data-qc-compare');
  });

  it('renders custom text input fields inside QC runner when selected template defines text_inputs (without exposing tokens) and shows tested values on QcRunCard', async () => {
    const sql = runner(harness.db);
    const createRes = await harness.run('prompt.create', {
      saveMode: 'draft',
      title: 'Custom Text Queen',
      titleKo: '프롬 퀸 커스텀 이름',
      promptText: `@Image1 smiles wearing sash "[CUSTOM_SASH_NAME]".\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      textInputsJson: JSON.stringify([
        {
          key: 'custom_name',
          token: '[CUSTOM_SASH_NAME]',
          labelKo: '왕관 띠 영문 이름',
          labelEn: 'Sash Name (English)',
          placeholderKo: '예: SOPHIA',
          maxLength: 24,
          pattern: 'latin_name',
          required: true,
        },
      ]),
    });
    expect(createRes).toMatchObject({ ok: true, code: 'saved' });
    const slug = (createRes as { ok: true; detail?: string }).detail!;
    const row = (await sql.query<{ id: string }>(`select id from prompt_items where slug = $1`, [slug])).rows[0]!;

    const testedRunId = randomUUID();
    await sql.query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes, share_token,
         share_expires_at, started_at, finished_at, is_internal_test, template_version, custom_text_inputs
       )
       values ($1, $2, $3, $4, 'video', 'seedance-2.5', '9:16', '480p', 'ko',
               'succeeded', 'ti/in.jpg', 'image/jpeg', 'ti/out.mp4', 'video/mp4', 1024, 'ti-tok-1',
               now() + interval '7 days', now() - interval '1 minute', now(), true, 1, '{"custom_name":"SOPHIA"}'::jsonb)`,
      [testedRunId, ADMIN_VIEWER.userId, row.id, slug],
    );

    const html = await new Response(
      (
        await prerender(
          await TemplateQcBoardPage({ searchParams: Promise.resolve({ test: slug }) }),
        )
      ).prelude,
    ).text();

    expect(html).toContain('data-qc-runner-text-inputs');
    expect(html).toContain('data-qc-runner-text-input="custom_name"');
    expect(html).toContain('왕관 띠 영문 이름');
    expect(html).not.toContain('[CUSTOM_SASH_NAME]');
    const textInputsSlice = html.slice(
      html.indexOf('data-qc-runner-text-inputs'),
      html.indexOf('data-qc-runner-text-inputs') + 2000,
    );
    expect(textInputsSlice).not.toContain('#FF58AE');
    expect(html).toContain('data-qc-custom-text-inputs');
    expect(html).toContain('SOPHIA');
    const boardSectionHtml = html.slice(html.indexOf('data-prompt-qc-board'));
    expect(boardSectionHtml).not.toContain('#FF58AE');
  });

  it('separates internal vs maker templates, collapses older runs, and shows author-attributed QC comment history', async () => {
    const sql = runner(harness.db);
    await sql.query(`update profiles set display_name = 'Byeongsam Yun' where id = $1`, [ADMIN_VIEWER.userId]);
    await upsertTemplateQcReview(sql, {
      renderId: render480Id,
      verdict: 'fail',
      note: 'Second comment preserving first reviewer timeline.',
      reviewerId: ADMIN_VIEWER.userId,
    });
    const olderRunId = randomUUID();
    await sql.query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes, share_token,
         share_expires_at, started_at, finished_at, created_at, is_internal_test, template_version
       )
       values ($1, $2, $3, 'qc-inspect-demo', 'video', 'seedance-2.5', '9:16', '480p', 'ko',
               'succeeded', 'r0/in.jpg', 'image/jpeg', 'r0/out.mp4', 'video/mp4', 1024, 'tok-old-1',
               now() + interval '7 days', now() - interval '2 hours', now() - interval '2 hours', now() - interval '2 hours', true, 1)`,
      [olderRunId, ADMIN_VIEWER.userId, promptId],
    );

    const makerPromptId = randomUUID();
    await insertPrompt(sql, {
      id: makerPromptId,
      slug: 'qc-maker-origin-demo',
      source: 'community',
      authorId: ADMIN_VIEWER.userId,
      authorHandle: 'studio_maker',
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Maker Origin Demo',
      titleKo: '외부 테스트 데모',
      promptText: `Maker prompt.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'public',
      media: null,
      useCase: ['brand-ad'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 5,
      priceCents: 690,
      priceKrw: 9900,
    });
    const makerRunId = randomUUID();
    await sql.query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes, share_token,
         share_expires_at, started_at, finished_at, is_internal_test, template_version
       )
       values ($1, $2, $3, 'qc-maker-origin-demo', 'video', 'seedance-2.5', '9:16', '480p', 'ko',
               'succeeded', 'rm/in.jpg', 'image/jpeg', 'rm/out.mp4', 'video/mp4', 1024, 'tok-m-1',
               now() + interval '7 days', now() - interval '1 minute', now(), true, 1)`,
      [makerRunId, ADMIN_VIEWER.userId, makerPromptId],
    );

    const allHtml = await new Response(
      (await prerender(await TemplateQcBoardPage({ searchParams: Promise.resolve({}) }))).prelude,
    ).text();
    expect(allHtml).toContain('data-qc-origin-tabs');
    expect(allHtml).toContain('data-filter="origin-internal"');
    expect(allHtml).toContain('data-filter="origin-maker"');
    expect(allHtml).toContain('data-qc-older-runs="qc-inspect-demo"');
    expect(allHtml).toContain(`data-qc-review-history="${render480Id}"`);
    expect(allHtml).toContain('Byeongsam Yun');
    expect(allHtml).toContain('Second comment preserving first reviewer timeline.');
    expect(allHtml).toContain('AI 크리에이티브 · @studio_maker');
    expect(allHtml.slice(allHtml.indexOf('data-prompt-qc-board'))).not.toContain('#FF58AE');

    const makerOnlyHtml = await new Response(
      (await prerender(await TemplateQcBoardPage({ searchParams: Promise.resolve({ origin: 'maker' }) }))).prelude,
    ).text();
    expect(makerOnlyHtml).toContain('data-qc-template="qc-maker-origin-demo"');
    expect(makerOnlyHtml).not.toContain('data-qc-template="qc-inspect-demo"');

    // Phase 2: auto-QC strip, 1-click trigger, auto badge, and public-example toggle render cleanly.
    const subjectId = randomUUID();
    await sql.query(
      `insert into template_qc_subjects (
         id, slug, label, label_ko, look, storage_key, mime, bytes, sha256, is_default, allow_public_example, active
       )
       values ($1, 'female-kr', 'Female KR', '여성 기본', 'female', 'qc-subjects/female-kr.png', 'image/png', 100, $2, true, true, true)`,
      [subjectId, 'a'.repeat(64)],
    );
    await sql.query(
      `insert into template_qc_auto_jobs (
         prompt_id, version_number, subject_id, render_id, status, trigger_source,
         target_resolution, ai_model, ai_verdict, ai_confidence, ai_summary
       )
       values ($1, 1, $2, $3, 'passed', 'prompt_create', '720p', 'gemini-4-hydrogen-high', 'pass', 0.940, '유사도 양호')`,
      [promptId, subjectId, render480Id],
    );
    const autoHtml = await new Response(
      (await prerender(await TemplateQcBoardPage({ searchParams: Promise.resolve({}) }))).prelude,
    ).text();
    expect(autoHtml).toContain('data-qc-auto-strip');
    expect(autoHtml).toContain('data-qc-auto-run="qc-inspect-demo"');
    expect(autoHtml).toContain('data-qc-auto-badge="passed"');
    expect(autoHtml).toContain(`data-qc-example-toggle="${render480Id}"`);
    expect(autoHtml.slice(autoHtml.indexOf('data-prompt-qc-board'))).not.toContain('#FF58AE');

    // Auto-closed template renders gate status badge, closed reason, and one-click prompt.qcReopen action.
    const closedPromptId = randomUUID();
    await insertPrompt(sql, {
      id: closedPromptId,
      slug: 'qc-auto-closed-demo',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'archived',
      publishedAt: 'now',
      models: ['seedance-2.5'],
      title: 'Closed QC Demo',
      titleKo: '자동 비공개 데모',
      promptText: `Closed prompt.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: null,
      useCase: ['lifestyle'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 5,
      priceCents: 690,
      priceKrw: 9900,
    });
    await sql.query(
      `update prompt_items
          set qc_status = 'closed',
              qc_closed_at = now(),
              qc_closed_reason = '얼굴 유사도 급락으로 자동 비공개'
        where id = $1`,
      [closedPromptId],
    );
    const closedRunId = randomUUID();
    await sql.query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes, share_token,
         share_expires_at, started_at, finished_at, is_internal_test, template_version
       )
       values ($1, $2, $3, 'qc-auto-closed-demo', 'video', 'seedance-2.5', '9:16', '720p', 'ko',
               'succeeded', 'rc/in.jpg', 'image/jpeg', 'rc/out.mp4', 'video/mp4', 1024, 'tok-c-1',
               now() + interval '7 days', now() - interval '1 minute', now(), true, 1)`,
      [closedRunId, ADMIN_VIEWER.userId, closedPromptId],
    );
    const closedHtml = await new Response(
      (await prerender(await TemplateQcBoardPage({ searchParams: Promise.resolve({}) }))).prelude,
    ).text();
    expect(closedHtml).toContain('data-qc-gate-status="closed"');
    expect(closedHtml).toContain('data-qc-closed-reason="qc-auto-closed-demo"');
    expect(closedHtml).toContain('얼굴 유사도 급락으로 자동 비공개');
    expect(closedHtml).toContain('data-qc-reopen="qc-auto-closed-demo"');
    expect(closedHtml).toContain('value="prompt.qcReopen"');
  });
});
