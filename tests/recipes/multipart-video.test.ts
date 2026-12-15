import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ArkAsset, ArkAssetsClient } from '@/lib/ark/assets';
import type { ArkClient, ArkTask, CreateVideoTaskInput } from '@/lib/ark/client';
import { insertPrompt } from '@/lib/prompts/repo';
import { quoteRecipe, quoteRecipeBase, price1080KrwFor } from '@/lib/recipes/pricing';
import { listJobOutputs, loadJobRecipe } from '@/lib/recipes/repo';
import { parseRecipe, MAX_VIDEO_SEGMENTS, recipeOutputAudioSlot, recipeRequiresVideoAssembly, recipeRuntimeSeconds, type Recipe } from '@/lib/recipes/schema';
import { MediaRendererError, type MediaRendererClient, type MotionRenderRequest } from '@/lib/renders/media-renderer-client';
import { ASSEMBLY_LEASE_MINUTES, RECIPE_ASSEMBLE_TASK_PREFIX, RECIPE_BATCH_TASK_PREFIX, loadRenderJob } from '@/lib/renders/repo';
import { createRenderJob, runRenderPass, type RenderPassDeps } from '@/lib/renders/service';
import { ArkError } from '@/lib/ark/client';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { ADMIN_VIEWER } from '../helpers/admin';
import { promptHarness, type PromptHarness } from '../helpers/prompts';

const PHOTO = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]), mime: 'image/jpeg' };
const NOW = new Date('2026-12-01T04:00:00.000Z');
const SITE = 'https://twings.test';

const A_OUTFIT = `ast_${'1'.repeat(32)}`;
const A_RABBIT = `ast_${'2'.repeat(32)}`;
const A_ROOM = `ast_${'3'.repeat(32)}`;
const V_GUIDE1 = `ast_${'4'.repeat(32)}`;
const V_GUIDE2 = `ast_${'5'.repeat(32)}`;
const A_MUSIC = `ast_${'6'.repeat(32)}`;

const CLIP1_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 1]);
const CLIP2_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 2]);
const STITCHED_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 9, 9]);

function buildTwoClipRecipe(): Record<string, unknown> {
  return {
    version: 2,
    slots: {
      selfie: { kind: 'image', source: 'user', required: true },
      outfit: { kind: 'image', source: 'creator', asset: A_OUTFIT, role: 'look' },
      rabbit: { kind: 'image', source: 'creator', asset: A_RABBIT, role: 'product' },
      room: { kind: 'image', source: 'creator', asset: A_ROOM, role: 'scene' },
      guide1: { kind: 'video', source: 'creator', asset: V_GUIDE1, durationSeconds: 10 },
      guide2: { kind: 'video', source: 'creator', asset: V_GUIDE2, durationSeconds: 14.125 },
      master_audio: { kind: 'audio', source: 'creator', asset: A_MUSIC, durationSeconds: 22.477 },
    },
    steps: [
      {
        id: 'part1',
        kind: 'video',
        engine: 'seedance-2.5',
        inputs: ['selfie', 'outfit', 'rabbit', 'room', 'guide1'],
        prompt: '{{selfie}} wearing {{outfit}} dances with {{rabbit}} inside {{room}} following {{guide1}}.\n\nTemplate styling:\n- Taken from the photo: the hairstyle.\n- Taken from the photo: the makeup.',
        params: { aspect: '16:9', duration: 10, resolution: '720p' },
      },
      {
        id: 'part2',
        kind: 'video',
        engine: 'seedance-2.5',
        inputs: ['selfie', 'outfit', 'rabbit', 'room', 'guide2'],
        prompt: '{{selfie}} wearing {{outfit}} dances in part 2 with {{rabbit}} inside {{room}} following {{guide2}}.\n\nTemplate styling:\n- Taken from the photo: the hairstyle.\n- Taken from the photo: the makeup.',
        params: { aspect: '16:9', duration: 14, resolution: '720p' },
      },
    ],
    output: {
      segments: [
        { from: 'part1', startSeconds: 0, endSeconds: 8.96 },
        { from: 'part2', startSeconds: 0, endSeconds: 13.48 },
      ],
      audio: 'master_audio',
    },
  };
}

