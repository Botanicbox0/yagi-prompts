import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArkAsset, ArkAssetsClient } from '@/lib/ark/assets';
import type { ArkClient, ArkTask } from '@/lib/ark/client';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { insertPrompt } from '@/lib/prompts/repo';
import { parseRecipe } from '@/lib/recipes/schema';
import { loadRenderFrames, loadRenderVideoClips, renderClipFilename } from '@/lib/renders/frames';
import type { MediaRendererClient } from '@/lib/renders/media-renderer-client';
import { loadRenderJob, type RenderJob } from '@/lib/renders/repo';
import { createRenderJob, runRenderPass, type RenderPassDeps } from '@/lib/renders/service';
import { renderClipParam, renderMediaHref } from '@/lib/renders/share';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { ResultVideoClips } from '@/components/renders/result-video-clips';
import { ADMIN_VIEWER } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const gateway = vi.hoisted(() => ({ sql: null as SqlRunner | null, store: null as RenderStore | null }));
vi.mock('@/lib/db/connect', () => ({ getSqlRunner: async () => gateway.sql }));
vi.mock('@/lib/renders/store', async (orig) => ({ ...(await orig<typeof import('@/lib/renders/store')>()), getRenderStore: async () => gateway.store }));
vi.mock('@/lib/auth/viewer', () => ({ getViewer: async () => ({ userId: null, email: null, isAdmin: false, tier: 'anon', locale: 'ko' }) }));

import { GET } from '@/app/api/renders/media/[id]/route';

const PHOTO = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]), mime: 'image/jpeg' };
const NOW = new Date();
const CLIP1_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 11]);
const CLIP2_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 22]);
const STITCHED_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 99, 99]);

function fakeAssets(): ArkAssetsClient {
  const asset = (id: string): ArkAsset => ({
    id,
    groupId: 'grp-v',
    status: 'Active',
    createdAt: '',
    lastInferenceAt: null,
    assetType: 'Image',
    name: '',
    url: '',
    updatedAt: '',
    projectName: 'default',
    moderation: { strategy: 'Default' },
  });
  return {
    async createVisualValidateSession() { return { bytedToken: 't', h5Link: 'https://h5', callbackUrl: '' }; },
    async getVisualValidateResult() { return { groupId: 'grp-v' }; },
    async createAsset() { return { id: 'asset-selfie-1' }; },
    async getAsset(input: string | { id: string }) { return asset(typeof input === 'string' ? input : input.id); },
    async listAssets() { return []; },
    async listAssetGroups() { return []; },
    async deleteAsset() {},
    async createAssetGroup() { return { id: 'aigc-v' }; },
    async deleteAssetGroup() {},
  };
}

