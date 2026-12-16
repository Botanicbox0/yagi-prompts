import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ArkAssetsClient } from '@/lib/ark/assets';
import type { ArkClient, ArkTask } from '@/lib/ark/client';
import { savePromptPostProcessSpec } from '@/lib/prompts/repo';
import { loadPostProcessRun, type MediaRendererClient } from '@/lib/renders/media-renderer-client';
import {
  PostProcessSpecSchema,
  PostProcessVoiceOverlaySchema,
  computeSafeZoneBox,
  emptyPostProcessSpec,
  hasActivePostProcess,
  parsePostProcessSpecJson,
  validatePostProcessSpec,
} from '@/lib/renders/post-process-contract';
import type { SunraClient } from '@/lib/sunra/client';
import { buildSunraTtsInput, sunraTtsEndpoint } from '@/lib/sunra/tts';
// @ts-expect-error -- JS FFmpeg filter builder in services/media-renderer has no .d.ts
import { buildPostProcessFfmpegArgs } from '../../services/media-renderer/render-ffmpeg.mjs';
import { createRenderJob, runRenderPass, type RenderPassDeps } from '@/lib/renders/service';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { storeStudioReferenceBytes } from '@/lib/renders/studio-references';
import { ADMIN_VIEWER } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const VIDEO_TEMPLATE = 'neon-alley-dolly';
const RAW_MP4_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 1, 2, 3, 4]);
const PROCESSED_MP4_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 9, 8, 7, 6, 5, 4]);

async function makePngBytes(): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: 16, height: 16, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0.9 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

function fakeAssets(): ArkAssetsClient {
  return {
    async createVisualValidateSession(input) {
      return { bytedToken: 'tok', h5Link: 'https://h5.test/x', callbackUrl: input.callbackUrl };
    },
    async getVisualValidateResult() {
      return { groupId: 'grp-1' };
    },
    async createAsset() {
      return { id: 'asset-1' };
    },
    async getAsset() {
      return {
        id: 'asset-1',
        groupId: 'grp-1',
        status: 'Active',
        createdAt: '2026-09-10T00:00:00Z',
        lastInferenceAt: null,
        assetType: 'Image',
        name: '',
        url: 'https://store.test/photo.jpg',
        updatedAt: '2026-09-10T00:00:00Z',
        projectName: 'default',
        moderation: { strategy: 'Default' },
      };
    },
    async listAssets() {
      return [];
    },
    async listAssetGroups() {
      return [];
    },
    async deleteAsset() {},
    async createAssetGroup() {
      return { id: 'group-aigc-fake' };
    },
    async deleteAssetGroup() {},
  };
}

