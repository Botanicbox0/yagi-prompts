import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
// @ts-expect-error -- plain Node module of the lane worker, without type declarations
import { toolCall } from '@/scripts/brand-studio-lane-mapping.mjs';
import { ObjectEditJobSchema, StudioJobCreateSchema } from '@/lib/brand-studio/contracts';
import { advanceStudioJobsWith } from '@/lib/brand-studio/engine';
import { studioEnv } from '@/lib/brand-studio/env';
import { createStudioJob } from '@/lib/brand-studio/jobs';
import { estimateImageUsd, selectableModels, studioModel, type StudioImageModel } from '@/lib/brand-studio/models';
import { buildStudioRequest, type StudioRequestInput } from '@/lib/brand-studio/provider/requests';
import type { StudioProviderRequest } from '@/lib/brand-studio/provider/types';
import { loadStudioState, pollStudioJobs } from '@/lib/brand-studio/service';
import type { JobRow, StudioJobParams } from '@/lib/brand-studio/types';
import { loadAllowance } from '@/lib/brand-studio/usage';
import { objectOpKrw } from '@/lib/brand-studio/usage-rate';
import { parseSunraQueueResult } from '@/lib/sunra/client';
import { requestId, seedImageAsset, studioDeps, studioFixture, viewerOf, type StudioFixture } from './helpers';

const baseParams = (patch: Partial<StudioJobParams> = {}): StudioJobParams => ({
  aspect: '4:3',
  resolution: '2K',
  seconds: null,
  audio: null,
  count: 1,
  locale: 'ko',
  ...patch,
});

const reqInput = (patch: Partial<StudioRequestInput> = {}): StudioRequestInput => ({
  kind: 'image',
  model: 'nano-banana-3',
  prompt: 'clean ceramic cup on stone',
  params: baseParams(),
  images: [],
  videos: [],
  ...patch,
});

