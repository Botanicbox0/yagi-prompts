import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderToString } from 'react-dom/server';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { AdminTemplateStudio } from '@/components/admin/admin-template-studio';
import { RecipeEditor } from '@/components/recipes/recipe-editor';
import { dispatchAdminMcpJsonRpc } from '@/lib/admin/mcp-server';
import { buildAdminStudioCopy } from '@/lib/admin/template-studio-copy';
import { compileAdminWorkflowToRecipe } from '@/lib/admin/template-copilot-contract';
import { administerPlatform } from '@/lib/creator-platform/admin';
import { promptCharLimit } from '@/lib/engines/prompt-limits';
import { applyFashionHeadMask } from '@/lib/freestyle/fashion-mask';
import type { StudioMediaStore } from '@/lib/brand-studio/media-store';
import { VIDEO_ENGINE_IDS } from '@/lib/images/engines';
import { buildAdminRecipeSlotMap } from '@/lib/admin/template-copilot-contract';
import { importMakerSourceToFormat } from '@/lib/makers/import-source';
import { saveMakerProfile } from '@/lib/makers/profile';
import { handleMcp } from '@/lib/mcp/server';
import { storeMakerFile } from '@/lib/recipes/assets';
import { resolveAutoTemplateEngine } from '@/lib/recipes/auto-engine';
import { makerAction } from '@/lib/recipes/maker';
import { MAKER_ENGINE_IDS, parseRecipe } from '@/lib/recipes/schema';
import {
  buildDirectSelfieFallbackDraft,
  buildTwoPanelGarmentSheetPrompt,
  hasThreePanelFaceBypass,
} from '@/lib/recipes/sota-compile-guard';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { storeStudioReferenceBytes } from '@/lib/renders/studio-references';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { engineOrdersOpen } from '@/lib/twings/resolution';
import { en } from '@/messages/en';
import { ko } from '@/messages/ko';
import { ADMIN_VIEWER, viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const maker = viewerOf('free');
const stranger = viewerOf('pro');

function validMp4Bytes(): Uint8Array {
  return new Uint8Array(
    Buffer.concat([
      Buffer.from('000000186674797069736f6d0000020069736f6d69736f326d703431', 'hex'),
      Buffer.alloc(64, 0),
    ]),
  );
}

async function twoTonePortraitPng(width = 100, height = 200): Promise<Uint8Array> {
  // Top 40% warm skin/hair tone (#E0A080), bottom 60% vibrant cobalt garment (#2050DC)
  const channels = 3;
  const raw = Buffer.alloc(width * height * channels);
  const splitY = Math.floor(height * 0.4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * channels;
      if (y < splitY) {
        raw[idx] = 224;
        raw[idx + 1] = 160;
        raw[idx + 2] = 128;
      } else {
        raw[idx] = 32;
        raw[idx + 1] = 80;
        raw[idx + 2] = 220;
      }
    }
  }
  const buf = await sharp(raw, { raw: { width, height, channels } }).png().toBuffer();
  return new Uint8Array(buf);
}