describe('multi-clip video render delivers stitched master plus downloadable individual clips', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-video-clips-'));
    const local = createLocalRenderStore(root);
    store = { ...local, url: async (key) => `https://store.test/${key}` };
    gateway.sql = h.sql;
    gateway.store = store;
  });

  afterEach(async () => {
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  async function runTwoClipRender(): Promise<RenderJob> {
    const raw = {
      version: 2,
      slots: { selfie: { kind: 'image', source: 'user', required: true } },
      steps: [
        { id: 'scene_a', kind: 'video', engine: 'seedance-2.5', inputs: ['selfie'], prompt: 'Scene A with {{selfie}} in a bright room.', params: { aspect: '16:9', duration: 6, resolution: '720p' } },
        { id: 'scene_b', kind: 'video', engine: 'seedance-2.5', inputs: ['selfie'], prompt: 'Scene B with {{selfie}} pulling out.', params: { aspect: '16:9', duration: 8, resolution: '720p' } },
      ],
      output: {
        // Reuses scene_a twice to verify individual clip list deduplicates in first-appearance order
        segments: [
          { from: 'scene_a', startSeconds: 0, endSeconds: 3 },
          { from: 'scene_b', startSeconds: 0, endSeconds: 8 },
          { from: 'scene_a', startSeconds: 3, endSeconds: 6 },
        ],
      },
    };
    const checked = parseRecipe(raw);
    if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
    const templateId = randomUUID();
    const slug = `multiclip-${templateId.slice(0, 8)}`;
    await insertPrompt(h.sql, {
      id: templateId,
      slug,
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['seedance-2.5'],
      title: 'Multi Clip',
      titleKo: '멀티 클립',
      promptText: 'legacy',
      textVisibility: 'hidden',
      media: null,
      useCase: [],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '16:9',
      runtimeSeconds: 14,
      priceCents: 600,
      priceKrw: 8900,
    });
    await h.sql.query('update prompt_items set recipe = $2::jsonb where id = $1', [templateId, JSON.stringify(checked.recipe)]);

    const created = await createRenderJob({ sql: h.sql, store, mode: 'virtual' }, ADMIN_VIEWER, { templateSlug: slug, aspect: '16:9', photo: PHOTO, locale: 'ko' });
    if (!created.ok) throw new Error(created.code);

    let seq = 0;
    const tasks = new Map<string, ArkTask>();
    const ark: ArkClient = {
      async createVideoTask(input) {
        seq += 1;
        const id = `cgt-clip-${seq}`;
        const promptText = input.content.find((c) => c.type === 'text')?.text ?? '';
        const url = promptText.includes('Scene A') ? 'https://ark.test/scene_a.mp4' : 'https://ark.test/scene_b.mp4';
        tasks.set(id, { id, status: 'succeeded', model: 'dreamina-seedance-2-5-260628', videoUrl: url, error: null, completionTokens: null, createdAt: null, updatedAt: null });
        return { id };
      },
      async getVideoTask(taskId) { return tasks.get(taskId)!; },
    };
    const fetchMock = (async (url: string | URL) => new Response(String(url).includes('scene_a') ? CLIP1_BYTES : CLIP2_BYTES, { headers: { 'content-type': 'video/mp4' } })) as typeof fetch;
    const mediaRenderer: MediaRendererClient = {
      async postProcess() { throw new Error('unused'); },
      async renderMotion() { return { bytes: STITCHED_BYTES, mime: 'video/mp4', durationMs: 200, rendererUsed: 'cloud_run' }; },
    };
    const deps: RenderPassDeps = { sql: h.sql, store, now: NOW, mode: 'virtual', assets: fakeAssets(), engines: { ark, fetch: fetchMock }, mediaRenderer, notifier: null, siteUrl: 'https://twings.test' };
    await runRenderPass(deps, { jobId: created.id });
    await runRenderPass(deps, { limit: 0 });
    return (await loadRenderJob(h.sql, created.id))!;
  }

  const get = (id: string, query: string) => GET(new Request(`https://twings.test/api/renders/media/${id}?${query}`), { params: Promise.resolve({ id }) });

  it('lists deduplicated individual clips alongside stitched master and serves them behind the same share token', async () => {
    const job = await runTwoClipRender();
    expect(job.status).toBe('succeeded');

    // Image carousel frames remain empty for video renders
    expect(await loadRenderFrames(h.sql, job, job.shareToken!)).toEqual([]);

    const clips = await loadRenderVideoClips(h.sql, job, job.shareToken!);
    expect(clips).toHaveLength(2);
    expect(clips.map((c) => c.clip)).toEqual([1, 2]);
    expect(clips[0]).toEqual({
      clip: 1,
      view: renderMediaHref(job.id, { share: job.shareToken!, clip: 1 }),
      download: renderMediaHref(job.id, { share: job.shareToken!, clip: 1, download: true }),
      filename: renderClipFilename(job, 'video/mp4', 1),
    });
    expect(clips[0]!.filename).toMatch(new RegExp(`^twings-${job.templateSlug}-${job.id.slice(0, 8)}-clip-1\\.mp4$`));

    // Switch store.url to null so gateway streams local bytes directly for verification
    gateway.store = { ...store, url: async () => null };
    const stitchedRes = await get(job.id, `s=${job.shareToken!}`);
    expect(stitchedRes.status).toBe(200);
    expect(new Uint8Array(await stitchedRes.arrayBuffer())).toEqual(STITCHED_BYTES);

    const clip1Res = await get(job.id, `s=${job.shareToken!}&clip=1&download=1`);
    expect(clip1Res.status).toBe(200);
    expect(clip1Res.headers.get('content-disposition')).toContain(`-clip-1.mp4`);
    expect(new Uint8Array(await clip1Res.arrayBuffer())).toEqual(CLIP1_BYTES);

    const clip2Res = await get(job.id, `s=${job.shareToken!}&clip=2`);
    expect(clip2Res.status).toBe(200);
    expect(new Uint8Array(await clip2Res.arrayBuffer())).toEqual(CLIP2_BYTES);

    // Out-of-bounds, invalid combos, or unauthenticated requests are rejected
    expect((await get(job.id, `s=${job.shareToken!}&clip=3`)).status).toBe(404);
    expect((await get(job.id, `s=${job.shareToken!}&clip=1&poster=1`)).status).toBe(404);
    expect((await get(job.id, `s=${job.shareToken!}&clip=1&frame=1`)).status).toBe(404);
    expect((await get(job.id, 'clip=1')).status).toBe(401);

    // Clip param validator
    expect(renderClipParam(null)).toBeNull();
    expect(renderClipParam('1')).toBe(1);
    expect(renderClipParam('10')).toBe(10);
    for (const bad of ['0', '11', '01', '1.5', '', 'x']) expect(renderClipParam(bad)).toBe('invalid');

    // Renders individual clips strip cleanly in Korean without internal IDs
    const dict = getDictionary('ko');
    const html = renderToStaticMarkup(
      <ResultVideoClips
        clips={clips}
        aspect="16:9"
        labels={dict.renders.videoClips}
        retryLabel={dict.selfie.retry}
        errorHint={dict.renders.mediaLoadErrorVideo}
      />,
    );
    expect(html).toContain('data-render-video-clips="2"');
    expect(html).toContain('data-clip-download="1"');
    expect(html).toContain('data-clip-download="2"');
    expect(html).toContain('rounded-[20px]');
    expect(html).toContain('min-h-11');
    expect(html).toContain('data-clip-state="loading"');
    expect(html).not.toContain('scene_a');
    expect(html).not.toContain('scene_b');
  });
});
