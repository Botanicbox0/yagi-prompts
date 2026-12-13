import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SunraClient } from '@/lib/sunra/client';
import { resolveViewer } from '@/lib/auth/identity';
import { dispatchAdminMcpJsonRpc } from '@/lib/admin/mcp-server';
import { insertPrompt, loadPromptById, loadPromptBySlug } from '@/lib/prompts/repo';
import { insertJobOutputs } from '@/lib/recipes/repo';
import {
  deleteFailedInternalQcRun,
  hasGenerationSpecChanged,
  loadQcTestableTemplates,
  loadTemplateQcBoard,
  loadTemplateQcRunsForPrompt,
  loadTemplateQcSummaryMap,
  loadTemplateVersions,
  promptVersionSnapshotInput,
  purgeFailedInternalQcRuns,
  qcBoardFilter,
  qcBoardHref,
  qcVersionState,
  templateQcVersionsSchemaReady,
  upsertTemplateQcReview,
} from '@/lib/prompts/qc-versions';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { deleteSpentSlotPhotos, storeSlotPhotos } from '@/lib/renders/cast-inputs';
import { loadRenderJob } from '@/lib/renders/repo';
import { createRenderJob, runRenderPass } from '@/lib/renders/service';
import { createLocalRenderStore } from '@/lib/renders/store';
import { createFakeMailer } from '@/lib/notify/mailer-fake';
import { createEmailRenderNotifier } from '@/lib/renders/notify';
import { pollSunraRender, startSunraRender } from '@/lib/renders/engines-sunra';
import { seedanceReferenceRequest, SeedanceRequestError } from '@/lib/sunra/seedance';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import {
  ADMIN_VIEWER,
  adminHarness,
  viewerOf,
  type AdminHarness,
} from '@/tests/helpers/admin';
import { MIGRATIONS_DIR, freshDb, runner } from '@/tests/helpers/pglite';

const PHOTO = {
  bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
  mime: 'image/jpeg' as const,
};
const MP4_RAW = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
const IMG_URL = 'https://media.example.com/renders/job-1/input.png?sig=1';

const STAFF_NON_ADMIN = resolveViewer(
  { id: 'f0000000-0000-4000-8000-000000000077', email: 'qc-tester@yagiworkshop.xyz' },
  { isAdmin: false, locale: 'ko', email: 'qc-tester@yagiworkshop.xyz', subscriptionStatus: null },
  { emailVerified: true },
);

function fakeSunra() {
  const submits: Array<{ endpoint: string; body: Record<string, unknown> }> = [];
  const client: SunraClient = {
    async submit(endpoint, body) {
      submits.push({ endpoint, body });
      return { id: `req-${submits.length}` };
    },
    async getTask() {
      throw new Error('unexpected sync getTask');
    },
    async queueStatus() {
      return { status: 'COMPLETED', success: true, error: null, billingUsd: 0.42 };
    },
    async queueResult() {
      return {
        files: [{ url: 'https://cdn.sunra.test/480p-draft.mp4', contentType: 'video/mp4' }],
        draftTaskId: 'req-1',
        units: null,
        durationSeconds: 5,
        billingUsd: 0.42,
      };
    },
  };
  return { client, submits };
}

