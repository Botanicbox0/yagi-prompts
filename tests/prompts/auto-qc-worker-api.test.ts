import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { StorageDriver } from '@/lib/storage';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { mintAdminMcpToken } from '@/lib/admin/mcp-tokens';
import {
  advanceTemplateAutoQcPass,
  enqueueAutoQcForPrompt,
  upsertQcSubject,
} from '@/lib/prompts/auto-qc';
import {
  buildHydrogenQcPrompt,
  computeKeyframeFractions,
  parseHydrogenQcOutput,
} from '@/lib/prompts/auto-qc-worker-logic';
import { stagePromptUpload } from '@/lib/prompts/media';
import { insertPrompt } from '@/lib/prompts/repo';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { ADMIN_VIEWER, adminHarness, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

const apiMocks = vi.hoisted(() => ({
  sql: null as SqlRunner | null,
  store: null as RenderStore | null,
  storage: null as StorageDriver | null,
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T,>(fn: T) => fn,
}));
vi.mock('@/lib/db/connect', () => ({
  getSqlRunner: async () => apiMocks.sql,
}));
vi.mock('@/lib/renders/store', async (orig) => ({
  ...(await orig<typeof import('@/lib/renders/store')>()),
  getRenderStore: async () => apiMocks.store!,
}));
vi.mock('@/lib/storage', async (orig) => ({
  ...(await orig<typeof import('@/lib/storage')>()),
  getStorage: async () => apiMocks.storage!,
}));

import { GET, POST } from '@/app/api/admin/prompts/qc/auto-worker/route';

const WORKER_SECRET = 'test-auto-qc-worker-fixture-'.padEnd(40, '0');

describe('/api/admin/prompts/qc/auto-worker & worker-logic', () => {
  let harness: AdminHarness;
  let store: RenderStore;
  let pngBytes: Uint8Array;

  const sql = () => runner(harness.db);

  beforeEach(async () => {
    vi.stubEnv('TEMPLATE_QC_WORKER_SECRET', WORKER_SECRET);
    pngBytes = new Uint8Array(
      await sharp({
        create: { width: 64, height: 64, channels: 3, background: { r: 220, g: 180, b: 170 } },
      })
        .png()
        .toBuffer(),
    );
    harness = await adminHarness();
    store = createLocalRenderStore(harness.root);
    apiMocks.sql = sql();
    apiMocks.store = store;
    apiMocks.storage = harness.storage;

    await sql().query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [ADMIN_VIEWER.userId]);
    await sql().query(
      `insert into profiles (id, email, display_name, locale, is_admin)
       values ($1, $2, 'Byeongsam Yun', 'ko', true) on conflict (id) do nothing`,
      [ADMIN_VIEWER.userId, ADMIN_VIEWER.email],
    );
  });

  afterEach(async () => {
    apiMocks.sql = null;
    apiMocks.store = null;
    apiMocks.storage = null;
    vi.unstubAllEnvs();
    await harness.close();
  });

  it('parses keyframe fractions, builds clear Hydrogen prompt, and validates strict JSON outputs', () => {
    expect(computeKeyframeFractions(4)).toEqual([0.1, 0.35, 0.65, 0.9]);
    expect(computeKeyframeFractions(1)).toEqual([0.5]);

    const prompt = buildHydrogenQcPrompt({
      job: {
        autoJobId: '11111111-1111-4111-8111-111111111111',
        slug: 'beauty-ad',
        title: 'Beauty Ad',
        titleKo: '뷰티 광고',
        medium: 'video',
        cast: 'solo',
        look: 'female',
        engine: 'seedance-2.5',
        aspectDefault: '9:16',
        runtimeSeconds: 5,
        versionNumber: 2,
        targetResolution: '720p',
        promptText: '@Image1 holds lip gloss.',
        subjectLabel: 'Female KR',
        subjectLabelKo: '여성 기본',
      },
      subjectImagePath: 'C:\\temp\\subject.jpg',
      templatePreviewPaths: ['C:\\temp\\tpl-frame-1.jpg'],
      resultPaths: ['C:\\temp\\out-frame-1.jpg'],
      resultJsonOutPath: 'C:\\temp\\verdict.json',
    });
    expect(prompt).toContain('C:\\temp\\subject.jpg');
    expect(prompt).toContain('C:\\temp\\verdict.json');
    expect(prompt).toContain('confidence >= 0.85');

    const fenced = parseHydrogenQcOutput(
      'Here is my result:\n```json\n{"verdict":"pass","confidence":0.91,"summary":"유사도와 구도가 안정적입니다.","checks":{"similarity":0.92,"artifactsDetected":false}}\n```',
    );
    expect(fenced).toMatchObject({
      verdict: 'pass',
      confidence: 0.91,
      summary: '유사도와 구도가 안정적입니다.',
    });
    expect(parseHydrogenQcOutput('{"verdict":"pass","confidence":1.5,"summary":"bad"}')).toBeNull();
    expect(parseHydrogenQcOutput('not json')).toBeNull();
  });

  it('conceals existence with 404 + private no-store to unauthenticated requests and authenticates Bearer secrets + twadm_ tokens end-to-end', async () => {
    const anonGet = await GET(new Request('https://admin.twings.app/api/admin/prompts/qc/auto-worker'));
    expect(anonGet.status).toBe(404);
    expect(anonGet.headers.get('cache-control')).toBe('private, no-store');

    const badPost = await POST(
      new Request('https://admin.twings.app/api/admin/prompts/qc/auto-worker', {
        method: 'POST',
        headers: { Authorization: 'Bearer wrong-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'claim' }),
      }),
    );
    expect(badPost.status).toBe(404);
    expect(badPost.headers.get('x-robots-tag')).toBe('noindex, nofollow');

    // Seed subject + template + queued 720p render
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
    const stagedPoster = await stagePromptUpload(
      harness.storage,
      pid,
      'poster',
      new File([Buffer.from(pngBytes)], 'poster.png', { type: 'image/png' }),
    );
    if (!stagedPoster.ok) throw new Error('expected poster stage');

    await insertPrompt(sql(), {
      id: pid,
      slug: 'worker-api-demo',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Worker API Demo',
      titleKo: '워커 API 데모',
      promptText: `@Image1 smiles gently.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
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
      { promptId: pid, triggerSource: 'prompt_create', viewer: ADMIN_VIEWER },
    );
    if (!enq.ok) throw new Error('expected enqueue');

    await store.put(`${enq.renderId}/result.jpg`, pngBytes, 'image/jpeg');
    await sql().query(
      `update render_jobs
          set status = 'succeeded', result_key = $2, result_mime = 'image/jpeg',
              result_bytes = $3, share_token = $4,
              share_expires_at = now() + interval '7 days',
              started_at = coalesce(started_at, now()), finished_at = now()
        where id = $1`,
      [enq.renderId, `${enq.renderId}/result.jpg`, pngBytes.byteLength, `tok-${enq.renderId.slice(0, 8)}`],
    );
    await advanceTemplateAutoQcPass(sql());

    // 1. Mint a twadm_ Admin MCP token and test claim over Bearer auth
    const minted = await mintAdminMcpToken(sql(), ADMIN_VIEWER, {
      clientId: 'claude',
      label: 'Test worker',
    });
    if (!minted.ok) throw new Error('expected minted admin token');

    const claimRes = await POST(
      new Request('https://admin.twings.app/api/admin/prompts/qc/auto-worker', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${minted.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'claim', workerModel: 'gemini-4-hydrogen-high' }),
      }),
    );
    expect(claimRes.status).toBe(200);
    const claimBody = (await claimRes.json()) as {
      ok: boolean;
      job: { autoJobId: string; leaseToken: string; slug: string };
    };
    expect(claimBody.ok).toBe(true);
    expect(claimBody.job.slug).toBe('worker-api-demo');

    // 2. Download media slots using WORKER_SECRET Bearer auth
    for (const slot of ['subject', 'result', 'template_poster']) {
      const mediaRes = await GET(
        new Request(
          `https://admin.twings.app/api/admin/prompts/qc/auto-worker?autoJobId=${claimBody.job.autoJobId}&slot=${slot}`,
          { headers: { Authorization: `Bearer ${WORKER_SECRET}` } },
        ),
      );
      expect(mediaRes.status, slot).toBe(200);
      expect((await mediaRes.arrayBuffer()).byteLength).toBeGreaterThan(0);
    }

    // 3. Submit completed verdict over POST
    const completeRes = await POST(
      new Request('https://admin.twings.app/api/admin/prompts/qc/auto-worker', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${WORKER_SECRET}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'complete',
          autoJobId: claimBody.job.autoJobId,
          leaseToken: claimBody.job.leaseToken,
          aiModel: 'gemini-4-hydrogen-high',
          verdict: 'pass',
          confidence: 0.91,
          summary: '얼굴 유사도 및 결과 품질 양호',
          checks: { similarity: 0.91, templateMatch: 0.92, artifactsDetected: false },
        }),
      }),
    );
    expect(completeRes.status).toBe(200);
    expect(await completeRes.json()).toEqual({
      ok: true,
      status: 'passed',
      publishedByAutoQc: false,
      examplePromoted: true,
      closedByAutoQc: false,
    });
  });
});
