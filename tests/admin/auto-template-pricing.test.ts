import { randomUUID } from 'node:crypto';
import { createElement } from 'react';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prerender } from 'react-dom/static';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdminTemplateStudio } from '@/components/admin/admin-template-studio';
import { dispatchAdminMcpJsonRpc } from '@/lib/admin/mcp-server';
import { compileAdminWorkflowToRecipe } from '@/lib/admin/template-copilot-contract';
import { buildAdminStudioCopy } from '@/lib/admin/template-studio-copy';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { loadPromptById, loadPromptBySlug, type PromptRow } from '@/lib/prompts/repo';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { computeAutoTemplatePrices } from '@/lib/twings/auto-price';
import { adminHarness, ADMIN_VIEWER, expectOk, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

async function pngBytes(): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 240, g: 240, b: 240 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

async function renderStudioHtml(row: PromptRow | null, mode: 'create' | 'edit'): Promise<string> {
  const dict = getDictionary('ko');
  const node = createElement(AdminTemplateStudio, {
    mode,
    initialStage: 'media',
    row,
    initialRecipe: null,
    magi2Open: false,
    fixedReferences: [],
    reusableReferences: [],
    referencesSchemaReady: true,
    initialPostProcessSpec: null,
    postProcessSchemaReady: true,
    companyMakers: [],
    companyMakerLocked: false,
    copy: buildAdminStudioCopy(dict),
  });
  const { prelude } = await prerender(node);
  return new Response(prelude).text();
}

describe('Automatic template pricing (single-source unit, Studio SSR, operations, and MCP)', () => {
  let harness: AdminHarness;
  let root: string;
  let store: RenderStore;

  beforeEach(async () => {
    harness = await adminHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-auto-price-'));
    store = createLocalRenderStore(root);
  });

  afterEach(async () => {
    await harness.close();
    await rm(root, { recursive: true, force: true });
  });

  it('computes exact base + 1080p prices for video, video+refVideo, 1080p-only magi-2, image, and multi-step recipes', () => {
    // Seedance 2.5 · 20s · 16:9 ('white-beauty-editorial-film' exact shape)
    expect(
      computeAutoTemplatePrices({
        medium: 'video',
        engine: 'seedance-2.5',
        runtimeSeconds: 20,
        aspectDefault: '16:9',
      }),
    ).toEqual({
      priceKrw: 8100,
      priceCents: 579,
      price1080Krw: 19800,
      price1080Cents: 1415,
      mode: 'video-dual',
    });

    // Seedance 2.5 · 10s · 9:16 + 6s reference video surcharge
    expect(
      computeAutoTemplatePrices({
        medium: 'video',
        engine: 'seedance-2.5',
        runtimeSeconds: 10,
        aspectDefault: '9:16',
        referenceVideoSeconds: 6,
      }),
    ).toEqual({
      priceKrw: 4100,
      priceCents: 293,
      price1080Krw: 10100,
      price1080Cents: 722,
      mode: 'video-dual',
    });

    // MAGI-2 (1080p-only model: base priced at 1080p, second 1080p column stays 0)
    expect(
      computeAutoTemplatePrices({
        medium: 'video',
        engine: 'magi-2',
        runtimeSeconds: 10,
        aspectDefault: '9:16',
      }),
    ).toEqual({
      priceKrw: 1500,
      priceCents: 108,
      price1080Krw: 0,
      price1080Cents: 0,
      mode: 'video-1080',
    });

    // Nano Banana Pro image (1 frame vs 5 frames)
    expect(
      computeAutoTemplatePrices({
        medium: 'image',
        engine: 'nano-banana-pro',
        runtimeSeconds: null,
        aspectDefault: '3:4',
        imageFrames: 1,
      }),
    ).toEqual({
      priceKrw: 300,
      priceCents: 22,
      price1080Krw: 0,
      price1080Cents: 0,
      mode: 'image',
    });
    expect(
      computeAutoTemplatePrices({
        medium: 'image',
        engine: 'nano-banana-pro',
        runtimeSeconds: null,
        aspectDefault: '3:4',
        imageFrames: 5,
      }),
    ).toEqual({
      priceKrw: 1200,
      priceCents: 86,
      price1080Krw: 0,
      price1080Cents: 0,
      mode: 'image',
    });

    // Multi-step Recipe (image step + video step)
    const compiled = compileAdminWorkflowToRecipe({
      cast: 'solo',
      workflowSteps: [
        {
          id: 'frame1',
          kind: 'image',
          engine: 'nano-banana-pro',
          aspect: '9:16',
          prompt: `Studio keyframe of {{selfie}} in white silk.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
          inputAssetIds: [],
        },
        {
          id: 'clip1',
          kind: 'video',
          engine: 'seedance-2.5',
          aspect: '9:16',
          duration: 5,
          resolution: '720p',
          prompt: `Subtle slow push-in on {{selfie}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
          inputAssetIds: [],
        },
      ],
      attachedAssets: [],
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) throw new Error(compiled.errors.join('; '));
    const recipePrices = computeAutoTemplatePrices({
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: 5,
      aspectDefault: '9:16',
      recipe: compiled.recipe,
    });
    expect(recipePrices).toMatchObject({
      mode: 'recipe-video-dual',
    });
    expect(recipePrices!.priceKrw).toBeGreaterThan(2000);
    expect(recipePrices!.price1080Krw).toBeGreaterThan(recipePrices!.priceKrw);
  });

  it('auto-fills non-zero prices on prompt.create (draft & publish) and prompt.update when prices are 0 or omitted', async () => {
    const sql = runner(harness.db);
    const bytes = await pngBytes();

    // 1. Draft creation with 0 prices -> auto-priced immediately (20s Seedance 2.5 16:9)
    const draft = expectOk(
      await harness.run('prompt.create', {
        saveMode: 'draft',
        title: 'White Beauty Editorial Film',
        titleKo: '화이트 뷰티 화보 촬영',
        promptText: `Clean studio beauty film of {{selfie}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        useCase: ['cinematic'],
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '16:9',
        runtimeSeconds: '20',
        priceKrw: '0',
        priceCents: '0',
      }),
    );
    const draftRow = (await loadPromptBySlug(sql, draft.detail!))!;
    expect(draftRow).toMatchObject({
      status: 'pending',
      priceKrw: 8100,
      priceCents: 579,
      price1080Krw: 19800,
      price1080Cents: 1415,
    });

    // 2. Direct publish without price inputs -> never publishes at 0 KRW
    const pub = expectOk(
      await harness.run('prompt.create', {
        title: 'White Beauty Direct Publish',
        titleKo: '화이트 뷰티 즉시 발행',
        promptText: `Clean studio beauty film of {{selfie}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        useCase: ['cinematic'],
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '16:9',
        runtimeSeconds: '20',
        poster: new File([new Uint8Array(bytes)], 'poster.png', { type: 'image/png' }),
      }),
    );
    expect((await loadPromptBySlug(sql, pub.detail!))!).toMatchObject({
      status: 'published',
      priceKrw: 8100,
      priceCents: 579,
      price1080Krw: 19800,
      price1080Cents: 1415,
    });

    // 3. Updating an existing 0 KRW row without explicit prices fills auto prices
    await sql.query(
      'update prompt_items set price_krw = 0, price_cents = 0, price_1080_krw = 0, price_1080_cents = 0 where id = $1',
      [draftRow.id],
    );
    expectOk(
      await harness.run('prompt.update', {
        id: draftRow.id,
        slug: draftRow.slug,
        title: draftRow.title,
        titleKo: draftRow.titleKo!,
        promptText: draftRow.promptText,
        useCase: ['cinematic'],
        handle: '',
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '16:9',
        runtimeSeconds: '20',
        priceKrw: '0',
        priceCents: '0',
      }),
    );
    expect((await loadPromptById(sql, draftRow.id))!).toMatchObject({
      priceKrw: 8100,
      priceCents: 579,
      price1080Krw: 19800,
      price1080Cents: 1415,
    });

    // 4. Explicit manual override (including 720p-only 0 for 1080p) is preserved
    expectOk(
      await harness.run('prompt.update', {
        id: draftRow.id,
        slug: draftRow.slug,
        title: draftRow.title,
        titleKo: draftRow.titleKo!,
        promptText: draftRow.promptText,
        useCase: ['cinematic'],
        handle: '',
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '16:9',
        runtimeSeconds: '20',
        priceKrw: '9900',
        priceCents: '708',
        price1080Krw: '0',
        price1080Cents: '0',
      }),
    );
    expect((await loadPromptById(sql, draftRow.id))!).toMatchObject({
      priceKrw: 9900,
      priceCents: 708,
      price1080Krw: 0,
      price1080Cents: 0,
    });

    // 5. Partial manual KRW override without cents derives cents automatically
    expectOk(
      await harness.run('prompt.update', {
        id: draftRow.id,
        slug: draftRow.slug,
        title: draftRow.title,
        titleKo: draftRow.titleKo!,
        promptText: draftRow.promptText,
        useCase: ['cinematic'],
        handle: '',
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '16:9',
        runtimeSeconds: '20',
        priceKrw: '8900',
        priceCents: '0',
      }),
    );
    expect((await loadPromptById(sql, draftRow.id))!).toMatchObject({
      priceKrw: 8900,
      priceCents: Math.ceil((8900 / 1400) * 100),
    });
  });

  it('renders runtime hint on empty new film & auto-calculated initial prices for 0 KRW templates in AdminTemplateStudio SSR', async () => {
    const createHtml = await renderStudioHtml(null, 'create');
    expect(createHtml).toContain('data-auto-price-sync="true"');
    expect(createHtml).toContain('data-price-needs-runtime');

    const zeroRow: PromptRow = {
      id: randomUUID(),
      slug: 'white-beauty-editorial-film',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'archived',
      models: ['seedance-2.5'],
      title: 'White Beauty Editorial Film',
      titleKo: '화이트 뷰티 화보 촬영',
      promptText: `Clean beauty film.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      processMd: null,
      processMdKo: null,
      sourceUrl: null,
      textVisibility: 'pro',
      media: null,
      useCase: ['cinematic'],
      featured: false,
      medium: 'video',
      cast: 'solo',
      priceCents: 0,
      priceKrw: 0,
      price1080Cents: 0,
      price1080Krw: 0,
      runtimeSeconds: 20,
      engine: 'seedance-2.5',
      aspectDefault: '16:9',
      rejectReason: null,
      announcedAt: null,
      createdAt: '2026-12-08T08:01:38.879Z',
      publishedAt: null,
    };
    const editHtml = await renderStudioHtml(zeroRow, 'edit');
    expect(editHtml).toContain('data-auto-price-sync="true"');
    expect(editHtml).toMatch(/name="priceKrw"[^>]*value="8100"/);
    expect(editHtml).toMatch(/name="priceCents"[^>]*value="579"/);
    expect(editHtml).toMatch(/name="price1080Krw"[^>]*value="19800"/);
    expect(editHtml).toMatch(/name="price1080Cents"[^>]*value="1415"/);
  });

  it('prices HappyWan by engine/runtime independently of model checkboxes and preserves happywan & unlisted model tags in SSR', async () => {
    expect(
      computeAutoTemplatePrices({
        medium: 'video',
        engine: 'happywan',
        runtimeSeconds: 22,
        aspectDefault: '9:16',
      }),
    ).toEqual({
      priceKrw: 4100,
      priceCents: 293,
      price1080Krw: 8100,
      price1080Cents: 579,
      mode: 'video-dual',
    });

    const happyRow: PromptRow = {
      id: randomUUID(),
      slug: 'happywan-22s-manual-row',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      models: ['happywan'],
      title: 'HappyWan 22s Film',
      titleKo: '해피완 22초 필름',
      promptText: `Clean studio motion.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      processMd: null,
      processMdKo: null,
      sourceUrl: null,
      textVisibility: 'pro',
      media: null,
      useCase: ['cinematic'],
      featured: false,
      medium: 'video',
      cast: 'solo',
      priceCents: 622,
      priceKrw: 8700,
      price1080Cents: 1529,
      price1080Krw: 21400,
      runtimeSeconds: 22,
      engine: 'happywan',
      aspectDefault: '9:16',
      rejectReason: null,
      announcedAt: null,
      createdAt: '2026-12-15T09:00:00.000Z',
      publishedAt: null,
    };
    const happyHtml = await renderStudioHtml(happyRow, 'edit');
    expect(happyHtml).toContain('data-cost-floor="4100/8100"');
    expect(happyHtml).toContain('data-model-tag-hint');
    expect(happyHtml).toContain('표시용 모델 태그');
    const happyModelInputs = happyHtml.match(/<input[^>]*name="models"[^>]*>/g) ?? [];
    const happyInput = happyModelInputs.find((tag) => tag.includes('value="happywan"'));
    expect(happyInput).toBeDefined();
    expect(happyInput).toMatch(/\bchecked(?:=""|\s|>)/);

    const unlistedRow: PromptRow = {
      ...happyRow,
      id: randomUUID(),
      slug: 'unlisted-model-tag-row',
      medium: 'image',
      engine: 'nano-banana-3',
      runtimeSeconds: null,
      aspectDefault: '4:5',
      models: ['nano-banana-3'],
    };
    const unlistedHtml = await renderStudioHtml(unlistedRow, 'edit');
    const unlistedModelInputs = unlistedHtml.match(/<input[^>]*name="models"[^>]*>/g) ?? [];
    const unlistedInput = unlistedModelInputs.find((tag) => tag.includes('value="nano-banana-3"'));
    expect(unlistedInput).toBeDefined();
    expect(unlistedInput).toMatch(/\bchecked(?:=""|\s|>)/);
    expect(unlistedHtml).toContain('NANO BANANA 3');
  });

  it('auto-populates prices in admin_create_template_draft & admin_update_template_draft while preserving published price_locked', async () => {
    const sql = runner(harness.db);
    const ctx = {
      sql,
      store,
      adminUserId: ADMIN_VIEWER.userId!,
      origin: 'https://admin.twings.app',
    };

    const createRes = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'admin_create_template_draft',
        arguments: {
          title: 'White Beauty Editorial Film MCP',
          titleKo: '화이트 뷰티 MCP',
          medium: 'video',
          cast: 'solo',
          engine: 'seedance-2.5',
          aspectDefault: '16:9',
          runtimeSeconds: 20,
          useCase: ['cinematic'],
          promptText: `${TEMPLATE_STYLING_DEFAULT_BLOCK}\n\nStudio editorial beauty motion of @Image1.`,
        },
      },
    });
    expect(createRes.kind).toBe('json');
    const createdPayload =
      createRes.kind === 'json' && !Array.isArray(createRes.payload)
        ? JSON.parse((createRes.payload.result as { content: Array<{ text: string }> }).content[0]!.text)
        : null;
    expect(createdPayload?.ok).toBe(true);
    const createdRow = (await loadPromptById(sql, String(createdPayload.id)))!;
    expect(createdRow).toMatchObject({
      priceKrw: 8100,
      priceCents: 579,
      price1080Krw: 19800,
      price1080Cents: 1415,
    });

    // Zeroed pending row gets auto-repriced on admin_update_template_draft
    await sql.query(
      'update prompt_items set price_krw = 0, price_cents = 0, price_1080_krw = 0, price_1080_cents = 0 where id = $1',
      [createdRow.id],
    );
    const updateRes = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'admin_update_template_draft',
        arguments: {
          id: createdRow.id,
          runtimeSeconds: 20,
        },
      },
    });
    expect(updateRes.kind).toBe('json');
    expect((await loadPromptById(sql, createdRow.id))!).toMatchObject({
      priceKrw: 8100,
      priceCents: 579,
      price1080Krw: 19800,
      price1080Cents: 1415,
    });

    // Explicit suggestedPriceKrw: 0 on pending draft also stays auto-priced instead of resetting to 0
    await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'admin_update_template_draft',
        arguments: {
          id: createdRow.id,
          suggestedPriceKrw: 0,
          suggestedPriceCents: 0,
        },
      },
    });
    expect((await loadPromptById(sql, createdRow.id))!).toMatchObject({
      priceKrw: 8100,
      priceCents: 579,
      price1080Krw: 19800,
      price1080Cents: 1415,
    });

    // Published rows still reject price changes over MCP
    await sql.query("update prompt_items set status = 'published', published_at = now() where id = $1", [
      createdRow.id,
    ]);
    const pubId = createdRow.id;
    const lockedRes = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'admin_update_template_draft',
        arguments: {
          id: pubId,
          suggestedPriceKrw: 9900,
        },
      },
    });
    const lockedPayload =
      lockedRes.kind === 'json' && !Array.isArray(lockedRes.payload)
        ? JSON.parse((lockedRes.payload.result as { content: Array<{ text: string }> }).content[0]!.text)
        : null;
    expect(lockedPayload?.ok).toBe(false);
    expect(lockedPayload?.code).toBe('price_locked');
  });
});
