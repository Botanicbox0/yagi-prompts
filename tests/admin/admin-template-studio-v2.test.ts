import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compileAdminWorkflowToRecipe } from '@/lib/admin/template-copilot-contract';
import { administerPlatform } from '@/lib/creator-platform/admin';
import { saveMakerProfile } from '@/lib/makers/profile';
import { loadPromptBySlug } from '@/lib/prompts/repo';
import { parsePromptMedia } from '@/lib/prompts/schemas';
import { resolveMakerFileMeta } from '@/lib/recipes/assets';
import { loadTemplateRecipe } from '@/lib/recipes/repo';
import { emptyPostProcessSpec } from '@/lib/renders/post-process-contract';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { storeStudioReferenceBytes } from '@/lib/renders/studio-references';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { FIXTURE_USERS } from '@/scripts/fixtures';
import { ADMIN_VIEWER, adminHarness, expectOk, type AdminHarness } from '../helpers/admin';
import { runner } from '../helpers/pglite';

async function pngBytes(): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 235, g: 235, b: 235 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

describe('Admin Template Studio v2 draft-then-publish & Recipe v2 persistence', () => {
  let harness: AdminHarness;
  let root: string;
  let store: RenderStore;

  const companyUser = FIXTURE_USERS.pro.id;

  beforeEach(async () => {
    harness = await adminHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-studio-v2-'));
    store = createLocalRenderStore(root);
    const sql = runner(harness.db);

    for (const u of Object.values(FIXTURE_USERS)) {
      await sql.query('insert into auth.users (id) values ($1) on conflict (id) do nothing', [u.id]);
      await sql.query(
        'insert into profiles (id, email, display_name, locale, plan, is_admin) values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing',
        [u.id, u.email, u.displayName, u.locale, u.plan, u.isAdmin],
      );
    }

    await administerPlatform(sql, ADMIN_VIEWER, {
      action: 'creator',
      id: companyUser,
      active: true,
      contract: 'company-v1',
      payout: 'company',
      reason: 'Company studio maker',
    });
    await saveMakerProfile(sql, companyUser, { handle: 'studio_v2_maker', publicProfile: true });
  });

  afterEach(async () => {
    await harness.close();
    await rm(root, { recursive: true, force: true });
  });

  it('saves Stage 1 workflow as pending draft w/ Recipe v2 + BGM post-process, resolves studio asset handles, and publishes in Stage 2', async () => {
    const sql = runner(harness.db);
    const imgBytes = await pngBytes();
    const refImg = await storeStudioReferenceBytes(sql, store, {
      label: 'Perfume Bottle',
      role: 'product',
      reusable: true,
      bytes: imgBytes,
      createdBy: ADMIN_VIEWER.userId,
    });
    if (!refImg.ok) throw new Error(refImg.code);

    const mp3Header = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 10, 0xff, 0xfb, 0x90, 0x64]);
    const refAudio = await storeStudioReferenceBytes(sql, store, {
      label: 'Background Score',
      role: 'audio',
      reusable: true,
      bytes: mp3Header,
      createdBy: ADMIN_VIEWER.userId,
      clientDurationSeconds: 92,
    });
    if (!refAudio.ok) throw new Error(refAudio.code);

    // Ensure resolveMakerFileMeta falls back to studio_reference_assets for Recipe v2 runs.
    expect(await resolveMakerFileMeta(sql, refImg.asset.id)).toMatchObject({
      kind: 'image',
      mime: 'image/jpeg',
    });
    expect(await resolveMakerFileMeta(sql, refAudio.asset.id)).toMatchObject({
      kind: 'audio',
      mime: 'audio/mpeg',
    });

    const compiled = compileAdminWorkflowToRecipe({
      cast: 'solo',
      workflowSteps: [
        {
          id: 'shot1',
          kind: 'video',
          engine: 'seedance-2.5',
          aspect: '9:16',
          duration: 5,
          resolution: '720p',
          prompt: `{{selfie}} holding {{ref_1}} on a moonlit terrace.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
          inputAssetIds: [refImg.asset.id],
        },
        {
          id: 'shot2',
          kind: 'video',
          engine: 'seedance-2.5',
          aspect: '9:16',
          duration: 5,
          resolution: '720p',
          prompt: `Close-up smile of {{selfie}} as camera pushes in.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
          inputAssetIds: [],
        },
      ],
      attachedAssets: [
        {
          assetId: refImg.asset.id,
          kind: 'image',
          role: 'product',
          label: 'Perfume Bottle',
        },
        {
          assetId: refAudio.asset.id,
          kind: 'audio',
          role: 'audio',
          label: 'Background Score',
          durationSeconds: 92,
        },
      ],
      outputAudioAssetId: refAudio.asset.id,
      outputAudioStartSec: 2,
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) throw new Error(compiled.errors.join('; '));

    const ppSpec = {
      ...emptyPostProcessSpec(),
      enabled: true,
      audioLoudness: 'reels_music_9lufs' as const,
      audio: {
        assetId: refAudio.asset.id,
        mode: 'replace' as const,
        volume: 1,
        originalVolume: 0.25,
        startSec: 1.5,
        fadeOutSec: 0.8,
      },
    };

    const draftOutcome = expectOk(
      await harness.run('prompt.create', {
        saveMode: 'draft',
        title: 'Two Cut Perfume Reel',
        titleKo: '투컷 향수 릴스',
        promptText: '',
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '9:16',
        runtimeSeconds: '10',
        recipeJson: JSON.stringify(compiled.recipe),
        postProcessSpecJson: JSON.stringify(ppSpec),
      }),
    );

    const draftRow = (await loadPromptBySlug(sql, draftOutcome.detail!))!;
    expect(draftRow.status).toBe('pending');
    expect(draftRow.publishedAt).toBeNull();
    expect(draftRow.media).toBeNull();
    expect(draftRow.useCase).toEqual([]);
    expect(draftRow.postProcessSpec?.audio).toMatchObject({
      assetId: refAudio.asset.id,
      mode: 'replace',
    });
    expect(draftOutcome.to).toBe(`/admin/prompts/${draftRow.id}?step=media`);

    const savedRecipe = await loadTemplateRecipe(sql, draftRow.id);
    expect(savedRecipe?.steps).toHaveLength(2);
    expect(savedRecipe && 'segments' in savedRecipe.output ? savedRecipe.output.audio : null).toBe('bgm_audio');

    // Stage 2: Refuses publishNow=1 if no poster uploaded yet.
    const missingPoster = await harness.run('prompt.update', {
      id: draftRow.id,
      slug: draftRow.slug,
      title: draftRow.title,
      titleKo: draftRow.titleKo!,
      promptText: draftRow.promptText,
      useCase: ['mv'],
      handle: '',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: '10',
      publishNow: '1',
      saveMode: 'publish',
    });
    expect(missingPoster).toMatchObject({ ok: false, code: 'invalid' });
    expect((missingPoster as { detail?: string }).detail).toContain('poster:');

    // Stage 2: With poster + useCase -> transitions pending -> published + copies media to public-content.
    const posterFile = new File([new Uint8Array(imgBytes)], 'poster.png', { type: 'image/png' });
    const published = expectOk(
      await harness.run('prompt.update', {
        id: draftRow.id,
        slug: draftRow.slug,
        title: draftRow.title,
        titleKo: draftRow.titleKo!,
        promptText: draftRow.promptText,
        useCase: ['mv'],
        handle: '',
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '9:16',
        runtimeSeconds: '10',
        publishNow: '1',
        saveMode: 'publish',
        poster: posterFile,
      }),
    );
    expect(published.to).toBe('/admin/prompts');

    const liveRow = (await loadPromptBySlug(sql, draftRow.slug))!;
    expect(liveRow.status).toBe('published');
    expect(liveRow.publishedAt).not.toBeNull();
    expect(parsePromptMedia(liveRow.media).poster?.bucket).toBe('public-content');
  });

  it('refuses mutating recipeJson when linked to an accepted platform_formats row', async () => {
    const sql = runner(harness.db);
    const imgBytes = await pngBytes();
    const posterFile = new File([new Uint8Array(imgBytes)], 'poster.png', { type: 'image/png' });

    const created = expectOk(
      await harness.run('prompt.create', {
        title: 'Linked Format Recipe Guard',
        titleKo: '연결 포맷 레시피 잠금',
        promptText: `Portrait motion with @Image1.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        useCase: ['mv'],
        textVisibility: 'hidden',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        companyMakerId: companyUser,
        poster: posterFile,
      }),
    );
    const row = (await loadPromptBySlug(sql, created.detail!))!;
    const formatId = randomUUID();
    await sql.query(
      `insert into platform_formats (id, user_id, title, recipe, example_url, medium, status, template_id, title_ko, royalty_krw)
       values ($1, $2, $3, $4, null, 'video', 'accepted', $5, $6, 0)`,
      [formatId, companyUser, row.title, row.promptText, row.id, row.titleKo],
    );

    const compiled = compileAdminWorkflowToRecipe({
      cast: 'solo',
      workflowSteps: [
        {
          id: 'shot1',
          kind: 'video',
          engine: 'seedance-2.5',
          aspect: '9:16',
          duration: 5,
          resolution: '720p',
          prompt: `{{selfie}} motion.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
          inputAssetIds: [],
        },
      ],
      attachedAssets: [],
    });
    if (!compiled.ok) throw new Error('compile failed');

    const refused = await harness.run('prompt.update', {
      id: row.id,
      slug: row.slug,
      title: row.title,
      titleKo: row.titleKo!,
      promptText: row.promptText,
      useCase: ['mv'],
      handle: 'studio_v2_maker',
      textVisibility: 'hidden',
      models: ['seedance-2.5'],
      medium: 'video',
      engine: 'seedance-2.5',
      recipeJson: JSON.stringify(compiled.recipe),
    });
    expect(refused).toMatchObject({ ok: false, code: 'invalid' });
  });
});
