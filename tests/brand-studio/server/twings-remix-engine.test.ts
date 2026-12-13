import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dockControls, dockEstimateKrw, initialDraft, normalizeDraft, resolveUnifiedRemixMethod, withModel } from '@/components/brand-studio/dock-model';
import { INITIAL_VIDEO_MODES_STATE, selectVideoMode } from '@/components/brand-studio/video/video-modes-model';
import { advanceStudioJobsWith } from '@/lib/brand-studio/engine';
import { createStudioJob } from '@/lib/brand-studio/jobs';
import { remixVideoModels, selectableModels, studioModel, type StudioVideoModel } from '@/lib/brand-studio/models';
import { prepareJob } from '@/lib/brand-studio/prepare';
import { detectRemixSubmode } from '@/lib/brand-studio/remix-prep';
import { pollStudioJobs } from '@/lib/brand-studio/service';
import type { JobRow } from '@/lib/brand-studio/types';
import { remixRunUsd, usageKrw } from '@/lib/brand-studio/usage-rate';
import { estimateHappyWanUsd } from '@/lib/sunra/happywan';
import type { MediaRendererClient, RemixMasterRequest } from '@/lib/renders/media-renderer-client';
import { en } from '@/messages/en';
import { ko } from '@/messages/ko';
import { studioVideoModesEn, studioVideoModesKo } from '@/messages/studio-video-modes';
import { requestId, seedImageAsset, seedVideoAsset, studioDeps, studioFixture, viewerOf, type StudioFixture } from './helpers';

const FAKE_MP4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00, 0x6d, 0x6f, 0x6f, 0x76]);
const MASTERED_MP4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x00, 0x01, 0x6d, 0x6f, 0x6f, 0x76]);

let f: StudioFixture;
beforeEach(async () => {
  f = await studioFixture({ capKrw: 5_000_000 });
});
afterEach(async () => {
  await f.db.close();
});

const owner = () => viewerOf(f.ids.owner);

