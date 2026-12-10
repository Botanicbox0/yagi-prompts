import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveSelfie } from '@/lib/identity/selfie-service';
import { loadPromptBySlug } from '@/lib/prompts/repo';
import { insertJobOutputs } from '@/lib/recipes/repo';
import { loadRenderJob } from '@/lib/renders/repo';
import { createLocalRenderStore } from '@/lib/renders/store';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { ANON_VIEWER } from '@/lib/auth/identity';
import { ADMIN_VIEWER, adminHarness, viewerOf, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

const mocks = vi.hoisted(() => ({
  sql: vi.fn(),
  viewer: vi.fn(),
  store: vi.fn(),
  afterTasks: [] as Array<() => Promise<void> | void>,
}));

vi.mock('server-only', () => ({}));
vi.mock('next/server', async (orig) => {
  const mod = await orig<typeof import('next/server')>();
  return {
    ...mod,
    after: (fn: () => Promise<void> | void) => {
      mocks.afterTasks.push(fn);
    },
  };
});
vi.mock('@/lib/auth/viewer', () => ({
  getViewer: async () => mocks.viewer(),
}));
vi.mock('@/lib/db/connect', () => ({
  getSqlRunner: async () => mocks.sql(),
}));
vi.mock('@/lib/renders/store', async (orig) => {
  const mod = await orig<typeof import('@/lib/renders/store')>();
  return {
    ...mod,
    getRenderStore: async () => mocks.store(),
  };
});

import { DELETE as qcRunDelete, GET as qcRunGet, POST as qcRunPost } from '@/app/api/admin/prompts/qc/run/route';
import { POST as qcDirectorPost } from '@/app/api/admin/prompts/qc/director/route';
import { GET as qcSelfieGet } from '@/app/api/admin/prompts/qc/selfie/route';
import { POST as qcImportPost, PUT as qcImportPut } from '@/app/api/admin/prompts/qc/import/route';
import {
  loadQcTestableTemplates,
  loadTemplateQcBoard,
  loadTemplateQcRunsForPrompt,
  upsertTemplateQcReview,
} from '@/lib/prompts/qc-versions';
import { getDictionary } from '@/lib/i18n/dictionaries';

async function makeJpeg(width = 320, height = 320): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width, height, channels: 3, background: { r: 210, g: 185, b: 170 } },
  })
    .jpeg()
    .toBuffer();
  return new Uint8Array(buf);
}