describe('0234/0235 schema, staff 480p Draft, automatic versioning & QC review', () => {
  let harness: AdminHarness;

  beforeEach(async () => {
    vi.stubEnv('SUNRA_API_KEY', 'test-sunra-key');
    harness = await adminHarness();
    const sql = runner(harness.db);
    for (const user of [
      { id: ADMIN_VIEWER.userId!, email: ADMIN_VIEWER.email!, isAdmin: true },
      { id: STAFF_NON_ADMIN.userId!, email: STAFF_NON_ADMIN.email!, isAdmin: false },
      { id: viewerOf('pro').userId!, email: viewerOf('pro').email!, isAdmin: false },
    ]) {
      await sql.query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [user.id]);
      await sql.query(
        `insert into profiles (id, email, locale, is_admin) values ($1, $2, 'ko', $3) on conflict (id) do nothing`,
        [user.id, user.email, user.isAdmin],
      );
    }
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await harness.close();
  });

  const sql = () => runner(harness.db);

  it('0234/0235 — idempotent schema, deny-all glue, no policies or functions', async () => {
    const db = await freshDb();
    const core0234 = readFileSync(join(MIGRATIONS_DIR, '0234_core_template_qc_versions.sql'), 'utf8');
    const glue0235 = readFileSync(join(MIGRATIONS_DIR, '0235_glue_template_qc_versions.sql'), 'utf8');

    expect(core0234).not.toMatch(/create\s+(or\s+replace\s+)?function/i);
    expect(core0234).not.toMatch(/create\s+policy/i);
    expect(glue0235).not.toMatch(/create\s+policy/i);
    for (const tbl of ['prompt_item_versions', 'template_qc_reviews', 'prompt_items', 'render_jobs']) {
      expect(glue0235).toContain(`'${tbl}'`);
    }

    // Re-running 0234 is safe and idempotent.
    await db.exec(core0234);
    expect(await templateQcVersionsSchemaReady(runner(db))).toBe(true);

    // Invalid verdict & invalid version rejected by constraints.
    const pid = randomUUID();
    await insertPrompt(runner(db), {
      id: pid,
      slug: 'ver-check',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Ver Check',
      titleKo: '버전 확인',
      promptText: `A clean studio shot.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: null,
      useCase: ['brand-ad'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 5,
    });
    await expect(
      db.query(`update prompt_items set version_number = 0 where id = $1`, [pid]),
    ).rejects.toThrow();
    await db.close();
  });

  it('permits 480p Draft (draft: true) strictly for staff/allowDraft while refusing normal 480p calls', async () => {
    expect(() =>
      seedanceReferenceRequest({
        prompt: '@Image1 walks',
        resolution: '480p',
        ratio: '9:16',
        seconds: 5,
        referenceImages: [IMG_URL],
      }),
    ).toThrow(SeedanceRequestError);

    const allowed = seedanceReferenceRequest({
      prompt: '@Image1 walks',
      resolution: '480p',
      allowDraft: true,
      ratio: '9:16',
      seconds: 5,
      referenceImages: [IMG_URL],
    });
    expect(allowed.body).toMatchObject({ resolution: '480p', draft: true, duration: 5 });

    const { client, submits } = fakeSunra();
    const sunraEnv = { TWINGS_PERSONAL_SUNRA_FACES: 'on' };
    const sunraDeps = { sunra: client, onProviderCharge: async () => {} };
    await expect(
      startSunraRender(
        {
          engine: 'seedance-2.5',
          prompt: 'Image 1 walks',
          aspect: '9:16',
          seconds: 5,
          photo: null,
          resolution: '480p',
          lane: 'sunra',
          references: [{ type: 'image', url: IMG_URL }],
        },
        sunraDeps,
        sunraEnv,
      ),
    ).rejects.toThrow(/480p|resolution/);

    const started = await startSunraRender(
      {
        engine: 'seedance-2.5',
        prompt: 'Image 1 walks',
        aspect: '9:16',
        seconds: 5,
        photo: null,
        resolution: '480p',
        lane: 'sunra',
        staffTest: true,
        references: [{ type: 'image', url: IMG_URL }],
      },
      sunraDeps,
      sunraEnv,
    );
    expect(started.provider).toBe('sunra');
    expect(submits).toHaveLength(1);
    expect(submits[0]!.body).toMatchObject({ resolution: '480p', draft: true });

    // Poll fallback estimate for 480p uses 480p rate rather than 720p.
    let recorded480Usd: number | null = null;
    await pollSunraRender(
      started.taskId,
      { model: 'seedance-2.5', seconds: 5, resolution: '480p' },
      {
        sunra: {
          ...client,
          async queueStatus() {
            return { status: 'CANCELED', success: false, error: null, billingUsd: null };
          },
        },
        onProviderCharge: async () => {
          recorded480Usd = 0;
        },
      },
    );
    expect(recorded480Usd).toBeNull(); // CANCELED without billed -> no charge

    let stale480Usd = 0;
    await pollSunraRender(
      'sunra-dispatch:2020-01-01T00:00:00.000Z',
      { model: 'seedance-2.5', seconds: 5, resolution: '480p' },
      {
        sunra: client,
        onProviderCharge: async (_taskId, usd) => {
          stale480Usd = usd;
        },
      },
    );
    let stale720Usd = 0;
    await pollSunraRender(
      'sunra-dispatch:2020-01-01T00:00:00.000Z',
      { model: 'seedance-2.5', seconds: 5, resolution: '720p' },
      {
        sunra: client,
        onProviderCharge: async (_taskId, usd) => {
          stale720Usd = usd;
        },
      },
    );
    expect(stale480Usd).toBeGreaterThan(0);
    expect(stale480Usd).toBeLessThan(stale720Usd);
  });

  it('auto-bumps v1 -> v2 on test-backed edits, keeps v1 on typo/price/untested edits, records template_version, and drives QC board + MCP', async () => {
    // 1. Author a pending Seedance 2.5 draft -> v1, no version history yet.
    const createRes = await harness.run('prompt.create', {
      saveMode: 'draft',
      slug: 'qc-floral-dress',
      title: 'Floral dress',
      titleKo: '플로럴 드레스',
      promptText: `@Image1 walks along a sunlit garden path.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
    });
    expect(createRes).toMatchObject({ ok: true, code: 'saved' });
    const createdSlug = (createRes as { ok: true; detail?: string }).detail!;
    const created = (await loadPromptBySlug(sql(), createdSlug))!;
    expect(created).not.toBeNull();
    expect(created.versionNumber).toBe(1);
    expect(await loadTemplateVersions(sql(), created.id)).toEqual([]);

    // 2. Edit promptText BEFORE any test render -> stays v1 (no version bloat).
    const editBeforeTest = await harness.run('prompt.update', {
      saveMode: 'draft',
      id: created.id,
      slug: created.slug,
      title: created.title,
      titleKo: created.titleKo ?? '',
      promptText: `@Image1 walks briskly along a sunlit rose garden.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
    });
    expect(editBeforeTest).toMatchObject({ ok: true, code: 'saved' });
    expect((await loadPromptById(sql(), created.id))!.versionNumber).toBe(1);
    expect(await loadTemplateVersions(sql(), created.id)).toEqual([]);

    // 3. @yagiworkshop.xyz staff runs a 480p Draft test -> stamps template_version = 1 & routes Sunra draft: true.
    const localStore = createLocalRenderStore(harness.root);
    const store = { ...localStore, url: async (k: string) => `https://r2.twings.test/${k}?sig=1` };
    const { client: sunraClient, submits } = fakeSunra();

    const jobRes = await createRenderJob(
      { sql: sql(), store, mode: 'liveness' },
      STAFF_NON_ADMIN,
      {
        templateSlug: created.slug,
        aspect: '9:16',
        photo: PHOTO,
        locale: 'ko',
        resolution: '480p',
      },
    );
    expect(jobRes).toMatchObject({ ok: true, held: false });
    if (!jobRes.ok) return;

    const jobRow = (await loadRenderJob(sql(), jobRes.id))!;
    expect(jobRow.isInternalTest).toBe(true);
    expect(jobRow.resolution).toBe('480p');
    expect(jobRow.templateVersion).toBe(1);

    // Run dispatch + poll pass to verify Sunra receives 480p + draft: true and completes cleanly.
    const passDeps = {
      sql: sql(),
      store,
      now: new Date('2026-12-09T02:00:00.000Z'),
      mode: 'liveness' as const,
      siteUrl: 'https://twings.test',
      siteName: 'TWINGS',
      notifier: createEmailRenderNotifier(createFakeMailer()),
      engines: {
        sunra: sunraClient,
        fetch: (async () =>
          new Response(MP4_RAW, { status: 200, headers: { 'content-type': 'video/mp4' } })) as typeof fetch,
      },
    };
    await runRenderPass(passDeps, { jobId: jobRes.id, limit: 1 });
    await runRenderPass(passDeps, { jobId: jobRes.id, limit: 1 });
    expect(submits).toHaveLength(1);
    expect(submits[0]!.body).toMatchObject({ resolution: '480p', draft: true });
    expect((await loadRenderJob(sql(), jobRes.id))!.status).toBe('succeeded');

    // 4. Non-admin cannot submit QC verdict; admin cannot submit QC verdict on a customer render.
    const customerId = randomUUID();
    await sql().query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, locale,
         status, result_key, result_mime, result_bytes, share_token, share_expires_at,
         started_at, finished_at, is_internal_test, template_version
       )
       values ($1, $2, $3, $4, 'video', 'seedance-2.5', '9:16', 'ko',
               'succeeded', 'cust/result.mp4', 'video/mp4', 1024, 'cust-tok-1',
               now() + interval '7 days', now() - interval '1 minute', now(), false, 1)`,
      [customerId, viewerOf('pro').userId, created.id, created.slug],
    );
    expect(
      await harness.run('prompt.qcReview', { renderId: jobRes.id, verdict: 'fail', note: 'nope' }, viewerOf('pro')),
    ).toEqual({ ok: false, code: 'forbidden' });
    expect(
      await harness.run('prompt.qcReview', { renderId: customerId, verdict: 'pass', note: 'customer' }),
    ).toMatchObject({ ok: false, code: 'notFound' });

    // 5. Admin marks the 480p staff test run as FAIL on v1.
    const qcFail = await harness.run('prompt.qcReview', {
      renderId: jobRes.id,
      verdict: 'fail',
      note: 'Lighting feels flat at 2.5s cut',
    });
    expect(qcFail).toMatchObject({ ok: true, code: 'saved' });

    const boardBeforeEdit = await loadTemplateQcBoard(sql(), { verdict: 'fail', resolution: '480p', query: 'floral' });
    expect(boardBeforeEdit.counts).toMatchObject({ all: 1, fail: 1, unreviewed: 0, pass: 0, hold: 0 });
    expect(boardBeforeEdit.groups).toHaveLength(1);
    expect(boardBeforeEdit.groups[0]!.hasFailInCurrentVersion).toBe(true);
    expect(boardBeforeEdit.groups[0]!.runs[0]!.testerEmail).toBe('qc-tester@yagiworkshop.xyz');

    const summaryBefore = await loadTemplateQcSummaryMap(sql());
    expect(summaryBefore.get(created.id)).toMatchObject({
      testCount: 1,
      currentVersionTests: 1,
      latestVerdict: 'fail',
      latestResolution: '480p',
    });

    // 6. Edit ONLY title / price (generation spec unchanged) -> stays v1!
    const currentAfterFail = (await loadPromptById(sql(), created.id))!;
    const titleOnlyEdit = await harness.run('prompt.update', {
      saveMode: 'draft',
      id: created.id,
      slug: created.slug,
      title: 'Floral dress renamed',
      titleKo: '플로럴 드레스 리뉴얼',
      promptText: currentAfterFail.promptText,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      priceKrw: '12900',
      models: ['seedance-2.5'],
    });
    expect(titleOnlyEdit).toMatchObject({ ok: true, code: 'saved' });
    expect((await loadPromptById(sql(), created.id))!.versionNumber).toBe(1);

    // 7. Edit promptText -> auto-bumps v1 -> v2 and snapshots BOTH v1 and v2!
    const v2PromptText = `@Image1 walks along a sunlit rose garden under golden backlight.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`;
    const v2Edit = await harness.run('prompt.update', {
      saveMode: 'draft',
      id: created.id,
      slug: created.slug,
      title: 'Floral dress renamed',
      titleKo: '플로럴 드레스 리뉴얼',
      promptText: v2PromptText,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      versionNote: 'Brightened backlight after v1 QC fail',
    });
    expect(v2Edit).toMatchObject({ ok: true, code: 'saved' });

    const afterV2 = (await loadPromptById(sql(), created.id))!;
    expect(afterV2.versionNumber).toBe(2);

    const versions = await loadTemplateVersions(sql(), created.id);
    expect(versions.map((v) => v.versionNumber)).toEqual([2, 1]);
    expect(versions.find((v) => v.versionNumber === 1)!.promptText).toContain('sunlit rose garden.\n');
    expect(versions.find((v) => v.versionNumber === 2)!.promptText).toBe(v2PromptText);
    expect(versions.find((v) => v.versionNumber === 2)!.changeNote).toBe('Brightened backlight after v1 QC fail');

    // Canonical hash check utility
    expect(
      hasGenerationSpecChanged(
        promptVersionSnapshotInput({ row: currentAfterFail, recipe: null, fixedReferences: [] }),
        promptVersionSnapshotInput({ row: afterV2, recipe: null, fixedReferences: [] }),
      ),
    ).toBe(true);

    // 8. Run staff test on v2 at 720p, mark pass, then update via MCP admin_update_template_draft -> bumps v2 -> v3!
    const v2Job = await createRenderJob(
      { sql: sql(), store, mode: 'liveness' },
      STAFF_NON_ADMIN,
      {
        templateSlug: created.slug,
        aspect: '9:16',
        photo: PHOTO,
        locale: 'ko',
        resolution: '720p',
      },
    );
    expect(v2Job.ok).toBe(true);
    if (!v2Job.ok) return;
    expect((await loadRenderJob(sql(), v2Job.id))!.templateVersion).toBe(2);

    await sql().query(
      `update render_jobs
          set status = 'succeeded',
              result_key = 'v2/result.mp4',
              result_mime = 'video/mp4',
              result_bytes = 2048,
              share_token = 'v2-share-tok',
              share_expires_at = now() + interval '7 days',
              started_at = now() - interval '1 minute',
              finished_at = now()
        where id = $1`,
      [v2Job.id],
    );

    await harness.run('prompt.qcReview', {
      renderId: v2Job.id,
      verdict: 'pass',
      note: '720p looks natural',
    });
    const boardAll = await loadTemplateQcBoard(sql(), { verdict: 'all', resolution: 'all', query: '' });
    expect(boardAll.counts).toMatchObject({ all: 2, fail: 1, pass: 1 });
    expect(boardAll.groups[0]!.hasFailInCurrentVersion).toBe(false);
    expect((await loadTemplateQcRunsForPrompt(sql(), created.id)).map((r) => r.templateVersion)).toEqual([2, 1]);

    const mcpRes = await dispatchAdminMcpJsonRpc(
      { sql: sql(), store, adminUserId: ADMIN_VIEWER.userId!, origin: 'https://admin.twings.app' },
      {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: {
          name: 'admin_update_template_draft',
          arguments: {
            id: created.id,
            promptText: `@Image1 walks along a sunlit rose garden with subtle rim light.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
          },
        },
      },
    );
    expect(mcpRes.kind).toBe('json');
    expect((await loadPromptById(sql(), created.id))!.versionNumber).toBe(3);
    expect((await loadTemplateVersions(sql(), created.id)).map((v) => v.versionNumber)).toEqual([3, 2, 1]);

    // 9. Retain custom reference slots (look_ref, prop_ref, scene_ref) on internal staff QC runs until expiry,
    // while immediately deleting partner slots on staff runs and deleting custom slots on consumer runs.
    const futureNow = new Date('2026-12-09T03:00:00.000Z');
    await storeSlotPhotos(sql(), store, {
      renderId: v2Job.id,
      userId: STAFF_NON_ADMIN.userId!,
      templateId: created.id,
      photos: {
        look_ref: PHOTO,
        prop_ref: PHOTO,
        scene_ref: PHOTO,
        partner: PHOTO,
      },
      partnerConsentAt: futureNow,
      now: futureNow,
    });
    await storeSlotPhotos(sql(), store, {
      renderId: customerId,
      userId: viewerOf('pro').userId!,
      templateId: created.id,
      photos: { look_ref: PHOTO },
      partnerConsentAt: null,
      now: futureNow,
    });
    await sql().query(
      `update render_jobs
          set status = 'succeeded',
              result_key = 'v2/result.mp4',
              result_mime = 'video/mp4',
              result_bytes = 2048,
              share_token = 'v2-share-tok',
              share_expires_at = $3,
              started_at = $2,
              finished_at = $2
        where id = $1`,
      [v2Job.id, futureNow, new Date(futureNow.getTime() + 7 * 86_400_000)],
    );
    await sql().query(
      `update render_jobs set director_spec = $2::jsonb where id = $1`,
      [
        v2Job.id,
        JSON.stringify({ userMessage: 'Swap dress to red satin gown', audioMode: 'bgm', bgmMood: 'cinematic' }),
      ],
    );

    const deletedCount = await deleteSpentSlotPhotos(sql(), store, new Date(futureNow.getTime() + 60_000));
    expect(deletedCount).toBe(2); // staff partner + consumer look_ref deleted; staff look/prop/scene retained!

    const { rows: retainedRows } = await sql().query<{ slot: string; deleted_at: Date | null }>(
      `select slot, deleted_at from render_slot_inputs where render_id = $1 order by slot asc`,
      [v2Job.id],
    );
    expect(retainedRows.find((r) => r.slot === 'partner')?.deleted_at).not.toBeNull();
    expect(retainedRows.find((r) => r.slot === 'look_ref')?.deleted_at).toBeNull();
    expect(retainedRows.find((r) => r.slot === 'prop_ref')?.deleted_at).toBeNull();
    expect(retainedRows.find((r) => r.slot === 'scene_ref')?.deleted_at).toBeNull();

    const boardWithSlots = await loadTemplateQcBoard(sql(), { verdict: 'all', resolution: 'all', query: '' });
    const v2RunOnBoard = boardWithSlots.groups[0]!.runs.find((r) => r.renderId === v2Job.id)!;
    expect(v2RunOnBoard.directorSpec?.userMessage).toBe('Swap dress to red satin gown');
    expect(v2RunOnBoard.slots.filter((s) => s.available).map((s) => s.slot).sort()).toEqual([
      'look_ref',
      'prop_ref',
      'scene_ref',
    ]);

    // 10. loadQcTestableTemplates projects pending + archived + published personal templates with 480p Draft first.
    const testable = await loadQcTestableTemplates(sql(), 'ko', getDictionary('ko'));
    const entry = testable.find((t) => t.id === created.id)!;
    expect(entry).toBeDefined();
    expect(entry.resolutions.map((r) => r.id)).toEqual(['480p', '720p', '1080p']);

    // 11. Live vs unlisted filter & version states (archived templates are also staff-testable).
    const archivedId = randomUUID();
    await insertPrompt(sql(), {
      id: archivedId,
      slug: 'qc-archived-demo',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'archived',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Archived QC Demo',
      titleKo: '보관 템플릿 QC 데모',
      promptText: `@Image1 walks indoors.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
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
    const nonAdminArchived = await createRenderJob(
      { sql: sql(), store, mode: 'liveness' },
      STAFF_NON_ADMIN,
      { templateSlug: 'qc-archived-demo', aspect: '9:16', photo: PHOTO, locale: 'ko', resolution: '480p' },
    );
    expect(nonAdminArchived).toEqual({ ok: false, code: 'not_found' });

    const archivedJob = await createRenderJob(
      { sql: sql(), store, mode: 'liveness' },
      ADMIN_VIEWER,
      { templateSlug: 'qc-archived-demo', aspect: '9:16', photo: PHOTO, locale: 'ko', resolution: '480p' },
    );
    expect(archivedJob).toMatchObject({ ok: true, held: false });

    await harness.run('prompt.approve', {
      id: created.id,
      slug: created.slug,
      handle: '',
      useCase: ['brand-ad'],
      featured: 'false',
    });

    const allBoard = await loadTemplateQcBoard(sql(), { live: 'all', verdict: 'all', resolution: 'all', query: '' });
    expect(allBoard.liveTemplateCount).toBe(1);
    expect(allBoard.unlistedTemplateCount).toBe(1);
    expect(allBoard.liveCounts.live).toBeGreaterThanOrEqual(2);
    expect(allBoard.liveCounts.unlisted).toBeGreaterThanOrEqual(1);

    const liveOnly = await loadTemplateQcBoard(sql(), { live: 'live', verdict: 'all', resolution: 'all', query: '' });
    expect(liveOnly.groups.every((g) => g.status === 'published')).toBe(true);
    const unlistedOnly = await loadTemplateQcBoard(sql(), { live: 'unlisted', verdict: 'all', resolution: 'all', query: '' });
    expect(unlistedOnly.groups.every((g) => g.status !== 'published')).toBe(true);

    expect(qcVersionState('published', 3, 3)).toBe('live');
    expect(qcVersionState('published', 2, 3)).toBe('stale');
    expect(qcVersionState('pending', 1, 1)).toBe('unlisted');
    expect(qcVersionState('archived', 1, 1)).toBe('unlisted');

    const testableWithArchived = await loadQcTestableTemplates(sql(), 'ko', getDictionary('ko'));
    expect(testableWithArchived.some((t) => t.slug === 'qc-archived-demo' && t.status === 'archived')).toBe(true);

    // 12. Medium filter (video vs image), legacy ?resolution=image fallback, sort modes, and multi-shot outputs.
    expect(qcBoardFilter({ resolution: 'image' })).toMatchObject({
      medium: 'image',
      resolution: 'all',
      sort: 'latest',
    });
    expect(qcBoardHref(qcBoardFilter({ medium: 'video', resolution: '480p' }), { medium: 'image' })).toBe(
      '/admin/prompts/qc?medium=image',
    );

    const imgSetId = randomUUID();
    await insertPrompt(sql(), {
      id: imgSetId,
      slug: 'qc-image-set-demo',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['nano-banana-pro'],
      title: 'Image Set Demo',
      titleKo: '이미지 세트 데모',
      promptText: `Image set base.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: {
        poster: {
          bucket: 'public-content',
          staging_key: 'set/poster.jpg',
          published_key: 'set-poster.jpg',
          sha256: 'e'.repeat(64),
          mime: 'image/jpeg',
          w: 900,
          h: 1200,
        },
        gallery: [
          {
            bucket: 'public-content',
            staging_key: 'set/g1.jpg',
            published_key: 'set-g1.jpg',
            sha256: 'f'.repeat(64),
            mime: 'image/jpeg',
            w: 900,
            h: 1200,
          },
          {
            bucket: 'public-content',
            staging_key: 'set/g2.jpg',
            published_key: 'set-g2.jpg',
            sha256: '1'.repeat(64),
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

    const imgRenderId = randomUUID();
    await sql().query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes, share_token,
         share_expires_at, started_at, finished_at, is_internal_test, template_version
       )
       values ($1, $2, $3, 'qc-image-set-demo', 'image', 'nano-banana-pro', '3:4', null, 'ko',
               'succeeded', 'img/in.jpg', 'image/jpeg', 'img/out1.jpg', 'image/jpeg', 1024, 'img-tok-1',
               now() + interval '7 days', now() - interval '1 minute', now(), true, 1)`,
      [imgRenderId, ADMIN_VIEWER.userId, imgSetId],
    );
    await insertJobOutputs(sql(), imgRenderId, [
      { stepId: 'shot1', key: 'img/out1.jpg', mime: 'image/jpeg', bytes: 1024 },
      { stepId: 'shot2', key: 'img/out2.jpg', mime: 'image/jpeg', bytes: 1024 },
    ]);

    const imageBoard = await loadTemplateQcBoard(sql(), {
      medium: 'image',
      live: 'all',
      verdict: 'all',
      resolution: 'all',
      sort: 'latest',
      query: '',
    });
    expect(imageBoard.mediumTemplateCounts).toMatchObject({ video: 2, image: 1, all: 3 });
    expect(imageBoard.groups).toHaveLength(1);
    expect(imageBoard.groups[0]!.slug).toBe('qc-image-set-demo');
    expect(imageBoard.groups[0]!.templateGalleryUrls).toHaveLength(2);
    expect(imageBoard.groups[0]!.runs[0]!.outputs.map((o) => o.stepId)).toEqual(['shot1', 'shot2']);

    const failFirstBoard = await loadTemplateQcBoard(sql(), {
      medium: 'video',
      live: 'all',
      verdict: 'all',
      resolution: 'all',
      sort: 'fail',
      query: '',
    });
    expect(failFirstBoard.groups.every((g) => g.medium === 'video')).toBe(true);
    expect(failFirstBoard.groups[0]!.runs.some((r) => r.verdict === 'fail')).toBe(true);
  });

  it('hides status=failed runs by default with accurate failedCount, expands via includeFailed, and deletes only unreferenced failed internal runs cleanly', async () => {
    const store = createLocalRenderStore(harness.root);
    expect(qcBoardFilter({})).toMatchObject({ includeFailed: false });
    expect(qcBoardFilter({ failed: '1' })).toMatchObject({ includeFailed: true });
    expect(qcBoardHref(qcBoardFilter({ medium: 'video' }), { includeFailed: true })).toBe(
      '/admin/prompts/qc?medium=video&failed=1',
    );
    expect(qcBoardHref(qcBoardFilter({ medium: 'video', failed: '1' }), { includeFailed: false })).toBe(
      '/admin/prompts/qc?medium=video',
    );

    const videoId = randomUUID();
    await insertPrompt(sql(), {
      id: videoId,
      slug: 'qc-failed-toggle-video',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['seedance-2.5'],
      title: 'Failed Toggle Video',
      titleKo: '실패 토글 비디오',
      promptText: `@Image1 stands in studio light.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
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

    const imageId = randomUUID();
    await insertPrompt(sql(), {
      id: imageId,
      slug: 'qc-failed-only-image',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['nano-banana-pro'],
      title: 'Failed Only Image',
      titleKo: '실패 전용 이미지',
      promptText: `Editorial portrait.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: null,
      useCase: ['brand-ad'],
      featured: false,
      medium: 'image',
      engine: 'nano-banana-pro',
      aspectDefault: '3:4',
      runtimeSeconds: null,
      priceCents: 0,
      priceKrw: 0,
    });

    const okId = randomUUID();
    const failInternalId = randomUUID();
    const failImageOnlyId = randomUUID();
    const failReferencedId = randomUUID();
    const failConsumerId = randomUUID();

    const sharedKeepKey = `${okId}/result.mp4`;
    await store.put(`${failInternalId}/input.jpg`, PHOTO.bytes, 'image/jpeg');
    await store.put(`${failInternalId}/slot-look_ref.jpg`, PHOTO.bytes, 'image/jpeg');
    await store.put(sharedKeepKey, PHOTO.bytes, 'image/jpeg');

    await sql().query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes, share_token,
         share_expires_at, started_at, finished_at, is_internal_test, template_version
       )
       values ($1, $2, $3, 'qc-failed-toggle-video', 'video', 'seedance-2.5', '9:16', '480p', 'ko',
               'succeeded', $4, 'image/jpeg', $5, 'video/mp4', 1024, 'tok-ok-1',
               now() + interval '7 days', now() - interval '1 minute', now(), true, 1)`,
      [okId, ADMIN_VIEWER.userId, videoId, `${okId}/input.jpg`, `${okId}/result.mp4`],
    );
    await sql().query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, error_code, error_message, finished_at, is_internal_test, template_version
       )
       values
         ($1, $2, $3, 'qc-failed-toggle-video', 'video', 'seedance-2.5', '9:16', '480p', 'ko',
          'failed', $4, 'image/jpeg', 'provider_timeout', 'Result file not ready yet.', now(), true, 1),
         ($5, $2, $6, 'qc-failed-only-image', 'image', 'nano-banana-pro', '3:4', null, 'ko',
          'failed', $7, 'image/jpeg', 'provider_error', 'Upstream error', now(), true, 1),
         ($8, $2, $3, 'qc-failed-toggle-video', 'video', 'seedance-2.5', '9:16', '480p', 'ko',
          'failed', $9, 'image/jpeg', 'provider_timeout', 'Referenced failure', now(), true, 1),
         ($10, $11, $3, 'qc-failed-toggle-video', 'video', 'seedance-2.5', '9:16', '480p', 'ko',
          'failed', $12, 'image/jpeg', 'provider_timeout', 'Consumer failure', now(), false, 1)`,
      [
        failInternalId,
        ADMIN_VIEWER.userId,
        videoId,
        `${failInternalId}/input.jpg`,
        failImageOnlyId,
        imageId,
        `${failImageOnlyId}/input.jpg`,
        failReferencedId,
        `${failReferencedId}/input.jpg`,
        failConsumerId,
        viewerOf('pro').userId,
        `${failConsumerId}/input.jpg`,
      ],
    );

    await storeSlotPhotos(sql(), store, {
      renderId: failInternalId,
      userId: ADMIN_VIEWER.userId!,
      templateId: videoId,
      photos: { look_ref: PHOTO },
      partnerConsentAt: null,
      now: new Date(),
    });
    await sql().query(
      `insert into render_feedback (id, render_id, user_id, reason, message)
       values ($1, $2, $3, 'other', 'Customer reported issue')`,
      [randomUUID(), failReferencedId, ADMIN_VIEWER.userId],
    );

    // Default board hides failed runs across groups/KPIs and reports accurate failedCount per active filter.
    const defaultBoard = await loadTemplateQcBoard(sql(), {
      medium: 'all',
      live: 'all',
      verdict: 'all',
      resolution: 'all',
      sort: 'latest',
      query: '',
    });
    expect(defaultBoard.failedCount).toBe(3);
    expect(defaultBoard.totalRuns).toBe(1);
    expect(defaultBoard.groups.map((g) => g.slug)).toEqual(['qc-failed-toggle-video']);
    expect(defaultBoard.groups[0]!.runs.map((r) => r.renderId)).toEqual([okId]);

    const imageHiddenBoard = await loadTemplateQcBoard(sql(), {
      medium: 'image',
      live: 'all',
      verdict: 'all',
      resolution: 'all',
      sort: 'latest',
      query: '',
    });
    expect(imageHiddenBoard.failedCount).toBe(1);
    expect(imageHiddenBoard.groups).toHaveLength(0);

    // includeFailed=true shows failed runs under both templates.
    const expandedBoard = await loadTemplateQcBoard(sql(), {
      medium: 'all',
      live: 'all',
      verdict: 'all',
      resolution: 'all',
      sort: 'latest',
      includeFailed: true,
      query: '',
    });
    expect(expandedBoard.failedCount).toBe(3);
    expect(expandedBoard.totalRuns).toBe(4);
    expect(expandedBoard.groups).toHaveLength(2);

    // Safe deletion guards.
    expect(await deleteFailedInternalQcRun(sql(), store, okId)).toEqual({
      ok: false,
      code: 'not_failed',
    });
    expect(await deleteFailedInternalQcRun(sql(), store, failConsumerId)).toEqual({
      ok: false,
      code: 'not_internal_test',
    });
    expect(await deleteFailedInternalQcRun(sql(), store, failReferencedId)).toEqual({
      ok: false,
      code: 'referenced',
    });

    // Deleting an unreferenced failed internal QC run cleans DB rows + {renderId}/ files, preserving outside keys.
    const delOk = await deleteFailedInternalQcRun(sql(), store, failInternalId);
    expect(delOk).toMatchObject({ ok: true, renderId: failInternalId });
    expect((delOk as { ok: true; cleanedKeys: number }).cleanedKeys).toBeGreaterThanOrEqual(2);
    expect(await loadRenderJob(sql(), failInternalId)).toBeNull();
    await expect(store.read(`${failInternalId}/input.jpg`)).rejects.toThrow();
    await expect(store.read(sharedKeepKey)).resolves.toBeInstanceOf(Uint8Array);

    const { rows: slotLeft } = await sql().query<{ n: number }>(
      `select count(*)::int as n from render_slot_inputs where render_id = $1`,
      [failInternalId],
    );
    expect(slotLeft[0]!.n).toBe(0);

    // Bulk purge tolerates store.delete errors (best-effort cleanup) and skips referenced/non-failed rows.
    const throwingStore = {
      ...store,
      async delete() {
        throw new Error('simulated storage error');
      },
    };
    const purged = await purgeFailedInternalQcRuns(sql(), throwingStore, {
      renderIds: [failImageOnlyId, failReferencedId, okId],
    });
    expect(purged).toEqual({
      ok: true,
      deletedCount: 1,
      skippedCount: 2,
      deletedIds: [failImageOnlyId],
      cleanedKeys: 0,
    });
    expect(await loadRenderJob(sql(), failImageOnlyId)).toBeNull();
    expect(await loadRenderJob(sql(), failReferencedId)).not.toBeNull();
    expect(await loadRenderJob(sql(), okId)).not.toBeNull();
  });

  it('0238/0239 — accumulates review notes with human/ai author attribution and splits internal vs maker origins', async () => {
    await sql().query(
      `update profiles set display_name = 'Byeongsam Yun' where id = $1`,
      [ADMIN_VIEWER.userId],
    );

    const internalPromptId = randomUUID();
    await insertPrompt(sql(), {
      id: internalPromptId,
      slug: 'qc-origin-internal',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['seedance-2.5'],
      title: 'Internal Studio Look',
      titleKo: '사내 스튜디오 룩',
      promptText: `@Image1 stands in studio light.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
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

    const makerPromptId = randomUUID();
    await insertPrompt(sql(), {
      id: makerPromptId,
      slug: 'qc-origin-maker',
      source: 'community',
      authorId: STAFF_NON_ADMIN.userId,
      authorHandle: 'dana-maker',
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Maker Neon Editorial',
      titleKo: '외부 네온 에디토리얼',
      promptText: `@Image1 walks down a neon street.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'public',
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

    const internalRunId = randomUUID();
    const makerRunId = randomUUID();
    await sql().query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes, share_token,
         share_expires_at, started_at, finished_at, is_internal_test, template_version
       )
       values
         ($1, $2, $3, 'qc-origin-internal', 'video', 'seedance-2.5', '9:16', '720p', 'ko',
          'succeeded', 'r-int/input.jpg', 'image/jpeg', 'r-int/result.mp4', 'video/mp4', 1024, 'tok-int-1',
          now() + interval '7 days', now() - interval '2 minutes', now() - interval '1 minute', true, 1),
         ($4, $5, $6, 'qc-origin-maker', 'video', 'seedance-2.5', '9:16', '720p', 'ko',
          'succeeded', 'r-mak/input.jpg', 'image/jpeg', 'r-mak/result.mp4', 'video/mp4', 1024, 'tok-mak-1',
          now() + interval '7 days', now() - interval '1 minute', now(), true, 1)`,
      [internalRunId, ADMIN_VIEWER.userId, internalPromptId, makerRunId, STAFF_NON_ADMIN.userId, makerPromptId],
    );

    const aiRes = await upsertTemplateQcReview(sql(), {
      renderId: internalRunId,
      verdict: 'hold',
      note: '720p face angle drifts slightly in shot 2',
      reviewerId: null,
      authorType: 'ai',
      authorLabel: 'Hydrogen Reviewer (high)',
    });
    expect(aiRes).toMatchObject({ ok: true });

    const humanRes = await upsertTemplateQcReview(sql(), {
      renderId: internalRunId,
      verdict: 'pass',
      note: 'Identity holds across full 5s cut',
      reviewerId: ADMIN_VIEWER.userId!,
    });
    expect(humanRes).toMatchObject({
      ok: true,
      reviewerName: 'Byeongsam Yun',
      reviewerEmail: ADMIN_VIEWER.email,
    });

    const allBoard = await loadTemplateQcBoard(sql(), qcBoardFilter({}));
    expect(allBoard.originCounts).toEqual({ all: 2, internal: 1, maker: 1 });

    const internalRun = allBoard.groups
      .find((g) => g.promptId === internalPromptId)
      ?.runs.find((r) => r.renderId === internalRunId);
    expect(internalRun?.testerName).toBe('Byeongsam Yun');
    expect(internalRun?.reviewerName).toBe('Byeongsam Yun');
    expect(internalRun?.verdict).toBe('pass');
    expect(internalRun?.reviewNotes).toHaveLength(2);
    expect(internalRun?.reviewNotes.map((n) => [n.authorType, n.authorLabel, n.verdict, n.note])).toEqual([
      ['human', 'Byeongsam Yun', 'pass', 'Identity holds across full 5s cut'],
      ['ai', 'Hydrogen Reviewer (high)', 'hold', '720p face angle drifts slightly in shot 2'],
    ]);

    const makerRun = allBoard.groups
      .find((g) => g.promptId === makerPromptId)
      ?.runs.find((r) => r.renderId === makerRunId);
    expect(makerRun?.testerName).toBeNull();
    expect(makerRun?.testerEmail).toBe(STAFF_NON_ADMIN.email);

    const internalOnly = await loadTemplateQcBoard(sql(), qcBoardFilter({ origin: 'internal' }));
    expect(internalOnly.groups.map((g) => g.promptId)).toEqual([internalPromptId]);
    expect(internalOnly.groups[0]).toMatchObject({ source: 'yagi', authorHandle: null });

    const makerOnly = await loadTemplateQcBoard(sql(), qcBoardFilter({ origin: 'maker' }));
    expect(makerOnly.groups.map((g) => g.promptId)).toEqual([makerPromptId]);
    expect(makerOnly.groups[0]).toMatchObject({ source: 'community', authorHandle: 'dana-maker' });
  });
});