describe('Nano Banana 3 registry & 4K cap (Phase 1)', () => {
  it('offers nano-banana-3 capped at 4K (no 8K) and keeps nano-banana-2.1 listed: false', () => {
    const offered = selectableModels('image').map((m) => m.id);
    expect(offered).toContain('nano-banana-3');
    expect(offered).not.toContain('nano-banana-2.1');

    const nb3 = studioModel('nano-banana-3') as StudioImageModel;
    expect(nb3).toMatchObject({
      id: 'nano-banana-3',
      availability: 'live',
      promptProfile: 'nano-banana',
      api: { alias: 'google/gemini-nano-banana-3' },
      mcp: { model: 'nano-banana-3' },
      resolutions: ['1K', '2K', '4K'],
      defaultResolution: '2K',
      maxReferences: 14,
      supportsTransparentBackground: true,
    });
    expect(nb3.listed).toBeUndefined();
    expect(nb3.resolutions).not.toContain('8K');
    expect(nb3.supportsOutputFormat).toBeUndefined();

    // Historical nano-banana-2.1 jobs/quotes continue resolving cleanly.
    const nb21 = studioModel('nano-banana-2.1') as StudioImageModel;
    expect(nb21.availability).toBe('live');
    expect(nb21.listed).toBe(false);
    expect(Math.round(estimateImageUsd({ model: 'nano-banana-3', resolution: '1K', references: 0 }) * 100)).toBe(4);
    expect(Math.round(estimateImageUsd({ model: 'nano-banana-3', resolution: '2K', references: 0 }) * 100)).toBe(5);
    expect(Math.round(estimateImageUsd({ model: 'nano-banana-3', resolution: '4K', references: 0 }) * 100)).toBe(12);
  });

  it('builds Nano Banana 3 API & account lane requests with transparent background without output_format on API lane', () => {
    const t2i = buildStudioRequest(reqInput({ params: baseParams({ resolution: '4K', background: 'transparent' }) }));
    expect(t2i.endpoint).toBe('google/gemini-nano-banana-3/text-to-image');
    expect(t2i.body).toMatchObject({ aspect_ratio: '4:3', resolution: '4K', background: 'transparent' });
    expect(t2i.body).not.toHaveProperty('output_format');
    expect(t2i.body).not.toHaveProperty('enable_web_search');

    const edit = buildStudioRequest(
      reqInput({
        images: [{ url: 'https://m/1.png' }],
        params: baseParams({ resolution: '2K', background: 'opaque' }),
      }),
    );
    expect(edit.endpoint).toBe('google/gemini-nano-banana-3/image-editing');
    expect(edit.body).toMatchObject({ images: ['https://m/1.png'], resolution: '2K', background: 'opaque' });
    expect(edit.body).not.toHaveProperty('output_format');

    const laneCall = toolCall(
      {
        kind: 'image',
        model: 'nano-banana-3',
        prompt: 'product shot',
        params: { aspect: '1:1', resolution: '2K', quality: null, background: 'transparent', count: 1 },
        inputs: [],
      },
      'proj',
    );
    expect(laneCall).toMatchObject({
      tool: 'create_image',
      input: { model: 'nano-banana-3', aspect_ratio: '1:1', resolution: '2K', output_format: 'png' },
    });
  });

  it('builds Object Studio endpoint payloads cleanly for decompose, extract, masked_edit, and relight', () => {
    const decomposeReq = buildStudioRequest(
      reqInput({
        params: baseParams({
          resolution: '1K',
          purpose: 'fill',
          objectOp: { op: 'decompose', source: { assetId: 'src-1' }, numLayers: 5 },
        }),
        objectMedia: { sourceUrl: 'https://m/source.png' },
      }),
    );
    expect(decomposeReq.endpoint).toBe('google/gemini-nano-banana-3/layer-decomposition');
    expect(decomposeReq.body).toMatchObject({
      image_url: 'https://m/source.png',
      num_layers: 5,
      aspect_ratio: 'auto',
      resolution: '1K',
      thinking_level: 'high',
    });

    const extractReq = buildStudioRequest(
      reqInput({
        params: baseParams({
          resolution: '1K',
          purpose: 'fill',
          objectOp: { op: 'extract', source: { assetId: 'src-1' }, objects: ['sneaker', 'watch'], placement: 'original' },
        }),
        objectMedia: { sourceUrl: 'https://m/source.png' },
      }),
    );
    expect(extractReq.endpoint).toBe('google/gemini-nano-banana-3/segment');
    expect(extractReq.body).toMatchObject({
      image_url: 'https://m/source.png',
      objects: ['sneaker', 'watch'],
      placement: 'original',
      resolution: '1K',
    });

    const maskedReq = buildStudioRequest(
      reqInput({
        prompt: 'matte ceramic mug',
        images: [{ url: 'https://m/ref.png' }],
        params: baseParams({
          resolution: '2K',
          purpose: 'fill',
          objectOp: { op: 'masked_edit', source: { assetId: 'src-1' }, maskAssetId: 'mask-1' },
        }),
        objectMedia: { sourceUrl: 'https://m/source.png', maskUrl: 'https://m/mask.png' },
      }),
    );
    expect(maskedReq.endpoint).toBe('google/gemini-nano-banana-3/masked-editing');
    expect(maskedReq.body).toMatchObject({
      image_urls: ['https://m/source.png', 'https://m/ref.png'],
      mask_url: 'https://m/mask.png',
      prompt: 'matte ceramic mug',
      resolution: '2K',
      output_format: 'png',
    });

    const relightReq = buildStudioRequest(
      reqInput({
        prompt: 'Harmonize lighting and cast shadows across all composite layers',
        params: baseParams({
          aspect: '4:5',
          resolution: '2K',
          purpose: 'fill',
          objectOp: { op: 'relight', source: { assetId: 'src-1' } },
        }),
        objectMedia: { sourceUrl: 'https://m/source.png' },
      }),
    );
    expect(relightReq.endpoint).toBe('google/gemini-nano-banana-3/image-editing');
    expect(relightReq.body).toMatchObject({
      images: ['https://m/source.png'],
      aspect_ratio: '4:5',
      resolution: '2K',
    });
  });

  it('extracts layers[] URLs as image/png outputs in parseSunraQueueResult', () => {
    const parsed = parseSunraQueueResult({
      layers: [
        'https://cdn.example.test/plate.png',
        { url: 'https://cdn.example.test/obj1.png', content_type: 'image/png' },
        { url: 'https://cdn.example.test/obj2.png' },
      ],
    });
    expect(parsed.files).toEqual([
      { url: 'https://cdn.example.test/plate.png', contentType: 'image/png' },
      { url: 'https://cdn.example.test/obj1.png', contentType: 'image/png' },
      { url: 'https://cdn.example.test/obj2.png', contentType: 'image/png' },
    ]);
  });
});