describe('Admin QC Runner APIs (/api/admin/prompts/qc/{run,director,selfie})', () => {
  let harness: AdminHarness;
  let templateSlug: string;
  let jpegBytes: Uint8Array;

  beforeEach(async () => {
    vi.stubEnv('SUNRA_API_KEY', 'test-sunra-key');
    harness = await adminHarness();
    const sql = runner(harness.db);
    const store = createLocalRenderStore(harness.root);
    mocks.sql.mockResolvedValue(sql);
    mocks.store.mockResolvedValue({ ...store, url: async (k: string) => `https://r2.twings.test/${k}` });
    mocks.viewer.mockResolvedValue(ADMIN_VIEWER);
    mocks.afterTasks.length = 0;

    for (const user of [
      { id: ADMIN_VIEWER.userId!, email: ADMIN_VIEWER.email!, isAdmin: true },
      { id: viewerOf('pro').userId!, email: viewerOf('pro').email!, isAdmin: false },
    ]) {
      await sql.query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [user.id]);
      await sql.query(
        `insert into profiles (id, email, locale, is_admin) values ($1, $2, 'ko', $3) on conflict (id) do nothing`,
        [user.id, user.email, user.isAdmin],
      );
    }

    const createRes = await harness.run('prompt.create', {
      saveMode: 'draft',
      slug: 'qc-runner-api-demo',
      title: 'QC Runner API Demo',
      titleKo: 'QC 런처 데모',
      promptText: `@Image1 stands in studio daylight.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
    });
    expect(createRes).toMatchObject({ ok: true, code: 'saved' });
    templateSlug = (createRes as { ok: true; detail?: string }).detail!;
    jpegBytes = await makeJpeg();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await harness.close();
  });

  it('conceals all QC runner endpoints (404) from non-admins and anonymous callers', async () => {
    for (const caller of [ANON_VIEWER, viewerOf('pro')]) {
      mocks.viewer.mockResolvedValue(caller);
      const resRunPost = await qcRunPost(
        new Request('https://admin.twings.app/api/admin/prompts/qc/run', { method: 'POST' }),
      );
      expect(resRunPost.status).toBe(404);
      const resRunGet = await qcRunGet(
        new Request(`https://admin.twings.app/api/admin/prompts/qc/run?id=${randomUUID()}`),
      );
      expect(resRunGet.status).toBe(404);
      expect(resRunGet.headers.get('cache-control')).toContain('no-store');
      const resRunDelete = await qcRunDelete(
        new Request(`https://admin.twings.app/api/admin/prompts/qc/run?id=${randomUUID()}`, { method: 'DELETE' }),
      );
      expect(resRunDelete.status).toBe(404);
      expect(resRunDelete.headers.get('cache-control')).toContain('no-store');
      const resDir = await qcDirectorPost(
        new Request('https://admin.twings.app/api/admin/prompts/qc/director', { method: 'POST' }),
      );
      expect(resDir.status).toBe(404);
      const resSelfie = await qcSelfieGet(
        new Request(`https://admin.twings.app/api/admin/prompts/qc/selfie?id=${randomUUID()}`),
      );
      expect(resSelfie.status).toBe(404);
      const resImportPost = await qcImportPost(
        new Request('https://admin.twings.app/api/admin/prompts/qc/import', { method: 'POST', body: '{}' }),
      );
      expect(resImportPost.status).toBe(404);
      const resImportPut = await qcImportPut(
        new Request(`https://admin.twings.app/api/admin/prompts/qc/import?key=${randomUUID()}/input.png&mime=image/png`, { method: 'PUT' }),
      );
      expect(resImportPut.status).toBe(404);
    }
  });

  it('runs consumer-parity Stage-1 director + 480p Draft enqueue with look_ref + directorSpec + saved selfie', async () => {
    const sql = runner(harness.db);

    // 1. Stage-1 director accepts a pending template for admin on /api/admin/prompts/qc/director.
    const dirForm = new FormData();
    dirForm.set('template', templateSlug);
    dirForm.set('locale', 'ko');
    dirForm.set('message', '의상을 올린 사진 스타일 블랙 드레스로 바꿔줘');
    dirForm.set('slot_look_ref', new File([Buffer.from(jpegBytes)], 'outfit.jpg', { type: 'image/jpeg' }));
    const dirRes = await qcDirectorPost(
      new Request('https://admin.twings.app/api/admin/prompts/qc/director', {
        method: 'POST',
        body: dirForm,
      }),
    );
    expect(dirRes.status).toBe(200);
    const dirPayload = (await dirRes.json()) as { ok: boolean; turn?: { approved?: boolean } };
    expect(dirPayload.ok).toBe(true);
    expect(dirPayload.turn?.approved).toBe(true);

    // 2. Post consumer-parity FormData to /api/admin/prompts/qc/run with 480p, uploaded face photo, look_ref & directorSpec.
    const runForm = new FormData();
    runForm.set('template', templateSlug);
    runForm.set('aspect', '9:16');
    runForm.set('resolution', '480p');
    runForm.set('locale', 'ko');
    runForm.set('photo', new File([Buffer.from(jpegBytes)], 'face.jpg', { type: 'image/jpeg' }));
    runForm.set('slot_look_ref', new File([Buffer.from(jpegBytes)], 'look.jpg', { type: 'image/jpeg' }));
    runForm.set(
      'directorSpec',
      JSON.stringify({
        userMessage: '의상을 블랙 실크 드레스로 바꿔줘',
        audioMode: 'ambient',
        own: ['makeup'],
      }),
    );

    const runRes = await qcRunPost(
      new Request('https://admin.twings.app/api/admin/prompts/qc/run', {
        method: 'POST',
        body: runForm,
      }),
    );
    expect(runRes.status).toBe(201);
    const runJson = (await runRes.json()) as {
      ok: boolean;
      id: string;
      renderDetailHref: string;
      held: boolean;
    };
    expect(runJson).toMatchObject({ ok: true, held: false });
    expect(runJson.renderDetailHref).toBe(`/admin/renders/${runJson.id}`);
    expect(mocks.afterTasks).toHaveLength(1);

    const job = (await loadRenderJob(sql, runJson.id))!;
    expect(job.isInternalTest).toBe(true);
    expect(job.resolution).toBe('480p');
    expect(job.directorSpec?.userMessage).toBe('의상을 블랙 실크 드레스로 바꿔줘');
    expect(job.directorSpec?.own).toEqual(['makeup']);

    const { rows: slotRows } = await sql.query<{ slot: string }>(
      `select slot from render_slot_inputs where render_id = $1 and deleted_at is null`,
      [runJson.id],
    );
    expect(slotRows.map((r) => r.slot)).toEqual(['look_ref']);

    // 3. Saved selfie endpoint enforces owner-only scope (returns admin's own selfie, 404 for another user's).
    const store = await mocks.store();
    const ownSave = await saveSelfie(
      { sql, store, limit: 10 },
      ADMIN_VIEWER.userId!,
      { bytes: jpegBytes, mime: 'image/jpeg', consent: true },
    );
    expect(ownSave.ok).toBe(true);
    if (!ownSave.ok) return;

    const otherSave = await saveSelfie(
      { sql, store, limit: 10 },
      viewerOf('pro').userId!,
      { bytes: await makeJpeg(324, 324), mime: 'image/jpeg', consent: true },
    );
    expect(otherSave.ok).toBe(true);
    if (!otherSave.ok) return;

    const ownRes = await qcSelfieGet(
      new Request(`https://admin.twings.app/api/admin/prompts/qc/selfie?id=${ownSave.id}`),
    );
    expect(ownRes.status).toBe(200);
    expect(ownRes.headers.get('content-type')).toBe('image/png');

    const otherRes = await qcSelfieGet(
      new Request(`https://admin.twings.app/api/admin/prompts/qc/selfie?id=${otherSave.id}`),
    );
    expect(otherRes.status).toBe(404);
    expect((await loadPromptBySlug(sql, templateSlug))!.slug).toBe(templateSlug);

    // 4. GET /api/admin/prompts/qc/run returns ordered multi-output frames when job has succeeded.
    await sql.query(
      `update render_jobs
          set status = 'succeeded',
              result_key = 'multi/1.jpg',
              result_mime = 'image/jpeg',
              result_bytes = 512,
              started_at = coalesce(started_at, now()),
              finished_at = now(),
              share_token = coalesce(share_token, 'test-share-tok'),
              share_expires_at = coalesce(share_expires_at, now() + interval '7 days')
        where id = $1`,
      [runJson.id],
    );
    await insertJobOutputs(sql, runJson.id, [
      { stepId: 'shot1', key: 'multi/1.jpg', mime: 'image/jpeg', bytes: 512 },
      { stepId: 'shot2', key: 'multi/2.jpg', mime: 'image/jpeg', bytes: 512 },
    ]);
    const pollRes = await qcRunGet(
      new Request(`https://admin.twings.app/api/admin/prompts/qc/run?id=${runJson.id}`),
    );
    expect(pollRes.status).toBe(200);
    const pollBody = (await pollRes.json()) as {
      ok: boolean;
      status: string;
      hasResult: boolean;
      outputs: Array<{ position: number; stepId: string; mime: string }>;
    };
    expect(pollBody).toMatchObject({
      ok: true,
      status: 'succeeded',
      hasResult: true,
      outputs: [
        { position: 0, stepId: 'shot1', mime: 'image/jpeg' },
        { position: 1, stepId: 'shot2', mime: 'image/jpeg' },
      ],
    });
  });

  it('imports external/chat QC results via prepare -> PUT -> finalize (idempotent on taskId, supports archived & slots)', async () => {
    const sql = runner(harness.db);
    // Use local-only store here so uploadUrl resolves to PUT /api/admin/prompts/qc/import and exercises local PUT route.
    const localStore = createLocalRenderStore(harness.root);
    mocks.store.mockResolvedValue(localStore);

    const promptRow = (await loadPromptBySlug(sql, templateSlug))!;
    await harness.run('prompt.archive', { id: promptRow.id, archived: 'true' });

    const mp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    const prepRes = await qcImportPost(
      new Request('https://admin.twings.app/api/admin/prompts/qc/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'prepare',
          template: templateSlug,
          input: { mime: 'image/jpeg', bytes: jpegBytes.byteLength },
          output: { mime: 'video/mp4', bytes: mp4Bytes.byteLength },
          poster: { mime: 'image/jpeg', bytes: jpegBytes.byteLength },
          slots: [{ slot: 'look_ref', mime: 'image/jpeg', bytes: jpegBytes.byteLength }],
        }),
      }),
    );
    expect(prepRes.status).toBe(200);
    const prep = (await prepRes.json()) as {
      ok: true;
      jobId: string;
      input: { key: string; mime: string; uploadUrl: string };
      output: { key: string; mime: string; uploadUrl: string };
      poster: { key: string; mime: string; uploadUrl: string };
      slots: Array<{ slot: string; key: string; mime: string; uploadUrl: string }>;
    };

    const uploadPart = async (target: { uploadUrl: string; mime: string }, bytes: Uint8Array) => {
      const putRes = await qcImportPut(
        new Request(`https://admin.twings.app${target.uploadUrl}`, {
          method: 'PUT',
          headers: { 'Content-Type': target.mime, 'Content-Length': String(bytes.byteLength) },
          body: Buffer.from(bytes),
        }),
      );
      expect(putRes.status).toBe(200);
    };

    await uploadPart(prep.input, jpegBytes);
    await uploadPart(prep.output, mp4Bytes);
    await uploadPart(prep.poster, jpegBytes);
    await uploadPart(prep.slots[0]!, jpegBytes);

    const finalizeBody = {
      action: 'finalize',
      jobId: prep.jobId,
      template: templateSlug,
      inputKey: prep.input.key,
      inputMime: prep.input.mime,
      outputKey: prep.output.key,
      outputMime: prep.output.mime,
      posterKey: prep.poster.key,
      slots: [{ slot: 'look_ref', key: prep.slots[0]!.key, mime: prep.slots[0]!.mime }],
      resolution: '480p',
      aspect: '9:16',
      locale: 'ko',
      provider: 'sunra',
      providerTaskId: 'sunra:chat-test-001',
      costUsd: 0.2174,
      promptNote: 'Chat 480p test with velvet outfit look ref',
      verdict: 'hold',
      note: 'Good likeness; verify audio trim',
    };

    const finRes = await qcImportPost(
      new Request('https://admin.twings.app/api/admin/prompts/qc/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(finalizeBody),
      }),
    );
    expect(finRes.status).toBe(201);
    const fin = (await finRes.json()) as { ok: true; id: string; alreadyExists: boolean; templateVersion: number };
    expect(fin.id).toBe(prep.jobId);
    expect(fin.alreadyExists).toBe(false);

    const job = (await loadRenderJob(sql, fin.id))!;
    expect(job.isInternalTest).toBe(true);
    expect(job.status).toBe('succeeded');
    expect(job.resolution).toBe('480p');
    expect(job.providerTaskId).toBe('sunra:chat-test-001');
    expect(job.directorSpec?.userMessage).toBe('Chat 480p test with velvet outfit look ref');

    const { rows: slotRows } = await sql.query<{ slot: string }>(
      `select slot from render_slot_inputs where render_id = $1 and deleted_at is null`,
      [fin.id],
    );
    expect(slotRows.map((r) => r.slot)).toEqual(['look_ref']);

    const { rows: revRows } = await sql.query<{ verdict: string; note: string }>(
      `select verdict, note from template_qc_reviews where render_id = $1`,
      [fin.id],
    );
    expect(revRows[0]).toEqual({ verdict: 'hold', note: 'Good likeness; verify audio trim' });
    expect(typeof upsertTemplateQcReview).toBe('function');

    // Re-finalizing with same providerTaskId returns idempotently without inserting a duplicate row.
    const dupRes = await qcImportPost(
      new Request('https://admin.twings.app/api/admin/prompts/qc/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...finalizeBody, jobId: randomUUID() }),
      }),
    );
    expect(dupRes.status).toBe(201);
    const dup = (await dupRes.json()) as { id: string; alreadyExists: boolean };
    expect(dup.alreadyExists).toBe(true);
    expect(dup.id).toBe(fin.id);
  });

  it('DELETE /api/admin/prompts/qc/run enforces same-origin, deletes unreferenced failed internal runs, and supports bulk purge', async () => {
    const sql = runner(harness.db);
    const localStore = createLocalRenderStore(harness.root);
    mocks.store.mockResolvedValue(localStore);

    const promptRow = (await loadPromptBySlug(sql, templateSlug))!;
    const okId = randomUUID();
    const failOneId = randomUUID();
    const failTwoId = randomUUID();

    await localStore.put(`${failOneId}/input.jpg`, jpegBytes, 'image/jpeg');
    await localStore.put(`${failTwoId}/input.jpg`, jpegBytes, 'image/jpeg');

    await sql.query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes, share_token,
         share_expires_at, started_at, finished_at, is_internal_test, template_version
       )
       values ($1, $2, $3, $4, 'video', 'seedance-2.5', '9:16', '480p', 'ko',
               'succeeded', $5, 'image/jpeg', $6, 'video/mp4', 1024, 'tok-del-ok',
               now() + interval '7 days', now() - interval '1 minute', now(), true, 1)`,
      [okId, ADMIN_VIEWER.userId, promptRow.id, templateSlug, `${okId}/input.jpg`, `${okId}/result.mp4`],
    );
    await sql.query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale,
         status, input_key, input_mime, error_code, error_message, finished_at, is_internal_test, template_version
       )
       values
         ($1, $2, $3, $4, 'video', 'seedance-2.5', '9:16', '480p', 'ko',
          'failed', $5, 'image/jpeg', 'provider_timeout', 'Result file not ready yet.', now(), true, 1),
         ($6, $2, $3, $4, 'video', 'seedance-2.5', '9:16', '480p', 'ko',
          'failed', $7, 'image/jpeg', 'provider_timeout', 'Second failure', now(), true, 1)`,
      [failOneId, ADMIN_VIEWER.userId, promptRow.id, templateSlug, `${failOneId}/input.jpg`, failTwoId, `${failTwoId}/input.jpg`],
    );

    const crossOrigin = await qcRunDelete(
      new Request(`https://admin.twings.app/api/admin/prompts/qc/run?id=${failOneId}`, {
        method: 'DELETE',
        headers: { origin: 'https://evil.example' },
      }),
    );
    expect(crossOrigin.status).toBe(403);

    const notFailed = await qcRunDelete(
      new Request(`https://admin.twings.app/api/admin/prompts/qc/run?id=${okId}`, {
        method: 'DELETE',
        headers: { origin: 'https://admin.twings.app' },
      }),
    );
    expect(notFailed.status).toBe(409);

    const delOne = await qcRunDelete(
      new Request(`https://admin.twings.app/api/admin/prompts/qc/run?id=${failOneId}`, {
        method: 'DELETE',
        headers: { origin: 'https://admin.twings.app' },
      }),
    );
    expect(delOne.status).toBe(200);
    expect(await delOne.json()).toMatchObject({ ok: true, deletedId: failOneId, cleanedKeys: 1 });
    expect(await loadRenderJob(sql, failOneId)).toBeNull();
    await expect(localStore.read(`${failOneId}/input.jpg`)).rejects.toThrow();

    const delAgain = await qcRunDelete(
      new Request(`https://admin.twings.app/api/admin/prompts/qc/run?id=${failOneId}`, {
        method: 'DELETE',
        headers: { origin: 'https://admin.twings.app' },
      }),
    );
    expect(delAgain.status).toBe(404);

    const purgeRes = await qcRunDelete(
      new Request('https://admin.twings.app/api/admin/prompts/qc/run', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', origin: 'https://admin.twings.app' },
        body: JSON.stringify({ mode: 'purge', renderIds: [failTwoId, okId] }),
      }),
    );
    expect(purgeRes.status).toBe(200);
    expect(await purgeRes.json()).toMatchObject({
      ok: true,
      deletedCount: 1,
      skippedCount: 1,
      deletedIds: [failTwoId],
      cleanedKeys: 1,
    });
    expect(await loadRenderJob(sql, failTwoId)).toBeNull();
    expect(await loadRenderJob(sql, okId)).not.toBeNull();
  });

  it('validates & stores customTextInputs via POST /api/admin/prompts/qc/run, strips tokens from QcTestableTemplate, and shows values on QC board', async () => {
    const sql = runner(harness.db);

    const createRes = await harness.run('prompt.create', {
      saveMode: 'draft',
      title: 'Prom Queen QC Slot',
      titleKo: '프롬 퀸 슬롯 테스트',
      promptText: `@Image1 wears a sparkling crown and sash reading "[CUSTOM_NAME]".\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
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
          token: '[CUSTOM_NAME]',
          labelKo: '영문 이름',
          labelEn: 'Name (English)',
          placeholderKo: 'MINJI',
          maxLength: 24,
          pattern: 'latin_name',
          required: true,
        },
      ]),
    });
    expect(createRes).toMatchObject({ ok: true, code: 'saved' });
    const slug = (createRes as { ok: true; detail?: string }).detail!;
    const promptRow = (await loadPromptBySlug(sql, slug))!;

    // loadQcTestableTemplates projects public spec WITHOUT leaking raw prompt token!
    const testable = await loadQcTestableTemplates(sql, 'ko', getDictionary('ko'));
    const projected = testable.find((item) => item.slug === slug);
    expect(projected).toBeDefined();
    expect(projected!.textInputs).toEqual([
      {
        key: 'custom_name',
        labelKo: '영문 이름',
        labelEn: 'Name (English)',
        placeholderKo: 'MINJI',
        maxLength: 24,
        pattern: 'latin_name',
        required: true,
      },
    ]);
    expect(JSON.stringify(projected!.textInputs)).not.toContain('[CUSTOM_NAME]');

    // Missing required custom text returns 400 text_input_required.
    const missingForm = new FormData();
    missingForm.set('template', slug);
    missingForm.set('aspect', '9:16');
    missingForm.set('resolution', '480p');
    missingForm.set('locale', 'ko');
    missingForm.set('photo', new File([Buffer.from(jpegBytes)], 'face.jpg', { type: 'image/jpeg' }));
    const missingRes = await qcRunPost(
      new Request('https://admin.twings.app/api/admin/prompts/qc/run', { method: 'POST', body: missingForm }),
    );
    expect(missingRes.status).toBe(400);
    expect(await missingRes.json()).toMatchObject({ ok: false, code: 'text_input_required' });

    // Non-Latin input on latin_name slot returns 400 text_input_invalid.
    const badForm = new FormData();
    badForm.set('template', slug);
    badForm.set('aspect', '9:16');
    badForm.set('resolution', '480p');
    badForm.set('locale', 'ko');
    badForm.set('photo', new File([Buffer.from(jpegBytes)], 'face.jpg', { type: 'image/jpeg' }));
    badForm.set('customTextInputs', JSON.stringify({ custom_name: '민지' }));
    const badRes = await qcRunPost(
      new Request('https://admin.twings.app/api/admin/prompts/qc/run', { method: 'POST', body: badForm }),
    );
    expect(badRes.status).toBe(400);
    expect(await badRes.json()).toMatchObject({ ok: false, code: 'text_input_invalid' });

    // Valid English name enqueues QC render job with normalized custom_text_inputs.
    const okForm = new FormData();
    okForm.set('template', slug);
    okForm.set('aspect', '9:16');
    okForm.set('resolution', '480p');
    okForm.set('locale', 'ko');
    okForm.set('photo', new File([Buffer.from(jpegBytes)], 'face.jpg', { type: 'image/jpeg' }));
    okForm.set('customTextInputs', JSON.stringify({ custom_name: '  MINJI  ' }));
    const okRes = await qcRunPost(
      new Request('https://admin.twings.app/api/admin/prompts/qc/run', { method: 'POST', body: okForm }),
    );
    expect(okRes.status).toBe(201);
    const created = (await okRes.json()) as { ok: true; id: string };

    const job = (await loadRenderJob(sql, created.id))!;
    expect(job.customTextInputs).toEqual({ custom_name: 'MINJI' });

    const runsForPrompt = await loadTemplateQcRunsForPrompt(sql, promptRow.id);
    expect(runsForPrompt[0]!.customTextInputs).toEqual({ custom_name: 'MINJI' });

    const board = await loadTemplateQcBoard(sql, {
      verdict: 'all',
      resolution: 'all',
      query: slug,
    });
    expect(board.groups[0]!.runs[0]!.customTextInputs).toEqual({ custom_name: 'MINJI' });
  });
});
