import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const gate = vi.hoisted(() => ({ mode: 'on' as 'on' | 'review' | 'off' }));
vi.mock('next/cache', () => ({
  revalidateTag: vi.fn(),
  unstable_cache: <T,>(fn: T) => fn,
}));
vi.mock('@/lib/flags', async (original) => ({
  ...(await original<typeof import('@/lib/flags')>()),
  get RENDER_PIPELINE_PUBLIC() {
    return gate.mode === 'on';
  },
  get RENDER_PIPELINE_MODE() {
    return gate.mode;
  },
}));

import { createFakeTossGateway } from '@/lib/billing/toss-fake';
import { confirmTossOrder, createTossOrder } from '@/lib/billing/toss-service';
import type { OpenAiImageClient } from '@/lib/images/openai';
import {
  advanceTemplateAutoQcPass,
  claimNextAutoQcJob,
  completeAutoQcJob,
  enqueueAutoQcForPrompt,
  promoteQcRunToPublicExample,
  upsertQcSubject,
} from '@/lib/prompts/auto-qc';
import {
  AUTO_CLOSE_CONFIDENCE_THRESHOLD,
  DEFAULT_AUTO_CLOSE_MAX_PER_HOUR,
  autoCloseMaxPerHour,
  countRecentAutoCloses,
  markPromptQcPassed,
  markPromptQcPending,
  qcStatusSchemaReady,
  reopenQcClosedPrompt,
  shouldAutoClosePublishedTemplate,
  tryAutoClosePublishedPrompt,
} from '@/lib/prompts/qc-gate';
import { insertPrompt, loadPromptById, loadPromptBySlug } from '@/lib/prompts/repo';
import { recordPromptVersionOnEdit } from '@/lib/prompts/qc-versions';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import {
  createRenderJob,
  createSubscriptionRenderJob,
  runRenderPass,
} from '@/lib/renders/service';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { ADMIN_VIEWER, adminHarness, viewerOf, type AdminHarness } from '@/tests/helpers/admin';
import { MIGRATIONS_DIR, freshDb, runner } from '@/tests/helpers/pglite';

let pngBytes: Uint8Array;
let jpegPhoto: { bytes: Uint8Array; mime: string };
const VIDEO_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);

function fakeOpenAi(): OpenAiImageClient {
  const answer = async () => ({
    b64: Buffer.from(jpegPhoto.bytes).toString('base64'),
    outputFormat: 'jpeg' as const,
    size: '1024x1280',
    quality: 'high',
    usage: null,
    usd: 0.19,
  });
  return { generate: answer, edit: answer } as unknown as OpenAiImageClient;
}