describe('Template Chat Studio, HappyWan Auto Router & Dual Garment Architecture', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-template-chat-studio-'));
    store = createLocalRenderStore(root);
    await administerPlatform(h.sql, ADMIN_VIEWER, {
      action: 'creator',
      id: maker.userId,
      active: true,
      contract: 'pilot-v1',
      reason: 'Template studio maker',
    });
    await saveMakerProfile(h.sql, maker.userId!, { handle: 'chat_studio_maker', publicProfile: true });
    await administerPlatform(h.sql, ADMIN_VIEWER, {
      action: 'creator',
      id: stranger.userId,
      active: true,
      contract: 'pilot-v1',
      reason: 'Other maker',
    });
  });

  afterEach(async () => {
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  it('opens happywan across engine lists, char limits, and order routing', () => {
    expect(VIDEO_ENGINE_IDS).toContain('happywan');
    expect(MAKER_ENGINE_IDS).toContain('happywan');
    expect(promptCharLimit('happywan')).toBe(15_000);
    expect(engineOrdersOpen({ engine: 'happywan', medium: 'video' })).toBe(true);
  });

  it('resolves Auto engine cleanly for video, long video, image, typography, and manual override', () => {
    expect(resolveAutoTemplateEngine({ medium: 'video', selection: 'auto', durationSeconds: 5 })).toMatchObject({
      engine: 'happywan',
      mode: 'auto',
    });
    expect(resolveAutoTemplateEngine({ medium: 'video', selection: 'auto', durationSeconds: 20 })).toMatchObject({
      engine: 'happywan',
      mode: 'auto',
    });
    expect(resolveAutoTemplateEngine({ medium: 'video', selection: 'auto', durationSeconds: 45 })).toMatchObject({
      engine: 'happywan',
      mode: 'auto',
    });
    expect(resolveAutoTemplateEngine({ medium: 'video', selection: 'auto', durationSeconds: 20, allowHappyWan: false })).toMatchObject({
      engine: 'seedance-2.5',
      mode: 'auto',
    });
    expect(resolveAutoTemplateEngine({ medium: 'image', selection: 'auto', promptHint: 'Editorial fashion portrait' })).toMatchObject({
      engine: 'seedream-5.5',
      mode: 'auto',
    });
    expect(resolveAutoTemplateEngine({ medium: 'image', selection: 'auto', promptHint: 'Bold magazine poster typography headline' })).toMatchObject({
      engine: 'gpt-image-2.6-flare',
      mode: 'auto',
    });
    expect(resolveAutoTemplateEngine({ medium: 'video', selection: 'seedance-2.5', durationSeconds: 5 })).toMatchObject({
      engine: 'seedance-2.5',
      mode: 'manual',
    });
  });

  it('compiles garment video to a person-free 2-panel sheet step + direct-selfie HappyWan step, supports grey_masked_direct, and rejects 3-panel face sheets', () => {
    const refAssetId = `ast_${'a'.repeat(32)}`;
    const sheetPrompt = buildTwoPanelGarmentSheetPrompt('{{ref_1}}', 'plaid shirt and brown mini skirt');
    expect(sheetPrompt).toContain('16:9');
    expect(sheetPrompt).toContain('LEFT PANEL');
    expect(sheetPrompt).toContain('RIGHT PANEL');
    expect(sheetPrompt).toContain('zero human model');
    expect(sheetPrompt).toContain('zero face');

    const twoStep = buildDirectSelfieFallbackDraft({
      medium: 'video',
      look: 'female',
      prompt: 'Seoul alleyway golden hour fashion walk',
      garmentSlots: [{ name: 'ref_1', asset: refAssetId, role: 'look' }],
    });
    expect(twoStep.engine).toBe('happywan');
    expect(twoStep.recipe.steps).toHaveLength(2);
    expect(twoStep.recipe.steps[0]).toMatchObject({
      id: 'garment_sheet',
      kind: 'image',
      engine: 'nano-banana-3',
      inputs: ['ref_1'],
      params: { aspect: '16:9' },
    });
    expect(twoStep.recipe.steps[0]!.inputs).not.toContain('selfie');
    expect(twoStep.recipe.steps[1]).toMatchObject({
      id: 'film',
      kind: 'video',
      engine: 'happywan',
      inputs: ['selfie', 'garment_sheet'],
    });
    expect(parseRecipe(twoStep.recipe, { studio: true }).ok).toBe(true);
    expect(hasThreePanelFaceBypass(twoStep.recipe).detected).toBe(false);

    const directMasked = buildDirectSelfieFallbackDraft({
      medium: 'video',
      look: 'female',
      prompt: 'Seoul alleyway walk',
      garmentSlots: [{ name: 'ref_1', asset: refAssetId, role: 'look' }],
      garmentMode: 'grey_masked_direct',
    });
    expect(directMasked.recipe.steps).toHaveLength(1);
    expect(directMasked.recipe.steps[0]!.inputs).toEqual(['selfie', 'ref_1']);
    expect(parseRecipe(directMasked.recipe, { studio: true }).ok).toBe(true);

    expect(hasThreePanelFaceBypass('Create a 3-panel character turnaround sheet of {{selfie}}').detected).toBe(true);
    expect(
      hasThreePanelFaceBypass({
        version: 2,
        slots: { selfie: { kind: 'image', source: 'user', required: true } },
        steps: [
          {
            id: 'prep',
            kind: 'image',
            engine: 'seedream-5.5',
            inputs: ['selfie'],
            prompt: 'Character turnaround sheet of {{selfie}} portrait',
            params: { aspect: '4:5' },
          },
          {
            id: 'film',
            kind: 'video',
            engine: 'happywan',
            inputs: ['prep'],
            prompt: 'Animate {{prep}} walking.',
            params: { aspect: '9:16', duration: 5, resolution: '720p' },
          },
        ],
        output: { from: 'film' },
      }).detected,
    ).toBe(true);
  });

  it('compiles Admin person-free garment_sheet prep step without injecting {{selfie}} into Step 1', async () => {
    const imgBytes = await twoTonePortraitPng();
    const refImg = await storeStudioReferenceBytes(h.sql, store, {
      label: 'Checkered Outfit Photo',
      role: 'look',
      reusable: true,
      bytes: imgBytes,
      createdBy: ADMIN_VIEWER.userId,
    });
    if (!refImg.ok) throw new Error(refImg.code);

    const compiled = compileAdminWorkflowToRecipe({
      cast: 'solo',
      workflowSteps: [
        {
          id: 'garment_sheet',
          kind: 'image',
          engine: 'seedream-5.5',
          aspect: '16:9',
          prompt: buildTwoPanelGarmentSheetPrompt('@Image1'),
          inputAssetIds: [refImg.asset.id],
        },
        {
          id: 'shot2',
          kind: 'video',
          engine: 'happywan',
          aspect: '9:16',
          duration: 5,
          resolution: '720p',
          prompt: `Keep identity of {{selfie}} wearing {{garment_sheet}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
          inputAssetIds: [],
        },
      ],
      attachedAssets: [
        {
          assetId: refImg.asset.id,
          kind: 'image',
          role: 'look',
          label: 'Checkered Outfit Photo',
          durationSeconds: null,
        },
      ],
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.recipe.steps[0]!.inputs).toEqual(['ref_1']);
    expect(compiled.recipe.steps[0]!.prompt).toContain('{{ref_1}}');
    expect(compiled.recipe.steps[0]!.prompt).not.toContain('{{selfie}}');
    expect(compiled.recipe.steps[1]!.inputs).toContain('selfie');
    expect(compiled.recipe.steps[1]!.inputs).toContain('garment_sheet');
    expect(parseRecipe(compiled.recipe, { studio: true }).ok).toBe(true);
  });

  it('masks upper face + hair in solid #808080 grey while preserving full dimensions and lower garment colors', async () => {
    const src = await twoTonePortraitPng(100, 200);
    const out = await applyFashionHeadMask(src, 'image/png', {
      mode: 'grey_mask',
      cropTopPercent: 32,
    });
    expect(out.width).toBe(100);
    expect(out.height).toBe(200);

    const { data, info } = await sharp(Buffer.from(out.bytes)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    // Upper center face/hair region (x=50, y=20) should be #808080 (128,128,128)
    const topIdx = (20 * info.width + 50) * info.channels;
    expect(data[topIdx]).toBe(128);
    expect(data[topIdx + 1]).toBe(128);
    expect(data[topIdx + 2]).toBe(128);

    // Lower garment region (x=50, y=150) should preserve blue garment (#2050DC -> b > 190, r < 60)
    const botIdx = (150 * info.width + 50) * info.channels;
    expect(data[botIdx]).toBeLessThan(60);
    expect(data[botIdx + 2]).toBeGreaterThan(190);
  });

  it('supports Personal & Admin MCP compile_template and blocks 3-panel bypasses', async () => {
    const draftId = randomUUID();
    await makerAction({ sql: h.sql, store }, maker, {
      action: 'save',
      id: draftId,
      title: 'Seed Draft',
      recipe: {
        version: 2,
        slots: { selfie: { kind: 'image', source: 'user', required: true } },
        steps: [
          {
            id: 'film',
            kind: 'video',
            engine: 'happywan',
            inputs: ['selfie'],
            prompt: '{{selfie}} walks down a Seoul alley at dusk.',
            params: { aspect: '9:16', duration: 5, resolution: '720p' },
          },
        ],
        output: { from: 'film' },
      },
      example: '',
      disclosure: { prompts: false, assets: false },
      presentation: 'make-first',
      royalty: 1000,
    }, { creators: true });

    const pngBytes = await twoTonePortraitPng(80, 120);
    const uploaded = await storeMakerFile(h.sql, store, {
      formatId: draftId,
      userId: maker.userId!,
      role: 'reference',
      bytes: pngBytes,
      containsPerson: false,
    });
    if (!uploaded.ok) throw new Error(uploaded.code);

    const mcpDeps = { sql: h.sql, store, userId: maker.userId!, origin: 'https://twings.app' };
    const compileOk = (await handleMcp(mcpDeps, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'compile_template',
        arguments: {
          medium: 'video',
          look: 'female',
          prompt: 'Golden hour Seoul street fashion walk',
          garment_asset_handles: [uploaded.asset.id],
          garment_mode: 'two_panel_sheet',
        },
      },
    })) as { result?: { content?: Array<{ text: string }>; isError?: boolean } };
    expect(compileOk.result?.isError).not.toBe(true);
    const compiledPersonal = JSON.parse(compileOk.result!.content![0]!.text);
    expect(compiledPersonal.engine).toBe('happywan');
    expect(compiledPersonal.recipe.steps).toHaveLength(2);
    expect(compiledPersonal.recipe.steps[0].id).toBe('garment_sheet');
    expect(compiledPersonal.recipe.steps[1].inputs).toEqual(['selfie', 'garment_sheet']);

    const saveRefused = (await handleMcp(mcpDeps, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'save_template',
        arguments: {
          title: 'Banned Sheet Template',
          recipe: {
            version: 2,
            slots: { selfie: { kind: 'image', source: 'user', required: true } },
            steps: [
              {
                id: 'step1',
                kind: 'image',
                engine: 'seedream-5.5',
                inputs: ['selfie'],
                prompt: 'Create a 3-panel character turnaround sheet of {{selfie}}',
                params: { aspect: '4:5' },
              },
            ],
            output: { from: 'step1' },
          },
        },
      },
    })) as { result?: { isError?: boolean; content?: Array<{ text: string }> } };
    expect(saveRefused.result?.isError).toBe(true);
    expect(saveRefused.result!.content![0]!.text).toContain('three_panel_prohibited');

    // Admin MCP: two_panel_sheet & grey_masked_direct
    const adminAsset = await storeStudioReferenceBytes(h.sql, store, {
      label: 'Checkered Garment',
      role: 'look',
      reusable: true,
      bytes: pngBytes,
      createdBy: ADMIN_VIEWER.userId,
    });
    if (!adminAsset.ok) throw new Error(adminAsset.code);

    const adminCtx = { sql: h.sql, store, adminUserId: ADMIN_VIEWER.userId!, origin: 'https://admin.twings.app' };
    const adminTwoPanel = await dispatchAdminMcpJsonRpc(adminCtx, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'admin_compile_template',
        arguments: {
          medium: 'video',
          look: 'female',
          prompt: 'Editorial walk wearing plaid outfit',
          fixedReferenceIds: [adminAsset.asset.id],
          garmentMode: 'two_panel_sheet',
        },
      },
    });
    expect(adminTwoPanel.kind).toBe('json');
    if (adminTwoPanel.kind === 'json' && !Array.isArray(adminTwoPanel.payload)) {
      const parsed = JSON.parse((adminTwoPanel.payload.result as { content: Array<{ text: string }> }).content[0]!.text);
      expect(parsed.draft.engine).toBe('happywan');
      expect(parsed.draft.recipe.steps).toHaveLength(2);
      expect(parsed.draft.recipe.steps[0].id).toBe('garment_sheet');
    }

    const adminGreyMasked = await dispatchAdminMcpJsonRpc(adminCtx, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'admin_compile_template',
        arguments: {
          medium: 'video',
          look: 'female',
          prompt: 'Editorial walk wearing grey masked ref',
          fixedReferenceIds: [adminAsset.asset.id],
          garmentMode: 'grey_masked_direct',
        },
      },
    });
    expect(adminGreyMasked.kind).toBe('json');
    if (adminGreyMasked.kind === 'json' && !Array.isArray(adminGreyMasked.payload)) {
      const parsed = JSON.parse((adminGreyMasked.payload.result as { content: Array<{ text: string }> }).content[0]!.text);
      expect(parsed.draft.recipe.steps).toHaveLength(1);
      expect(parsed.draft.recipe.steps[0].inputs).toEqual(['selfie', 'ref_1']);
    }
  });

  it('imports owned studio_run and blog_post works while enforcing outfit masking & ownership', async () => {
    const imgBytes = await twoTonePortraitPng(80, 120);
    const mp4 = validMp4Bytes();
    const memMap = new Map<string, Uint8Array>();
    const mediaMock: StudioMediaStore = {
      kind: 'memory',
      async put(bytes: Uint8Array, mime: string) {
        const key = `obj-${randomUUID()}.${mime.includes('mp4') ? 'mp4' : 'png'}`;
        memMap.set(key, bytes);
        return { key };
      },
      async read(key: string) {
        const hit = memMap.get(key);
        if (!hit) throw new Error('missing');
        return hit;
      },
      async delete(key: string) {
        memMap.delete(key);
      },
      url(key: string) {
        return `/media/${key}`;
      },
    };

    const sessId = randomUUID();
    await h.sql.query(
      'insert into freestyle_sessions(id, user_id, title, locale) values($1, $2, $3, $4)',
      [sessId, maker.userId, '서울 플래시 룩', 'ko'],
    );
    const { key: outKey } = await mediaMock.put(mp4, 'video/mp4');
    const { key: outfitKey } = await mediaMock.put(imgBytes, 'image/png');

    // Unmasked outfit blocks import
    const unmaskedAssetId = randomUUID();
    await h.sql.query(
      `insert into freestyle_assets(id, session_id, user_id, kind, role, filename, mime, size_bytes, storage_key, analysis, expires_at)
       values($1, $2, $3, 'image', 'outfit', 'look.png', 'image/png', $4, $5, $6::jsonb, now() + interval '1 day')`,
      [
        unmaskedAssetId,
        sessId,
        maker.userId,
        imgBytes.byteLength,
        outfitKey,
        JSON.stringify({ fashionMask: { status: 'uncertain', cropTopPercent: 32 } }),
      ],
    );

    const runId = randomUUID();
    await h.sql.query(
      `insert into freestyle_runs(id, session_id, user_id, medium, kind, model_id, aspect, resolution, duration_seconds, user_prompt, compiled_prompt, input_asset_ids, status, output_storage_key, output_mime, estimated_credits)
       values($1, $2, $3, 'video', 'video_reference', 'happywan', '9:16', '720p', 5, 'Alley walk', 'Cinematic alley walk of {{selfie}}', '[]'::jsonb, 'succeeded', $4, 'video/mp4', 0)`,
      [runId, sessId, maker.userId, outKey],
    );

    const format1 = randomUUID();
    const blocked = await importMakerSourceToFormat(
      { sql: h.sql, store, media: mediaMock },
      { userId: maker.userId!, formatId: format1, sourceKind: 'studio_run', sourceId: runId },
    );
    expect(blocked).toEqual({ ok: false, code: 'fashion_face_mask_required' });

    // Cross-user refusal
    const crossUser = await importMakerSourceToFormat(
      { sql: h.sql, store, media: mediaMock },
      { userId: stranger.userId!, formatId: randomUUID(), sourceKind: 'studio_run', sourceId: runId },
    );
    expect(crossUser).toEqual({ ok: false, code: 'not_found' });

    // Mask outfit -> studio_run import succeeds & preserves happywan
    await h.sql.query(
      `update freestyle_assets set analysis = $1::jsonb where id = $2`,
      [JSON.stringify({ fashionMask: { status: 'masked', cropTopPercent: 32, maskedStorageKey: outfitKey } }), unmaskedAssetId],
    );
    const importedRun = await importMakerSourceToFormat(
      { sql: h.sql, store, media: mediaMock },
      { userId: maker.userId!, formatId: format1, sourceKind: 'studio_run', sourceId: runId },
    );
    expect(importedRun.ok).toBe(true);
    if (importedRun.ok) {
      expect(importedRun.engine).toBe('happywan');
      expect(importedRun.medium).toBe('video');
      expect(importedRun.files.some((f) => f.role === 'example')).toBe(true);
      expect(importedRun.files.some((f) => f.role === 'reference')).toBe(true);
    }

    // Blog post import with maker_works asset
    const workId = `wrk_${'b'.repeat(32)}`;
    const wrkKey = `${maker.userId}/${workId}.png`;
    await store.put(wrkKey, imgBytes, 'image/png');
    const sha = createHash('sha256').update(imgBytes).digest('hex');
    await h.sql.query(
      `insert into maker_works(id, user_id, position, kind, storage_key, mime, bytes, sha256, title)
       values($1, $2, 0, 'image', $3, 'image/png', $4, $5, 'Neon Alley Still')`,
      [workId, maker.userId, wrkKey, imgBytes.byteLength, sha],
    );
    const postId = randomUUID();
    await h.sql.query(
      `insert into creator_posts(id, user_id, slug, title, cover_work_id, blocks, status)
       values($1, $2, 'neon-alley-guide', 'Neon Alley Guide', $3, $4::jsonb, 'published')`,
      [
        postId,
        maker.userId,
        workId,
        JSON.stringify([{ type: 'prompt', title: 'Prompt', text: 'Moonlit editorial fashion look', kind: 'image' }]),
      ],
    );

    const blogFormat = randomUUID();
    const importedBlog = await importMakerSourceToFormat(
      { sql: h.sql, store, media: mediaMock },
      { userId: maker.userId!, formatId: blogFormat, sourceKind: 'blog_post', sourceId: postId, workId },
    );
    expect(importedBlog.ok).toBe(true);
    if (importedBlog.ok) {
      expect(importedBlog.title).toBe('Neon Alley Guide');
      expect(importedBlog.files.some((f) => f.role === 'example')).toBe(true);
    }
  });

  it('renders unified 2-pane Chat + Deliverable Side Panel markers cleanly without transition-all in Personal & Admin studios', () => {
    const personalHtml = renderToString(
      <RecipeEditor
        copy={ko.makerRecipe}
        formatId={randomUUID()}
        draft={null}
        engines={[
          { id: 'happywan', label: 'HappyWan', kind: 'video', minDuration: 2, maxDuration: 45, resolutions: ['720p', '1080p'] },
          { id: 'seedance-2.5', label: 'Seedance 2.5', kind: 'video', minDuration: 4, maxDuration: 30, resolutions: ['720p', '1080p'] },
          { id: 'seedream-5.5', label: 'Seedream 5.5', kind: 'image' },
        ]}
        aspects={{ image: ['4:5', '1:1', '9:16', '3:4', '16:9'], video: ['9:16', '16:9', '4:5', '1:1'] }}
        hasSelfie
        selfieHref="/ko/studio/identity"
        workspaceHref="/ko/creators/workspace"
        testLimit={5}
        locale="ko"
      />,
    );

    for (const marker of [
      'data-recipe-editor',
      'data-template-chat-workbench="personal"',
      'data-starter-medium="video"',
      'data-starter-medium="image"',
      'data-starter-medium="import"',
      'data-template-look-picker',
      'data-recipe-look="female"',
      'data-engine-mode="auto"',
      'data-template-deliverable-panel',
      'data-deliverable-title-ko',
      'data-deliverable-title-en',
      'data-outfit-grey-mask-toggle',
    ]) {
      expect(personalHtml).toContain(marker);
    }
    expect(personalHtml).not.toContain('transition-all');

    const adminStudioCopy = buildAdminStudioCopy(ko);
    const adminHtml = renderToString(
      <AdminTemplateStudio
        mode="create"
        initialStage="workflow"
        row={null}
        initialRecipe={null}
        look="any"
        magi2Open={false}
        fixedReferences={[]}
        reusableReferences={[]}
        referencesSchemaReady
        initialPostProcessSpec={null}
        postProcessSchemaReady
        textInputsSchemaReady
        companyMakers={[]}
        companyMakerLocked={false}
        copy={adminStudioCopy}
      />,
    );

    for (const marker of [
      'data-admin-template-studio',
      'data-template-chat-workbench="admin"',
      'data-starter-medium="video"',
      'data-starter-medium="image"',
      'data-starter-medium="import"',
      'data-template-look-picker',
      'data-engine-mode="auto"',
      'data-template-deliverable-panel',
      'data-deliverable-title-ko',
      'data-deliverable-title-en',
      'data-outfit-grey-mask-toggle',
      'data-template-publish',
    ]) {
      expect(adminHtml).toContain(marker);
    }
    expect(adminHtml).not.toContain('transition-all');
  });
});
