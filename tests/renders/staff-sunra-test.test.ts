import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArkClient } from '@/lib/ark/client';
import type { ArkAssetsClient } from '@/lib/ark/assets';
import { isStaffViewer, resolveViewer } from '@/lib/auth/identity';
import { purchaseOpenFor } from '@/lib/auth/purchase-gate';
import { createFakeTossGateway } from '@/lib/billing/toss-fake';
import { createTossOrder } from '@/lib/billing/toss-service';
import { insertPrompt } from '@/lib/prompts/repo';
import { parseRecipe } from '@/lib/recipes/schema';
import { loadRenderJob } from '@/lib/renders/repo';
import { createRenderJob, RENDER_JOBS_PER_DAY, runRenderPass, type RenderPassDeps } from '@/lib/renders/service';
import { recordSunraCircuit, sunraStaffGate } from '@/lib/renders/sunra-lane';
import { loadPostProcessRun, type MediaRendererClient } from '@/lib/renders/media-renderer-client';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import type { SunraClient, SunraQueueResult, SunraQueueState } from '@/lib/sunra/client';
import { createFakeMailer } from '@/lib/notify/mailer-fake';
import { createEmailRenderNotifier } from '@/lib/renders/notify';
import { viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const PHOTO = {
  bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
  mime: 'image/jpeg' as const,
};
const MP4_RAW = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
const MP4_PROCESSED = new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0xaa, 0xbb]);
const NOW = new Date('2026-12-01T06:00:00.000Z');
const SITE = 'https://twings.test';

const STAFF_NON_ADMIN = resolveViewer(
  { id: 'f0000000-0000-4000-8000-000000000077', email: 'teammate@yagiworkshop.xyz' },
  { isAdmin: false, locale: 'ko', email: 'teammate@yagiworkshop.xyz', subscriptionStatus: null },
  { emailVerified: true },
);

function fakeSunra(script: {
  status?: () => Promise<SunraQueueState>;
  result?: () => Promise<SunraQueueResult>;
} = {}) {
  const submits: Array<{ endpoint: string; body: Record<string, unknown> }> = [];
  const client: SunraClient = {
    async submit(endpoint, body) {
      submits.push({ endpoint, body });
      return { id: `sunra-job-${submits.length}` };
    },
    async getTask() {
      throw new Error('unexpected sync getTask call');
    },
    async queueStatus() {
      return script.status
        ? script.status()
        : { status: 'COMPLETED', success: true, error: null, billingUsd: 1.2 };
    },
    async queueResult() {
      return script.result
        ? script.result()
        : {
            files: [{ url: 'https://cdn.sunra.test/result.mp4', contentType: 'video/mp4' }],
            draftTaskId: null,
            units: null,
            durationSeconds: 10,
            billingUsd: 1.2,
          };
    },
  };
  return { client, submits };
}