describe('0243/0244 async 720p QC gate state machine & auto-close circuit breaker', () => {
  let harness: AdminHarness;
  let store: RenderStore;
  const buyer = viewerOf('free');

  const sql = () => runner(harness.db);

  beforeEach(async () => {
    gate.mode = 'on';
    vi.stubEnv('TWINGS_SINGLE_PURCHASE', 'on');
    vi.stubEnv('TWINGS_TEMPLATE_LOOK', 'on');
    const [rawPng, rawJpg] = await Promise.all([
      sharp({ create: { width: 256, height: 256, channels: 3, background: { r: 215, g: 185, b: 170 } } })
        .png()
        .toBuffer(),
      sharp({ create: { width: 320, height: 400, channels: 3, background: { r: 220, g: 188, b: 172 } } })
        .jpeg()
        .withMetadata({ exif: { IFD0: { Make: 'PhoneCo' } } })
        .toBuffer(),
    ]);
    pngBytes = new Uint8Array(rawPng);
    jpegPhoto = { bytes: new Uint8Array(rawJpg), mime: 'image/jpeg' };

    harness = await adminHarness();
    store = createLocalRenderStore(harness.root);

    for (const u of [ADMIN_VIEWER, buyer]) {
      await sql().query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [u.userId]);
      await sql().query(
        `insert into profiles (id, email, display_name, locale, plan, is_admin)
         values ($1, $2, $3, 'ko', $4, $5) on conflict (id) do nothing`,
        [u.userId, u.email, u.isAdmin ? 'Byeongsam Yun' : 'Buyer Demo', u.isAdmin ? 'pro' : 'free', u.isAdmin],
      );
    }
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await harness.close();
  });

  async function seedPrompt(opts: {
    slug: string;
    status?: 'pending' | 'published';
    medium?: 'video' | 'image';
    engine?: string;
    priceKrw?: number;
  }) {
    const id = randomUUID();
    const isVideo = (opts.medium ?? 'video') === 'video';
    await insertPrompt(sql(), {
      id,
      slug: opts.slug,
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: opts.status ?? 'published',
      publishedAt: (opts.status ?? 'published') === 'published' ? 'now' : null,
      models: [opts.engine ?? (isVideo ? 'seedance-2.5' : 'gpt-image-2')],
      title: `Title ${opts.slug}`,
      titleKo: `템플릿 ${opts.slug}`,
      promptText: `@Image1 editorial frame.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: null,
      useCase: ['lifestyle'],
      featured: false,
      medium: opts.medium ?? 'video',
      engine: opts.engine ?? (isVideo ? 'seedance-2.5' : 'gpt-image-2'),
      aspectDefault: isVideo ? '9:16' : '4:5',
      runtimeSeconds: isVideo ? 5 : null,
      priceCents: isVideo ? 690 : 200,
      priceKrw: opts.priceKrw ?? (isVideo ? 9900 : 2900),
    });
    return id;
  }

  async function seedSubject(opts: { slug: string; allowPublicExample?: boolean; active?: boolean }) {
    const res = await upsertQcSubject(sql(), store, harness.storage, {
      slug: opts.slug,
      label: opts.slug,
      labelKo: opts.slug,
      look: 'female',
      bytes: pngBytes,
      isDefault: true,
      allowPublicExample: opts.allowPublicExample ?? true,
    });
    if (!res.ok) throw new Error(`seedSubject failed: ${res.code}`);
    if (opts.active === false) {
      await sql().query(`update template_qc_subjects set active = false where id = $1`, [res.subject.id]);
    }
    return res.subject;
  }

  it('0243/0244 migration is idempotent, initializes defaults accurately, and preserves deny-all RLS posture', async () => {
    const db = await freshDb();
    const core = readFileSync(join(MIGRATIONS_DIR, '0243_core_prompt_qc_status.sql'), 'utf8');
    const glue = readFileSync(join(MIGRATIONS_DIR, '0244_glue_prompt_qc_status.sql'), 'utf8');

    expect(core).not.toMatch(/create\s+(or\s+replace\s+)?function/i);
    expect(core).not.toMatch(/create\s+policy/i);
    expect(glue).not.toMatch(/create\s+policy/i);
    expect(glue).toContain('prompt_items');

    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
    `);
    await db.exec(core);
    await db.exec(glue);

    const dbSql = runner(db);
    // Re-running 0243 after a status='pending' draft passed auto-QC MUST keep qc_status='passed'.
    const pendingPassedId = randomUUID();
    await insertPrompt(dbSql, {
      id: pendingPassedId,
      slug: 'pending-already-passed',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Already Passed Pending',
      titleKo: '통과 완료 대기 템플릿',
      promptText: `@Image1 smiles.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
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
    expect((await loadPromptById(dbSql, pendingPassedId))?.qcStatus).toBe('passed');

    await db.exec(core);
    await db.exec(glue);
    expect((await loadPromptById(dbSql, pendingPassedId))?.qcStatus).toBe('passed');
    expect(await qcStatusSchemaReady(dbSql)).toBe(true);

    const { rows: rlsRows } = await dbSql.query<{ rowsecurity: boolean; forcerowsecurity: boolean }>(
      `select c.relrowsecurity as rowsecurity, c.relforcerowsecurity as forcerowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'prompt_items'`,
    );
    expect(rlsRows[0]).toEqual({ rowsecurity: true, forcerowsecurity: true });

    const { rows: policyRows } = await dbSql.query<{ n: number }>(
      `select count(*)::int as n from pg_policies where schemaname = 'public' and tablename = 'prompt_items'`,
    );
    expect(policyRows[0]?.n).toBe(0);

    await db.close();

    // Pending vs published prompt_items default qc_status check.
    const pendingId = await seedPrompt({ slug: 'default-pending-qc', status: 'pending' });
    const liveId = await seedPrompt({ slug: 'default-live-qc', status: 'published' });
    const pendingRow = await loadPromptById(sql(), pendingId);
    const liveRow = await loadPromptById(sql(), liveId);
    expect(pendingRow?.qcStatus).toBe('passed'); // direct insertPrompt defaults 'passed' unless createPrompt pending sets 'pending'
    expect(liveRow?.qcStatus).toBe('passed');

    const opForm = new FormData();
    opForm.set('_op', 'prompt.create');
    opForm.set('_back', '/admin/prompts');
    opForm.set('saveMode', 'draft');
    opForm.set('title', 'Draft Pending Gate');
    opForm.set('titleKo', '임시저장 게이트 테스트');
    opForm.set('promptText', `@Image1 walks calmly.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`);
    opForm.set('useCase', 'lifestyle');
    opForm.set('medium', 'video');
    opForm.set('engine', 'seedance-2.5');
    opForm.set('runtimeSeconds', '5');
    opForm.set('aspectDefault', '9:16');
    opForm.set('textVisibility', 'pro');
    opForm.set('models', 'seedance-2.5');
    const { PROMPT_OPERATIONS } = await import('@/lib/admin/prompt-operations');
    const parsedCreate = PROMPT_OPERATIONS['prompt.create'].parse(opForm);
    expect(parsedCreate.ok).toBe(true);
    if (!parsedCreate.ok) return;
    const createdRes = await PROMPT_OPERATIONS['prompt.create'].run(harness.ctx(ADMIN_VIEWER), parsedCreate.value);
    expect(createdRes).toMatchObject({ ok: true, code: 'saved' });
    const createdSlug = (createdRes as { ok: true; detail?: string }).detail!;
    const createdRow = await loadPromptBySlug(sql(), createdSlug);
    expect(createdRow?.status).toBe('pending');
    expect(createdRow?.qcStatus).toBe('pending');
  });

  it('enforces strict shouldAutoClosePublishedTemplate decision table across verdicts, confidence, and error codes', () => {
    expect(AUTO_CLOSE_CONFIDENCE_THRESHOLD).toBe(0.85);
    expect(DEFAULT_AUTO_CLOSE_MAX_PER_HOUR).toBe(3);

    expect(
      shouldAutoClosePublishedTemplate({
        verdict: 'fail',
        confidence: 0.85,
        renderErrorCode: null,
        attempts: 1,
      }),
    ).toEqual({ close: true, reasonCode: 'ai_high_confidence_fail' });

    expect(
      shouldAutoClosePublishedTemplate({
        verdict: 'fail',
        confidence: 0.849,
        renderErrorCode: null,
        attempts: 1,
      }),
    ).toEqual({ close: false, routeTo: 'needs_human' });

    expect(
      shouldAutoClosePublishedTemplate({
        verdict: 'hold',
        confidence: 0.99,
        renderErrorCode: null,
        attempts: 1,
      }),
    ).toEqual({ close: false, routeTo: 'needs_human' });

    expect(
      shouldAutoClosePublishedTemplate({
        verdict: 'pass',
        confidence: 0.85,
        renderErrorCode: null,
        attempts: 1,
      }),
    ).toEqual({ close: false, routeTo: 'passed' });

    expect(
      shouldAutoClosePublishedTemplate({
        verdict: 'pass',
        confidence: 0.84,
        renderErrorCode: null,
        attempts: 1,
      }),
    ).toEqual({ close: false, routeTo: 'needs_human' });

    for (const nonTemplateCode of ['engine_error', 'moderated', 'identity_required', 'provider_timeout', 'bad_output']) {
      expect(
        shouldAutoClosePublishedTemplate({
          verdict: null,
          confidence: null,
          renderErrorCode: nonTemplateCode,
          attempts: 5,
        }),
      ).toEqual({ close: false, routeTo: 'needs_human' });
    }

    expect(
      shouldAutoClosePublishedTemplate({
        verdict: null,
        confidence: null,
        renderErrorCode: 'invalid_prompt',
        attempts: 1,
      }),
    ).toEqual({ close: false, routeTo: 'needs_human' });

    expect(
      shouldAutoClosePublishedTemplate({
        verdict: null,
        confidence: null,
        renderErrorCode: 'invalid_prompt',
        attempts: 2,
      }),
    ).toEqual({ close: true, reasonCode: 'repeated_template_error' });

    expect(autoCloseMaxPerHour({})).toBe(3);
    expect(autoCloseMaxPerHour({ TEMPLATE_AUTO_QC_MAX_CLOSES_PER_HOUR: '50' })).toBe(20);
    expect(autoCloseMaxPerHour({ TEMPLATE_AUTO_QC_MAX_CLOSES_PER_HOUR: '0' })).toBe(1);
    expect(autoCloseMaxPerHour({ TEMPLATE_AUTO_QC_MAX_CLOSES_PER_HOUR: 'not-a-number' })).toBe(3);
  });

  it('guards against stale-version close races, preserves closed rows from markPromptQcPassed, and auto-closes via completeAutoQcJob / tick', async () => {
    await seedSubject({ slug: 'female-kr', allowPublicExample: true });
    const promptId = await seedPrompt({ slug: 'version-race-demo', status: 'published' });

    // Record QC on v1, then edit prompt to bump to v2 before v1 QC completes.
    await sql().query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes,
         share_token, share_expires_at, started_at, finished_at, is_internal_test, template_version
       )
       values ($1, $2, $3, 'version-race-demo', 'video', 'seedance-2.5', '9:16', '720p', 'ko',
               'succeeded', 'r/in.jpg', 'image/jpeg', 'r/out.mp4', 'video/mp4', 1024,
               'race-share-1', now() + interval '7 days', now() - interval '1 minute', now(), true, 1)`,
      [randomUUID(), ADMIN_VIEWER.userId, promptId],
    );
    const before = await loadPromptById(sql(), promptId);
    expect(before?.versionNumber).toBe(1);
    const bumped = await recordPromptVersionOnEdit(sql(), {
      promptId,
      before: {
        versionNumber: 1,
        title: before!.title,
        titleKo: before!.titleKo,
        promptText: before!.promptText,
        medium: before!.medium,
        engine: before!.engine,
        runtimeSeconds: before!.runtimeSeconds,
        aspectDefault: before!.aspectDefault,
        recipe: null,
        fixedReferences: [],
        postProcessSpec: before!.postProcessSpec ?? null,
      },
      after: {
        versionNumber: 1,
        title: before!.title,
        titleKo: before!.titleKo,
        promptText: `@Image1 new v2 camera pan.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        medium: before!.medium,
        engine: before!.engine,
        runtimeSeconds: before!.runtimeSeconds,
        aspectDefault: before!.aspectDefault,
        recipe: null,
        fixedReferences: [],
        postProcessSpec: before!.postProcessSpec ?? null,
      },
      actorId: ADMIN_VIEWER.userId,
    });
    expect(bumped).toEqual({ bumped: true, previousVersion: 1, versionNumber: 2 });

    // Attempting to auto-close v1 MUST fail with version_or_status_mismatch and keep v2 published.
    const staleAttempt = await tryAutoClosePublishedPrompt(
      { sql: sql(), revalidatePrompts: () => harness.promptsRevalidated++ },
      {
        promptId,
        versionNumber: 1,
        autoJobId: null,
        reason: 'v1 frame artifact',
        reasonCode: 'ai_high_confidence_fail',
        confidence: 0.94,
        aiModel: 'gemini-4-hydrogen-high',
      },
    );
    expect(staleAttempt).toEqual({ closed: false, reason: 'version_or_status_mismatch' });
    expect((await loadPromptById(sql(), promptId))?.status).toBe('published');

    // Now enqueue & fail v2 via completeAutoQcJob with >= 0.85 confidence -> auto-closes v2 cleanly.
    const enq = await enqueueAutoQcForPrompt(
      { sql: sql(), store },
      { promptId, triggerSource: 'prompt_revise' },
    );
    expect(enq.ok).toBe(true);
    if (!enq.ok) return;
    await store.put(`${enq.renderId}/result.mp4`, VIDEO_BYTES, 'video/mp4');
    await sql().query(
      `update render_jobs
          set status = 'succeeded', result_key = $2, result_mime = 'video/mp4',
              result_bytes = $3, share_token = $4,
              share_expires_at = now() + interval '7 days',
              started_at = now(), finished_at = now()
        where id = $1`,
      [enq.renderId, `${enq.renderId}/result.mp4`, VIDEO_BYTES.byteLength, `tok-${enq.renderId.slice(0, 8)}`],
    );
    await advanceTemplateAutoQcPass(sql());
    const claimed = await claimNextAutoQcJob(sql(), 'gemini-4-hydrogen-high');
    expect(claimed).not.toBeNull();

    const slackPosts: string[] = [];
    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      slackPosts.push((JSON.parse(String(init?.body)) as { text: string }).text);
      return new Response(JSON.stringify({ ok: true, ts: '1700000100.000100' }), { status: 200 });
    });
    const out = await completeAutoQcJob(
      {
        sql: sql(),
        store,
        storage: harness.storage,
        revalidatePrompts: () => harness.promptsRevalidated++,
        env: { SLACK_TEMPLATES_QC_ENABLED: 'on', SLACK_TEMPLATES_QC_BOT_TOKEN: 'xoxb-test' },
        fetcher: fetcher as unknown as typeof fetch,
      },
      {
        autoJobId: claimed!.autoJobId,
        leaseToken: claimed!.leaseToken,
        aiModel: 'gemini-4-hydrogen-high',
        verdict: 'fail',
        confidence: 0.91,
        summary: '얼굴 정체성 손상 및 프레임 깨짐',
      },
    );
    expect(out).toEqual({
      ok: true,
      status: 'failed',
      publishedByAutoQc: false,
      examplePromoted: false,
      closedByAutoQc: true,
    });
    expect(slackPosts[0]).toContain('🛑 *자동 QC 불합격 · 라이브 자동 비공개(qc_closed)*');

    const closedPrompt = await loadPromptById(sql(), promptId);
    expect(closedPrompt?.status).toBe('archived');
    expect(closedPrompt?.qcStatus).toBe('closed');
    expect(closedPrompt?.qcClosedReason).toContain('얼굴 정체성 손상');

    // markPromptQcPassed & markPromptQcPending MUST NOT overwrite qc_status='closed' while status='archived'.
    expect(await markPromptQcPassed(sql(), promptId, 2)).toBe(false);
    expect(await markPromptQcPending(sql(), promptId)).toBe(false);
    expect((await loadPromptById(sql(), promptId))?.qcStatus).toBe('closed');

    // Repeated template-blamed render failure (attempts >= 2 on invalid_prompt for same subject) auto-closes via tick,
    // while bad_output stays on needs_human rather than closing a healthy live template.
    const tickClosePrompt = await seedPrompt({ slug: 'tick-invalid-prompt-close', status: 'published' });
    const badEnq1 = await enqueueAutoQcForPrompt(
      { sql: sql(), store },
      { promptId: tickClosePrompt, triggerSource: 'admin_manual' },
    );
    expect(badEnq1.ok).toBe(true);
    if (!badEnq1.ok) return;
    await sql().query(
      `update render_jobs set status = 'failed', error_code = 'invalid_prompt', error_message = 'Missing prompt token', finished_at = now() where id = $1`,
      [badEnq1.renderId],
    );
    const tick1 = await advanceTemplateAutoQcPass(sql());
    expect(tick1.autoClosed).toBe(0);
    expect((await loadPromptById(sql(), tickClosePrompt))?.status).toBe('published');
    expect((await loadPromptById(sql(), tickClosePrompt))?.qcStatus).toBe('needs_human');

    const badEnq2 = await enqueueAutoQcForPrompt(
      { sql: sql(), store },
      { promptId: tickClosePrompt, triggerSource: 'admin_manual' },
    );
    expect(badEnq2.ok).toBe(true);
    if (!badEnq2.ok) return;
    await sql().query(
      `update render_jobs set status = 'failed', error_code = 'invalid_prompt', error_message = 'Missing prompt token 2', finished_at = now() where id = $1`,
      [badEnq2.renderId],
    );
    const tick2 = await advanceTemplateAutoQcPass(sql(), {
      revalidatePrompts: () => harness.promptsRevalidated++,
    });
    expect(tick2.autoClosed).toBe(1);
    const afterTick2 = await loadPromptById(sql(), tickClosePrompt);
    expect(afterTick2?.status).toBe('archived');
    expect(afterTick2?.qcStatus).toBe('closed');
  });

  it('trips hourly circuit breaker after 3 closes, logs platform_audit, and reopens cleanly preserving published_at', async () => {
    const ids = await Promise.all([
      seedPrompt({ slug: 'cb-1', status: 'published' }),
      seedPrompt({ slug: 'cb-2', status: 'published' }),
      seedPrompt({ slug: 'cb-3', status: 'published' }),
      seedPrompt({ slug: 'cb-4', status: 'published' }),
    ]);
    const origPublishedAt = (await loadPromptById(sql(), ids[0]))?.publishedAt;
    expect(origPublishedAt).toBeTruthy();

    for (let i = 0; i < 3; i += 1) {
      const res = await tryAutoClosePublishedPrompt(
        { sql: sql(), env: { TEMPLATE_AUTO_QC_MAX_CLOSES_PER_HOUR: '3' } },
        {
          promptId: ids[i]!,
          versionNumber: 1,
          autoJobId: null,
          reason: `bad ${i + 1}`,
          reasonCode: 'ai_high_confidence_fail',
        },
      );
      expect(res.closed).toBe(true);
    }
    expect(await countRecentAutoCloses(sql(), 60)).toBe(3);

    // 4th close in same hour trips circuit breaker & keeps #4 published with needs_human.
    const blocked = await tryAutoClosePublishedPrompt(
      { sql: sql(), env: { TEMPLATE_AUTO_QC_MAX_CLOSES_PER_HOUR: '3' } },
      {
        promptId: ids[3]!,
        versionNumber: 1,
        autoJobId: null,
        reason: 'bad 4',
        reasonCode: 'ai_high_confidence_fail',
      },
    );
    expect(blocked).toEqual({
      closed: false,
      reason: 'circuit_breaker_open',
      recentCount: 3,
    });
    const fourth = await loadPromptById(sql(), ids[3]!);
    expect(fourth?.status).toBe('published');
    expect(fourth?.qcStatus).toBe('needs_human');

    const { rows: auditBlocked } = await sql().query<{ action: string; reason: string }>(
      `select action, reason from platform_audit where entity_id = $1 and action = 'prompt.qcAutoCloseBlocked'`,
      [ids[3]!],
    );
    expect(auditBlocked).toEqual([
      { action: 'prompt.qcAutoCloseBlocked', reason: 'hourly_circuit_breaker_open' },
    ]);

    // Seed an in-flight v1 auto-QC job before reopening #1 via prompt.qcReopen.
    const sub = await seedSubject({ slug: 'female-reopen', allowPublicExample: true });
    const inFlightJobId = randomUUID();
    await sql().query(
      `insert into template_qc_auto_jobs (
         id, prompt_id, version_number, subject_id, status, trigger_source, target_resolution
       )
       values ($1, $2, 1, $3, 'awaiting_ai_review', 'admin_manual', '720p')`,
      [inFlightJobId, ids[0]!, sub.id],
    );

    // Reopen #1 via PROMPT_OPERATIONS['prompt.qcReopen'] -> restores published & exact published_at & audit log.
    const { PROMPT_OPERATIONS } = await import('@/lib/admin/prompt-operations');
    const reopenForm = new FormData();
    reopenForm.set('_op', 'prompt.qcReopen');
    reopenForm.set('_back', '/admin/prompts/qc');
    reopenForm.set('promptId', ids[0]!);
    const parsedReopen = PROMPT_OPERATIONS['prompt.qcReopen'].parse(reopenForm);
    expect(parsedReopen.ok).toBe(true);
    if (!parsedReopen.ok) return;

    const reopened = await PROMPT_OPERATIONS['prompt.qcReopen'].run(
      harness.ctx(ADMIN_VIEWER),
      parsedReopen.value,
    );
    expect(reopened).toMatchObject({ ok: true, code: 'published', detail: 'cb-1' });
    expect(harness.promptsRevalidated).toBeGreaterThanOrEqual(1);

    const reopenedRow = await loadPromptById(sql(), ids[0]!);
    expect(reopenedRow?.status).toBe('published');
    expect(reopenedRow?.qcStatus).toBe('passed');
    expect(reopenedRow?.qcClosedAt).toBeNull();
    expect(reopenedRow?.qcClosedReason).toBeNull();
    expect(reopenedRow?.publishedAt).toBe(origPublishedAt);

    // In-flight v1 job was cancelled, countRecentAutoCloses stays at 3, and v1 cannot be auto-closed again by automation.
    const { rows: jobStatusRows } = await sql().query<{ status: string; error_message: string | null }>(
      `select status, error_message from template_qc_auto_jobs where id = $1`,
      [inFlightJobId],
    );
    expect(jobStatusRows[0]).toEqual({ status: 'cancelled', error_message: 'reopened_by_admin' });
    expect(await countRecentAutoCloses(sql(), 60)).toBe(3);

    expect(
      await tryAutoClosePublishedPrompt(
        { sql: sql() },
        {
          promptId: ids[0]!,
          versionNumber: 1,
          autoJobId: null,
          reason: 'late v1 failure after reopen',
          reasonCode: 'ai_high_confidence_fail',
        },
      ),
    ).toEqual({ closed: false, reason: 'human_reopened_version' });
    expect((await loadPromptById(sql(), ids[0]!))?.status).toBe('published');
    expect((await loadPromptById(sql(), ids[0]!))?.qcStatus).toBe('passed');

    // Calling reopenQcClosedPrompt again now returns not_closed.
    expect(
      await reopenQcClosedPrompt(
        { sql: sql() },
        { promptId: ids[0]!, actorId: ADMIN_VIEWER.userId, reason: 'duplicate click' },
      ),
    ).toEqual({ ok: false, code: 'not_closed' });

    const { rows: auditReopen } = await sql().query<{ action: string; actor_id: string | null }>(
      `select action, actor_id from platform_audit where entity_id = $1 and action = 'prompt.qcReopen'`,
      [ids[0]!],
    );
    expect(auditReopen).toEqual([{ action: 'prompt.qcReopen', actor_id: ADMIN_VIEWER.userId }]);
  });

  it('blocks new customer purchases/subscription renders once closed while letting in-flight paid renders and admin tests finish', async () => {
    const imageId = await seedPrompt({
      slug: 'closed-customer-isolation',
      status: 'published',
      medium: 'image',
      engine: 'gpt-image-2',
      priceKrw: 2900,
    });
    const gateway = createFakeTossGateway();
    const tossDeps = () => ({
      sql: sql(),
      store,
      gateway,
      createRender: createRenderJob,
    });

    // Customer creates and pays an order BEFORE auto-close.
    const orderBefore = await createTossOrder(tossDeps(), buyer, {
      templateSlug: 'closed-customer-isolation',
      aspect: '4:5',
      locale: 'ko',
      photo: jpegPhoto,
    });
    expect(orderBefore.ok).toBe(true);
    if (!orderBefore.ok) return;
    gateway.authorize(orderBefore.order.id, orderBefore.order.amountKrw);
    const confirmed = await confirmTossOrder(tossDeps(), buyer, {
      orderId: orderBefore.order.id,
      paymentKey: gateway.keyFor(orderBefore.order.id),
      amount: orderBefore.order.amountKrw,
      consent: true,
    });
    expect(confirmed).toMatchObject({ ok: true });
    const { rows: paymentRows } = await sql().query<{ render_id: string | null }>(
      `select render_id from billing_payments where id = $1`,
      [orderBefore.order.id],
    );
    const paidRenderId = paymentRows[0]?.render_id ?? '';
    expect(paidRenderId).toMatch(/^[0-9a-f-]{36}$/i);

    // Auto-close template now (`status = 'archived'`, `qc_status = 'closed'`).
    const closed = await tryAutoClosePublishedPrompt(
      { sql: sql() },
      {
        promptId: imageId,
        versionNumber: 1,
        autoJobId: null,
        reason: 'QC auto-closed while render queued',
        reasonCode: 'ai_high_confidence_fail',
      },
    );
    expect(closed).toEqual({ closed: true, slug: 'closed-customer-isolation' });

    // New Toss order and subscription render are blocked with not_found.
    expect(
      await createTossOrder(tossDeps(), buyer, {
        templateSlug: 'closed-customer-isolation',
        aspect: '4:5',
        locale: 'ko',
        photo: jpegPhoto,
      }),
    ).toEqual({ ok: false, code: 'not_found' });

    expect(
      await createSubscriptionRenderJob(
        { sql: sql(), store, environment: 'test', now: new Date(), mode: 'liveness' },
        buyer,
        {
          requestId: randomUUID(),
          templateSlug: 'closed-customer-isolation',
          ownFaceConsent: true,
          photo: jpegPhoto,
          locale: 'ko',
        },
      ),
    ).toEqual({ ok: false, code: 'not_found' });

    // Customer direct render fails too (`not_open` without payment), while admin internal test still succeeds.
    expect(
      await createRenderJob(
        { sql: sql(), store },
        buyer,
        { templateSlug: 'closed-customer-isolation', aspect: '4:5', photo: jpegPhoto, locale: 'ko' },
      ),
    ).toEqual({ ok: false, code: 'not_open' });

    const staffTest = await createRenderJob(
      { sql: sql(), store },
      ADMIN_VIEWER,
      { templateSlug: 'closed-customer-isolation', aspect: '4:5', photo: jpegPhoto, locale: 'ko' },
    );
    expect(staffTest).toMatchObject({ ok: true });

    // Already-created paid render_jobs row STILL finishes cleanly.
    const passReport = await runRenderPass(
      {
        sql: sql(),
        store,
        now: new Date(),
        mode: 'liveness',
        engines: { openai: fakeOpenAi() },
        notifier: null,
        siteUrl: 'https://twings.app',
      },
      { jobId: paidRenderId },
    );
    expect(passReport.succeeded).toBe(1);
  });

  it('P0 promoteQcRunToPublicExample rejects subjectId=null (even with job.inputKey) and disallows allow_public_example=false or inactive subjects', async () => {
    const promptId = await seedPrompt({ slug: 'p0-leak-guard', status: 'published' });

    const customerLeakRenderId = randomUUID();
    const customerSecretKey = `${customerLeakRenderId}/input.jpg`;
    await store.put(customerSecretKey, jpegPhoto.bytes, 'image/jpeg');
    await store.put(`${customerLeakRenderId}/result.mp4`, VIDEO_BYTES, 'video/mp4');
    await sql().query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes,
         share_token, share_expires_at, started_at, finished_at, is_internal_test, template_version
       )
       values ($1, $2, $3, 'p0-leak-guard', 'video', 'seedance-2.5', '9:16', '720p', 'ko',
               'succeeded', $4, 'image/jpeg', $5, 'video/mp4', 12,
               'p0-share-1', now() + interval '7 days', now() - interval '1 minute', now(), true, 1)`,
      [customerLeakRenderId, ADMIN_VIEWER.userId, promptId, customerSecretKey, `${customerLeakRenderId}/result.mp4`],
    );

    // 1. subjectId=null MUST return subject_disallowed (never fall back to job.inputKey!).
    expect(
      await promoteQcRunToPublicExample(
        { sql: sql(), store, storage: harness.storage },
        { promptId, renderId: customerLeakRenderId, subjectId: null },
      ),
    ).toEqual({ ok: false, code: 'subject_disallowed' });

    // 2. Active subject with allow_public_example=false -> subject_disallowed.
    const privateSub = await seedSubject({ slug: 'yagi-private', allowPublicExample: false, active: true });
    expect(
      await promoteQcRunToPublicExample(
        { sql: sql(), store, storage: harness.storage },
        { promptId, renderId: customerLeakRenderId, subjectId: privateSub.id },
      ),
    ).toEqual({ ok: false, code: 'subject_disallowed' });

    // 3. Inactive subject even when allow_public_example=true -> subject_disallowed.
    const inactiveSub = await seedSubject({ slug: 'inactive-sub', allowPublicExample: true, active: false });
    expect(
      await promoteQcRunToPublicExample(
        { sql: sql(), store, storage: harness.storage },
        { promptId, renderId: customerLeakRenderId, subjectId: inactiveSub.id },
      ),
    ).toEqual({ ok: false, code: 'subject_disallowed' });
  });
});