describe('TWINGS-Remix model, pricing, and dock UI transitions', () => {
  it('prices HappyWan cleanly at $0.05 / $0.10 / $0.20 per s + 100% input video and matches dock-server quote up to 45s', async () => {
    expect(estimateHappyWanUsd({ resolution: '480p', seconds: 10, referenceVideoSeconds: 10 })).toBe(1.0);
    expect(estimateHappyWanUsd({ resolution: '720p', seconds: 10, referenceVideoSeconds: 10 })).toBe(2.0);
    expect(estimateHappyWanUsd({ resolution: '1080p', seconds: 10, referenceVideoSeconds: 10 })).toBe(4.0);
    expect(estimateHappyWanUsd({ resolution: '720p', seconds: 45, referenceVideoSeconds: 45 })).toBe(9.0);

    const deps = studioDeps(f.sql);
    const film = await seedVideoAsset(deps, f.orgId, f.ids.owner, 42);
    const img = await seedImageAsset(deps, f.orgId, f.ids.owner);
    const created = await createStudioJob(deps, owner(), {
      organizationId: f.orgId,
      requestId: requestId(),
      kind: 'video_remix',
      model: 'happywan',
      prompt: 'Replace subject with @image1',
      aspect: '9:16',
      resolution: '720p',
      audio: 'native',
      method: 'edit',
      keep: ['camera', 'timing'],
      change: 'swap subject',
      references: [{ assetId: film }, { assetId: img }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const hwModel = studioModel('happywan') as StudioVideoModel;
    const dockDraft = withModel(
      { ...initialDraft('video'), aspect: '9:16', resolution: '720p', method: 'edit', audio: 'native' },
      'happywan',
      { videoMode: 'motion_transfer' },
    );
    const dockKrw = dockEstimateKrw(dockDraft, [
      { key: `asset:${film}`, assetId: film, kind: 'video', name: 'ref.mp4', url: 'https://cdn.example/v.mp4', thumbUrl: null, seconds: 42 },
      { key: `asset:${img}`, assetId: img, kind: 'image', name: 'cast.png', url: 'https://cdn.example/i.png', thumbUrl: null, seconds: null },
    ]);
    expect(created.job.estimateKrw).toBe(dockKrw);
    expect(created.job.estimateKrw).toBe(
      usageKrw(remixRunUsd({ model: hwModel, resolution: '720p', method: 'edit', seconds: null, referenceSeconds: 42 }).usd, 'video'),
    );
    const outRows = (await f.sql.query<{ is_draft: boolean }>('select is_draft from brand_studio_outputs where job_id = $1', [created.job.id])).rows;
    expect(outRows[0]!.is_draft).toBe(false);
  });

  it('rejects HappyWan on plain video, blueprint, or draft resolution', async () => {
    const deps = studioDeps(f.sql);
    const film = await seedVideoAsset(deps, f.orgId, f.ids.owner, 10);

    expect(
      await createStudioJob(deps, owner(), {
        organizationId: f.orgId,
        requestId: requestId(),
        kind: 'video',
        model: 'happywan',
        prompt: 'A walking shot',
        aspect: '9:16',
        resolution: '720p',
        seconds: 5,
        audio: 'native',
        references: [],
      }),
    ).toEqual({ ok: false, code: 'invalid' });

    expect(
      await createStudioJob(deps, owner(), {
        organizationId: f.orgId,
        requestId: requestId(),
        kind: 'video_remix',
        model: 'happywan',
        prompt: 'Remake',
        aspect: '9:16',
        resolution: '720p',
        method: 'blueprint',
        keep: [],
        change: 'new cast',
        references: [{ assetId: film }],
      }),
    ).toEqual({ ok: false, code: 'invalid' });

    expect(
      await createStudioJob(deps, owner(), {
        organizationId: f.orgId,
        requestId: requestId(),
        kind: 'video_remix',
        model: 'happywan',
        prompt: 'Edit',
        aspect: '9:16',
        resolution: 'draft',
        method: 'edit',
        keep: [],
        change: 'swap face',
        references: [{ assetId: film }],
      }),
    ).toEqual({ ok: false, code: 'invalid' });
  });

  it('exposes HappyWan only inside TWINGS-Remix, normalizes draft -> 720p, and resets when leaving mode', () => {
    expect(selectableModels('video').map((m) => m.id)).toEqual(['seedance-2.5']);
    expect(remixVideoModels().map((m) => m.id)).toEqual(['seedance-2.5', 'happywan']);
    expect(dockControls(initialDraft('video'), { videoMode: 'basic' }).models.map((m) => m.id)).toEqual(['seedance-2.5']);
    expect(dockControls(initialDraft('video'), { videoMode: 're_architect' }).models.map((m) => m.id)).toEqual(['seedance-2.5']);
    expect(dockControls(initialDraft('video'), { videoMode: 'motion_transfer' }).models.map((m) => m.id)).toEqual(['seedance-2.5', 'happywan']);

    const pickedHw = withModel(initialDraft('video'), 'happywan', { videoMode: 'motion_transfer' });
    expect(pickedHw.model).toBe('happywan');
    expect(pickedHw.resolution).toBe('720p');
    expect(dockControls(pickedHw, { videoMode: 'motion_transfer' }).resolutions).toEqual(['480p', '720p', '1080p']);

    const tray = [
      { key: 'v1', assetId: 'a1', kind: 'video' as const, name: 'clip.mp4', url: 'https://cdn.example/v.mp4', thumbUrl: null, seconds: 40 },
    ];
    expect(resolveUnifiedRemixMethod(pickedHw, tray)).toBe('edit');

    const backToBasic = selectVideoMode({
      target: 'basic',
      draft: pickedHw,
      tray: [],
      ui: { ...INITIAL_VIDEO_MODES_STATE, pendingMode: 'motion_transfer', pickedVideoModeByHand: true },
      availability: {
        basic: { mode: 'basic', disabled: false, reason: null },
        re_architect: { mode: 're_architect', disabled: false, reason: null },
        motion_transfer: { mode: 'motion_transfer', disabled: false, reason: null },
      },
    });
    expect(backToBasic.draft.model).toBe('seedance-2.5');
    expect(normalizeDraft({ ...pickedHw, method: 'blueprint' }, { videoMode: 're_architect' }).model).toBe('seedance-2.5');
  });

  it('keeps customer copy free of internal/vendor jargon and avoids literal happywan id in hint', () => {
    const banned = /\b(?:V5|Depth|Demucs|HW1|YOLO|Slack)\b|마네킹|워커/;
    const serialized = JSON.stringify({
      modesKo: studioVideoModesKo,
      modesEn: studioVideoModesEn,
      modelHintKo: ko.brandStudio.models.happywan,
      modelHintEn: en.brandStudio.models.happywan,
    });
    expect(serialized).not.toMatch(banned);
    expect(ko.brandStudio.models.happywan.toLowerCase()).not.toContain('happywan');
    expect(en.brandStudio.models.happywan.toLowerCase()).not.toContain('happywan');
  });
});

describe('TWINGS-Remix prep worker & finish mastering integration', () => {
  it('classifies person_only vs full_body submodes from prompt cues', () => {
    expect(detectRemixSubmode({ prompt: '토크쇼 클로즈업 인물을 @image1 모델로 바꿔 줘' })).toBe('person_only');
    expect(detectRemixSubmode({ prompt: '전신 댄스 안무 영상에 @image1 의상과 모델 적용' })).toBe('full_body');
  });

  it('swaps reference video with guide MP4 from prep worker and falls back cleanly on error', async () => {
    const prepCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const logs: Array<{ event: string }> = [];
    const okFetch = (async (url: string | URL, init?: RequestInit) => {
      prepCalls.push({ url: String(url), body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
      return new Response(
        JSON.stringify({
          ok: true,
          submodeUsed: 'person_only',
          durationSec: 6.0,
          fps: 24,
          cutTimestampsSec: [2.0, 4.1],
          guideBase64: Buffer.from(FAKE_MP4).toString('base64'),
          vocalsBase64: Buffer.from('RIFFdemoVOC').toString('base64'),
          noVocalsBase64: Buffer.from('RIFFdemoBGM').toString('base64'),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const deps = studioDeps(f.sql, {
      log: (event) => logs.push({ event }),
      intelDeps: {
        fetch: okFetch,
        env: { REMIX_PREP_URL: 'https://prep.internal.test', REMIX_PREP_SECRET: 'secret-at-least-16-chars' },
      },
    });
    const film = await seedVideoAsset(deps, f.orgId, f.ids.owner, 6);
    const img = await seedImageAsset(deps, f.orgId, f.ids.owner);
    const created = await createStudioJob(deps, owner(), {
      organizationId: f.orgId,
      requestId: requestId(),
      kind: 'video_remix',
      model: 'seedance-2.5',
      prompt: '토크쇼 인물을 @image1로 교체',
      aspect: '9:16',
      resolution: 'draft',
      audio: 'native',
      method: 'edit',
      keep: ['camera', 'timing'],
      change: '인물 교체',
      references: [{ assetId: film }, { assetId: img }],
    });
    if (!created.ok) throw new Error(created.code);
    const row = (await f.sql.query<JobRow>('select * from brand_studio_jobs where id = $1', [created.job.id])).rows[0]!;
    const prepared = await prepareJob(deps, row);

    expect(prepCalls).toHaveLength(1);
    expect(prepCalls[0]!.url).toBe('https://prep.internal.test/v1/prepare');
    expect(prepared.work.remixPrep?.cutTimestampsSec).toEqual([2.0, 4.1]);
    expect(prepared.work.remixPrep?.guideKey).toBeTruthy();
    expect(prepared.work.remixPrep?.vocalsKey).toBeTruthy();
    expect(prepared.work.remixPrep?.noVocalsKey).toBeTruthy();
    const sentVideo = prepared.work.inputs?.find((i) => i.kind === 'video');
    expect(sentVideo?.url).toContain(prepared.work.remixPrep!.guideKey!);

    // Failure fallback must NOT block job preparation
    const failDeps = studioDeps(f.sql, {
      log: (event) => logs.push({ event }),
      intelDeps: {
        fetch: (async () => new Response('down', { status: 503 })) as typeof fetch,
        env: { REMIX_PREP_URL: 'https://prep.internal.test', REMIX_PREP_SECRET: 'secret-at-least-16-chars' },
      },
    });
    const fb = await prepareJob(failDeps, row);
    expect(fb.work.prepared).toBe(true);
    expect(logs.some((l) => l.event === 'studio_remix_prep_fallback')).toBe(true);
  });

  it('calls remixMaster during finishJob for video_remix & video_final and falls back gracefully on error', async () => {
    const masterCalls: RemixMasterRequest[] = [];
    const logs: Array<{ event: string }> = [];
    const renderer: MediaRendererClient = {
      postProcess: async () => {
        throw new Error('unused');
      },
      renderMotion: async () => {
        throw new Error('unused');
      },
      remixMaster: async (req) => {
        masterCalls.push(req);
        if (masterCalls.length === 2) throw new Error('renderer_timeout');
        return { bytes: MASTERED_MP4, mime: 'video/mp4', durationMs: 6000, rendererUsed: 'cloud_run' };
      },
    };

    const deps = studioDeps(f.sql, {
      log: (event) => logs.push({ event }),
      mediaRenderer: renderer,
    });
    const film = await seedVideoAsset(deps, f.orgId, f.ids.owner, 6);
    const created = await createStudioJob(deps, owner(), {
      organizationId: f.orgId,
      requestId: requestId(),
      kind: 'video_remix',
      model: 'seedance-2.5',
      prompt: 'Swap subject cleanly',
      aspect: '9:16',
      resolution: 'draft',
      audio: 'native',
      method: 'edit',
      keep: ['camera', 'timing'],
      change: 'subject',
      references: [{ assetId: film }],
    });
    if (!created.ok) throw new Error(created.code);

    // Advance draft through submit + completion -> first remixMaster call succeeds
    await advanceStudioJobsWith(deps, { jobIds: [created.job.id] });
    await advanceStudioJobsWith(deps, { jobIds: [created.job.id] });
    const doneDraft = await pollStudioJobs(deps, owner(), f.orgId, [created.job.id]);
    if (!doneDraft.ok) throw new Error(doneDraft.code);
    expect(doneDraft.jobs[0]!.status).toBe('succeeded');
    expect(doneDraft.jobs[0]!.outputs[0]!.draft).toBe(true);
    expect(masterCalls).toHaveLength(1);
    expect(masterCalls[0]!.sourceUrl).toBeTruthy();

    // Finalize draft -> second remixMaster throws -> fallback saves original without failing job!
    const fin = await createStudioJob(deps, owner(), {
      organizationId: f.orgId,
      requestId: requestId(),
      kind: 'video_final',
      draftOutputId: doneDraft.jobs[0]!.outputs[0]!.id,
    });
    if (!fin.ok) throw new Error(fin.code);
    await advanceStudioJobsWith(deps, { jobIds: [fin.job.id] });
    await advanceStudioJobsWith(deps, { jobIds: [fin.job.id] });
    const doneFinal = await pollStudioJobs(deps, owner(), f.orgId, [fin.job.id]);
    if (!doneFinal.ok) throw new Error(doneFinal.code);
    expect(doneFinal.jobs[0]!.status).toBe('succeeded');
    expect(masterCalls).toHaveLength(2);
    expect(logs.some((l) => l.event === 'studio_remix_master_fallback')).toBe(true);
  });
});