describe('PostProcess contract & safe-zone calibration', () => {
  it('computes 9:16 1080x1920 safe zone matching TWINGS-SOTA-BRIDGE §2-1', () => {
    const safe = computeSafeZoneBox(1080, 1920);
    expect(safe).toEqual({
      left: 130,
      right: 950,
      top: 250,
      bottom: 1440,
      safeWidth: 820,
      safeHeight: 1190,
    });
  });

  it('validates schema, logo asset guards, and hyperframes html guard', () => {
    expect(parsePostProcessSpecJson('  ')).toBeNull();
    expect(parsePostProcessSpecJson('{bad')).toMatchObject({ ok: false });

    const base = emptyPostProcessSpec();
    expect(PostProcessSpecSchema.parse(base).enabled).toBe(false);

    const logoId = `ast_${'f'.repeat(32)}`;
    const withLogo = {
      ...base,
      enabled: true,
      logo: {
        assetId: logoId,
        position: 'bottom_center' as const,
        widthPct: 18,
        opacity: 0.9,
        timing: 'ending' as const,
        endingSeconds: 2.5,
        fadeInSec: 0.35,
      },
    };
    expect(validatePostProcessSpec(withLogo, { id: logoId, kind: 'image', containsPerson: false })).toEqual({ ok: true });
    expect(validatePostProcessSpec(withLogo, { id: logoId, kind: 'video', containsPerson: false }).ok).toBe(false);
    expect(validatePostProcessSpec(withLogo, { id: logoId, kind: 'image', containsPerson: true }).ok).toBe(false);
    expect(
      validatePostProcessSpec(
        { ...base, enabled: true, renderer: 'ffmpeg', motionTemplateHtml: '<div>hi</div>' },
        null,
      ).ok,
    ).toBe(false);

    const audioId = `ast_${'a'.repeat(32)}`;
    const withAudio = {
      ...base,
      enabled: true,
      audio: {
        assetId: audioId,
        mode: 'replace' as const,
        volume: 1,
        originalVolume: 0.2,
        startSec: 0,
        fadeOutSec: 0.5,
      },
    };
    expect(hasActivePostProcess(withAudio)).toBe(true);
    expect(validatePostProcessSpec(withAudio, null, { id: audioId, kind: 'audio' })).toEqual({ ok: true });
    expect(validatePostProcessSpec(withAudio, null, null).ok).toBe(false);
    expect(validatePostProcessSpec(withAudio, null, { id: audioId, kind: 'image' }).ok).toBe(false);

    // v6 off-lip voiceOverlays schema, overlap guard & FFmpeg warm_close_mic filtergraph
    const parsedVoice = PostProcessVoiceOverlaySchema.parse({
      id: 'ko_pv_1',
      startSec: 12.375,
      endSec: 14.333,
      text: '언니, 딱 한 입만. 응?',
      voiceName: 'Sarah',
    });
    expect(parsedVoice.voiceModel).toBe('elevenlabs-tts');
    expect(parsedVoice.eqPreset).toBe('warm_close_mic');
    expect(parsedVoice.replaceWithRoomBed).toBe(true);

    expect(
      PostProcessVoiceOverlaySchema.safeParse({
        id: 'bad_win',
        startSec: 14.5,
        endSec: 14.0,
        text: 'bad',
        voiceName: 'Sarah',
      }).success,
    ).toBe(false);

    const withVoices = {
      ...base,
      enabled: true,
      voiceOverlays: [
        parsedVoice,
        {
          id: 'ko_pv_2',
          startSec: 16.167,
          endSec: 18.042,
          text: '배는 원래 따로거든.',
          voiceModel: 'minimax-tts' as const,
          voiceName: 'Lively_Girl',
          eqPreset: 'warm_close_mic' as const,
          replaceWithRoomBed: true,
        },
      ],
    };
    expect(hasActivePostProcess(withVoices)).toBe(true);
    expect(validatePostProcessSpec(withVoices)).toEqual({ ok: true });
    expect(
      validatePostProcessSpec({
        ...withVoices,
        voiceOverlays: [
          parsedVoice,
          { ...parsedVoice, id: 'ko_pv_overlap', startSec: 13.5, endSec: 15.0 },
        ],
      }).ok,
    ).toBe(false);
    expect(
      validatePostProcessSpec({
        ...withVoices,
        voiceOverlays: [
          parsedVoice,
          { ...parsedVoice, startSec: 16.0, endSec: 18.0 },
        ],
      }).ok,
    ).toBe(false);

    expect(sunraTtsEndpoint('elevenlabs-tts')).toBe('elevenlabs/multilingual-v2/text-to-speech');
    expect(sunraTtsEndpoint('minimax-tts')).toBe('minimax/speech-2.8-hd/text-to-speech');
    expect(buildSunraTtsInput({ text: 'hi', voiceModel: 'elevenlabs-tts', voiceName: 'Sarah' })).toEqual({
      text: 'hi',
      voice: 'Sarah',
    });
    expect(buildSunraTtsInput({ text: 'hi', voiceModel: 'minimax-tts', voiceName: 'Lively_Girl' })).toMatchObject({
      text: 'hi',
      voice_id: 'Lively_Girl',
    });

    const ffmpegArgs: string[] = buildPostProcessFfmpegArgs({
      sourcePath: '/tmp/source.mp4',
      logoPath: null,
      audioPath: null,
      voiceOverlayEntries: [
        {
          id: 'ko_pv_1',
          path: '/tmp/vo_0.audio',
          startSec: 12.375,
          endSec: 14.333,
          eqPreset: 'warm_close_mic',
          replaceWithRoomBed: true,
          durationSec: 2.2,
        },
      ],
      outputPath: '/tmp/out.mp4',
      spec: { ...withVoices, audioLoudness: 'dialogue_14lufs' },
      width: 1280,
      height: 720,
      durationSec: 18.04,
      hasAudio: true,
    });
    const fcIndex = ffmpegArgs.indexOf('-filter_complex');
    expect(fcIndex).toBeGreaterThan(-1);
    const fc = ffmpegArgs[fcIndex + 1]!;
    expect(fc).toContain('highpass=f=90');
    expect(fc).toContain('lowpass=f=9800');
    expect(fc).toContain('equalizer=f=4200:t=q:w=1.2:g=-2.5');
    expect(fc).toContain('equalizer=f=240:t=q:w=1.0:g=1.5');
    expect(fc).toContain('atempo=');
    expect(fc).toContain('adelay=12410|12410');
    expect(fc).toContain('between(t\\,12.375\\,14.333)');
    expect(fc).toContain('loudnorm=I=-14.0:TP=-1.0:LRA=7');
  });
});

