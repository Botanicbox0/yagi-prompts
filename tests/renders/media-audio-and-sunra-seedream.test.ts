import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ArkAsset, ArkAssetsClient } from '@/lib/ark/assets';
import type { ArkClient, CreateVideoTaskInput } from '@/lib/ark/client';
import { rewriteReferenceHandles } from '@/lib/ark/prompt';
import type { KlingClient, CreateKlingTaskInput } from '@/lib/kling/client';
import type { SeedreamClient, SeedreamGenerateInput } from '@/lib/images/seedream';
import { estimateImageUsd } from '@/lib/images/engines';
import { insertPrompt } from '@/lib/prompts/repo';
import { listJobOutputs } from '@/lib/recipes/repo';
import { parseRecipe } from '@/lib/recipes/schema';
import { RenderFailure, runImageRender, type RenderEngineDeps } from '@/lib/renders/engines';
import { runSunraImageRender, sunraBookedUsd } from '@/lib/renders/engines-sunra';
import { loadRenderJob } from '@/lib/renders/repo';
import { createRenderJob, runRenderPass, type RenderPassDeps } from '@/lib/renders/service';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { SunraError, type SunraClient } from '@/lib/sunra/client';
import {
  SUNRA_SEEDREAM_55_EDIT_ENDPOINT,
  SUNRA_SEEDREAM_55_TEXT_ENDPOINT,
  SunraSeedreamRequestError,
  seedream55Request,
  toSunraSeedreamAspect,
} from '@/lib/sunra/seedream';
import { ADMIN_VIEWER } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const PHOTO = {
  bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
  mime: 'image/jpeg' as const,
};
const OUTPUT_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x11, 0x22, 0x33, 0x44]);
const NOW = new Date('2026-12-09T16:00:00.000Z');
const SITE = 'https://twings.test';
const SHA = 'a'.repeat(64);
const AUDIO_KEY = `${SHA}.mp3`;
const AUDIO_PUBLIC_URL = `https://media.twings.app/${AUDIO_KEY}`;

function mediaWithAudio(extra: Record<string, unknown> = {}) {
  return {
    audio: {
      staging_key: 'content/prompt/upload/00000000-0000-4000-8000-000000000001.mp3',
      sha256: SHA,
      published_key: AUDIO_KEY,
      bucket: 'public-content',
      mime: 'audio/mpeg',
      ...extra,
    },
  };
}

