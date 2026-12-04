import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ArkAssetsClient } from '@/lib/ark/assets';
import type { ArkClient, ArkTask } from '@/lib/ark/client';
import { createFakeTossGateway } from '@/lib/billing/toss-fake';
import { createTossOrder } from '@/lib/billing/toss-service';
import type { Viewer } from '@/lib/auth/identity';
import { savePromptPostProcessSpec } from '@/lib/prompts/repo';
import { loadPostProcessRun, type MediaRendererClient, type MotionRenderRequest } from '@/lib/renders/media-renderer-client';
import {
  PostProcessSpecSchema,
  collectPostProcessAssetIds,
  computeSafeZoneBox,
  emptyPostProcessSpec,
  interpolatePostProcessText,
  missingRequiredPostProcessInputs,
  needsRichMotionPostProcess,
  parsePostProcessSpecJson,
  projectPublicPostProcessInputs,
  resolveNormalizedAnchor,
  sanitizePostProcessVars,
  validatePostProcessSpec,
  validatePostProcessSpecAssets,
} from '@/lib/renders/post-process-contract';
import { renderSubtitleOverlayPng } from '@/lib/renders/post-process-text-png';
import { createRenderJob, runRenderPass, type RenderPassDeps } from '@/lib/renders/service';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { storeStudioReferenceBytes } from '@/lib/renders/studio-references';
import { ADMIN_VIEWER, viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const VIDEO_TEMPLATE = 'neon-alley-dolly';
const RAW_MP4_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 1, 2, 3, 4]);
const PROCESSED_MP4_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 9, 8, 7, 6, 5, 4]);
const MP3_BYTES = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7]);
const BUYER_VIEWER: Viewer = {
  ...viewerOf('free'),
  locale: 'ko',
};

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
  });

  it('validates multi-PNG overlays, audio replacement, userInputs deduplication, and variable interpolation', async () => {
    const ov1 = `ast_${'1'.repeat(32)}`;
    const ov2 = `ast_${'2'.repeat(32)}`;
    const aud = `ast_${'a'.repeat(32)}`;

    const richSpec = PostProcessSpecSchema.parse({
      version: 1,
      enabled: true,
      overlays: [
        { id: 'intro-banner', assetId: ov1, position: 'full_frame', startSec: 0, endSec: 5 },
        { id: 'name-card', assetId: ov2, position: 'custom', x: 0.5, y: 0.68, widthPct: 72, startSec: 1.5, endSec: 4.5 },
      ],
      audio: { assetId: aud, mode: 'replace', volume: 0.95, startSec: 0 },
      userInputs: [
        {
          key: 'participant_name',
          labelKo: '출연자 이름',
          labelEn: 'Your Name',
          placeholderKo: '예: 김민수',
          required: true,
          maxLength: 16,
        },
      ],
      subtitles: [
        {
          id: 'sub-name',
          text: '{{participant_name}} 님의 X가 입장했습니다',
          startSec: 1.6,
          endSec: 4.4,
          position: 'custom',
          x: 0.5,
          y: 0.72,
          color: '#FFFFFF',
          backgroundColor: '#09090B',
          fontSize: 42,
        },
      ],
    });

    expect(needsRichMotionPostProcess(richSpec)).toBe(true);
    expect(collectPostProcessAssetIds(richSpec)).toEqual([ov1, ov2, aud]);
    expect(resolveNormalizedAnchor('full_frame', 1080, 1920, 100)).toEqual({ x: 0.5, y: 0.5 });
    expect(resolveNormalizedAnchor('custom', 1080, 1920, 50, 0.25, 0.75)).toEqual({ x: 0.25, y: 0.75 });
    expect(projectPublicPostProcessInputs(richSpec)).toEqual([
      {
        key: 'participant_name',
        labelKo: '출연자 이름',
        labelEn: 'Your Name',
        placeholderKo: '예: 김민수',
        required: true,
        maxLength: 16,
      },
    ]);

    const assets = new Map([
      [ov1, { id: ov1, kind: 'image' as const, containsPerson: false }],
      [ov2, { id: ov2, kind: 'image' as const, containsPerson: false }],
      [aud, { id: aud, kind: 'audio' as const }],
    ]);
    expect(validatePostProcessSpecAssets(richSpec, assets)).toEqual({ ok: true });

    // Rejects wrong asset kind (image in audio slot) & undeclared subtitle variable
    const badAudioMap = new Map(assets);
    badAudioMap.set(aud, { id: aud, kind: 'image' as const, containsPerson: false });
    expect(validatePostProcessSpecAssets(richSpec, badAudioMap).ok).toBe(false);

    const badSubSpec = PostProcessSpecSchema.parse({
      ...richSpec,
      subtitles: [{ id: 'bad', text: '{{unknown_key}}', startSec: 0, endSec: 2 }],
    });
    expect(validatePostProcessSpecAssets(badSubSpec, assets).ok).toBe(false);

    // Variable sanitation & interpolation
    expect(missingRequiredPostProcessInputs(richSpec.userInputs, { participant_name: '   ' })).toEqual(['participant_name']);
    expect(sanitizePostProcessVars(richSpec.userInputs, { participant_name: '이서준\n\t' })).toEqual({ participant_name: '이서준' });
    expect(interpolatePostProcessText(richSpec.subtitles[0]!.text, richSpec.userInputs, { participant_name: '이서준' })).toBe(
      '이서준 님의 X가 입장했습니다',
    );

    // Real transparent Hangul RGBA PNG rendering via bundled Pretendard font
    const pngResult = await renderSubtitleOverlayPng({
      text: '이서준 님의 X가 입장했습니다',
      widthPx: 820,
      fontSizePx: 42,
      style: 'pill_caption',
      color: '#FFFFFF',
      backgroundColor: '#09090B',
    });
    expect(pngResult).not.toBeNull();
    expect(pngResult!.bytes.slice(0, 4)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    const meta = await sharp(Buffer.from(pngResult!.bytes)).metadata();
    expect(meta.width).toBe(820);
    expect(meta.hasAlpha).toBe(true);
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

  it('requires userInputs on order/render creation and routes multi-PNG + audio replacement + interpolated Hangul PNG through renderMotion', async () => {
    const png = await makePngBytes();
    const overlayAssetIds: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const ov = await storeStudioReferenceBytes(h.sql, store, {
        label: `Layer ${i + 1}`,
        role: 'prop',
        reusable: false,
        bytes: png,
        createdBy: ADMIN_VIEWER.userId,
      });
      if (!ov.ok) throw new Error(ov.code);
      overlayAssetIds.push(ov.asset.id);
    }

    const audio = await storeStudioReferenceBytes(h.sql, store, {
      label: 'Theme Song',
      role: 'audio',
      reusable: false,
      bytes: MP3_BYTES,
      createdBy: ADMIN_VIEWER.userId,
    });
    if (!audio.ok) throw new Error(audio.code);

    await savePromptPostProcessSpec(h.sql, templateId, {
      version: 1,
      enabled: true,
      renderer: 'ffmpeg',
      letterboxBlack: true,
      audioLoudness: 'reels_music_9lufs',
      logo: null,
      overlays: overlayAssetIds.map((assetId, idx) => ({
        id: `ov-${idx + 1}`,
        assetId,
        position: 'full_frame' as const,
        widthPct: 100,
        opacity: 1,
        timing: 'custom' as const,
        endingSeconds: 2.5,
        startSec: idx * 2,
        endSec: idx * 2 + 2,
        fadeInSec: 0,
      })),
      audio: {
        assetId: audio.asset.id,
        mode: 'replace',
        volume: 1,
        sourceVolume: 0.35,
        startSec: 0,
      },
      userInputs: [
        {
          key: 'participant_name',
          labelKo: '출연자 이름',
          labelEn: 'Your Name',
          required: true,
          maxLength: 20,
        },
      ],
      subtitles: [
        {
          id: 'name-card-text',
          text: '{{participant_name}}의 X가 선택했습니다',
          startSec: 3.0,
          endSec: 6.0,
          position: 'custom',
          x: 0.5,
          y: 0.72,
          widthPct: 76,
          fontSize: 44,
          color: '#FFFFFF',
          backgroundColor: '#09090B',
          style: 'pill_caption',
          animation: 'fade',
        },
      ],
      motionTemplateHtml: null,
    });

    const renderStore: RenderStore = {
      ...store,
      url: async (key) => `https://r2.example.test/${key}`,
    };

    // 1. Missing required userInput is rejected cleanly on createRenderJob AND createTossOrder
    const rejectedRender = await createRenderJob(
      { sql: h.sql, store: renderStore, mode: 'liveness' },
      ADMIN_VIEWER,
      { templateSlug: VIDEO_TEMPLATE, aspect: '9:16', photo: { bytes: png, mime: 'image/png' }, locale: 'ko' },
    );
    expect(rejectedRender).toEqual({ ok: false, code: 'missing_template_input' });

    await h.sql.query('update prompt_items set price_krw = 4900, price_cents = 390 where id = $1', [templateId]);

    const rejectedOrder = await createTossOrder(
      { sql: h.sql, store: renderStore, gateway: createFakeTossGateway(), createRender: createRenderJob, pipelineMode: 'on' },
      BUYER_VIEWER,
      { templateSlug: VIDEO_TEMPLATE, aspect: '9:16', photo: { bytes: png, mime: 'image/png' }, locale: 'ko' },
    );
    expect(rejectedOrder).toEqual({ ok: false, code: 'missing_template_input' });

    const acceptedOrder = await createTossOrder(
      { sql: h.sql, store: renderStore, gateway: createFakeTossGateway(), createRender: createRenderJob, pipelineMode: 'on' },
      BUYER_VIEWER,
      {
        templateSlug: VIDEO_TEMPLATE,
        aspect: '9:16',
        photo: { bytes: png, mime: 'image/png' },
        locale: 'ko',
        directorSpec: { audioMode: 'ambient', postProcessVars: { participant_name: '남다나' } },
      },
    );
    expect(acceptedOrder.ok).toBe(true);

    // 2. Valid userInput creates render job and executes rich renderMotion pass
    const created = await createRenderJob(
      { sql: h.sql, store: renderStore, mode: 'liveness' },
      ADMIN_VIEWER,
      {
        templateSlug: VIDEO_TEMPLATE,
        aspect: '9:16',
        photo: { bytes: png, mime: 'image/png' },
        locale: 'ko',
        directorSpec: { audioMode: 'ambient', postProcessVars: { participant_name: '남다나' } },
      },
    );
    if (!created.ok) throw new Error(created.code);

    let done = false;
    const ark: ArkClient = {
      async createVideoTask() {
        return { id: 'cgt-rich-pp' };
      },
      async getVideoTask(): Promise<ArkTask> {
        return {
          id: 'cgt-rich-pp',
          model: 'seedance-2.0',
          status: done ? 'succeeded' : 'running',
          videoUrl: done ? 'https://ark.example.test/raw.mp4' : null,
          error: null,
          completionTokens: 1500,
          createdAt: '2026-09-10T00:00:00Z',
          updatedAt: '2026-09-10T00:00:00Z',
        };
      },
    };

    const motionCalls: MotionRenderRequest[] = [];
    const fakeRenderer: MediaRendererClient = {
      async postProcess() {
        throw new Error('legacy postProcess should not be called when overlays/audio/userInputs are active');
      },
      async renderMotion(input) {
        motionCalls.push(input);
        return { bytes: PROCESSED_MP4_BYTES, mime: 'video/mp4', durationMs: 850, rendererUsed: 'cloud_run' };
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
        fetch: async () => new Response(RAW_MP4_BYTES, { status: 200, headers: { 'Content-Type': 'video/mp4' } }),
      },
    };

    await runRenderPass(deps, { jobId: created.id });
    done = true;
    const second = await runRenderPass(deps, { jobId: created.id });
    expect(second).toMatchObject({ succeeded: 1, failed: 0 });

    expect(motionCalls).toHaveLength(1);
    const req = motionCalls[0]!;
    expect(req.aspect).toBe('9:16');
    expect(req.clips[0]?.muted).toBe(true);
    expect(req.clips[0]?.volume).toBe(0);
    expect(req.bgm).toEqual({
      url: `https://r2.example.test/${audio.asset.storageKey}`,
      volume: 1,
      startSec: 0,
    });
    // 6 uploaded PNG layers + 1 rendered interpolated Hangul subtitle PNG
    expect(req.overlays).toHaveLength(7);
    expect(req.overlays![0]!.scale).toBe(1);
    expect(req.overlays![6]!.url).toBe(`https://r2.example.test/${created.id}/pp-sub-0.png`);
    expect(req.overlays![6]!.x).toBe(0.5);
    expect(req.overlays![6]!.y).toBe(0.72);

    const renderedSubPng = await renderStore.read(`${created.id}/pp-sub-0.png`);
    expect(renderedSubPng.slice(0, 4)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    expect(await renderStore.read(`${created.id}/result.mp4`)).toEqual(PROCESSED_MP4_BYTES);
  });
});