describe('Render service post-process integration (finish)', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;
  let templateId: string;

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-post-process-'));
    store = createLocalRenderStore(root);
    templateId = (await h.sql.query<{ id: string }>('select id from prompt_items where slug = $1', [VIDEO_TEMPLATE])).rows[0]!.id;
    await h.sql.query(`insert into identity_groups (user_id, status, group_id, verified_at) values ($1, 'active', 'grp-1', now())`, [
      ADMIN_VIEWER.userId,
    ]);
  });

  afterEach(async () => {
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  it('runs Cloud Run mediaRenderer in finish(), stores raw clip + final processed result, and records succeeded telemetry', async () => {
    const png = await makePngBytes();
    const logo = await storeStudioReferenceBytes(h.sql, store, {
      label: 'Yagi Logo',
      role: 'logo',
      reusable: true,
      bytes: png,
      createdBy: ADMIN_VIEWER.userId,
    });
    if (!logo.ok) throw new Error(logo.code);

    await savePromptPostProcessSpec(h.sql, templateId, {
      version: 1,
      enabled: true,
      renderer: 'ffmpeg',
      letterboxBlack: true,
      audioLoudness: 'reels_music_9lufs',
      logo: {
        assetId: logo.asset.id,
        position: 'bottom_center',
        widthPct: 18,
        opacity: 0.92,
        timing: 'ending',
        endingSeconds: 2.5,
        fadeInSec: 0.35,
      },
      subtitles: [
        {
          id: 'sub-1',
          text: '야기 스튜디오',
          startSec: 0.3,
          endSec: 2.8,
          position: 'safe_bottom',
          style: 'clean_sans',
          animation: 'fade',
        },
      ],
      motionTemplateHtml: null,
    });

    const renderStore: RenderStore = {
      ...store,
      url: async (key) => `https://r2.example.test/${key}`,
    };

    const created = await createRenderJob(
      { sql: h.sql, store: renderStore, mode: 'liveness' },
      ADMIN_VIEWER,
      { templateSlug: VIDEO_TEMPLATE, aspect: '9:16', photo: { bytes: png, mime: 'image/png' }, locale: 'ko' },
    );
    if (!created.ok) throw new Error(created.code);

    let done = false;
    const ark: ArkClient = {
      async createVideoTask() {
        return { id: 'cgt-pp-test' };
      },
      async getVideoTask(): Promise<ArkTask> {
        return {
          id: 'cgt-pp-test',
          model: 'seedance-2.0',
          status: done ? 'succeeded' : 'running',
          videoUrl: done ? 'https://ark.example.test/raw.mp4' : null,
          error: null,
          completionTokens: 1200,
          createdAt: '2026-09-10T00:00:00Z',
          updatedAt: '2026-09-10T00:00:00Z',
        };
      },
    };

    const calls: Array<{ sourceUrl: string; logoUrl?: string | null }> = [];
    const fakeRenderer: MediaRendererClient = {
      async postProcess(input) {
        calls.push({ sourceUrl: input.sourceUrl, logoUrl: input.logoUrl });
        return { bytes: PROCESSED_MP4_BYTES, mime: 'video/mp4', durationMs: 420, rendererUsed: 'cloud_run' };
      },
      async renderMotion() {
        throw new Error('unused');
      },
    };

    const deps: RenderPassDeps = {
      sql: h.sql,
      store: renderStore,
      assets: fakeAssets(),
      siteUrl: 'https://twings.test',
      mode: 'liveness',
      notifier: null,
      mediaRenderer: fakeRenderer,
      engines: {
        ark,
        fetch: async () =>
          new Response(RAW_MP4_BYTES, { status: 200, headers: { 'Content-Type': 'video/mp4' } }),
      },
    };

    // Pass 1: dispatch
    await runRenderPass(deps, { jobId: created.id });
    // Pass 2: poll succeeded -> finish() + postProcess
    done = true;
    const second = await runRenderPass(deps, { jobId: created.id });
    expect(second).toMatchObject({ succeeded: 1, failed: 0 });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.sourceUrl).toBe(`https://r2.example.test/${created.id}/raw-result.mp4`);
    expect(calls[0]!.logoUrl).toBe(`https://r2.example.test/${logo.asset.storageKey}`);

    const rawBytes = await renderStore.read(`${created.id}/raw-result.mp4`);
    const finalBytes = await renderStore.read(`${created.id}/result.mp4`);
    expect(rawBytes).toEqual(RAW_MP4_BYTES);
    expect(finalBytes).toEqual(PROCESSED_MP4_BYTES);

    const runRow = await loadPostProcessRun(h.sql, created.id);
    expect(runRow).toMatchObject({
      renderId: created.id,
      status: 'succeeded',
      renderer: 'cloud_run',
      durationMs: 420,
    });
  });

  it('gracefully skips post-process and preserves raw video when MEDIA_RENDERER_URL is unset', async () => {
    const prevUrl = process.env.MEDIA_RENDERER_URL;
    delete process.env.MEDIA_RENDERER_URL;
    try {
      const png = await makePngBytes();
      await savePromptPostProcessSpec(h.sql, templateId, {
        ...emptyPostProcessSpec(),
        enabled: true,
        audioLoudness: 'reels_music_9lufs',
      });

      const renderStore: RenderStore = {
        ...store,
        url: async (key) => `https://r2.example.test/${key}`,
      };

      const created = await createRenderJob(
        { sql: h.sql, store: renderStore, mode: 'liveness' },
        ADMIN_VIEWER,
        { templateSlug: VIDEO_TEMPLATE, aspect: '9:16', photo: { bytes: png, mime: 'image/png' }, locale: 'ko' },
      );
      if (!created.ok) throw new Error(created.code);

      let done = false;
      const ark: ArkClient = {
        async createVideoTask() {
          return { id: 'cgt-pp-skip' };
        },
        async getVideoTask(): Promise<ArkTask> {
          return {
            id: 'cgt-pp-skip',
            model: 'seedance-2.0',
            status: done ? 'succeeded' : 'running',
            videoUrl: done ? 'https://ark.example.test/raw.mp4' : null,
            error: null,
            completionTokens: 1000,
            createdAt: '2026-09-10T00:00:00Z',
            updatedAt: '2026-09-10T00:00:00Z',
          };
        },
      };

      const deps: RenderPassDeps = {
        sql: h.sql,
        store: renderStore,
        assets: fakeAssets(),
        siteUrl: 'https://twings.test',
        mode: 'liveness',
        notifier: null,
        engines: {
          ark,
          fetch: async () =>
            new Response(RAW_MP4_BYTES, { status: 200, headers: { 'Content-Type': 'video/mp4' } }),
        },
      };

      await runRenderPass(deps, { jobId: created.id });
      done = true;
      const second = await runRenderPass(deps, { jobId: created.id });
      expect(second).toMatchObject({ succeeded: 1, failed: 0 });

      const finalBytes = await renderStore.read(`${created.id}/result.mp4`);
      expect(finalBytes).toEqual(RAW_MP4_BYTES);

      const runRow = await loadPostProcessRun(h.sql, created.id);
      expect(runRow).toMatchObject({
        renderId: created.id,
        status: 'skipped',
      });
    } finally {
      if (prevUrl !== undefined) process.env.MEDIA_RENDERER_URL = prevUrl;
    }
  });

  it('passes audioUrl, sets generateAudio:false on replace mode, and runs post-process inside finishRecipe()', async () => {
    const png = await makePngBytes();
    const mp3Header = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 10, 0xff, 0xfb, 0x90, 0x64]);
    const bgm = await storeStudioReferenceBytes(h.sql, store, {
      label: 'BGM Track',
      role: 'audio',
      reusable: true,
      bytes: mp3Header,
      createdBy: ADMIN_VIEWER.userId,
      clientDurationSeconds: 95,
    });
    if (!bgm.ok) throw new Error(bgm.code);

    const recipe = {
      version: 2,
      slots: {
        selfie: { kind: 'image', source: 'user', required: true },
      },
      steps: [
        {
          id: 'shot1',
          kind: 'video',
          engine: 'seedance-2.0',
          inputs: ['selfie'],
          prompt: '{{selfie}} stands inside a warm loft as sunlight moves across her face.',
          params: { aspect: '9:16', duration: 5, resolution: '720p' },
        },
      ],
      output: { from: 'shot1' },
    };
    await h.sql.query('update prompt_items set recipe = $2::jsonb where id = $1', [templateId, JSON.stringify(recipe)]);
    await savePromptPostProcessSpec(h.sql, templateId, {
      ...emptyPostProcessSpec(),
      enabled: true,
      audio: {
        assetId: bgm.asset.id,
        mode: 'replace',
        volume: 0.9,
        originalVolume: 0.25,
        startSec: 2,
        fadeOutSec: 1,
      },
    });

    const renderStore: RenderStore = {
      ...store,
      url: async (key) => `https://r2.example.test/${key}`,
    };

    const created = await createRenderJob(
      { sql: h.sql, store: renderStore, mode: 'liveness' },
      ADMIN_VIEWER,
      { templateSlug: VIDEO_TEMPLATE, aspect: '9:16', photo: { bytes: png, mime: 'image/png' }, locale: 'ko' },
    );
    if (!created.ok) throw new Error(created.code);

    const arkTasksCreated: Array<Record<string, unknown>> = [];
    let done = false;
    const ark: ArkClient = {
      async createVideoTask(input) {
        arkTasksCreated.push(input as unknown as Record<string, unknown>);
        return { id: 'cgt-recipe-bgm' };
      },
      async getVideoTask(): Promise<ArkTask> {
        return {
          id: 'cgt-recipe-bgm',
          model: 'seedance-2.0',
          status: done ? 'succeeded' : 'running',
          videoUrl: done ? 'https://ark.example.test/raw-recipe.mp4' : null,
          error: null,
          completionTokens: 900,
          createdAt: '2026-09-10T00:00:00Z',
          updatedAt: '2026-09-10T00:00:00Z',
        };
      },
    };

    const ppCalls: Array<{ audioUrl?: string | null }> = [];
    const fakeRenderer: MediaRendererClient = {
      async postProcess(input) {
        ppCalls.push({ audioUrl: input.audioUrl });
        return { bytes: PROCESSED_MP4_BYTES, mime: 'video/mp4', durationMs: 310, rendererUsed: 'cloud_run' };
      },
      async renderMotion() {
        throw new Error('unused');
      },
    };

    const deps: RenderPassDeps = {
      sql: h.sql,
      store: renderStore,
      assets: fakeAssets(),
      siteUrl: 'https://twings.test',
      mode: 'liveness',
      notifier: null,
      mediaRenderer: fakeRenderer,
      engines: {
        ark,
        fetch: async () =>
          new Response(RAW_MP4_BYTES, { status: 200, headers: { 'Content-Type': 'video/mp4' } }),
      },
    };

    await runRenderPass(deps, { jobId: created.id });
    expect(arkTasksCreated).toHaveLength(1);
    done = true;
    const second = await runRenderPass(deps, { jobId: created.id });
    expect(second).toMatchObject({ succeeded: 1, failed: 0 });
    expect(ppCalls).toHaveLength(1);
    expect(ppCalls[0]!.audioUrl).toBe(`https://r2.example.test/${bgm.asset.storageKey}`);
    expect(await renderStore.read(`${created.id}/result.mp4`)).toEqual(PROCESSED_MP4_BYTES);
  });

  it('synthesizes PostProcessSpec.voiceOverlays via Sunra TTS in parallel and forwards voiceOverlayUrls in finish()', async () => {
    const png = await makePngBytes();
    await savePromptPostProcessSpec(h.sql, templateId, {
      ...emptyPostProcessSpec(),
      enabled: true,
      audioLoudness: 'dialogue_14lufs',
      voiceOverlays: [
        {
          id: 'ko_pv_1',
          startSec: 12.375,
          endSec: 14.333,
          text: '{{pet_name_vocative}}, 딱 한 입만. 응?',
          voiceModel: 'elevenlabs-tts',
          voiceName: 'Sarah',
          eqPreset: 'warm_close_mic',
          replaceWithRoomBed: true,
        },
        {
          id: 'ko_pv_2',
          startSec: 16.167,
          endSec: 18.042,
          text: '배는 원래 따로거든.',
          voiceModel: 'elevenlabs-tts',
          voiceName: 'Sarah',
          eqPreset: 'warm_close_mic',
          replaceWithRoomBed: true,
        },
      ],
    });

    const renderStore: RenderStore = {
      ...store,
      url: async (key) => `https://r2.example.test/${key}`,
    };

    const created = await createRenderJob(
      { sql: h.sql, store: renderStore, mode: 'liveness' },
      ADMIN_VIEWER,
      { templateSlug: VIDEO_TEMPLATE, aspect: '16:9', photo: { bytes: png, mime: 'image/png' }, locale: 'ko' },
    );
    if (!created.ok) throw new Error(created.code);

    let done = false;
    const ark: ArkClient = {
      async createVideoTask() {
        return { id: 'cgt-vo-test' };
      },
      async getVideoTask(): Promise<ArkTask> {
        return {
          id: 'cgt-vo-test',
          model: 'seedance-2.0',
          status: done ? 'succeeded' : 'running',
          videoUrl: done ? 'https://ark.example.test/raw-vo.mp4' : null,
          error: null,
          completionTokens: 800,
          createdAt: '2026-09-10T00:00:00Z',
          updatedAt: '2026-09-10T00:00:00Z',
        };
      },
    };

    const ttsCalls: Array<{ endpoint: string; input: Record<string, unknown> }> = [];
    const fakeSunra: SunraClient = {
      async submit(endpoint, input) {
        ttsCalls.push({ endpoint, input });
        return { id: `tts_${ttsCalls.length}` };
      },
      async getTask(id) {
        return {
          id,
          status: 'COMPLETED',
          success: true,
          url: `https://cdn.sunra.test/${id}.mp3`,
          billedUsd: 0.01,
          effectiveUsdWithFee: 0.0105,
          totalTokens: null,
          errorCode: null,
          errorMessage: null,
          errorRetryable: null,
        };
      },
    };

    const ppRequests: Array<{ voiceOverlayUrls?: unknown }> = [];
    const fakeRenderer: MediaRendererClient = {
      async postProcess(input) {
        ppRequests.push({ voiceOverlayUrls: input.voiceOverlayUrls });
        return { bytes: PROCESSED_MP4_BYTES, mime: 'video/mp4', durationMs: 280, rendererUsed: 'cloud_run' };
      },
      async renderMotion() {
        throw new Error('unused');
      },
    };

    const deps: RenderPassDeps = {
      sql: h.sql,
      store: renderStore,
      assets: fakeAssets(),
      siteUrl: 'https://twings.test',
      mode: 'liveness',
      notifier: null,
      mediaRenderer: fakeRenderer,
      engines: {
        ark,
        sunra: fakeSunra,
        sunraImagePollIntervalMs: 0,
        fetch: async () =>
          new Response(RAW_MP4_BYTES, { status: 200, headers: { 'Content-Type': 'video/mp4' } }),
      },
    };

    await runRenderPass(deps, { jobId: created.id });
    done = true;
    const second = await runRenderPass(deps, { jobId: created.id });
    expect(second).toMatchObject({ succeeded: 1, failed: 0 });
    expect(ttsCalls).toHaveLength(2);
    expect(ttsCalls[0]).toEqual({
      endpoint: 'elevenlabs/multilingual-v2/text-to-speech',
      input: { text: '보리야, 딱 한 입만. 응?', voice: 'Sarah' },
    });
    expect(ppRequests).toHaveLength(1);
    expect(ppRequests[0]!.voiceOverlayUrls).toEqual([
      {
        id: 'ko_pv_1',
        url: 'https://cdn.sunra.test/tts_1.mp3',
        startSec: 12.375,
        endSec: 14.333,
        eqPreset: 'warm_close_mic',
        replaceWithRoomBed: true,
      },
      {
        id: 'ko_pv_2',
        url: 'https://cdn.sunra.test/tts_2.mp3',
        startSec: 16.167,
        endSec: 18.042,
        eqPreset: 'warm_close_mic',
        replaceWithRoomBed: true,
      },
    ]);
    expect(await renderStore.read(`${created.id}/result.mp4`)).toEqual(PROCESSED_MP4_BYTES);
  });
});