function fakeAssets(): ArkAssetsClient {
  const asset = (id: string): ArkAsset => ({
    id,
    groupId: 'grp-audio',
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
    async createVisualValidateSession() {
      return { bytedToken: 't', h5Link: 'https://h5', callbackUrl: '' };
    },
    async getVisualValidateResult() {
      return { groupId: 'grp-audio' };
    },
    async createAsset() {
      return { id: 'asset-face-1' };
    },
    async getAsset(input: string | { id: string }) {
      return asset(typeof input === 'string' ? input : input.id);
    },
    async listAssets() {
      return [];
    },
    async listAssetGroups() {
      return [];
    },
    async deleteAsset() {},
    async createAssetGroup() {
      return { id: 'aigc-audio' };
    },
    async deleteAssetGroup() {},
  } as unknown as ArkAssetsClient;
}

describe('Task 1: reference handle normalization & prompt_items.media.audio video delivery', () => {
  it('rewrites markdown-style @[Image 1](image_1) and @[Audio 1](audio_1) alongside bare @image1/@audio1 handles', () => {
    const { text, references } = rewriteReferenceHandles(
      'Open on @[Image 1](image_1) walking in rhythm with @[Audio 1](audio_1), then cut to @image2 and @video1.',
    );
    expect(text).toBe('Open on Image 1 walking in rhythm with Audio 1, then cut to Image 2 and Video 1.');
    expect(references).toEqual({ images: [1, 2], audios: [1], videos: [1] });
  });

  let h: PromptHarness;
  let root: string;
  let store: RenderStore;
  const savedStaffFlag = process.env.TWINGS_STAFF_SUNRA_TEST;
  const savedSunraKey = process.env.SUNRA_API_KEY;

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-audio-sunra-'));
    const local = createLocalRenderStore(root);
    store = { ...local, url: async (key) => `https://store.twings.test/${key}` };
  });

  afterEach(async () => {
    if (savedStaffFlag === undefined) delete process.env.TWINGS_STAFF_SUNRA_TEST;
    else process.env.TWINGS_STAFF_SUNRA_TEST = savedStaffFlag;
    if (savedSunraKey === undefined) delete process.env.SUNRA_API_KEY;
    else process.env.SUNRA_API_KEY = savedSunraKey;
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  const passDeps = (engines: RenderEngineDeps, overrides: Partial<RenderPassDeps> = {}): RenderPassDeps => ({
    sql: h.sql,
    store,
    now: NOW,
    mode: 'virtual',
    engines,
    notifier: null,
    siteUrl: SITE,
    publicUrl: (key) => `https://media.twings.app/${key}`,
    ...overrides,
  });

  it('attaches prompt_items.media.audio to Sunra Seedance 2.5 renders and rewrites @[Audio 1](audio_1) cleanly', async () => {
    process.env.TWINGS_STAFF_SUNRA_TEST = 'on';
    process.env.SUNRA_API_KEY = 'sk-test-sunra';

    const id = randomUUID();
    const slug = `sig-piece-${id.slice(0, 8)}`;
    await insertPrompt(h.sql, {
      id,
      slug,
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['seedance-2.5'],
      title: 'The Signature Piece',
      titleKo: '시그니처 피스',
      promptText: 'Editorial fashion film featuring @[Image 1](image_1) synchronized to @[Audio 1](audio_1).',
      textVisibility: 'hidden',
      media: mediaWithAudio(),
      useCase: [],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 15,
      priceCents: 990,
      priceKrw: 12900,
    });

    const created = await createRenderJob({ sql: h.sql, store, mode: 'virtual' }, ADMIN_VIEWER, {
      templateSlug: slug,
      aspect: '9:16',
      resolution: '720p',
      photo: PHOTO,
      locale: 'ko',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const submitted: Array<{ endpoint: string; body: Record<string, unknown> }> = [];
    const sunra: SunraClient = {
      async submit(endpoint, body) {
        submitted.push({ endpoint, body });
        return { id: 'req-audio-1', endpoint };
      },
      async getTask() {
        throw new Error('unused');
      },
    };

    const report = await runRenderPass(passDeps({ sunra }), { jobId: created.id });
    expect(report).toMatchObject({ waiting: 1, failed: 0 });
    expect(submitted).toHaveLength(1);
    expect(submitted[0]!.endpoint).toBe('bytedance/seedance-2.5/reference-to-video');
    expect(submitted[0]!.body.prompt).toBe(
      'Editorial fashion film featuring @Image1 synchronized to @Audio1.',
    );
    expect(submitted[0]!.body.reference_audios).toEqual([AUDIO_PUBLIC_URL]);
    expect(submitted[0]!.body.reference_images).toEqual([`https://store.twings.test/${created.id}/input.jpg`]);
  });

  it('attaches prompt_items.media.audio as role=reference_audio on ModelArk video renders', async () => {
    delete process.env.TWINGS_STAFF_SUNRA_TEST;
    delete process.env.SUNRA_API_KEY;

    const id = randomUUID();
    const slug = `interview-${id.slice(0, 8)}`;
    await insertPrompt(h.sql, {
      id,
      slug,
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['seedance-2.0'],
      title: '90s Seoul Interview',
      titleKo: '90년대 서울 인터뷰',
      promptText: 'Handheld interview with @image1 while @audio1 plays cleanly.',
      textVisibility: 'hidden',
      media: mediaWithAudio(),
      useCase: [],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.0',
      aspectDefault: '9:16',
      runtimeSeconds: 15,
      priceCents: 690,
      priceKrw: 8900,
    });

    const created = await createRenderJob({ sql: h.sql, store, mode: 'virtual' }, ADMIN_VIEWER, {
      templateSlug: slug,
      aspect: '9:16',
      resolution: '720p',
      photo: PHOTO,
      locale: 'ko',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const arkCalls: CreateVideoTaskInput[] = [];
    const ark = {
      async createVideoTask(input: CreateVideoTaskInput) {
        arkCalls.push(input);
        return { id: 'cgt-audio-1' };
      },
      async getVideoTask() {
        throw new Error('not polled');
      },
    } as unknown as ArkClient;

    const report = await runRenderPass(passDeps({ ark }, { assets: fakeAssets() }), { jobId: created.id });
    expect(report).toMatchObject({ waiting: 1, failed: 0 });
    expect(arkCalls).toHaveLength(1);
    expect(arkCalls[0]!.content).toContainEqual({
      type: 'audio_url',
      audio_url: { url: AUDIO_PUBLIC_URL },
      role: 'reference_audio',
    });
  });

  it('skips media.audio when postProcessSpec.audio.mode === replace', async () => {
    delete process.env.TWINGS_STAFF_SUNRA_TEST;
    delete process.env.SUNRA_API_KEY;

    const replaceId = randomUUID();
    const replaceSlug = `replace-${replaceId.slice(0, 8)}`;
    await insertPrompt(h.sql, {
      id: replaceId,
      slug: replaceSlug,
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['seedance-2.5'],
      title: 'Replace Audio',
      titleKo: null,
      promptText: 'Runway walk with @image1.',
      textVisibility: 'hidden',
      media: mediaWithAudio(),
      useCase: [],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 10,
      priceCents: 690,
      priceKrw: 8900,
    });
    await h.sql.query('update prompt_items set post_process_spec = $2::jsonb where id = $1', [
      replaceId,
      JSON.stringify({
        version: 1,
        enabled: true,
        audio: { assetId: `ast_${'c'.repeat(32)}`, mode: 'replace' },
      }),
    ]);

    const replaceJob = await createRenderJob({ sql: h.sql, store, mode: 'virtual' }, ADMIN_VIEWER, {
      templateSlug: replaceSlug,
      aspect: '9:16',
      resolution: '720p',
      photo: PHOTO,
      locale: 'ko',
    });
    if (!replaceJob.ok) throw new Error(replaceJob.code);

    const arkCalls: CreateVideoTaskInput[] = [];
    const ark = {
      async createVideoTask(input: CreateVideoTaskInput) {
        arkCalls.push(input);
        return { id: 'cgt-replace-1' };
      },
      async getVideoTask() {
        throw new Error('not polled');
      },
    } as unknown as ArkClient;

    const report = await runRenderPass(passDeps({ ark }, { assets: fakeAssets() }), { jobId: replaceJob.id });
    expect(report).toMatchObject({ waiting: 1, failed: 0 });
    expect(arkCalls).toHaveLength(1);
    expect(arkCalls[0]!.generateAudio).toBe(false);
    expect(arkCalls[0]!.content.some((item) => item.type === 'audio_url')).toBe(false);
  });

  it('skips media.audio for Kling video engines which refuse audio references', async () => {
    delete process.env.TWINGS_STAFF_SUNRA_TEST;
    delete process.env.SUNRA_API_KEY;

    const klingId = randomUUID();
    const klingSlug = `kling-${klingId.slice(0, 8)}`;
    await insertPrompt(h.sql, {
      id: klingId,
      slug: klingSlug,
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['kling-omni'],
      title: 'Kling Clip',
      titleKo: null,
      promptText: 'Portrait motion of @image1.',
      textVisibility: 'hidden',
      media: mediaWithAudio(),
      useCase: [],
      featured: false,
      medium: 'video',
      engine: 'kling-omni',
      aspectDefault: '9:16',
      runtimeSeconds: 5,
      priceCents: 690,
      priceKrw: 8900,
    });

    const klingJob = await createRenderJob({ sql: h.sql, store, mode: 'virtual' }, ADMIN_VIEWER, {
      templateSlug: klingSlug,
      aspect: '9:16',
      resolution: '720p',
      photo: PHOTO,
      locale: 'ko',
    });
    if (!klingJob.ok) throw new Error(klingJob.code);

    const klingCalls: CreateKlingTaskInput[] = [];
    const kling = {
      async createVideoTask(input: CreateKlingTaskInput) {
        klingCalls.push(input);
        return { id: 'kling-1' };
      },
      async getVideoTask() {
        throw new Error('not polled');
      },
    } as unknown as KlingClient;

    const klingReport = await runRenderPass(passDeps({ kling }), { jobId: klingJob.id });
    expect(klingReport).toMatchObject({ waiting: 1, failed: 0 });
    expect(klingCalls).toHaveLength(1);
  });

  it('prefers explicit prompt_item_references audio over media.audio without duplicating', async () => {
    process.env.TWINGS_STAFF_SUNRA_TEST = 'on';
    process.env.SUNRA_API_KEY = 'sk-test-sunra';

    const id = randomUUID();
    const slug = `explicit-audio-${id.slice(0, 8)}`;
    await insertPrompt(h.sql, {
      id,
      slug,
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['seedance-2.5'],
      title: 'Explicit Ref Audio',
      titleKo: null,
      promptText: 'Scene with @image1 and @audio1.',
      textVisibility: 'hidden',
      media: mediaWithAudio(),
      useCase: [],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 10,
      priceCents: 690,
      priceKrw: 8900,
    });
    const assetId = `ast_${'b'.repeat(32)}`;
    const storageKey = `${id}/${assetId}.mp3`;
    await h.sql.query(
      `insert into studio_reference_assets (id, kind, role, label, storage_key, mime, bytes, sha256, contains_person, reusable)
       values ($1, 'audio', 'audio', 'BGM', $2, 'audio/mpeg', 12000, $3, false, true)`,
      [assetId, storageKey, 'b'.repeat(64)],
    );
    await h.sql.query(
      `insert into prompt_item_references (prompt_id, asset_id, position, slot_key, mode, usage_note)
       values ($1, $2, 1, 'audio_1', 'reference', '')`,
      [id, assetId],
    );

    const created = await createRenderJob({ sql: h.sql, store, mode: 'virtual' }, ADMIN_VIEWER, {
      templateSlug: slug,
      aspect: '9:16',
      resolution: '720p',
      photo: PHOTO,
      locale: 'ko',
    });
    if (!created.ok) throw new Error(created.code);

    const submitted: Array<{ endpoint: string; body: Record<string, unknown> }> = [];
    const sunra: SunraClient = {
      async submit(endpoint, body) {
        submitted.push({ endpoint, body });
        return { id: 'req-explicit-1', endpoint };
      },
      async getTask() {
        throw new Error('unused');
      },
    };

    const report = await runRenderPass(passDeps({ sunra }), { jobId: created.id });
    expect(report).toMatchObject({ waiting: 1, failed: 0 });
    expect(submitted[0]!.body.reference_audios).toEqual([`https://store.twings.test/${storageKey}`]);
  });
});

describe('Task 2: personal Seedream 5.5 on Sunra API', () => {
  it('builds text-to-image and image-editing requests, maps 4:5 -> 3:4, and validates references', () => {
    expect(toSunraSeedreamAspect('4:5')).toBe('3:4');
    expect(toSunraSeedreamAspect('3:4')).toBe('3:4');
    expect(toSunraSeedreamAspect('9:16')).toBe('9:16');

    expect(seedream55Request({ prompt: 'Editorial bride', aspect: '4:5' })).toEqual({
      endpoint: SUNRA_SEEDREAM_55_TEXT_ENDPOINT,
      body: {
        prompt: 'Editorial bride',
        aspect_ratio: '3:4',
        resolution: '2K',
        output_format: 'jpeg',
      },
    });

    expect(
      seedream55Request({
        prompt: 'Editorial bride from Image 1',
        aspect: '3:4',
        images: ['https://store.twings.test/selfie.jpg'],
      }),
    ).toEqual({
      endpoint: SUNRA_SEEDREAM_55_EDIT_ENDPOINT,
      body: {
        prompt: 'Editorial bride from Image 1',
        aspect_ratio: '3:4',
        resolution: '2K',
        output_format: 'jpeg',
        images: ['https://store.twings.test/selfie.jpg'],
      },
    });

    expect(() => seedream55Request({ prompt: '   ', aspect: '3:4' })).toThrow(SunraSeedreamRequestError);
    expect(() =>
      seedream55Request({
        prompt: 'Too many refs',
        aspect: '3:4',
        images: Array.from({ length: 11 }, (_, i) => `https://store.twings.test/${i}.jpg`),
      }),
    ).toThrow(SunraSeedreamRequestError);
    expect(() =>
      seedream55Request({ prompt: 'Asset ref', aspect: '3:4', images: ['asset://abc'] }),
    ).toThrow(SunraSeedreamRequestError);
    expect(() =>
      seedream55Request({ prompt: 'Data ref denied by default', aspect: '3:4', images: ['data:image/jpeg;base64,AAAA'] }),
    ).toThrow(SunraSeedreamRequestError);
    expect(
      seedream55Request({
        prompt: 'Data ref allowed in test',
        aspect: '3:4',
        images: ['data:image/jpeg;base64,AAAA'],
        allowDataUrls: true,
      }).endpoint,
    ).toBe(SUNRA_SEEDREAM_55_EDIT_ENDPOINT);
  });

  it('requires SUNRA_API_KEY (not ARK_API_KEY) and polls queueStatus -> queueResult -> download', async () => {
    await expect(
      runSunraImageRender(
        {
          engine: 'seedream-5.5',
          prompt: 'Bridal portrait',
          aspect: '3:4',
          photo: null,
          references: [{ kind: 'url', url: 'https://store.twings.test/selfie.jpg' }],
        },
        {},
        {},
      ),
    ).rejects.toMatchObject({ code: 'no_engine_key', retryable: false });

    let polls = 0;
    const sunra: SunraClient = {
      async submit(endpoint, body) {
        expect(endpoint).toBe(SUNRA_SEEDREAM_55_EDIT_ENDPOINT);
        expect(body.images).toEqual(['https://store.twings.test/selfie.jpg']);
        return { id: 'req-img-1', endpoint };
      },
      async queueStatus() {
        polls += 1;
        if (polls === 1) return { status: 'IN_QUEUE', success: null, error: null, billingUsd: null };
        if (polls === 2) return { status: 'IN_PROGRESS', success: null, error: null, billingUsd: null };
        return { status: 'COMPLETED', success: true, error: null, billingUsd: 0.043 };
      },
      async queueResult() {
        return {
          files: [{ url: 'https://cdn.sunra.test/bridal-1.jpg', contentType: 'image/jpeg' }],
          billingUsd: 0.043,
          units: null,
          draftTaskId: null,
          durationSeconds: null,
          error: null,
        };
      },
      async getTask() {
        throw new Error('unused');
      },
    };
    const doFetch = (async () =>
      new Response(OUTPUT_JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } })) as typeof fetch;

    const out = await runImageRender(
      {
        engine: 'seedream-5.5',
        prompt: 'Bridal portrait',
        aspect: '3:4',
        photo: null,
        references: [{ kind: 'url', url: 'https://store.twings.test/selfie.jpg' }],
      },
      { sunra, fetch: doFetch, sunraImagePollIntervalMs: 0 },
    );

    expect(polls).toBe(3);
    expect(out.provider).toBe('sunra');
    expect(out.mime).toBe('image/jpeg');
    expect(out.costSource).toBe('provider_usage');
    expect(out.costUsd).toBe(sunraBookedUsd(0.043));
    expect(Array.from(out.bytes)).toEqual(Array.from(OUTPUT_JPEG));
  });

  it('books estimated cost with 1.05x fee when Sunra omits billing, opens circuit on 402, and leaves seedream-5.0-lite on ModelArk', async () => {
    const sunraNoBilling: SunraClient = {
      async submit(endpoint) {
        return { id: 'req-est-1', endpoint };
      },
      async queueStatus() {
        return { status: 'COMPLETED', success: true, error: null, billingUsd: null };
      },
      async queueResult() {
        return {
          files: [{ url: 'https://cdn.sunra.test/est.jpg', contentType: 'image/jpeg' }],
          billingUsd: null,
          units: null,
          draftTaskId: null,
          durationSeconds: null,
          error: null,
        };
      },
      async getTask() {
        throw new Error('unused');
      },
    };
    const doFetch = (async () =>
      new Response(OUTPUT_JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } })) as typeof fetch;

    const estOut = await runSunraImageRender(
      {
        engine: 'seedream-5.5',
        prompt: 'Portrait',
        aspect: '3:4',
        photo: null,
        references: [{ kind: 'url', url: 'https://store.twings.test/selfie.jpg' }],
      },
      { sunra: sunraNoBilling, fetch: doFetch, sunraImagePollIntervalMs: 0 },
    );
    expect(estOut.costSource).toBe('estimate');
    expect(estOut.costUsd).toBe(sunraBookedUsd(estimateImageUsd('seedream-5.5', 1)));

    const circuits: Array<{ state: string; reason: string }> = [];
    const sunra402: SunraClient = {
      async submit() {
        throw new SunraError('INSUFFICIENT_CREDIT', 'insufficient credit', 402, false);
      },
      async queueStatus() {
        throw new Error('unused');
      },
      async queueResult() {
        throw new Error('unused');
      },
      async getTask() {
        throw new Error('unused');
      },
    };
    await expect(
      runSunraImageRender(
        {
          engine: 'seedream-5.5',
          prompt: 'Portrait',
          aspect: '3:4',
          photo: null,
          references: [{ kind: 'url', url: 'https://store.twings.test/selfie.jpg' }],
        },
        {
          sunra: sunra402,
          onSunraCircuit: async (state, reason) => {
            circuits.push({ state, reason });
          },
        },
      ),
    ).rejects.toMatchObject({ code: 'engine_access', retryable: false });
    expect(circuits).toHaveLength(1);
    expect(circuits[0]!.state).toBe('open_insufficient_hold');

    const liteCalls: SeedreamGenerateInput[] = [];
    const seedream = {
      async generate(input: SeedreamGenerateInput) {
        liteCalls.push(input);
        return {
          model: 'seedream-5-0-260128',
          images: [{ url: null, b64: Buffer.from(OUTPUT_JPEG).toString('base64'), size: '1776x2368', outputFormat: 'jpeg' }],
          usage: null,
        };
      },
    } as SeedreamClient;

    const liteOut = await runImageRender(
      { engine: 'seedream-5.0-lite', prompt: 'Lite portrait', aspect: '3:4', photo: PHOTO },
      { seedream },
    );
    expect(liteOut.provider).toBe('modelark');
    expect(liteCalls).toHaveLength(1);
  });

  it('rejects bytes references in production mode when no fake client is injected and refuses asset://', async () => {
    await expect(
      runSunraImageRender(
        { engine: 'seedream-5.5', prompt: 'Portrait', aspect: '3:4', photo: PHOTO },
        {},
        { SUNRA_API_KEY: 'sk-live-test' },
      ),
    ).rejects.toBeInstanceOf(RenderFailure);

    await expect(
      runSunraImageRender(
        { engine: 'seedream-5.5', prompt: 'Portrait', aspect: '3:4', photo: null, assetId: 'asset-1' },
        {
          sunra: {
            async submit() {
              throw new Error('should not submit');
            },
            async queueStatus() {
              throw new Error('should not poll');
            },
            async queueResult() {
              throw new Error('should not fetch');
            },
            async getTask() {
              throw new Error('unused');
            },
          },
        },
      ),
    ).rejects.toMatchObject({ code: 'engine_error', retryable: false });
  });

  describe('end-to-end PGlite render pass for legacy seedream-5.0-pro 5-shot bridal recipe', () => {
    let h: PromptHarness;
    let root: string;
    let store: RenderStore;

    beforeEach(async () => {
      h = await promptHarness();
      root = await mkdtemp(join(tmpdir(), 'twings-bridal-sunra-'));
      const local = createLocalRenderStore(root);
      store = { ...local, url: async (key) => `https://store.twings.test/${key}` };
    });

    afterEach(async () => {
      await h.close();
      await rm(root, { recursive: true, force: true });
    });

    it('normalizes legacy seedream-5.0-pro recipe to seedream-5.5, renders all 5 shots via Sunra without ARK_API_KEY, and stores 5 outputs', async () => {
      const legacyRecipe = {
        version: 2,
        slots: { selfie: { kind: 'image', source: 'user', required: true } },
        steps: Array.from({ length: 5 }, (_, i) => ({
          id: `shot${i + 1}`,
          kind: 'image',
          engine: 'seedream-5.0-pro',
          inputs: ['selfie'],
          prompt: `Bridal editorial shot ${i + 1} featuring {{selfie}}.`,
          params: { aspect: '3:4' },
        })),
        output: { frames: ['shot1', 'shot2', 'shot3', 'shot4', 'shot5'] },
      };
      const parsed = parseRecipe(legacyRecipe);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const id = randomUUID();
      const slug = `bridal-${id.slice(0, 8)}`;
      await insertPrompt(h.sql, {
        id,
        slug,
        source: 'yagi',
        authorId: null,
        authorHandle: null,
        status: 'published',
        publishedAt: 'now',
        models: ['seedream-5.5'],
        title: 'Bridal Editorial 5 Shots',
        titleKo: '브라이덜 에디토리얼 5컷',
        promptText: 'Bridal editorial 5-shot set',
        textVisibility: 'hidden',
        media: null,
        useCase: [],
        featured: false,
        medium: 'image',
        engine: 'seedream-5.0-pro',
        aspectDefault: '3:4',
        runtimeSeconds: null,
        priceCents: 390,
        priceKrw: 4900,
      });
      await h.sql.query('update prompt_items set recipe = $2::jsonb where id = $1', [
        id,
        JSON.stringify(legacyRecipe),
      ]);

      const created = await createRenderJob({ sql: h.sql, store, mode: 'virtual' }, ADMIN_VIEWER, {
        templateSlug: slug,
        aspect: '3:4',
        photo: PHOTO,
        locale: 'ko',
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const submitted: Array<{ endpoint: string; body: Record<string, unknown> }> = [];
      let counter = 0;
      const sunra: SunraClient = {
        async submit(endpoint, body) {
          counter += 1;
          submitted.push({ endpoint, body });
          return { id: `req-shot-${counter}`, endpoint };
        },
        async queueStatus() {
          return { status: 'COMPLETED', success: true, error: null, billingUsd: 0.043 };
        },
        async queueResult(reqId) {
          return {
            files: [{ url: `https://cdn.sunra.test/${reqId}.jpg`, contentType: 'image/jpeg' }],
            billingUsd: 0.043,
            units: null,
            draftTaskId: null,
            durationSeconds: null,
            error: null,
          };
        },
        async getTask() {
          throw new Error('unused');
        },
      };
      const doFetch = (async () =>
        new Response(OUTPUT_JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } })) as typeof fetch;

      const report = await runRenderPass(
        {
          sql: h.sql,
          store,
          now: NOW,
          mode: 'virtual',
          engines: { ark: null, seedream: null, sunra, fetch: doFetch, sunraImagePollIntervalMs: 0 },
          notifier: null,
          siteUrl: SITE,
        },
        { jobId: created.id },
      );

      expect(report).toMatchObject({ succeeded: 1, failed: 0 });
      expect(submitted).toHaveLength(5);
      for (const call of submitted) {
        expect(call.endpoint).toBe(SUNRA_SEEDREAM_55_EDIT_ENDPOINT);
        expect(call.body.images).toEqual([`https://store.twings.test/${created.id}/input.jpg`]);
        expect(call.body.aspect_ratio).toBe('3:4');
        expect(call.body.resolution).toBe('2K');
      }
      const job = (await loadRenderJob(h.sql, created.id))!;
      expect(job).toMatchObject({ status: 'succeeded', provider: 'sunra', engine: 'seedream-5.5' });
      expect(job.costUsd).toBeCloseTo(sunraBookedUsd(0.043) * 5, 3);
      const outputs = await listJobOutputs(h.sql, created.id);
      expect(outputs.map((o) => o.key)).toEqual([
        `${created.id}/result.jpg`,
        `${created.id}/result-2.jpg`,
        `${created.id}/result-3.jpg`,
        `${created.id}/result-4.jpg`,
        `${created.id}/result-5.jpg`,
      ]);
    });

    it('renders a single-image seedream-5.5 template at 4:5 via Sunra (mapped to 3:4) with signed HTTPS photo URL', async () => {
      const id = randomUUID();
      const slug = `single-sd55-${id.slice(0, 8)}`;
      await insertPrompt(h.sql, {
        id,
        slug,
        source: 'yagi',
        authorId: null,
        authorHandle: null,
        status: 'published',
        publishedAt: 'now',
        models: ['seedream-5.5'],
        title: 'Editorial Portrait',
        titleKo: '에디토리얼 포트레이트',
        promptText: 'Editorial portrait of @image1 by a studio window.',
        textVisibility: 'hidden',
        media: null,
        useCase: [],
        featured: false,
        medium: 'image',
        engine: 'seedream-5.5',
        aspectDefault: '4:5',
        runtimeSeconds: null,
        priceCents: 290,
        priceKrw: 3900,
      });

      const created = await createRenderJob({ sql: h.sql, store, mode: 'virtual' }, ADMIN_VIEWER, {
        templateSlug: slug,
        aspect: '4:5',
        photo: PHOTO,
        locale: 'ko',
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const submitted: Array<{ endpoint: string; body: Record<string, unknown> }> = [];
      const sunra: SunraClient = {
        async submit(endpoint, body) {
          submitted.push({ endpoint, body });
          return { id: 'req-single-1', endpoint };
        },
        async queueStatus() {
          return { status: 'COMPLETED', success: true, error: null, billingUsd: 0.043 };
        },
        async queueResult() {
          return {
            files: [{ url: 'https://cdn.sunra.test/single.jpg', contentType: 'image/jpeg' }],
            billingUsd: 0.043,
            units: null,
            draftTaskId: null,
            durationSeconds: null,
            error: null,
          };
        },
        async getTask() {
          throw new Error('unused');
        },
      };
      const doFetch = (async () =>
        new Response(OUTPUT_JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } })) as typeof fetch;

      const report = await runRenderPass(
        {
          sql: h.sql,
          store,
          now: NOW,
          mode: 'virtual',
          engines: { ark: null, seedream: null, sunra, fetch: doFetch, sunraImagePollIntervalMs: 0 },
          notifier: null,
          siteUrl: SITE,
        },
        { jobId: created.id },
      );

      expect(report).toMatchObject({ succeeded: 1, failed: 0 });
      expect(submitted).toHaveLength(1);
      expect(submitted[0]!.endpoint).toBe(SUNRA_SEEDREAM_55_EDIT_ENDPOINT);
      expect(submitted[0]!.body.aspect_ratio).toBe('3:4');
      expect(submitted[0]!.body.images).toEqual([`https://store.twings.test/${created.id}/input.jpg`]);
      expect((await loadRenderJob(h.sql, created.id))!).toMatchObject({ status: 'succeeded', provider: 'sunra' });
    });
  });
});
