import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ArkAssetsClient } from '@/lib/ark/assets';
import type { ArkClient, ArkTask, CreateVideoTaskInput } from '@/lib/ark/client';
import { BEAUTY_AD_TEMPLATE_ID } from '@/lib/renders/template-references';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { createRenderJob, runRenderPass, type RenderPassDeps } from '@/lib/renders/service';
import {
  computeTemplateReferenceSlots,
  parseFixedReferencesJson,
  totalReferenceVideoSeconds,
  validatePromptFixedReferences,
} from '@/lib/renders/studio-reference-contract';
import {
  completePresignedStudioReference,
  listPromptReferences,
  listReusableStudioReferences,
  loadRenderJobReferences,
  presignStudioReferenceUpload,
  replacePromptReferences,
  resolveTemplateFixedReferences,
  snapshotRenderJobReferences,
  storeStudioReferenceBytes,
  updateStudioReferenceAsset,
} from '@/lib/renders/studio-references';
import { ADMIN_VIEWER } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const VIDEO_TEMPLATE = 'neon-alley-dolly';
const MP4_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 1, 2, 3, 4]);
const MP3_BYTES = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x11, 0x22]);

async function makePngBytes(): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: 8, height: 8, channels: 4, background: { r: 20, g: 40, b: 80, alpha: 0.5 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

function fakeAssets(): ArkAssetsClient {
  return {
    async createVisualValidateSession(input) { return { bytedToken: 'tok', h5Link: 'https://h5.test/x', callbackUrl: input.callbackUrl }; },
    async getVisualValidateResult() { return { groupId: 'grp-1' }; },
    async createAsset() { return { id: 'asset-1' }; },
    async getAsset() {
      return {
        id: 'asset-1', groupId: 'grp-1', status: 'Active', createdAt: '2026-09-10T00:00:00Z',
        lastInferenceAt: null, assetType: 'Image', name: '', url: 'https://store.test/photo.jpg',
        updatedAt: '2026-09-10T00:00:00Z', projectName: 'default', moderation: { strategy: 'Default' },
      };
    },
    async listAssets() { return []; },
    async listAssetGroups() { return []; },
    async deleteAsset() {},
    async createAssetGroup() { return { id: 'group-aigc-fake' }; },
    async deleteAssetGroup() {},
  };
}

describe('studio reference contract', () => {
  it('computes deterministic token numbers after customer solo/couple slots', () => {
    const solo = computeTemplateReferenceSlots({
      cast: 'solo',
      items: [
        { assetId: `ast_${'1'.repeat(32)}`, kind: 'image', role: 'product', label: 'Lip gloss' },
        { assetId: `ast_${'2'.repeat(32)}`, kind: 'video', role: 'motion', label: 'Dolly turn', durationSeconds: 6 },
        { assetId: `ast_${'3'.repeat(32)}`, kind: 'audio', role: 'audio', label: 'Beat' },
      ],
    });
    expect(solo.customerTokens).toEqual(['@Image1']);
    expect(solo.chips.map((c) => c.token)).toEqual(['@Image2', '@Video1', '@Audio1']);

    const couple = computeTemplateReferenceSlots({
      cast: 'couple',
      items: [{ assetId: `ast_${'4'.repeat(32)}`, kind: 'image', role: 'scene', label: 'Cafe' }],
    });
    expect(couple.customerTokens).toEqual(['@Image1', '@Image2']);
    expect(couple.chips.map((c) => c.token)).toEqual(['@Image3']);
  });

  it('validates prompt tokens, engine constraints, duration caps, and real-person bans', () => {
    const baseImg = { assetId: `ast_${'a'.repeat(32)}`, kind: 'image' as const, role: 'product' as const, label: 'Bottle' };
    const baseVid = { assetId: `ast_${'b'.repeat(32)}`, kind: 'video' as const, role: 'motion' as const, label: 'Motion', durationSeconds: 8 };
    const baseAud = { assetId: `ast_${'c'.repeat(32)}`, kind: 'audio' as const, role: 'audio' as const, label: 'BGM' };

    expect(
      validatePromptFixedReferences({
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText: '@image1 holds @image2 moving like @video1 to @audio1',
        items: [baseImg, baseVid, baseAud],
      }),
    ).toEqual({ ok: true, errors: [], warnings: [] });

    expect(
      validatePromptFixedReferences({
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText: '@image1 holds @image3',
        items: [baseImg],
      }),
    ).toMatchObject({ ok: false, errors: [expect.stringMatching(/@Image3/)] });

    expect(
      validatePromptFixedReferences({
        medium: 'image',
        cast: 'solo',
        engine: 'gpt-image-2',
        promptText: '@image1 with @video1',
        items: [baseVid],
      }),
    ).toMatchObject({ ok: false, errors: [expect.stringMatching(/image templates/)] });

    expect(
      validatePromptFixedReferences({
        medium: 'video',
        cast: 'solo',
        engine: 'kling-omni',
        promptText: '@image1 with @audio1',
        items: [baseAud],
      }),
    ).toMatchObject({ ok: false, errors: [expect.stringMatching(/does not support audio/)] });

    expect(
      validatePromptFixedReferences({
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText: '@image1 holds @image2',
        items: [{ ...baseImg, containsPerson: true }],
      }),
    ).toMatchObject({ ok: false, errors: [expect.stringMatching(/real-person/)] });

    expect(
      validatePromptFixedReferences({
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText: '@image1 @video1 @video2',
        items: [baseVid, { ...baseVid, assetId: `ast_${'d'.repeat(32)}` }],
      }),
    ).toMatchObject({ ok: false, errors: [expect.stringMatching(/at most 1 video/)] });

    expect(
      validatePromptFixedReferences({
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText: '@image1 moves with @video1',
        items: [{ ...baseVid, durationSeconds: 1 }],
      }),
    ).toMatchObject({ ok: false, errors: [expect.stringMatching(/2–30s/)] });
  });

  it('parses fixedReferencesJson cleanly and returns null when empty', () => {
    expect(parseFixedReferencesJson('   ')).toBeNull();
    expect(parseFixedReferencesJson('not json')).toMatchObject({ ok: false });
    expect(
      parseFixedReferencesJson(JSON.stringify([{ assetId: `ast_${'a'.repeat(32)}`, role: 'product' }, { assetId: `ast_${'a'.repeat(32)}` }])),
    ).toEqual({
      ok: true,
      items: [{ assetId: `ast_${'a'.repeat(32)}`, role: 'product' }],
    });
  });
});

describe('studio reference repository and render integration', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;
  let templateId: string;

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-studio-refs-'));
    store = createLocalRenderStore(root);
    templateId = (await h.sql.query<{ id: string }>('select id from prompt_items where slug = $1', [VIDEO_TEMPLATE])).rows[0]!.id;
  });

  afterEach(async () => {
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  it('stores, deduplicates by sha256, toggles reusable, and completes presigned AV uploads', async () => {
    const png = await makePngBytes();
    const first = await storeStudioReferenceBytes(h.sql, store, {
      label: 'Product lip gloss',
      role: 'product',
      reusable: false,
      bytes: png,
      createdBy: ADMIN_VIEWER.userId,
    });
    if (!first.ok) throw new Error(first.code);
    expect(first.deduplicated).toBe(false);
    expect(first.asset.mime).toBe('image/png');
    expect(first.asset.width).toBe(8);
    expect(first.asset.reusable).toBe(false);

    // Same bytes with reusable=true deduplicate and promote reusable flag.
    const dup = await storeStudioReferenceBytes(h.sql, store, {
      label: 'Duplicate bottle',
      role: 'product',
      reusable: true,
      bytes: png,
      createdBy: ADMIN_VIEWER.userId,
    });
    if (!dup.ok) throw new Error(dup.code);
    expect(dup.deduplicated).toBe(true);
    expect(dup.asset.id).toBe(first.asset.id);
    expect(dup.asset.reusable).toBe(true);

    // Presign + complete path for video.
    const presigned = await presignStudioReferenceUpload(store, { mime: 'video/mp4', bytes: MP4_BYTES.byteLength });
    if (!presigned.ok) throw new Error(presigned.code);
    expect(presigned.kind).toBe('video');
    await store.put(presigned.storageKey, MP4_BYTES, 'video/mp4');
    const completed = await completePresignedStudioReference(h.sql, store, {
      assetId: presigned.assetId,
      storageKey: presigned.storageKey,
      label: 'Orbit motion',
      role: 'motion',
      reusable: true,
      clientDurationSeconds: 8,
    });
    if (!completed.ok) throw new Error(completed.code);
    expect(completed.asset.durationSeconds).toBe(8);

    const reusable = await listReusableStudioReferences(h.sql);
    expect(reusable.map((a) => a.id)).toEqual([completed.asset.id, first.asset.id]);

    const patched = await updateStudioReferenceAsset(h.sql, completed.asset.id, { reusable: false });
    expect(patched?.reusable).toBe(false);
    expect((await listReusableStudioReferences(h.sql)).map((a) => a.id)).toEqual([first.asset.id]);
  });

  it('binds template references, falls back to BEAUTY_AD_TEMPLATE_ID, and snapshots render_job_references', async () => {
    const legacy = await resolveTemplateFixedReferences(h.sql, BEAUTY_AD_TEMPLATE_ID, 'https://twings.test');
    expect(legacy).toEqual({
      source: 'legacy',
      urls: ['https://twings.test/templates/beauty-ad/yagi-lip-gloss.jpg'],
    });

    const png = await makePngBytes();
    const imgAsset = await storeStudioReferenceBytes(h.sql, store, { label: 'Prop', role: 'product', reusable: true, bytes: png });
    const vidAsset = await storeStudioReferenceBytes(h.sql, store, {
      label: 'Motion ref', role: 'motion', reusable: false, bytes: MP4_BYTES, clientDurationSeconds: 7,
    });
    const audAsset = await storeStudioReferenceBytes(h.sql, store, {
      label: 'BGM ref', role: 'audio', reusable: false, bytes: MP3_BYTES,
    });
    if (!imgAsset.ok || !vidAsset.ok || !audAsset.ok) throw new Error('store failed');

    await replacePromptReferences(h.sql, templateId, [
      { assetId: imgAsset.asset.id, role: 'product' },
      { assetId: vidAsset.asset.id, role: 'motion' },
      { assetId: audAsset.asset.id, role: 'audio' },
    ]);
    await h.sql.query(
      'update prompt_items set prompt_text = $2 where id = $1',
      [templateId, '@image1 holds @image2 moving like @video1 over @audio1'],
    );
    await h.sql.query(`insert into identity_groups (user_id, status, group_id, verified_at) values ($1, 'active', 'grp-1', now())`, [ADMIN_VIEWER.userId]);

    const signedUrls: Record<string, string> = {
      [imgAsset.asset.storageKey]: 'https://r2.example.test/ref-img.png',
      [vidAsset.asset.storageKey]: 'https://r2.example.test/ref-vid.mp4',
      [audAsset.asset.storageKey]: 'https://r2.example.test/ref-aud.mp3',
    };
    const renderStore: RenderStore = {
      ...store,
      url: async (key) => signedUrls[key] ?? `https://r2.example.test/${key}`,
    };

    const created = await createRenderJob(
      { sql: h.sql, store: renderStore, mode: 'liveness' },
      ADMIN_VIEWER,
      { templateSlug: VIDEO_TEMPLATE, aspect: '9:16', photo: { bytes: png, mime: 'image/png' }, locale: 'ko' },
    );
    if (!created.ok) throw new Error(created.code);

    const calls: CreateVideoTaskInput[] = [];
    const ark: ArkClient = {
      async createVideoTask(input) {
        calls.push(input);
        return { id: 'cgt-fixed-refs' };
      },
      async getVideoTask(): Promise<ArkTask> {
        return {
          id: 'cgt-fixed-refs', model: 'seedance-2.0', status: 'running',
          videoUrl: null, error: null, completionTokens: null,
          createdAt: '2026-09-10T00:00:00Z', updatedAt: '2026-09-10T00:00:00Z',
        };
      },
    };
    const passDeps: RenderPassDeps = {
      sql: h.sql,
      store: renderStore,
      assets: fakeAssets(),
      siteUrl: 'https://twings.test',
      mode: 'liveness',
      notifier: null,
      engines: { ark },
    };

    const report = await runRenderPass(passDeps, { jobId: created.id });
    expect(report).toMatchObject({ waiting: 1, failed: 0 });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.content).toEqual([
      { type: 'text', text: 'Image 1 holds Image 2 moving like Video 1 over Audio 1' },
      { type: 'image_url', image_url: { url: 'asset://asset-1' }, role: 'reference_image' },
      { type: 'image_url', image_url: { url: 'https://r2.example.test/ref-img.png' }, role: 'reference_image' },
      { type: 'video_url', video_url: { url: 'https://r2.example.test/ref-vid.mp4' }, role: 'reference_video' },
      { type: 'audio_url', audio_url: { url: 'https://r2.example.test/ref-aud.mp3' }, role: 'reference_audio' },
    ]);

    // Replacing the template's fixed references afterwards must NOT mutate the order's snapshot.
    await replacePromptReferences(h.sql, templateId, []);
    expect(await listPromptReferences(h.sql, templateId)).toEqual([]);
    const snap = await loadRenderJobReferences(h.sql, created.id);
    expect(snap).toHaveLength(3);
    expect(snap.map((s) => ({ kind: s.kind, label: s.label, durationSeconds: s.durationSeconds }))).toEqual([
      { kind: 'image', label: 'Prop', durationSeconds: null },
      { kind: 'video', label: 'Motion ref', durationSeconds: 7 },
      { kind: 'audio', label: 'BGM ref', durationSeconds: null },
    ]);
    expect(totalReferenceVideoSeconds(snap)).toBe(7);

    // Calling snapshotRenderJobReferences again is idempotent.
    await snapshotRenderJobReferences(h.sql, created.id, []);
    expect(await loadRenderJobReferences(h.sql, created.id)).toHaveLength(3);
  });
});
