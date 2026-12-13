import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => ({
  revalidateTag: vi.fn(),
  unstable_cache: <T,>(fn: T) => fn,
}));

import { loadAllPromptInspectAssets } from '@/lib/prompts/inspect-assets';
import { insertPrompt } from '@/lib/prompts/repo';
import { storeStudioReferenceBytes, replacePromptReferences, listPromptReferences } from '@/lib/renders/studio-references';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { MAKER_ENGINE_IDS, type Recipe } from '@/lib/recipes/schema';
import { parsePostProcessSpecJson } from '@/lib/renders/post-process-contract';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { ADMIN_VIEWER, adminHarness, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

async function tinyPng(): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: 8, height: 8, channels: 3, background: { r: 24, g: 24, b: 27 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

describe('loadAllPromptInspectAssets (SPEC §3 & §6-3)', () => {
  let harness: AdminHarness;
  let store: RenderStore;

  const sql = () => runner(harness.db);

  beforeEach(async () => {
    harness = await adminHarness();
    store = createLocalRenderStore(harness.root);
    await sql().query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [ADMIN_VIEWER.userId]);
    await sql().query(
      `insert into profiles (id, email, display_name, locale, is_admin)
       values ($1, $2, 'Admin', 'ko', true) on conflict (id) do nothing`,
      [ADMIN_VIEWER.userId, ADMIN_VIEWER.email],
    );
  });

  afterEach(async () => {
    await harness.close();
  });

  it('loads creator recipe slots, fixed refs, part frame diagnostics, and post-process assets without exposing storage keys or test selfies', async () => {
    const png = await tinyPng();
    const promptId = randomUUID();
    const promptText = `Editorial fashion walk.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`;

    const slotStudioRef = await storeStudioReferenceBytes(sql(), store, {
      bytes: png,
      role: 'prop',
      label: 'Studio Slot Ref',
      containsPerson: false,
      reusable: true,
      createdBy: ADMIN_VIEWER.userId,
    });
    const fixedPropRef = await storeStudioReferenceBytes(sql(), store, {
      bytes: png,
      role: 'scene',
      label: 'Fixed Style Plate',
      containsPerson: false,
      reusable: true,
      createdBy: ADMIN_VIEWER.userId,
    });
    const logoRef = await storeStudioReferenceBytes(sql(), store, {
      bytes: png,
      role: 'prop',
      label: 'TWINGS Corner Logo',
      containsPerson: false,
      reusable: true,
      createdBy: ADMIN_VIEWER.userId,
    });
    expect(slotStudioRef.ok && fixedPropRef.ok && logoRef.ok).toBe(true);
    if (!slotStudioRef.ok || !fixedPropRef.ok || !logoRef.ok) return;

    // Seed an audio reference row in studio_reference_assets directly so post-process audio metadata loads cleanly
    const audioAssetId = 'ast_' + '9'.repeat(32);
    const audioSecretKey = `${ADMIN_VIEWER.userId}/${audioAssetId}.mp3`;
    await store.put(audioSecretKey, new Uint8Array([0x49, 0x44, 0x33]), 'audio/mpeg');
    await sql().query(
      `insert into studio_reference_assets (id, kind, role, label, storage_key, mime, bytes, sha256, duration_seconds, contains_person, reusable, created_by)
       values ($1, 'audio', 'audio', 'Upbeat Loop', $2, 'audio/mpeg', 3, $3, 12.5, false, true, $4)`,
      [audioAssetId, audioSecretKey, 'b'.repeat(64), ADMIN_VIEWER.userId],
    );

    const fmtHandleA = 'ast_' + 'a'.repeat(32);
    const fmtHandleEx = 'ast_' + 'e'.repeat(32);
    const secretFmtKeyA = `${ADMIN_VIEWER.userId}/secret-fmt-slot.png`;
    const secretFmtKeyEx = `${ADMIN_VIEWER.userId}/secret-fmt-example.mp4`;
    await store.put(secretFmtKeyA, png, 'image/png');
    await store.put(secretFmtKeyEx, new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]), 'video/mp4');

    const recipe: Recipe = {
      version: 2,
      slots: {
        selfie: {
          kind: 'image',
          source: 'user',
          required: true,
          role: 'person',
        },
        scene_plate: {
          source: 'creator',
          kind: 'image',
          asset: fmtHandleA,
          role: 'scene',
        },
        prop_ref: {
          source: 'creator',
          kind: 'image',
          asset: slotStudioRef.asset.id,
          role: 'look',
        },
      },
      steps: [
        {
          id: 'main',
          kind: 'video',
          engine: MAKER_ENGINE_IDS[5],
          inputs: ['selfie', 'scene_plate'],
          prompt: promptText,
          params: { aspect: '9:16', duration: 5, resolution: '720p' },
        },
      ],
      output: { from: 'main' },
    };

    const postProcessRaw = parsePostProcessSpecJson(
      JSON.stringify({
        enabled: true,
        renderer: 'ffmpeg',
        logo: {
          assetId: logoRef.asset.id,
          position: 'top_right',
          widthPct: 14,
          opacity: 0.9,
          timing: 'full',
          endingSeconds: 2,
        },
        audio: {
          assetId: audioAssetId,
          mode: 'mix',
          volume: 0.65,
          originalVolume: 0.5,
          startSec: 0,
          fadeOutSec: 1.5,
        },
        audioLoudness: 'reels_music_9lufs',
        letterboxBlack: true,
        subtitles: [],
      }),
    );
    expect(postProcessRaw?.ok).toBe(true);
    if (!postProcessRaw || !postProcessRaw.ok || !postProcessRaw.spec) return;

    await insertPrompt(sql(), {
      id: promptId,
      slug: 'inspect-full-demo',
      source: 'yagi',
      authorId: ADMIN_VIEWER.userId,
      authorHandle: 'makerdemo',
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Inspect Full Demo',
      titleKo: '인스펙트 전체 데모',
      promptText,
      featured: false,
      textVisibility: 'hidden',
      media: {},
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 5,
      priceCents: 690,
      priceKrw: 9900,
    });
    await sql().query(`update prompt_items set recipe = $1::jsonb where id = $2`, [
      JSON.stringify(recipe),
      promptId,
    ]);

    const formatId = randomUUID();
    await sql().query(
      `insert into platform_formats (id, user_id, title, recipe, example_url, medium, status, template_id, recipe_v2, royalty_krw)
       values ($1, $2, 'Maker Format', 'legacy', 'https://example.com', 'video', 'accepted', $3, $4::jsonb, 1000)`,
      [formatId, ADMIN_VIEWER.userId, promptId, JSON.stringify(recipe)],
    );
    await sql().query(
      `insert into platform_format_assets (id, format_id, user_id, role, kind, storage_key, mime, bytes, sha256)
       values
         ($1, $2, $3, 'reference', 'image', $4, 'image/png', 100, $5),
         ($6, $2, $3, 'example', 'video', $7, 'video/mp4', 120, $8)`,
      [
        fmtHandleA,
        formatId,
        ADMIN_VIEWER.userId,
        secretFmtKeyA,
        'c'.repeat(64),
        fmtHandleEx,
        secretFmtKeyEx,
        'd'.repeat(64),
      ],
    );

    await replacePromptReferences(sql(), promptId, [
      {
        assetId: fixedPropRef.asset.id,
        role: 'prop',
        mode: 'reference',
        usageNote: 'Color plate',
      },
    ]);
    const fixedRefs = await listPromptReferences(sql(), promptId);

    // Seed keyframes: hair mark at 0s (duplicatesCover on video) while makeup mark is omitted
    await sql().query(
      `update prompt_items set keyframes = $1::jsonb where id = $2`,
      [
        JSON.stringify([
          { kind: 'mark', part: 'hair', index: 0, timeSeconds: 0, labelEn: 'Hair', labelKo: '헤어' },
        ]),
        promptId,
      ],
    );

    // Seed a render_job with a test selfie key to prove showcaseSourceFace NEVER leaks it
    await sql().query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, resolution, locale, status,
         input_key, input_mime, result_key, result_mime, share_token, share_expires_at, finished_at,
         cost_usd, is_internal_test, template_version
       )
       values ($1, $2, $3, 'inspect-full-demo', 'video', 'seedance-2.5', '9:16', '720p', 'ko', 'succeeded',
               'private-user-folder/secret-test-selfie.jpg', 'image/jpeg',
               'res/secret-result.mp4', 'video/mp4', $4, now() + interval '3 days', now(),
               0.25, true, 1)`,
      [randomUUID(), ADMIN_VIEWER.userId, promptId, `share_${randomUUID()}`],
    );

    const bundle = await loadAllPromptInspectAssets(sql(), {
      promptId,
      slug: 'inspect-full-demo',
      medium: 'video',
      cast: 'solo',
      promptText,
      rawRecipe: recipe,
      recipe,
      fixedReferences: fixedRefs,
      postProcessSpec: postProcessRaw.spec,
      posterUrl: '/poster.jpg',
    });

    // (C) Showcase Source Face stays fail-closed unlinked
    expect(bundle.showcaseSourceFace).toEqual({
      linked: false,
      reason: 'unlinked_no_source_column',
    });

    // (A) Creator recipe slots + attached platform_format_assets example
    expect(bundle.creatorSlots).toHaveLength(3);
    const fmtSlot = bundle.creatorSlots.find((s) => s.handle === fmtHandleA);
    expect(fmtSlot).toMatchObject({
      slotKey: 'scene_plate',
      sourceTable: 'platform_format_assets',
      mediaUrl: `/api/admin/format-assets/${fmtHandleA}/media`,
      downloadUrl: `/api/admin/format-assets/${fmtHandleA}/media?download=1`,
    });
    const studioSlot = bundle.creatorSlots.find((s) => s.handle === slotStudioRef.asset.id);
    expect(studioSlot).toMatchObject({
      slotKey: 'prop_ref',
      sourceTable: 'studio_reference_assets',
      mediaUrl: `/api/admin/format-assets/${slotStudioRef.asset.id}/media`,
    });
    const attachedEx = bundle.creatorSlots.find((s) => s.handle === fmtHandleEx);
    expect(attachedEx).toMatchObject({
      slotKey: 'format_example',
      role: 'example',
      kind: 'video',
    });

    // (B) Fixed references
    expect(bundle.fixedReferences).toHaveLength(1);
    expect(bundle.fixedReferences[0]).toMatchObject({
      assetId: fixedPropRef.asset.id,
      mediaUrl: `/api/admin/reference-assets/${fixedPropRef.asset.id}/media`,
      downloadUrl: `/api/admin/reference-assets/${fixedPropRef.asset.id}/media?download=1`,
    });

    // (D) Part styling frames & duplicate-with-cover / missing flags
    const hairPart = bundle.partFrames.find((p) => p.partKey === 'hair');
    const makeupPart = bundle.partFrames.find((p) => p.partKey === 'makeup');
    expect(hairPart).toMatchObject({ duplicatesCover: true, missingMarks: false });
    expect(makeupPart).toMatchObject({ missingMarks: true });

    // (E) Post-process assets resolved
    expect(bundle.postProcess.enabled).toBe(true);
    expect(bundle.postProcess.logo).toMatchObject({
      assetId: logoRef.asset.id,
      mediaUrl: `/api/admin/reference-assets/${logoRef.asset.id}/media`,
      downloadUrl: `/api/admin/reference-assets/${logoRef.asset.id}/media?download=1`,
    });
    expect(bundle.postProcess.audio).toMatchObject({
      assetId: audioAssetId,
      mediaUrl: `/api/admin/reference-assets/${audioAssetId}/media`,
      downloadUrl: `/api/admin/reference-assets/${audioAssetId}/media?download=1`,
      durationSeconds: 12.5,
    });

    // Privacy check: raw storage keys and test input paths never appear in returned metadata
    const serialized = JSON.stringify(bundle);
    expect(serialized).not.toContain('secret-fmt-slot.png');
    expect(serialized).not.toContain('secret-fmt-example.mp4');
    expect(serialized).not.toContain(audioSecretKey);
    expect(serialized).not.toContain('secret-test-selfie.jpg');
    expect(serialized).not.toContain(fixedPropRef.asset.storageKey);
  });
});
