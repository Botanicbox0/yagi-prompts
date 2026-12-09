import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveSelfie } from '@/lib/identity/selfie-service';
import { loadPromptBySlug } from '@/lib/prompts/repo';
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

import { GET as qcRunGet, POST as qcRunPost } from '@/app/api/admin/prompts/qc/run/route';
import { POST as qcDirectorPost } from '@/app/api/admin/prompts/qc/director/route';
import { GET as qcSelfieGet } from '@/app/api/admin/prompts/qc/selfie/route';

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
      const resDir = await qcDirectorPost(
        new Request('https://admin.twings.app/api/admin/prompts/qc/director', { method: 'POST' }),
      );
      expect(resDir.status).toBe(404);
      const resSelfie = await qcSelfieGet(
        new Request(`https://admin.twings.app/api/admin/prompts/qc/selfie?id=${randomUUID()}`),
      );
      expect(resSelfie.status).toBe(404);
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
  });
});