describe('staff Sunra test lane (@yagiworkshop.xyz)', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;

  beforeEach(async () => {
    vi.stubEnv('SUNRA_API_KEY', 'test-sunra-key');
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-staff-sunra-'));
    const local = createLocalRenderStore(root);
    store = {
      ...local,
      url: async (key) => `https://r2.twings.test/${key}?sig=ok`,
    };
    await h.sql.query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [STAFF_NON_ADMIN.userId]);
    await h.sql.query(
      `insert into profiles (id, email, locale, is_admin) values ($1, $2, 'ko', false) on conflict (id) do nothing`,
      [STAFF_NON_ADMIN.userId, STAFF_NON_ADMIN.email],
    );
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  const passDeps = (
    engines: Partial<RenderPassDeps['engines']> = {},
    overrides: Partial<RenderPassDeps> = {},
  ): RenderPassDeps => ({
    sql: h.sql,
    store,
    now: NOW,
    mode: 'liveness',
    siteUrl: SITE,
    siteName: 'TWINGS',
    notifier: createEmailRenderNotifier(createFakeMailer()),
    assets: {
      createAssetGroup: async () => {
        throw new Error('ModelArk identity bank must not be called for staff Sunra tests');
      },
    } as unknown as ArkAssetsClient,
    engines: {
      ark: {
        createVideoTask: async () => {
          throw new Error('ModelArk video API must not be called for staff Sunra tests');
        },
        getVideoTask: async () => {
          throw new Error('ModelArk video API must not be called for staff Sunra tests');
        },
      } as ArkClient,
      fetch: (async () =>
        new Response(MP4_RAW, { status: 200, headers: { 'content-type': 'video/mp4' } })) as typeof fetch,
      ...engines,
    },
    ...overrides,
  });

  it('derives isStaff strictly from confirmed @yagiworkshop.xyz email or isAdmin without widening tier or admin', () => {
    const base = { isAdmin: false, locale: 'ko' as const, email: 'someone@yagiworkshop.xyz', subscriptionStatus: null };
    const verified = resolveViewer({ id: 'u-1', email: 'Ops@YagiWorkshop.XYZ' }, base, { emailVerified: true });
    expect(verified).toMatchObject({ isAdmin: false, isStaff: true, tier: 'free' });
    expect(isStaffViewer(verified)).toBe(true);

    // Unverified email, lookalike domain, or profiles-only spoof never grants staff.
    expect(resolveViewer({ id: 'u-2', email: 'ops@yagiworkshop.xyz' }, base, { emailVerified: false }).isStaff).toBe(false);
    expect(resolveViewer({ id: 'u-3', email: 'ops@sub.yagiworkshop.xyz' }, base, { emailVerified: true }).isStaff).toBe(false);
    expect(resolveViewer({ id: 'u-4', email: 'ops@yagiwor\u212ashop.xyz' }, base, { emailVerified: true }).isStaff).toBe(false);
    expect(resolveViewer({ id: 'u-5', email: 'outsider@gmail.com' }, base, { emailVerified: true }).isStaff).toBe(false);

    const admin = resolveViewer(
      { id: 'u-6', email: 'founder@example.test' },
      { ...base, isAdmin: true },
      { emailVerified: false },
    );
    expect(admin).toMatchObject({ isAdmin: true, isStaff: true, tier: 'admin' });
  });

  it('lets verified staff bypass Toss checkout (admin_free) even when RENDER_PIPELINE_PUBLIC is off', async () => {
    expect(purchaseOpenFor(STAFF_NON_ADMIN, 'off')).toBe(true);
    expect(purchaseOpenFor(viewerOf('free'), 'off')).toBe(false);
    const toss = await createTossOrder(
      { sql: h.sql, store, gateway: createFakeTossGateway(), createRender: createRenderJob },
      STAFF_NON_ADMIN,
      { templateSlug: 'neon-alley-dolly', aspect: '9:16', photo: PHOTO, locale: 'ko' },
    );
    expect(toss).toEqual({ ok: false, code: 'admin_free' });
  });

  it('routes staff Seedance 2.5/2.0 templates + pending drafts to Sunra with consumer 720p/1080p parity and no daily cap', async () => {
    // pending draft with price 0 & Seedance 2.5
    const pendingId = randomUUID();
    await insertPrompt(h.sql, {
      id: pendingId,
      slug: 'staff-draft-seedance',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Staff Draft',
      titleKo: '스태프 초안',
      promptText: 'Shot 1: @image1 walks under neon sky.\n\nTemplate styling:\nhair: template\nmakeup: template',
      textVisibility: 'hidden',
      media: null,
      useCase: [],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 6,
      priceCents: 0,
      priceKrw: 0,
    });

    // Consumer cannot enqueue pending draft or bypass payment
    expect(
      await createRenderJob({ sql: h.sql, store, mode: 'liveness' }, viewerOf('free'), {
        templateSlug: 'staff-draft-seedance',
        aspect: '9:16',
        photo: PHOTO,
        locale: 'ko',
      }),
    ).toEqual({ ok: false, code: 'not_open' });

    // Staff is uncapped past RENDER_JOBS_PER_DAY
    for (let i = 0; i < RENDER_JOBS_PER_DAY + 2; i += 1) {
      const ok = await createRenderJob({ sql: h.sql, store, mode: 'liveness' }, STAFF_NON_ADMIN, {
        templateSlug: 'staff-draft-seedance',
        aspect: '9:16',
        photo: PHOTO,
        locale: 'ko',
        resolution: i % 2 === 0 ? '720p' : '1080p',
      });
      expect(ok.ok).toBe(true);
      if (ok.ok) expect(ok.held).toBe(false);
    }

    // Also test archived/rejected/brand refusal
    const archivedId = randomUUID();
    await insertPrompt(h.sql, {
      id: archivedId,
      slug: 'archived-draft',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'archived',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Archived',
      titleKo: null,
      promptText: '@image1 stands.',
      textVisibility: 'hidden',
      media: null,
      useCase: [],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 5,
      priceCents: 500,
      priceKrw: 6900,
    });
    expect(
      await createRenderJob({ sql: h.sql, store, mode: 'liveness' }, STAFF_NON_ADMIN, {
        templateSlug: 'archived-draft',
        aspect: '9:16',
        photo: PHOTO,
        locale: 'ko',
      }),
    ).toEqual({ ok: false, code: 'not_found' });

    // Pick 1080p job and verify Sunra dispatch + Cloud Run post-processing
    const rows = (
      await h.sql.query<{ id: string }>(
        "select id from render_jobs where user_id = $1 and resolution = '1080p' limit 1",
        [STAFF_NON_ADMIN.userId],
      )
    ).rows;
    const job1080 = await loadRenderJob(h.sql, rows[0]!.id);
    expect(job1080).toMatchObject({ provider: 'sunra', isInternalTest: true, resolution: '1080p', status: 'queued' });

    await h.sql.query(`update prompt_items set post_process_spec = $2::jsonb where id = $1`, [
      pendingId,
      JSON.stringify({ version: 1, enabled: true, renderer: 'ffmpeg', audioLoudness: 'reels_music_9lufs' }),
    ]);

    const { client, submits } = fakeSunra();
    const mediaRenderer: MediaRendererClient = {
      postProcess: async () => ({
        bytes: MP4_PROCESSED,
        mime: 'video/mp4',
        durationMs: 320,
        rendererUsed: 'cloud_run',
      }),
      renderMotion: async () => {
        throw new Error('unused');
      },
    };

    const startReport = await runRenderPass(passDeps({ sunra: client }, { mediaRenderer }), { jobId: job1080!.id });
    expect(startReport).toMatchObject({ claimed: 1, waiting: 1, failed: 0 });
    expect(submits).toHaveLength(1);
    expect(submits[0]!.endpoint).toBe('bytedance/seedance-2.5/reference-to-video');
    expect(submits[0]!.body).toMatchObject({
      resolution: '1080p',
      draft: false,
      ratio: '9:16',
      duration: 6,
      reference_images: [`https://r2.twings.test/${job1080!.id}/input.jpg?sig=ok`],
    });

    const doneReport = await runRenderPass(passDeps({ sunra: client }, { mediaRenderer }), {
      limit: 0,
      pollJobId: job1080!.id,
    });
    expect(doneReport).toMatchObject({ succeeded: 1, failed: 0 });
    const finished = await loadRenderJob(h.sql, job1080!.id);
    expect(finished).toMatchObject({
      status: 'succeeded',
      provider: 'sunra',
      isInternalTest: true,
      costUsd: 1.26, // $1.20 * 1.05 Sunra top-up fee
    });
    expect(await store.read(finished!.resultKey!)).toEqual(MP4_PROCESSED);
    expect(await loadPostProcessRun(h.sql, job1080!.id)).toMatchObject({ status: 'succeeded', renderer: 'cloud_run' });

    // Legacy seedance-2.0 template maps cleanly to seedance-2.5 on Sunra
    const legacyCreated = await createRenderJob({ sql: h.sql, store, mode: 'liveness' }, STAFF_NON_ADMIN, {
      templateSlug: 'neon-alley-dolly',
      aspect: '9:16',
      photo: PHOTO,
      locale: 'ko',
      resolution: '720p',
    });
    if (!legacyCreated.ok) throw new Error(legacyCreated.code);
    await runRenderPass(passDeps({ sunra: client }), { jobId: legacyCreated.id });
    expect(submits).toHaveLength(2);
    expect(submits[1]!.body).toMatchObject({ resolution: '720p', draft: false });
  });

  it('routes multi-step Recipe v2 films directly through Sunra URLs and records failed Sunra charges', async () => {
    const id = randomUUID();
    const recipeCheck = parseRecipe({
      version: 2,
      slots: { selfie: { kind: 'image', source: 'user', required: true } },
      steps: [
        { id: 'shot1', kind: 'video', engine: 'seedance-2.5', inputs: ['selfie'], prompt: 'The person in {{selfie}} smiles.', params: { aspect: '9:16', duration: 6, resolution: '720p' } },
      ],
      output: { from: 'shot1' },
    });
    if (!recipeCheck.ok) throw new Error(JSON.stringify(recipeCheck.issues));
    await insertPrompt(h.sql, {
      id,
      slug: 'staff-recipe-sunra',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Staff Recipe',
      titleKo: null,
      promptText: 'fallback',
      textVisibility: 'hidden',
      media: null,
      useCase: [],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 6,
      priceCents: 0,
      priceKrw: 0,
    });
    await h.sql.query('update prompt_items set recipe = $2::jsonb where id = $1', [id, JSON.stringify(recipeCheck.recipe)]);

    const created = await createRenderJob({ sql: h.sql, store, mode: 'liveness' }, STAFF_NON_ADMIN, {
      templateSlug: 'staff-recipe-sunra',
      aspect: '9:16',
      photo: PHOTO,
      locale: 'ko',
      resolution: '1080p',
    });
    if (!created.ok) throw new Error(created.code);

    const { client, submits } = fakeSunra({
      status: async () => ({
        status: 'COMPLETED',
        success: false,
        error: { code: 'MODERATION', reason: null, retryable: false, message: 'unsafe' },
        billingUsd: 0.9,
      }),
    });
    await runRenderPass(passDeps({ sunra: client }), { jobId: created.id });
    expect(submits).toHaveLength(1);
    expect(submits[0]!.body).toMatchObject({ resolution: '1080p' });

    const failedPass = await runRenderPass(passDeps({ sunra: client }), { limit: 0, pollJobId: created.id });
    expect(failedPass).toMatchObject({ failed: 1 });
    const row = await loadRenderJob(h.sql, created.id);
    expect(row).toMatchObject({ status: 'failed', provider: 'sunra', isInternalTest: true });
    expect(row!.costUsd).toBe(0.945); // $0.90 * 1.05
  });

  it('respects render_provider_state circuit breaker and TWINGS_STAFF_SUNRA_TEST=off kill-switch', async () => {
    await recordSunraCircuit(h.sql, 'open_insufficient_hold', 'insufficient credit', NOW);
    expect(await sunraStaffGate(h.sql, process.env, NOW)).toEqual({
      open: false,
      reason: 'circuit',
      circuit: 'open_insufficient_hold',
    });

    const blocked = await createRenderJob({ sql: h.sql, store, mode: 'virtual' }, STAFF_NON_ADMIN, {
      templateSlug: 'neon-alley-dolly',
      aspect: '9:16',
      photo: PHOTO,
      locale: 'ko',
    });
    if (!blocked.ok) throw new Error(blocked.code);
    const report = await runRenderPass(passDeps({ sunra: fakeSunra().client }), { jobId: blocked.id });
    expect(report).toMatchObject({ failed: 1 });

    vi.stubEnv('TWINGS_STAFF_SUNRA_TEST', 'off');
    expect(await sunraStaffGate(h.sql, process.env, NOW)).toEqual({ open: false, reason: 'flag_off', circuit: null });
    const disabled = await createRenderJob({ sql: h.sql, store, mode: 'virtual' }, STAFF_NON_ADMIN, {
      templateSlug: 'neon-alley-dolly',
      aspect: '9:16',
      photo: PHOTO,
      locale: 'ko',
    });
    if (!disabled.ok) throw new Error(disabled.code);
    expect((await loadRenderJob(h.sql, disabled.id))!.provider).toBeNull();
  });
});
