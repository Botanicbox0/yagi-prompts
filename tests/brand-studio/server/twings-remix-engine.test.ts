import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildJob, dockControls, dockEstimateKrw, draftAfterAttach, initialDraft, normalizeDraft, resolveUnifiedRemixMethod, withModel } from '@/components/brand-studio/dock-model';
import { INITIAL_VIDEO_MODES_STATE, buildUnderstandInput, selectVideoMode } from '@/components/brand-studio/video/video-modes-model';
import { advanceStudioJobsWith } from '@/lib/brand-studio/engine';
import { finalPrice } from '@/lib/brand-studio/final-price';
import { failJob } from '@/lib/brand-studio/finish';
import { dropWorkingFiles } from '@/lib/brand-studio/job-store';
import { createStudioJob } from '@/lib/brand-studio/jobs';
import { remixVideoModels, selectableModels, studioModel, type StudioVideoModel } from '@/lib/brand-studio/models';
import { prepareJob, sendPrompt } from '@/lib/brand-studio/prepare';
import { REMIX_GUIDE_PROMPT_DIRECTIVE, detectRemixSubmode, isRemixCutSyncEligible } from '@/lib/brand-studio/remix-prep';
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

  it('allows HappyWan on plain video, blueprint, and reference up to 45s while rejecting draft resolution', async () => {
    const deps = studioDeps(f.sql);
    const film = await seedVideoAsset(deps, f.orgId, f.ids.owner, 10);

    const plain = await createStudioJob(deps, owner(), {
      organizationId: f.orgId,
      requestId: requestId(),
      kind: 'video',
      model: 'happywan',
      prompt: 'A walking shot across the sunlit plaza',
      aspect: '9:16',
      resolution: '720p',
      seconds: 25,
      audio: 'native',
      references: [],
    });
    expect(plain.ok).toBe(true);
    if (plain.ok) {
      expect(plain.job.model).toBe('happywan');
      const row = (await f.sql.query<{ params: Record<string, unknown> }>('select params from brand_studio_jobs where id = $1', [plain.job.id])).rows[0]!;
      expect(row.params.seconds).toBe(25);
    }

    const blueprint = await createStudioJob(deps, owner(), {
      organizationId: f.orgId,
      requestId: requestId(),
      kind: 'video_remix',
      model: 'happywan',
      prompt: 'Remake',
      aspect: '9:16',
      resolution: '720p',
      seconds: 35,
      method: 'blueprint',
      keep: [],
      change: 'new cast',
      references: [{ assetId: film }],
    });
    expect(blueprint.ok).toBe(true);
    if (blueprint.ok) {
      expect(blueprint.job.model).toBe('happywan');
      const row = (await f.sql.query<{ params: Record<string, unknown> }>('select params from brand_studio_jobs where id = $1', [blueprint.job.id])).rows[0]!;
      expect(row.params.method).toBe('blueprint');
      expect(row.params.seconds).toBe(35);
    }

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

  it('exposes HappyWan across general and remix video modes, normalizes draft -> 720p, and preserves HappyWan across mode switches', () => {
    expect(selectableModels('video').map((m) => m.id)).toEqual(['seedance-2.5', 'happywan']);
    expect(remixVideoModels().map((m) => m.id)).toEqual(['seedance-2.5', 'happywan']);
    expect(dockControls(initialDraft('video'), { videoMode: 'basic' }).models.map((m) => m.id)).toEqual(['seedance-2.5', 'happywan']);
    expect(dockControls(initialDraft('video'), { videoMode: 're_architect' }).models.map((m) => m.id)).toEqual(['seedance-2.5', 'happywan']);
    expect(dockControls(initialDraft('video'), { videoMode: 'motion_transfer' }).models.map((m) => m.id)).toEqual(['seedance-2.5', 'happywan']);

    const pickedHw = withModel(initialDraft('video'), 'happywan', { videoMode: 'basic' });
    expect(pickedHw.model).toBe('happywan');
    expect(pickedHw.resolution).toBe('720p');
    expect(dockControls(pickedHw, { videoMode: 'basic' }).resolutions).toEqual(['480p', '720p', '1080p']);
    expect(dockControls(pickedHw, { videoMode: 'basic' }).seconds[0]).toBe(2);
    expect(dockControls(pickedHw, { videoMode: 'basic' }).seconds.at(-1)).toBe(45);

    const tray = [
      { key: 'v1', assetId: 'a1', kind: 'video' as const, name: 'clip.mp4', url: 'https://cdn.example/v.mp4', thumbUrl: null, seconds: 40 },
    ];
    expect(resolveUnifiedRemixMethod(pickedHw, tray)).toBe('reference');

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
    expect(backToBasic.draft.model).toBe('happywan');
    expect(backToBasic.draft.resolution).toBe('720p');
    expect(normalizeDraft({ ...pickedHw, method: 'blueprint' }, { videoMode: 're_architect' }).model).toBe('happywan');

    // Switching Seedance draft -> HappyWan 720p -> Seedance restores 480p draft
    const returned = withModel(pickedHw, 'seedance-2.5', { videoMode: 'basic' });
    expect(returned.model).toBe('seedance-2.5');
    expect(returned.resolution).toBe('draft');

    // Attaching an image alongside video without pinned method flips to blueprint and preserves HappyWan
    const afterImg = draftAfterAttach(
      pickedHw,
      { kind: 'image' },
      false,
      [{ kind: 'video' }, { kind: 'image' }],
    );
    expect(afterImg.method).toBe('blueprint');
    expect(afterImg.model).toBe('happywan');
    expect(afterImg.resolution).toBe('720p');

    // buildJob and buildUnderstandInput preserve HappyWan for general video and blueprint
    const builtBasic = buildJob({ ...pickedHw, seconds: 25, prompt: 'A cinematic walk' }, [], { organizationId: f.orgId, requestId: 'r1' });
    expect(builtBasic.ok).toBe(true);
    if (builtBasic.ok && 'model' in builtBasic.input) {
      expect(builtBasic.input.model).toBe('happywan');
      expect('seconds' in builtBasic.input ? builtBasic.input.seconds : undefined).toBe(25);
    }
    const builtBlueprint = buildJob({ ...pickedHw, method: 'blueprint', seconds: 35, prompt: 'Remake with new cast' }, tray, {
      organizationId: f.orgId,
      requestId: 'r2',
    });
    expect(builtBlueprint.ok).toBe(true);
    if (builtBlueprint.ok && 'model' in builtBlueprint.input) {
      expect(builtBlueprint.input.model).toBe('happywan');
    }

    const understandReArch = buildUnderstandInput({
      organizationId: f.orgId,
      mode: 're_architect',
      draft: pickedHw,
      tray: [],
      message: 'test',
    });
    expect(understandReArch.model).toBe('happywan');
  });

  it('rounds follow-length Draft -> Final quote up with Math.ceil to match billing', () => {
    const seedance = studioModel('seedance-2.5') as StudioVideoModel;
    const pCeil = finalPrice({
      params: { seconds: null, referenceVideoSeconds: 5.04 },
      draftDurationMs: 5040,
      model: seedance,
    });
    const pExplicit6 = finalPrice({
      params: { seconds: 6, referenceVideoSeconds: 5.04 },
      draftDurationMs: 6000,
      model: seedance,
    });
    expect(pCeil).toEqual(pExplicit6);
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

  it('extracts stems & cuts without swapping video by default, swaps & appends directive only when REMIX_PREP_SWAP_GUIDE=on, and falls back cleanly', async () => {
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

    // Default (REMIX_PREP_SWAP_GUIDE unset): cuts & stems saved, original reference video preserved!
    const preparedDefault = await prepareJob(deps, row);
    expect(prepCalls).toHaveLength(1);
    expect(prepCalls[0]!.url).toBe('https://prep.internal.test/v1/prepare');
    expect(preparedDefault.work.remixPrep?.cutTimestampsSec).toEqual([2.0, 4.1]);
    expect(preparedDefault.work.remixPrep?.guideSwapped).toBe(false);
    expect(preparedDefault.work.remixPrep?.guideKey).toBeUndefined();
    expect(preparedDefault.work.remixPrep?.vocalsKey).toBeTruthy();
    expect(preparedDefault.work.remixPrep?.noVocalsKey).toBeTruthy();
    const defaultVideo = preparedDefault.work.inputs?.find((i) => i.kind === 'video');
    expect(defaultVideo?.url).toBe(preparedDefault.work.remixPrep?.sourceVideoUrl);

    // Explicitly opt into guide swap (`REMIX_PREP_SWAP_GUIDE=on`): swaps video & appends wire directive cleanly
    const swapDeps = studioDeps(f.sql, {
      log: (event) => logs.push({ event }),
      intelDeps: {
        fetch: okFetch,
        env: {
          REMIX_PREP_URL: 'https://prep.internal.test',
          REMIX_PREP_SECRET: 'secret-at-least-16-chars',
          REMIX_PREP_SWAP_GUIDE: 'on',
        },
      },
    });
    const preparedSwap = await prepareJob(swapDeps, row);
    expect(preparedSwap.work.remixPrep?.guideSwapped).toBe(true);
    expect(preparedSwap.work.remixPrep?.guideKey).toBeTruthy();
    const sentVideo = preparedSwap.work.inputs?.find((i) => i.kind === 'video');
    expect(sentVideo?.url).toContain(preparedSwap.work.remixPrep!.guideKey!);
    const wirePrompt = sendPrompt({ ...row, final_prompt: preparedSwap.finalPrompt, work: preparedSwap.work });
    expect(wirePrompt).toContain(REMIX_GUIDE_PROMPT_DIRECTIVE);
    expect(preparedSwap.finalPrompt ?? '').not.toContain(REMIX_GUIDE_PROMPT_DIRECTIVE);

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

  it('scopes cut-sync strictly away from edit revisions, blueprint, and mismatched explicit lengths', () => {
    expect(isRemixCutSyncEligible({ kind: 'video_remix', params: { method: 'edit', seconds: null, referenceVideoSeconds: 20 } })).toBe(true);
    expect(isRemixCutSyncEligible({ kind: 'video_remix', params: { method: 'reference', seconds: null, referenceVideoSeconds: 12 } })).toBe(true);
    expect(isRemixCutSyncEligible({ kind: 'video_remix', params: { method: 'reference', seconds: 8, referenceVideoSeconds: 8 } })).toBe(true);
    expect(isRemixCutSyncEligible({ kind: 'video_remix', params: { method: 'reference', seconds: 8, referenceVideoSeconds: 20 } })).toBe(false);
    expect(isRemixCutSyncEligible({ kind: 'video_remix', params: { method: 'blueprint', seconds: null, referenceVideoSeconds: 10 } })).toBe(false);
    expect(
      isRemixCutSyncEligible({
        kind: 'video_remix',
        params: {
          method: 'edit',
          seconds: null,
          referenceVideoSeconds: 10,
          revision: { rootJobId: 'r', version: 2, baseJobId: 'b', baseOutputId: 'o', mode: 'edit', added: 0 },
        },
      }),
    ).toBe(false);
  });

  it('preserves Draft vocals/noVocals stems when a video_final job fails or working files drop for failed final', async () => {
    const deps = studioDeps(f.sql);
    const guideStored = await deps.media.put(FAKE_MP4, 'video/mp4');
    const voxStored = await deps.media.put(new Uint8Array([1, 2, 3, 4]), 'audio/wav');
    const bgStored = await deps.media.put(new Uint8Array([5, 6, 7, 8]), 'audio/wav');

    const work = {
      remixPrep: {
        submode: 'person_only' as const,
        sourceVideoUrl: 'https://cdn.example/src.mp4',
        guideKey: guideStored.key,
        vocalsKey: voxStored.key,
        noVocalsKey: bgStored.key,
        cutTimestampsSec: [2],
      },
    };
    await dropWorkingFiles(deps.media, work, { keepDraftDeps: true });
    await expect(deps.media.read(guideStored.key)).rejects.toThrow();
    expect(await deps.media.read(voxStored.key)).toBeTruthy();
    expect(await deps.media.read(bgStored.key)).toBeTruthy();

    // Full failJob path on a video_final keeps stems intact
    const film = await seedVideoAsset(deps, f.orgId, f.ids.owner, 6);
    const draftJob = await createStudioJob(deps, owner(), {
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
    if (!draftJob.ok) throw new Error(draftJob.code);
    await advanceStudioJobsWith(deps, { jobIds: [draftJob.job.id] });
    await advanceStudioJobsWith(deps, { jobIds: [draftJob.job.id] });
    const doneDraft = await pollStudioJobs(deps, owner(), f.orgId, [draftJob.job.id]);
    if (!doneDraft.ok) throw new Error(doneDraft.code);

    const fin = await createStudioJob(deps, owner(), {
      organizationId: f.orgId,
      requestId: requestId(),
      kind: 'video_final',
      draftOutputId: doneDraft.jobs[0]!.outputs[0]!.id,
    });
    if (!fin.ok) throw new Error(fin.code);
    await f.sql.query('update brand_studio_jobs set work = $2::jsonb where id = $1', [
      fin.job.id,
      JSON.stringify({ remixPrep: { submode: 'person_only', sourceVideoUrl: 'https://cdn.example/src.mp4', vocalsKey: voxStored.key, noVocalsKey: bgStored.key, cutTimestampsSec: [2] } }),
    ]);
    const claimed = (await f.sql.query<JobRow>("update brand_studio_jobs set claimed_at = now() where id = $1 returning *", [fin.job.id])).rows[0]!;
    const tok = claimed.claimed_at instanceof Date ? claimed.claimed_at.toISOString() : String(claimed.claimed_at);
    await failJob(deps, claimed, tok, 'failed', 'provider aborted');
    expect(await deps.media.read(voxStored.key)).toBeTruthy();
    expect(await deps.media.read(bgStored.key)).toBeTruthy();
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