function fakeAssets(): ArkAssetsClient & { created: number } {
  const state = { created: 0 };
  const asset = (id: string): ArkAsset => ({
    id,
    groupId: 'grp-r',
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
    get created() { return state.created; },
    async createVisualValidateSession() { return { bytedToken: 't', h5Link: 'https://h5', callbackUrl: '' }; },
    async getVisualValidateResult() { return { groupId: 'grp-r' }; },
    async createAsset() { state.created += 1; return { id: `asset-selfie-${state.created}` }; },
    async getAsset(input: string | { id: string }) { return asset(typeof input === 'string' ? input : input.id); },
    async listAssets() { return []; },
    async listAssetGroups() { return []; },
    async deleteAsset() {},
    async createAssetGroup() { return { id: 'aigc-r' }; },
    async deleteAssetGroup() {},
  };
}

function buildMultiClip4x3NoBgmRecipe(clipDurations: number[]): Record<string, unknown> {
  return {
    version: 2,
    slots: {
      selfie: { kind: 'image', source: 'user', required: true },
      outfit: { kind: 'image', source: 'creator', asset: A_OUTFIT, role: 'look' },
    },
    steps: clipDurations.map((duration, index) => ({
      id: `clip${String(index + 1).padStart(2, '0')}`,
      kind: 'video',
      engine: 'seedance-2.5',
      inputs: ['selfie', 'outfit'],
      prompt: `London deadpan scene ${index + 1}: {{selfie}} wearing {{outfit}} stands calmly in the rain.`,
      params: { aspect: '4:3', duration, resolution: '1080p' },
    })),
    output: {
      segments: clipDurations.map((duration, index) => ({
        from: `clip${String(index + 1).padStart(2, '0')}`,
        startSeconds: 0,
        endSeconds: duration,
      })),
    },
  };
}

describe('multipart stitched video recipe schema, pricing, and Cloud Run pipeline', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-multipart-video-'));
    const local = createLocalRenderStore(root);
    store = {
      ...local,
      url: async (key) => `https://store.test/${key}`,
    };
  });

  afterEach(async () => {
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  it('validates stitched segments output, audio slot binding, and exact reference-video floors', () => {
    const raw = buildTwoClipRecipe();
    const checked = parseRecipe(raw);
    expect(checked.ok, JSON.stringify(checked)).toBe(true);
    if (!checked.ok) return;

    expect(checked.medium).toBe('video');
    expect(recipeOutputAudioSlot(checked.recipe)).toBe('master_audio');
    expect(recipeRequiresVideoAssembly(checked.recipe)).toBe(true);
    expect(recipeRuntimeSeconds(checked.recipe)).toBe(22);

    // Exact §19.2 pricing floors including 10s + 14.125s reference videos on Seedance 2.5 16:9 (8% target margin):
    const baseQuote = quoteRecipeBase(checked.recipe, 0);
    expect(baseQuote.floorKrw).toBe(11600);
    const hdQuote = quoteRecipe(checked.recipe, 0, '1080p');
    expect(hdQuote.floorKrw).toBe(28500);
    expect(price1080KrwFor(checked.recipe, 11600)).toBe(28500);

    // Refuses out-of-range segment trim bounds
    const badTrim = structuredClone(raw) as { output: { segments: Array<{ from: string; startSeconds?: number; endSeconds?: number }> } };
    badTrim.output.segments[0]!.endSeconds = 11;
    expect(parseRecipe(badTrim)).toMatchObject({ ok: false, issues: expect.arrayContaining([expect.objectContaining({ code: 'duration', step: 'part1' })]) });

    // Refuses non-audio slot in output.audio
    const badAudio = structuredClone(raw) as { output: { audio: string } };
    badAudio.output.audio = 'outfit';
    expect(parseRecipe(badAudio)).toMatchObject({ ok: false, issues: expect.arrayContaining([expect.objectContaining({ code: 'output', slot: 'outfit' })]) });

    // Refuses durationSeconds on creator image slot
    const badImageDur = structuredClone(raw) as { slots: Record<string, Record<string, unknown>> };
    badImageDur.slots.outfit!.durationSeconds = 5;
    expect(parseRecipe(badImageDur)).toMatchObject({ ok: false, issues: expect.arrayContaining([expect.objectContaining({ code: 'shape', slot: 'outfit' })]) });
  });

  async function seedMultipartTemplate(raw: Record<string, unknown>): Promise<string> {
    const checked = parseRecipe(raw);
    if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
    const recipe: Recipe = checked.recipe;

    const formatId = randomUUID();
    await h.sql.query(
      "insert into platform_formats(id,user_id,title,recipe,medium,status) values($1,$2,'Multipart MV','', 'video','draft')",
      [formatId, ADMIN_VIEWER.userId],
    );
    const entries: Array<[string, string, string, string]> = [
      [A_OUTFIT, 'image', 'image/jpeg', `${formatId}/${A_OUTFIT}.jpg`],
      [A_RABBIT, 'image', 'image/png', `${formatId}/${A_RABBIT}.png`],
      [A_ROOM, 'image', 'image/png', `${formatId}/${A_ROOM}.png`],
      [V_GUIDE1, 'video', 'video/mp4', `${formatId}/${V_GUIDE1}.mp4`],
      [V_GUIDE2, 'video', 'video/mp4', `${formatId}/${V_GUIDE2}.mp4`],
      [A_MUSIC, 'audio', 'audio/mpeg', `${formatId}/${A_MUSIC}.mp3`],
    ];
    for (const [id, kind, mime, key] of entries) {
      await store.put(key, new Uint8Array([1, 2, 3, 4]), mime);
      await h.sql.query(
        "insert into platform_format_assets(id,format_id,user_id,role,kind,storage_key,mime,bytes,sha256) values($1,$2,$3,'reference',$4,$5,$6,4,$7)",
        [id, formatId, ADMIN_VIEWER.userId, kind, key, mime, id.slice(4).padEnd(64, '0')],
      );
    }

    const templateId = randomUUID();
    const slug = `sakuranbo-test-${templateId.slice(0, 8)}`;
    await insertPrompt(h.sql, {
      id: templateId,
      slug,
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['seedance-2.5'],
      title: 'Sakuranbo Test',
      titleKo: '사쿠란보 테스트',
      promptText: 'legacy',
      textVisibility: 'hidden',
      media: null,
      useCase: ['mv'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '16:9',
      runtimeSeconds: 22,
      priceCents: 800,
      priceKrw: 11400,
      price1080Cents: 2000,
      price1080Krw: 27900,
    });
    await h.sql.query('update prompt_items set recipe = $2::jsonb where id = $1', [templateId, JSON.stringify(recipe)]);
    return slug;
  }

  it('dispatches part1 and part2 in parallel with generateAudio=false and stitches via Cloud Run mediaRenderer', async () => {
    const slug = await seedMultipartTemplate(buildTwoClipRecipe());
    const created = await createRenderJob(
      { sql: h.sql, store, mode: 'virtual' },
      ADMIN_VIEWER,
      { templateSlug: slug, aspect: '16:9', photo: PHOTO, locale: 'ko' },
    );
    expect(created).toMatchObject({ ok: true, held: false });
    if (!created.ok) return;

    const arkCreates: CreateVideoTaskInput[] = [];
    const polledIds: string[] = [];
    const taskStates = new Map<string, ArkTask>();
    let seq = 0;
    const ark: ArkClient = {
      async createVideoTask(input) {
        arkCreates.push(input);
        seq += 1;
        const id = `cgt-step-${seq}`;
        taskStates.set(id, {
          id,
          status: 'running',
          model: 'dreamina-seedance-2-5-260628',
          videoUrl: null,
          error: null,
          completionTokens: null,
          createdAt: null,
          updatedAt: null,
        });
        return { id };
      },
      async getVideoTask(taskId) {
        polledIds.push(taskId);
        return taskStates.get(taskId)!;
      },
    };

    const fetchMock = (async (url: string | URL) => {
      const s = String(url);
      return new Response(s.includes('part1') ? CLIP1_BYTES : CLIP2_BYTES, {
        headers: { 'content-type': 'video/mp4' },
      });
    }) as typeof fetch;

    const motionRequests: MotionRenderRequest[] = [];
    const mediaRenderer: MediaRendererClient = {
      async postProcess() { throw new Error('unexpected postProcess'); },
      async renderMotion(input) {
        motionRequests.push(input);
        return { bytes: STITCHED_BYTES, mime: 'video/mp4', durationMs: 321, rendererUsed: 'cloud_run' };
      },
    };

    const assets = fakeAssets();
    const deps = (overrideRenderer: MediaRendererClient | null = mediaRenderer): RenderPassDeps => ({
      sql: h.sql,
      store,
      now: NOW,
      mode: 'virtual',
      assets,
      engines: { ark, fetch: fetchMock },
      mediaRenderer: overrideRenderer,
      notifier: null,
      siteUrl: SITE,
    });

    // Pass 1: claims job, registers selfie asset ONCE, and dispatches BOTH clips in parallel with generateAudio=false
    const pass1 = await runRenderPass(deps(), { jobId: created.id });
    expect(pass1).toMatchObject({ claimed: 1, waiting: 1, succeeded: 0, failed: 0 });
    expect(assets.created).toBe(1);
    expect(arkCreates).toHaveLength(2);
    expect(arkCreates.every((c) => c.generateAudio === false)).toBe(true);
    expect(arkCreates.map((c) => c.duration ?? 0).sort((a, b) => a - b)).toEqual([10, 14]);
    expect(arkCreates.every((c) => c.resolution === '720p')).toBe(true);
    expect(arkCreates.every((c) => c.content.filter((item) => item.type === 'video_url').length === 1)).toBe(true);
    expect((await loadRenderJob(h.sql, created.id))?.providerTaskId).toBe(`${RECIPE_BATCH_TASK_PREFIX}${created.id}`);

    // Mark only Part 1 succeeded -> Pass 2 persists step-part1.mp4 and keeps waiting for Part 2
    const stateAfterPass1 = await loadJobRecipe(h.sql, created.id);
    const part1TaskId = stateAfterPass1!.state.pending!.part1!.taskId;
    const part2TaskId = stateAfterPass1!.state.pending!.part2!.taskId;
    taskStates.set(part1TaskId, {
      id: part1TaskId,
      status: 'succeeded',
      model: 'dreamina-seedance-2-5-260628',
      videoUrl: 'https://ark.test/part1.mp4',
      error: null,
      completionTokens: null,
      createdAt: null,
      updatedAt: null,
    });
    const pass2 = await runRenderPass(deps(), { limit: 0 });
    expect(pass2).toMatchObject({ waiting: 1, succeeded: 0, failed: 0 });
    const midState = await loadJobRecipe(h.sql, created.id);
    expect(Object.keys(midState?.state.steps ?? {})).toEqual(['part1']);
    expect(Object.keys(midState?.state.pending ?? {})).toEqual(['part2']);

    // Mark Part 2 succeeded -> Pass 3 polls ONLY Part 2 and calls Cloud Run renderMotion
    polledIds.length = 0;
    taskStates.set(part2TaskId, {
      id: part2TaskId,
      status: 'succeeded',
      model: 'dreamina-seedance-2-5-260628',
      videoUrl: 'https://ark.test/part2.mp4',
      error: null,
      completionTokens: null,
      createdAt: null,
      updatedAt: null,
    });
    const pass3 = await runRenderPass(deps(), { limit: 0 });
    expect(pass3).toMatchObject({ succeeded: 1, failed: 0 });
    expect(polledIds).toEqual([part2TaskId]);
    expect(motionRequests).toHaveLength(1);
    expect(motionRequests[0]).toMatchObject({
      requestId: created.id,
      aspect: '16:9',
      fps: 24,
      letterboxBlack: true,
      audioLoudness: 'reels_music_9lufs',
      outputResolution: '720p',
    });
    expect(motionRequests[0]!.clips).toEqual([
      {
        id: 'part1',
        url: `https://store.test/${created.id}/step-part1.mp4`,
        trimStartSec: 0,
        trimEndSec: 8.96,
        volume: 0,
        muted: true,
      },
      {
        id: 'part2',
        url: `https://store.test/${created.id}/step-part2.mp4`,
        trimStartSec: 0,
        trimEndSec: 13.48,
        volume: 0,
        muted: true,
      },
    ]);
    expect(motionRequests[0]!.bgm?.volume).toBe(1);
    expect(motionRequests[0]!.bgm?.url).toContain(A_MUSIC);

    const job = await loadRenderJob(h.sql, created.id);
    expect(job?.status).toBe('succeeded');
    expect(job?.resultKey).toBe(`${created.id}/result.mp4`);
    expect(new Uint8Array(await store.read(job!.resultKey!))).toEqual(STITCHED_BYTES);
    const outputs = await listJobOutputs(h.sql, created.id);
    expect(outputs).toHaveLength(1);
    expect(outputs[0]?.stepId).toBe('assembled');
    const recipeState = await loadJobRecipe(h.sql, created.id);
    expect(Object.keys(recipeState?.state.steps ?? {}).sort()).toEqual(['part1', 'part2']);
  });

  it('retries only Cloud Run stitching without regenerating ModelArk clips after transient 503', async () => {
    const slug = await seedMultipartTemplate(buildTwoClipRecipe());
    const created = await createRenderJob(
      { sql: h.sql, store, mode: 'virtual' },
      ADMIN_VIEWER,
      { templateSlug: slug, aspect: '16:9', photo: PHOTO, locale: 'ko' },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    let creates = 0;
    const ark: ArkClient = {
      async createVideoTask() {
        creates += 1;
        return { id: `cgt-retry-${creates}` };
      },
      async getVideoTask(taskId) {
        return {
          id: taskId,
          status: 'succeeded',
          model: 'dreamina-seedance-2-5-260628',
          videoUrl: `https://ark.test/${taskId}.mp4`,
          error: null,
          completionTokens: null,
          createdAt: null,
          updatedAt: null,
        };
      },
    };
    const fetchMock = (async () => new Response(CLIP1_BYTES, { headers: { 'content-type': 'video/mp4' } })) as typeof fetch;

    let stitchAttempt = 0;
    const flakyRenderer: MediaRendererClient = {
      async postProcess() { throw new Error('unused'); },
      async renderMotion() {
        stitchAttempt += 1;
        if (stitchAttempt === 1) throw new MediaRendererError('media_renderer_http_503', true, 503);
        return { bytes: STITCHED_BYTES, mime: 'video/mp4', durationMs: 250, rendererUsed: 'cloud_run' };
      },
    };

    const deps: RenderPassDeps = {
      sql: h.sql,
      store,
      now: NOW,
      mode: 'virtual',
      assets: fakeAssets(),
      engines: { ark, fetch: fetchMock },
      mediaRenderer: flakyRenderer,
      notifier: null,
      siteUrl: SITE,
    };

    // Pass 1 claims + dispatches BOTH part1 & part2 in parallel
    await runRenderPass(deps, { jobId: created.id });
    expect(creates).toBe(2);
    // Pass 2 polls both succeeded -> stitch fails with retryable 503 -> requeued!
    const pass2 = await runRenderPass(deps, { limit: 0 });
    expect(pass2.requeued).toBe(1);
    expect(creates).toBe(2);
    expect(stitchAttempt).toBe(1);

    // Pass 3 claims requeued job -> both steps saved -> calls ONLY renderMotion -> succeeds!
    const pass3 = await runRenderPass(deps, { jobId: created.id });
    expect(pass3.succeeded).toBe(1);
    expect(creates).toBe(2); // Zero extra video tasks submitted!
    expect(stitchAttempt).toBe(2);
  });

  it('fails explicitly when MEDIA_RENDERER_URL is missing rather than delivering only part2', async () => {
    const slug = await seedMultipartTemplate(buildTwoClipRecipe());
    const created = await createRenderJob(
      { sql: h.sql, store, mode: 'virtual' },
      ADMIN_VIEWER,
      { templateSlug: slug, aspect: '16:9', photo: PHOTO, locale: 'ko' },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    let creates = 0;
    const ark: ArkClient = {
      async createVideoTask() {
        creates += 1;
        return { id: `cgt-norenderer-${creates}` };
      },
      async getVideoTask(taskId) {
        return {
          id: taskId,
          status: 'succeeded',
          model: 'dreamina-seedance-2-5-260628',
          videoUrl: `https://ark.test/${taskId}.mp4`,
          error: null,
          completionTokens: null,
          createdAt: null,
          updatedAt: null,
        };
      },
    };
    const deps: RenderPassDeps = {
      sql: h.sql,
      store,
      now: NOW,
      mode: 'virtual',
      assets: fakeAssets(),
      engines: { ark, fetch: (async () => new Response(CLIP1_BYTES, { headers: { 'content-type': 'video/mp4' } })) as typeof fetch },
      mediaRenderer: null,
      notifier: null,
      siteUrl: SITE,
    };

    await runRenderPass(deps, { jobId: created.id });
    const pass2 = await runRenderPass(deps, { limit: 0 });
    expect(pass2.failed).toBe(1);
    const job = await loadRenderJob(h.sql, created.id);
    expect(job?.status).toBe('failed');
    expect(job?.errorMessage).toContain('MEDIA_RENDERER_URL');
  });

  it('validates up to 10 stitched video segments (MAX_VIDEO_SEGMENTS=10) and executes 8-clip 4:3 no-BGM foley in parallel', async () => {
    expect(MAX_VIDEO_SEGMENTS).toBe(10);

    // 8 clips (london-deadpan-umbrella 41s shape: 4+5+5+5+5+5+6+6) and 10 clips accepted; 11 clips refused
    const eightClipRaw = buildMultiClip4x3NoBgmRecipe([4, 5, 5, 5, 5, 5, 6, 6]);
    const eightChecked = parseRecipe(eightClipRaw);
    expect(eightChecked.ok, JSON.stringify(eightChecked)).toBe(true);
    if (!eightChecked.ok) return;
    expect(recipeRuntimeSeconds(eightChecked.recipe)).toBe(41);
    expect(recipeOutputAudioSlot(eightChecked.recipe)).toBeNull();
    expect(parseRecipe(buildMultiClip4x3NoBgmRecipe(Array(10).fill(4))).ok).toBe(true);
    expect(parseRecipe(buildMultiClip4x3NoBgmRecipe(Array(11).fill(4))).ok).toBe(false);

    const slug = await seedMultipartTemplate(eightClipRaw);
    const created = await createRenderJob(
      { sql: h.sql, store, mode: 'virtual' },
      ADMIN_VIEWER,
      { templateSlug: slug, aspect: '4:3', resolution: '1080p', photo: PHOTO, locale: 'ko' },
    );
    expect(created).toMatchObject({ ok: true, held: false });
    if (!created.ok) return;

    const arkCreates: CreateVideoTaskInput[] = [];
    const taskStates = new Map<string, ArkTask>();
    const polledIds: string[] = [];
    let seq = 0;
    const ark: ArkClient = {
      async createVideoTask(input) {
        arkCreates.push(input);
        seq += 1;
        const id = `cgt-london-${seq}`;
        taskStates.set(id, {
          id,
          status: 'running',
          model: 'dreamina-seedance-2-5-260628',
          videoUrl: null,
          error: null,
          completionTokens: null,
          createdAt: null,
          updatedAt: null,
        });
        return { id };
      },
      async getVideoTask(taskId) {
        polledIds.push(taskId);
        return taskStates.get(taskId)!;
      },
    };
    const motionRequests: MotionRenderRequest[] = [];
    const mediaRenderer: MediaRendererClient = {
      async postProcess() { throw new Error('unused'); },
      async renderMotion(input) {
        motionRequests.push(input);
        return { bytes: STITCHED_BYTES, mime: 'video/mp4', durationMs: 850, rendererUsed: 'cloud_run' };
      },
    };
    const assets = fakeAssets();
    const deps = (now = NOW): RenderPassDeps => ({
      sql: h.sql,
      store,
      now,
      mode: 'virtual',
      assets,
      engines: { ark, fetch: (async () => new Response(CLIP1_BYTES, { headers: { 'content-type': 'video/mp4' } })) as typeof fetch },
      mediaRenderer,
      notifier: null,
      siteUrl: SITE,
    });

    // Pass 1: dispatches all 8 clips in parallel, selfie asset registered ONCE, native foley audio kept (generateAudio not false)
    const pass1 = await runRenderPass(deps(), { jobId: created.id });
    expect(pass1).toMatchObject({ claimed: 1, waiting: 1, succeeded: 0, failed: 0 });
    expect(assets.created).toBe(1);
    expect(arkCreates).toHaveLength(8);
    expect(arkCreates.every((c) => c.ratio === '4:3')).toBe(true);
    expect(arkCreates.every((c) => c.resolution === '1080p')).toBe(true);
    expect(arkCreates.every((c) => c.generateAudio !== false)).toBe(true);

    // Staggered completion: clips 01..04 finish on Poll 1, clips 05..08 remain running
    const pendingAfterPass1 = (await loadJobRecipe(h.sql, created.id))!.state.pending!;
    expect(Object.keys(pendingAfterPass1).sort()).toEqual([
      'clip01', 'clip02', 'clip03', 'clip04', 'clip05', 'clip06', 'clip07', 'clip08',
    ]);
    for (const id of ['clip01', 'clip02', 'clip03', 'clip04']) {
      const taskId = pendingAfterPass1[id]!.taskId;
      taskStates.set(taskId, {
        ...taskStates.get(taskId)!,
        status: 'succeeded',
        videoUrl: `https://ark.test/${id}.mp4`,
      });
    }
    const poll1 = await runRenderPass(deps(), { limit: 0 });
    expect(poll1).toMatchObject({ waiting: 1, succeeded: 0, failed: 0 });
    expect(motionRequests).toHaveLength(0);
    const mid = (await loadJobRecipe(h.sql, created.id))!;
    expect(Object.keys(mid.state.steps ?? {}).sort()).toEqual(['clip01', 'clip02', 'clip03', 'clip04']);
    expect(Object.keys(mid.state.pending ?? {}).sort()).toEqual(['clip05', 'clip06', 'clip07', 'clip08']);

    // Poll 2: remaining 4 clips succeed -> polls ONLY those 4, then stitches 4:3 1080p with dialogue_14lufs and unmuted clips
    polledIds.length = 0;
    for (const id of ['clip05', 'clip06', 'clip07', 'clip08']) {
      const taskId = pendingAfterPass1[id]!.taskId;
      taskStates.set(taskId, {
        ...taskStates.get(taskId)!,
        status: 'succeeded',
        videoUrl: `https://ark.test/${id}.mp4`,
      });
    }
    const poll2 = await runRenderPass(deps(), { limit: 0 });
    expect(poll2).toMatchObject({ succeeded: 1, failed: 0 });
    expect(polledIds).toHaveLength(4);
    expect(motionRequests).toHaveLength(1);
    expect(motionRequests[0]).toMatchObject({
      requestId: created.id,
      aspect: '4:3',
      fps: 24,
      bgm: null,
      letterboxBlack: true,
      audioLoudness: 'dialogue_14lufs',
      outputResolution: '1080p',
    });
    expect(motionRequests[0]!.clips).toHaveLength(8);
    expect(motionRequests[0]!.clips.map((c) => c.id)).toEqual([
      'clip01', 'clip02', 'clip03', 'clip04', 'clip05', 'clip06', 'clip07', 'clip08',
    ]);
    expect(motionRequests[0]!.clips.every((c) => c.muted === false && c.volume === 1)).toBe(true);
    expect((await loadRenderJob(h.sql, created.id))?.status).toBe('succeeded');
  });

  it('guards Cloud Run assembly with an assemble:<ms> lease and safely retries partial dispatch / single-clip expiration', async () => {
    const slug = await seedMultipartTemplate(buildMultiClip4x3NoBgmRecipe([4, 5, 5, 5]));
    const created = await createRenderJob(
      { sql: h.sql, store, mode: 'virtual' },
      ADMIN_VIEWER,
      { templateSlug: slug, aspect: '4:3', photo: PHOTO, locale: 'ko' },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    // 1) Partial dispatch failure on clip 3 (retryable 503): clips 1,2,4 stay persisted in state.pending so retry only submits clip 3!
    let createCalls = 0;
    const taskStates = new Map<string, ArkTask>();
    const ark: ArkClient = {
      async createVideoTask() {
        createCalls += 1;
        if (createCalls === 3) {
          throw new ArkError('ServerUnavailable', 'upstream busy', 503, true);
        }
        const id = `cgt-part-${createCalls}`;
        taskStates.set(id, {
          id,
          status: 'succeeded',
          model: 'dreamina-seedance-2-5-260628',
          videoUrl: `https://ark.test/${id}.mp4`,
          error: null,
          completionTokens: null,
          createdAt: null,
          updatedAt: null,
        });
        return { id };
      },
      async getVideoTask(taskId) {
        return taskStates.get(taskId)!;
      },
    };
    let stitchCalls = 0;
    const mediaRenderer: MediaRendererClient = {
      async postProcess() { throw new Error('unused'); },
      async renderMotion() {
        stitchCalls += 1;
        return { bytes: STITCHED_BYTES, mime: 'video/mp4', durationMs: 200, rendererUsed: 'cloud_run' };
      },
    };
    const deps = (now = NOW): RenderPassDeps => ({
      sql: h.sql,
      store,
      now,
      mode: 'virtual',
      assets: fakeAssets(),
      engines: { ark, fetch: (async () => new Response(CLIP1_BYTES, { headers: { 'content-type': 'video/mp4' } })) as typeof fetch },
      mediaRenderer,
      notifier: null,
      siteUrl: SITE,
    });

    const pass1 = await runRenderPass(deps(), { jobId: created.id });
    expect(pass1.requeued).toBe(1);
    expect(createCalls).toBe(4);
    expect(Object.keys((await loadJobRecipe(h.sql, created.id))?.state.pending ?? {})).toHaveLength(3);

    // Retry pass submits ONLY the 1 failed clip (createCalls 4 -> 5), never double-billing the other 3
    const pass2 = await runRenderPass(deps(), { jobId: created.id });
    expect(pass2.waiting).toBe(1);
    expect(createCalls).toBe(5);
    expect(Object.keys((await loadJobRecipe(h.sql, created.id))?.state.pending ?? {})).toHaveLength(4);

    // 2) Active assembly lease blocks overlapping poll from double-invoking Cloud Run; expired lease takes over cleanly
    const pendingNow = (await loadJobRecipe(h.sql, created.id))!.state.pending!;
    for (const stepId of Object.keys(pendingNow)) {
      const key = `${created.id}/step-${stepId}.mp4`;
      await store.put(key, CLIP1_BYTES, 'video/mp4');
      await h.sql.query(
        `update render_job_recipes set state = jsonb_set(case when state ? 'steps' then state else state || '{"steps":{}}'::jsonb end, array['steps', $2::text], $3::jsonb, true) #- array['pending', $2::text] where render_id = $1`,
        [created.id, stepId, JSON.stringify({ key, mime: 'video/mp4', bytes: CLIP1_BYTES.byteLength, usd: 0.1 })],
      );
    }
    await h.sql.query(
      `update render_jobs set provider_task_id = $2 where id = $1`,
      [created.id, `${RECIPE_ASSEMBLE_TASK_PREFIX}${NOW.getTime()}`],
    );

    // 1 minute later: lease still active -> waiting, 0 Cloud Run calls
    const overlap = await runRenderPass(deps(new Date(NOW.getTime() + 60_000)), { limit: 0 });
    expect(overlap).toMatchObject({ waiting: 1, succeeded: 0 });
    expect(stitchCalls).toBe(0);

    // After lease expires: next poll takes over and completes stitching with 0 extra video tasks
    const takeover = await runRenderPass(
      deps(new Date(NOW.getTime() + (ASSEMBLY_LEASE_MINUTES + 1) * 60_000)),
      { limit: 0 },
    );
    expect(takeover).toMatchObject({ succeeded: 1, failed: 0 });
    expect(stitchCalls).toBe(1);
    expect(createCalls).toBe(5);
  });
});