describe('Object Studio E2E pipeline (Phase 2)', () => {
  let f: StudioFixture;
  let deps: ReturnType<typeof studioDeps>;
  let sent: StudioProviderRequest[];

  beforeEach(async () => {
    f = await studioFixture();
    deps = studioDeps(f.sql);
    sent = [];
    const origSubmit = deps.provider.submit.bind(deps.provider);
    deps.provider.submit = (request, options) => {
      sent.push(request);
      return origSubmit(request, options);
    };
  });

  afterEach(async () => {
    await f.db.close();
  });

  const owner = () => viewerOf(f.ids.owner);
  const used = async () => (await loadAllowance(f.sql, f.orgId, deps.env)).usedKrw;
  const jobRow = async (id: string) =>
    (await f.sql.query<JobRow>('select * from brand_studio_jobs where id = $1', [id])).rows[0]!;

  it('validates ObjectEditJobSchema rules and executes decompose -> transparent outputs -> hidden from wall', async () => {
    const srcId = await seedImageAsset(deps, f.orgId, f.ids.owner, { width: 512, height: 512 });

    expect(
      ObjectEditJobSchema.safeParse({
        kind: 'object_edit',
        op: 'extract',
        organizationId: f.orgId,
        requestId: requestId(),
        source: { assetId: srcId },
        resolution: '1K',
        objects: [],
      }).success,
    ).toBe(false);

    expect(
      ObjectEditJobSchema.safeParse({
        kind: 'object_edit',
        op: 'masked_edit',
        organizationId: f.orgId,
        requestId: requestId(),
        source: { assetId: srcId },
        resolution: '2K',
        prompt: 'ok',
      }).success,
    ).toBe(false);

    const payload = {
      kind: 'object_edit' as const,
      op: 'decompose' as const,
      organizationId: f.orgId,
      requestId: requestId(),
      source: { assetId: srcId },
      resolution: '1K' as const,
      numLayers: 4,
    };
    expect(StudioJobCreateSchema.safeParse(payload).success).toBe(true);

    const created = await createStudioJob(deps, owner(), payload);
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(created.job).toMatchObject({
      kind: 'image',
      model: 'nano-banana-3',
      purpose: 'fill',
      objectOp: 'decompose',
      estimateKrw: objectOpKrw({ op: 'decompose', resolution: '1K', count: 4 }),
    });
    const inserted = await jobRow(created.job.id);
    expect(inserted.lane).toBe('sunra_api');
    expect(inserted.work.stickLane).toBe('sunra_api');

    await advanceStudioJobsWith(deps, { jobIds: [created.job.id] });
    expect(sent[0]?.endpoint).toBe('google/gemini-nano-banana-3/layer-decomposition');

    const poll = await pollStudioJobs(deps, owner(), f.orgId, [created.job.id]);
    expect(poll.ok).toBe(true);
    if (!poll.ok) return;
    const job = poll.jobs.find((j) => j.id === created.job.id)!;
    expect(job.status).toBe('succeeded');
    expect(job.outputs).toHaveLength(4);
    // Output 1+ are RGBA transparent cutouts from fakeObjectLayerPng.
    const outKey = (
      await f.sql.query<{ storage_key: string }>('select storage_key from brand_studio_outputs where id = $1', [
        job.outputs[1]!.id,
      ])
    ).rows[0]!.storage_key;
    const cutoutBytes = await deps.media.read(outKey);
    const meta = await sharp(Buffer.from(cutoutBytes)).metadata();
    expect(meta.hasAlpha).toBe(true);

    // Wall queries in studio state exclude internal `purpose: 'fill'` jobs cleanly without altering baseline parity keys.
    const state = await loadStudioState(deps, owner(), f.orgId);
    expect(state.ok).toBe(true);
    if (!state.ok) return;
    expect(state.jobs.some((j) => j.id === created.job.id)).toBe(false);
    expect(studioEnv({ BRAND_STUDIO_PROVIDER: 'fake' }).apiConfigured).toBe(true);
  });

  it('executes extract, masked_edit, and relight end-to-end and refunds on failure', async () => {
    const srcId = await seedImageAsset(deps, f.orgId, f.ids.owner, { width: 512, height: 512 });
    const maskId = await seedImageAsset(deps, f.orgId, f.ids.owner, { width: 512, height: 512 });

    const extract = await createStudioJob(deps, owner(), {
      kind: 'object_edit',
      op: 'extract',
      organizationId: f.orgId,
      requestId: requestId(),
      source: { assetId: srcId },
      resolution: '1K',
      objects: ['bottle', 'cap'],
      placement: 'original',
    });
    expect(extract.ok).toBe(true);
    if (!extract.ok) return;

    const masked = await createStudioJob(deps, owner(), {
      kind: 'object_edit',
      op: 'masked_edit',
      organizationId: f.orgId,
      requestId: requestId(),
      source: { assetId: srcId },
      maskAssetId: maskId,
      prompt: 'turn into brushed aluminum',
      resolution: '2K',
      aspect: '1:1',
    });
    expect(masked.ok).toBe(true);
    if (!masked.ok) return;

    const relight = await createStudioJob(deps, owner(), {
      kind: 'object_edit',
      op: 'relight',
      organizationId: f.orgId,
      requestId: requestId(),
      source: { assetId: srcId },
      resolution: '1K',
      aspect: '1:1',
    });
    expect(relight.ok).toBe(true);
    if (!relight.ok) return;

    const failEdit = await createStudioJob(deps, owner(), {
      kind: 'object_edit',
      op: 'masked_edit',
      organizationId: f.orgId,
      requestId: requestId(),
      source: { assetId: srcId },
      maskAssetId: maskId,
      prompt: 'red bottle [[fake:reject]]',
      resolution: '1K',
    });
    expect(failEdit.ok).toBe(true);
    if (!failEdit.ok) return;

    await advanceStudioJobsWith(deps, {
      jobIds: [extract.job.id, masked.job.id, relight.job.id, failEdit.job.id],
    });
    const poll = await pollStudioJobs(deps, owner(), f.orgId, [
      extract.job.id,
      masked.job.id,
      relight.job.id,
      failEdit.job.id,
    ]);
    expect(poll.ok).toBe(true);
    if (!poll.ok) return;

    const byId = new Map(poll.jobs.map((j) => [j.id, j]));
    expect(byId.get(extract.job.id)?.outputs).toHaveLength(2);
    expect(byId.get(masked.job.id)?.status).toBe('succeeded');
    expect(byId.get(relight.job.id)?.status).toBe('succeeded');
    expect(byId.get(failEdit.job.id)).toMatchObject({ status: 'failed', estimateKrw: 0 });

    const expectedSpend =
      objectOpKrw({ op: 'extract', resolution: '1K', count: 2 }) +
      objectOpKrw({ op: 'masked_edit', resolution: '2K' }) +
      objectOpKrw({ op: 'relight', resolution: '1K' });
    expect(await used()).toBe(expectedSpend);
  });

  it('refuses object_edit when API lane is unavailable and keeps apiConfigured false without a live key', async () => {
    const srcId = await seedImageAsset(deps, f.orgId, f.ids.owner);
    const closedDeps = studioDeps(f.sql, { env: { ...deps.env, apiConfigured: false } });

    const refused = await createStudioJob(closedDeps, owner(), {
      kind: 'object_edit',
      op: 'decompose',
      organizationId: f.orgId,
      requestId: requestId(),
      source: { assetId: srcId },
      resolution: '1K',
      numLayers: 4,
    });
    expect(refused).toEqual({ ok: false, code: 'provider_unavailable' });

    const state = await loadStudioState(closedDeps, owner(), f.orgId);
    expect(state.ok).toBe(true);
    expect(studioEnv({ BRAND_STUDIO_PROVIDER: 'live' }).apiConfigured).toBe(false);
  });
});
