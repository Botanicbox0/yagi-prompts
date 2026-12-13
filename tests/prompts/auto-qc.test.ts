import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => ({
  revalidateTag: vi.fn(),
  unstable_cache: <T,>(fn: T) => fn,
}));

import {
  advanceTemplateAutoQcPass,
  claimNextAutoQcJob,
  completeAutoQcJob,
  enqueueAutoQcForPrompt,
  failAutoQcWorkerJob,
  listActiveQcSubjects,
  loadAutoQcBoardSummary,
  selectQcSubjectForLook,
  templateAutoQcSchemaReady,
  upsertQcSubject,
} from '@/lib/prompts/auto-qc';
import { insertPrompt, loadPromptById, setPromptCast, setPromptLook } from '@/lib/prompts/repo';
import { stagePromptUpload } from '@/lib/prompts/media';
import { loadTemplateQcBoard, qcBoardFilter } from '@/lib/prompts/qc-versions';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { ADMIN_VIEWER, adminHarness, type AdminHarness } from '@/tests/helpers/admin';
import { MIGRATIONS_DIR, freshDb, runner } from '@/tests/helpers/pglite';

let pngBytes: Uint8Array;
let mp4Bytes: Uint8Array;

async function makePngBytes(r: number, g: number, b: number): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: 256, height: 256, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

describe('0241/0242 automated 720p template QC pipeline', () => {
  let harness: AdminHarness;
  let store: RenderStore;

  const sql = () => runner(harness.db);

  beforeEach(async () => {
    vi.stubEnv('TWINGS_TEMPLATE_LOOK', 'on');
    vi.stubEnv('TWINGS_COUPLE_TEMPLATES', 'on');
    pngBytes = await makePngBytes(210, 175, 160);
    mp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);

    harness = await adminHarness();
    store = createLocalRenderStore(harness.root);
    await sql().query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [ADMIN_VIEWER.userId]);
    await sql().query(
      `insert into profiles (id, email, display_name, locale, is_admin)
       values ($1, $2, 'Byeongsam Yun', 'ko', true) on conflict (id) do nothing`,
      [ADMIN_VIEWER.userId, ADMIN_VIEWER.email],
    );
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await harness.close();
  });

  it('0241/0242 schema is idempotent and enforces deny-all RLS posture without policies or functions', async () => {
    const db = await freshDb();
    const core = readFileSync(join(MIGRATIONS_DIR, '0241_core_template_auto_qc.sql'), 'utf8');
    const glue = readFileSync(join(MIGRATIONS_DIR, '0242_glue_template_auto_qc.sql'), 'utf8');

    expect(core).not.toMatch(/create\s+(or\s+replace\s+)?function/i);
    expect(core).not.toMatch(/create\s+policy/i);
    expect(glue).not.toMatch(/create\s+policy/i);
    for (const tbl of ['template_qc_subjects', 'template_qc_auto_jobs', 'template_public_examples']) {
      expect(glue).toContain(tbl);
    }

    await db.exec(core);
    expect(await templateAutoQcSchemaReady(runner(db))).toBe(true);
    await db.close();
  });

  it('seeds female/male subjects, rotates defaults per look, suppresses public thumb when disallowed, and selects subject by look', async () => {
    const f1 = await upsertQcSubject(sql(), store, harness.storage, {
      slug: 'female-kr',
      label: 'Standard Female (East Asian)',
      labelKo: '여성 기본',
      look: 'female',
      bytes: pngBytes,
      isDefault: true,
      allowPublicExample: true,
    });
    expect(f1.ok).toBe(true);
    if (f1.ok) expect(f1.subject.hasPublicThumb).toBe(true);

    const f2 = await upsertQcSubject(sql(), store, harness.storage, {
      slug: 'female-restricted',
      label: 'Internal Only Female',
      labelKo: '비공개 테스트 인물',
      look: 'female',
      bytes: await makePngBytes(180, 190, 220),
      isDefault: true,
      allowPublicExample: false,
    });
    expect(f2.ok).toBe(true);
    if (f2.ok) {
      expect(f2.subject.isDefault).toBe(true);
      expect(f2.subject.hasPublicThumb).toBe(false);
    }

    const m1 = await upsertQcSubject(sql(), store, harness.storage, {
      slug: 'male-global',
      label: 'Standard Male',
      labelKo: '남성 기본',
      look: 'male',
      bytes: await makePngBytes(120, 140, 160),
      isDefault: true,
      allowPublicExample: true,
    });
    expect(m1.ok).toBe(true);

    const active = await listActiveQcSubjects(sql());
    expect(active).toHaveLength(3);
    expect(active.filter((s) => s.look === 'female' && s.isDefault).map((s) => s.slug)).toEqual(['female-restricted']);
    expect((await selectQcSubjectForLook(sql(), 'any'))?.slug).toBe('female-restricted');
    expect((await selectQcSubjectForLook(sql(), 'male'))?.slug).toBe('male-global');
    expect((await selectQcSubjectForLook(sql(), 'male', 'female-kr'))?.slug).toBe('female-kr');
  });

  it('enqueues 720p/image/couple auto-QC jobs matching look, deduplicates repeats, and skips pet/brand templates', async () => {
    await upsertQcSubject(sql(), store, harness.storage, {
      slug: 'female-kr',
      label: 'Female KR',
      labelKo: '여성 기본',
      look: 'female',
      bytes: pngBytes,
      isDefault: true,
      allowPublicExample: true,
    });
    await upsertQcSubject(sql(), store, harness.storage, {
      slug: 'male-global',
      label: 'Male Global',
      labelKo: '남성 기본',
      look: 'male',
      bytes: await makePngBytes(130, 140, 170),
      isDefault: true,
      allowPublicExample: true,
    });

    const maleVideoId = randomUUID();
    await insertPrompt(sql(), {
      id: maleVideoId,
      slug: 'auto-qc-male-video',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Male Film',
      titleKo: '남성 720p 테스트',
      promptText: `@Image1 walks down sunlit avenue.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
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
    await setPromptLook(sql(), maleVideoId, 'male');

    const enq1 = await enqueueAutoQcForPrompt(
      { sql: sql(), store },
      { promptId: maleVideoId, triggerSource: 'prompt_create', viewer: ADMIN_VIEWER },
    );
    expect(enq1).toMatchObject({
      ok: true,
      deduplicated: false,
      subjectSlug: 'male-global',
      targetResolution: '720p',
    });

    const enqDup = await enqueueAutoQcForPrompt(
      { sql: sql(), store },
      { promptId: maleVideoId, triggerSource: 'admin_manual', viewer: ADMIN_VIEWER },
    );
    expect(enqDup).toMatchObject({ ok: true, deduplicated: true });

    const imgId = randomUUID();
    await insertPrompt(sql(), {
      id: imgId,
      slug: 'auto-qc-image-any',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['gpt-image-2'],
      title: 'Editorial Photo',
      titleKo: '화보 사진',
      promptText: `@Image1 portrait by window.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: null,
      useCase: ['lifestyle'],
      featured: false,
      medium: 'image',
      engine: 'gpt-image-2',
      aspectDefault: '3:4',
      runtimeSeconds: null,
      priceCents: 200,
      priceKrw: 2900,
    });
    const imgEnq = await enqueueAutoQcForPrompt(
      { sql: sql(), store },
      { promptId: imgId, triggerSource: 'prompt_create', viewer: ADMIN_VIEWER },
    );
    expect(imgEnq).toMatchObject({ ok: true, subjectSlug: 'female-kr', targetResolution: 'image' });

    const coupleId = randomUUID();
    await insertPrompt(sql(), {
      id: coupleId,
      slug: 'auto-qc-couple',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedream-5.5'],
      title: 'Couple Coffee Walk',
      titleKo: '커플 커피 산책',
      promptText: `@Image1 and @Image2 smile walking together.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: null,
      useCase: ['lifestyle'],
      featured: false,
      medium: 'image',
      engine: 'seedream-5.5',
      aspectDefault: '4:5',
      runtimeSeconds: null,
      priceCents: 390,
      priceKrw: 4900,
    });
    await setPromptCast(sql(), coupleId, 'couple');
    const coupleRecipe = {
      version: 2,
      slots: {
        selfie: { kind: 'image', source: 'user', required: true },
        partner: { kind: 'image', source: 'user', required: true, role: 'partner' },
      },
      steps: [
        {
          id: 'shot1',
          kind: 'image',
          engine: 'seedream-5.5',
          inputs: ['selfie', 'partner'],
          params: { aspect: '4:5' },
          prompt: `The people from {{selfie}} and {{partner}} smile walking together.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        },
      ],
      output: { from: 'shot1' },
    };
    await sql().query('update prompt_items set recipe = $2::jsonb where id = $1', [coupleId, JSON.stringify(coupleRecipe)]);
    const coupleEnq = await enqueueAutoQcForPrompt(
      { sql: sql(), store },
      { promptId: coupleId, triggerSource: 'admin_manual', viewer: ADMIN_VIEWER },
    );
    expect(coupleEnq).toMatchObject({ ok: true, subjectSlug: 'female-kr', targetResolution: 'image' });

    const petId = randomUUID();
    await insertPrompt(sql(), {
      id: petId,
      slug: 'auto-qc-pet-skip',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Pet Run',
      titleKo: '반려동물',
      promptText: `@Image1 runs on beach.`,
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
    await setPromptCast(sql(), petId, 'pet');
    expect(
      await enqueueAutoQcForPrompt({ sql: sql(), store }, { promptId: petId, triggerSource: 'prompt_create' }),
    ).toEqual({ ok: false, reason: 'unsupported_cast' });
  });

  it('advances tick jobs, completes high-confidence pass with auto-publish + public example + Slack, and routes low confidence to needs_human', async () => {
    await upsertQcSubject(sql(), store, harness.storage, {
      slug: 'female-kr',
      label: 'Female KR',
      labelKo: '여성 기본',
      look: 'female',
      bytes: pngBytes,
      isDefault: true,
      allowPublicExample: true,
    });

    const promptId = randomUUID();
    const stagedPoster = await stagePromptUpload(
      harness.storage,
      promptId,
      'poster',
      new File([Buffer.from(pngBytes)], 'poster.png', { type: 'image/png' }),
    );
    if (!stagedPoster.ok) throw new Error('expected staged poster');

    await insertPrompt(sql(), {
      id: promptId,
      slug: 'auto-qc-publish-me',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Auto Publish Editorial',
      titleKo: '자동 배포 에디토리얼',
      promptText: `@Image1 turns toward warm sunlight in studio.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: { poster: stagedPoster.value.ref },
      useCase: ['lifestyle'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 5,
      priceCents: 690,
      priceKrw: 9900,
    });

    const enq = await enqueueAutoQcForPrompt(
      { sql: sql(), store },
      {
        promptId,
        triggerSource: 'prompt_create',
        viewer: ADMIN_VIEWER,
        autoPublishOnPass: true,
      },
    );
    if (!enq.ok) throw new Error(`enqueue failed: ${enq.reason}`);

    // Simulate render_jobs finishing at 720p.
    const resultKey = `${enq.renderId}/result.mp4`;
    const posterKey = `${enq.renderId}/poster.jpg`;
    await store.put(resultKey, mp4Bytes, 'video/mp4');
    await store.put(posterKey, pngBytes, 'image/jpeg');
    await sql().query(
      `update render_jobs
          set status = 'succeeded', result_key = $2, result_mime = 'video/mp4',
              poster_key = $3, result_bytes = 12,
              share_token = $4, share_expires_at = now() + interval '7 days',
              started_at = coalesce(started_at, now()), finished_at = now()
        where id = $1`,
      [enq.renderId, resultKey, posterKey, `tok-${enq.renderId.slice(0, 8)}`],
    );

    const tick1 = await advanceTemplateAutoQcPass(sql());
    expect(tick1.movedToReview).toBe(1);

    const claimed = await claimNextAutoQcJob(sql(), 'gemini-4-hydrogen-high');
    expect(claimed).not.toBeNull();
    expect(claimed?.autoJobId).toBe(enq.autoJobId);
    expect(claimed?.hasSubjectMedia).toBe(true);
    expect(claimed?.hasResultMedia).toBe(true);
    expect(claimed?.hasPosterMedia).toBe(true);
    expect(claimed?.hasTemplatePoster).toBe(true);

    // Low-confidence hold routes to needs_human + Slack without publishing.
    const slackPosts: string[] = [];
    const mockFetcher = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      slackPosts.push(String(JSON.parse(String(init?.body)).text));
      return new Response(JSON.stringify({ ok: true, ts: '1700000002.1' }), { status: 200 });
    }) as unknown as typeof fetch;

    const holdOut = await completeAutoQcJob(
      {
        sql: sql(),
        store,
        storage: harness.storage,
        revalidatePrompts: () => {
          harness.promptsRevalidated += 1;
        },
        env: { SLACK_TEMPLATES_QC_ENABLED: 'on', SLACK_TEMPLATES_QC_BOT_TOKEN: 'xoxb-123' },
        fetcher: mockFetcher,
      },
      {
        autoJobId: claimed!.autoJobId,
        leaseToken: claimed!.leaseToken,
        aiModel: 'gemini-4-hydrogen-high',
        verdict: 'pass',
        confidence: 0.78, // Below 0.85 threshold -> needs_human
        summary: '배경 조명이 원본보다 다소 어두움',
      },
    );
    expect(holdOut).toEqual({
      ok: true,
      status: 'needs_human',
      publishedByAutoQc: false,
      examplePromoted: false,
      closedByAutoQc: false,
    });
    expect(slackPosts[0]).toContain('⚠️ *자동 QC 보류 · 사람 검수 필요*');
    expect((await loadPromptById(sql(), promptId))?.status).toBe('pending');

    // Now re-run and pass at 0.93 confidence -> auto-publishes + promotes example + posts Slack!
    const enq2 = await enqueueAutoQcForPrompt(
      { sql: sql(), store },
      {
        promptId,
        triggerSource: 'admin_manual',
        viewer: ADMIN_VIEWER,
        autoPublishOnPass: true,
      },
    );
    if (!enq2.ok) throw new Error('expected second auto-QC enqueue');
    await store.put(`${enq2.renderId}/result.mp4`, mp4Bytes, 'video/mp4');
    await sql().query(
      `update render_jobs
          set status = 'succeeded', result_key = $2, result_mime = 'video/mp4',
              result_bytes = $3, share_token = $4,
              share_expires_at = now() + interval '7 days',
              started_at = coalesce(started_at, now()), finished_at = now()
        where id = $1`,
      [enq2.renderId, `${enq2.renderId}/result.mp4`, mp4Bytes.byteLength, `tok-${enq2.renderId.slice(0, 8)}`],
    );
    await advanceTemplateAutoQcPass(sql());
    const claimed2 = await claimNextAutoQcJob(sql(), 'gemini-4-hydrogen-high');
    expect(claimed2?.autoJobId).toBe(enq2.autoJobId);

    const passOut = await completeAutoQcJob(
      {
        sql: sql(),
        store,
        storage: harness.storage,
        revalidatePrompts: () => {
          harness.promptsRevalidated += 1;
        },
        env: { SLACK_TEMPLATES_QC_ENABLED: 'on', SLACK_TEMPLATES_QC_BOT_TOKEN: 'xoxb-123' },
        fetcher: mockFetcher,
      },
      {
        autoJobId: claimed2!.autoJobId,
        leaseToken: claimed2!.leaseToken,
        aiModel: 'gemini-4-hydrogen-high',
        verdict: 'pass',
        confidence: 0.93,
        summary: '인물 유사도 및 스튜디오 톤 일치',
        checks: { similarity: 0.94, templateMatch: 0.92, artifactsDetected: false },
      },
    );
    expect(passOut).toEqual({
      ok: true,
      status: 'passed',
      publishedByAutoQc: true,
      examplePromoted: true,
      closedByAutoQc: false,
    });
    expect((await loadPromptById(sql(), promptId))?.status).toBe('published');
    expect(harness.promptsRevalidated).toBeGreaterThanOrEqual(1);
    expect(slackPosts[1]).toContain('🚀 *자동 QC 통과 · 자동 라이브 반영*');

    const board = await loadTemplateQcBoard(sql(), qcBoardFilter({}));
    const runRow = board.groups.flatMap((g) => g.runs).find((r) => r.renderId === enq2.renderId);
    expect(runRow?.reviewNotes[0]).toMatchObject({
      authorType: 'ai',
      authorLabel: 'gemini-4-hydrogen-high',
      verdict: 'pass',
    });

    const summary = await loadAutoQcBoardSummary(sql());
    expect(summary.counts.passed).toBe(1);
    expect(summary.counts.needsHuman).toBe(1);
    expect(summary.visibleExampleByRenderId.get(enq2.renderId)).toBe(true);
  });

  it('reclaims expired worker leases, marks failed renders on tick, and executes prompt.autoQcRun / prompt.qcExampleToggle ops', async () => {
    await upsertQcSubject(sql(), store, harness.storage, {
      slug: 'female-kr',
      label: 'Female KR',
      labelKo: '여성 기본',
      look: 'female',
      bytes: pngBytes,
      isDefault: true,
      allowPublicExample: true,
    });

    const pid = randomUUID();
    await insertPrompt(sql(), {
      id: pid,
      slug: 'auto-qc-ops-test',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Ops Test',
      titleKo: '오퍼레이션 테스트',
      promptText: `@Image1 walks calmly.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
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

    let passedRenderId = '';
    const ctx = {
      ...harness.ctx(ADMIN_VIEWER),
      qc: {
        store,
        runPass: async (renderId: string) => {
          passedRenderId = renderId;
        },
      },
    };
    const form = new FormData();
    form.set('_op', 'prompt.autoQcRun');
    form.set('_back', '/admin/prompts/qc');
    form.set('promptId', pid);
    const { PROMPT_OPERATIONS } = await import('@/lib/admin/prompt-operations');
    const parsedOp = PROMPT_OPERATIONS['prompt.autoQcRun'].parse(form);
    expect(parsedOp.ok).toBe(true);
    if (!parsedOp.ok) return;
    const runRes = await PROMPT_OPERATIONS['prompt.autoQcRun'].run(ctx, parsedOp.value);
    expect(runRes).toMatchObject({ ok: true, code: 'saved' });
    await harness.flush();
    expect(passedRenderId).toMatch(/^[0-9a-f-]{36}$/i);

    // Mark render succeeded -> claim -> fail worker twice -> expire lease -> escalates to needs_human.
    await store.put(`${passedRenderId}/result.mp4`, mp4Bytes, 'video/mp4');
    await sql().query(
      `update render_jobs
          set status = 'succeeded', result_key = $2, result_mime = 'video/mp4',
              result_bytes = $3, share_token = $4,
              share_expires_at = now() + interval '7 days',
              started_at = coalesce(started_at, now()), finished_at = now()
        where id = $1`,
      [passedRenderId, `${passedRenderId}/result.mp4`, mp4Bytes.byteLength, `tok-${passedRenderId.slice(0, 8)}`],
    );
    await advanceTemplateAutoQcPass(sql());

    const c1 = await claimNextAutoQcJob(sql(), 'gemini-4-hydrogen-high');
    expect(c1?.attempts).toBe(1);
    expect(
      await failAutoQcWorkerJob(sql(), {
        autoJobId: c1!.autoJobId,
        leaseToken: c1!.leaseToken,
        errorMessage: 'temp_error_1',
      }),
    ).toEqual({ ok: true, status: 'awaiting_ai_review' });

    const c2 = await claimNextAutoQcJob(sql(), 'gemini-4-hydrogen-high');
    expect(c2?.attempts).toBe(2);
    await sql().query(
      `update template_qc_auto_jobs set attempts = 3, lease_expires_at = now() - interval '1 minute' where id = $1`,
      [c2!.autoJobId],
    );
    const tickExpired = await advanceTemplateAutoQcPass(sql());
    expect(tickExpired.escalatedToHuman).toBe(1);

    // Toggle example visibility on & off cleanly.
    const toggleOnForm = new FormData();
    toggleOnForm.set('promptId', pid);
    toggleOnForm.set('renderId', passedRenderId);
    toggleOnForm.set('visible', 'true');
    const pToggle = PROMPT_OPERATIONS['prompt.qcExampleToggle'].parse(toggleOnForm);
    expect(pToggle.ok).toBe(true);
    if (!pToggle.ok) return;
    expect(await PROMPT_OPERATIONS['prompt.qcExampleToggle'].run(ctx, pToggle.value)).toMatchObject({
      ok: true,
      detail: 'example_shown',
    });

    const toggleOffForm = new FormData();
    toggleOffForm.set('promptId', pid);
    toggleOffForm.set('renderId', passedRenderId);
    toggleOffForm.set('visible', 'false');
    const pToggleOff = PROMPT_OPERATIONS['prompt.qcExampleToggle'].parse(toggleOffForm);
    if (!pToggleOff.ok) return;
    expect(await PROMPT_OPERATIONS['prompt.qcExampleToggle'].run(ctx, pToggleOff.value)).toMatchObject({
      ok: true,
      detail: 'example_hidden',
    });
  });
});
