import { randomUUID } from 'node:crypto';
import { createElement } from 'react';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prerender } from 'react-dom/static';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdminTemplateStudio } from '@/components/admin/admin-template-studio';
import { dispatchAdminMcpJsonRpc } from '@/lib/admin/mcp-server';
import { buildAdminStudioCopy } from '@/lib/admin/template-studio-copy';
import { getDictionary } from '@/lib/i18n/dictionaries';
import {
  IMAGE_ENGINE_IDS,
  VIDEO_ASPECTS,
  VIDEO_ENGINE_IDS,
  estimateImageUsd,
} from '@/lib/images/engines';
import { loadPromptById, loadPromptBySlug, type PromptRow } from '@/lib/prompts/repo';
import { quoteRecipeBase, stepCosts } from '@/lib/recipes/pricing';
import type { Recipe } from '@/lib/recipes/schema';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import {
  checkTemplatePriceFloor,
  computeAutoTemplatePrices,
  computeTemplatePriceFloor,
} from '@/lib/twings/auto-price';
import { COST_ASSUMPTIONS } from '@/lib/twings/cost-model';
import { chargeKrwFor, is1080pOnlyTemplate } from '@/lib/twings/resolution';
import { templateImageSetInfo } from '@/lib/twings/selective-frames';
import { NET_SHARE } from '@/lib/twings/template-price';
import { quoteVideo, videoModelForEngine } from '@/lib/video/models';
import { adminHarness, ADMIN_VIEWER, expectOk, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

async function pngBytes(): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 235, g: 235, b: 235 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

async function listFilesRecursive(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    return entries.filter((e) => e.isFile()).map((e) => e.name);
  } catch {
    return [];
  }
}

function rawBreakEvenKrw(providerUsd: number): number {
  return Math.ceil((providerUsd * COST_ASSUMPTIONS.krwPerUsd) / NET_SHARE);
}

async function renderStudioHtml(row: PromptRow | null): Promise<string> {
  const dict = getDictionary('ko');
  const node = createElement(AdminTemplateStudio, {
    mode: 'edit',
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

describe('Template cost-floor hard guard & live backfill verification', () => {
  let harness: AdminHarness;
  let root: string;
  let store: RenderStore;

  beforeEach(async () => {
    harness = await adminHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-price-floor-'));
    store = createLocalRenderStore(root);
  });

  afterEach(async () => {
    await harness.close();
    await rm(root, { recursive: true, force: true });
  });

  it('computes exact 5% floor values and rejects single-cut films without runtimeSeconds', () => {
    expect(
      computeTemplatePriceFloor({
        medium: 'video',
        engine: 'seedance-2.5',
        runtimeSeconds: 10,
        aspectDefault: '9:16',
      }),
    ).toEqual({ priceKrw: 3900, price1080Krw: 9600, mode: 'video-dual' });

    expect(
      computeTemplatePriceFloor({
        medium: 'video',
        engine: 'seedance-2.5',
        runtimeSeconds: 15,
        aspectDefault: '9:16',
      }),
    ).toEqual({ priceKrw: 5900, price1080Krw: 14400, mode: 'video-dual' });

    expect(
      computeTemplatePriceFloor({
        medium: 'video',
        engine: 'seedance-2.5',
        runtimeSeconds: 30,
        aspectDefault: '9:16',
      }),
    ).toEqual({ priceKrw: 11700, price1080Krw: 28800, mode: 'video-dual' });

    expect(
      computeTemplatePriceFloor({
        medium: 'video',
        engine: 'magi-2',
        runtimeSeconds: 10,
        aspectDefault: '9:16',
      }),
    ).toEqual({ priceKrw: 1500, price1080Krw: 0, mode: 'video-1080' });

    expect(
      computeTemplatePriceFloor({
        medium: 'image',
        engine: 'nano-banana-pro',
        runtimeSeconds: null,
        aspectDefault: '3:4',
        imageFrames: 1,
      }),
    ).toEqual({ priceKrw: 300, price1080Krw: 0, mode: 'image' });

    expect(
      computeTemplatePriceFloor({
        medium: 'video',
        engine: 'seedance-2.5',
        runtimeSeconds: null,
        aspectDefault: '9:16',
      }),
    ).toBeNull();
    expect(
      computeAutoTemplatePrices({
        medium: 'video',
        engine: 'seedance-2.5',
        runtimeSeconds: null,
        aspectDefault: '9:16',
      }),
    ).toBeNull();
  });

  it('maintains breakEven < floor <= auto across every engine, duration, aspect, refVideo, and image count', () => {
    for (const engine of VIDEO_ENGINE_IDS) {
      for (const sec of [5, 10, 15, 20, 25, 30] as const) {
        for (const aspect of VIDEO_ASPECTS) {
          for (const refSec of [0, 6, 10] as const) {
            const input = {
              medium: 'video' as const,
              engine,
              runtimeSeconds: sec,
              aspectDefault: aspect,
              referenceVideoSeconds: refSec,
            };
            const floor = computeTemplatePriceFloor(input);
            const auto = computeAutoTemplatePrices(input);
            if (!floor || !auto) {
              expect(floor).toBeNull();
              expect(auto).toBeNull();
              continue;
            }
            const { model, seconds } = videoModelForEngine(engine, sec);
            const only1080 = is1080pOnlyTemplate({ medium: 'video', engine, runtimeSeconds: sec });
            if (only1080) {
              const q1080 = quoteVideo({ model, resolution: '1080p', seconds, aspect, referenceVideoSeconds: refSec })!;
              expect(rawBreakEvenKrw(q1080.providerUsd)).toBeLessThan(floor.priceKrw);
              expect(floor.priceKrw).toBeLessThanOrEqual(auto.priceKrw);
            } else {
              const q720 = quoteVideo({ model, resolution: '720p', seconds, aspect, referenceVideoSeconds: refSec })!;
              expect(rawBreakEvenKrw(q720.providerUsd)).toBeLessThan(floor.priceKrw);
              expect(floor.priceKrw).toBeLessThanOrEqual(auto.priceKrw);
              if (floor.price1080Krw > 0) {
                const q1080 = quoteVideo({ model, resolution: '1080p', seconds, aspect, referenceVideoSeconds: refSec })!;
                expect(rawBreakEvenKrw(q1080.providerUsd)).toBeLessThan(floor.price1080Krw);
                expect(floor.price1080Krw).toBeLessThanOrEqual(auto.price1080Krw);
              }
            }
          }
        }
      }
    }

    for (const engine of IMAGE_ENGINE_IDS) {
      for (let frames = 1; frames <= 10; frames += 1) {
        const input = {
          medium: 'image' as const,
          engine,
          runtimeSeconds: null,
          aspectDefault: '3:4',
          imageFrames: frames,
        };
        const floor = computeTemplatePriceFloor(input)!;
        const auto = computeAutoTemplatePrices(input)!;
        const providerUsd = estimateImageUsd(engine, 1) * frames;
        expect(rawBreakEvenKrw(providerUsd)).toBeLessThan(floor.priceKrw);
        expect(floor.priceKrw).toBeLessThanOrEqual(auto.priceKrw);
      }
    }
  });

  it('refuses below-floor prompt.create prices before writing DB rows or storage files', async () => {
    const sql = runner(harness.db);
    const bytes = await pngBytes();

    const tooLow = await harness.run('prompt.create', {
      title: 'Sub Floor 15s',
      titleKo: '하한 미만 15초',
      promptText: `Clean portrait reel of {{selfie}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      useCase: ['cinematic'],
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: '15',
      priceKrw: '5800',
      priceCents: '415',
      poster: new File([new Uint8Array(bytes)], 'poster.png', { type: 'image/png' }),
    });
    expect(tooLow).toEqual({
      ok: false,
      code: 'invalid',
      detail: 'priceKrw: below the cost floor (5800 < 5900)',
    });
    expect((await sql.query('select count(*)::int as n from prompt_items')).rows[0]?.n).toBe(0);
    expect(await listFilesRecursive(harness.root)).toEqual([]);

    const badHd = await harness.run('prompt.create', {
      title: 'Sub Floor 1080p 15s',
      titleKo: '하한 미만 1080p',
      promptText: `Clean portrait reel of {{selfie}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      useCase: ['cinematic'],
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: '15',
      priceKrw: '5900',
      priceCents: '422',
      price1080Krw: '14300',
      price1080Cents: '1022',
      poster: new File([new Uint8Array(bytes)], 'poster.png', { type: 'image/png' }),
    });
    expect(badHd).toEqual({
      ok: false,
      code: 'invalid',
      detail: 'price1080Krw: below the 1080p cost floor (14300 < 14400)',
    });
    expect((await sql.query('select count(*)::int as n from prompt_items')).rows[0]?.n).toBe(0);
    expect(await listFilesRecursive(harness.root)).toEqual([]);

    const atFloor = expectOk(
      await harness.run('prompt.create', {
        title: 'At Floor 15s',
        titleKo: '하한 정확 15초',
        promptText: `Clean portrait reel of {{selfie}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        useCase: ['cinematic'],
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '9:16',
        runtimeSeconds: '15',
        priceKrw: '5900',
        priceCents: '422',
        poster: new File([new Uint8Array(bytes)], 'poster.png', { type: 'image/png' }),
      }),
    );
    expect((await loadPromptBySlug(sql, atFloor.detail!))!.priceKrw).toBe(5900);
  });

  it('refuses prompt.update length increases under stale price, honors attached video ref without fixedReferencesJson, and blocks priced null-runtime films', async () => {
    const sql = runner(harness.db);
    const bytes = await pngBytes();

    const created = expectOk(
      await harness.run('prompt.create', {
        title: 'Extendable 10s',
        titleKo: '길이 연장 테스트',
        promptText: `Clean reel of {{selfie}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        useCase: ['cinematic'],
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '9:16',
        runtimeSeconds: '10',
        priceKrw: '4000',
        priceCents: '286',
        poster: new File([new Uint8Array(bytes)], 'poster.png', { type: 'image/png' }),
      }),
    );
    const row = (await loadPromptBySlug(sql, created.detail!))!;

    // 1. Extending 10s -> 30s while leaving 4,000원 fails floor
    const staleReject = await harness.run('prompt.update', {
      id: row.id,
      slug: row.slug,
      title: row.title,
      titleKo: row.titleKo!,
      promptText: row.promptText,
      useCase: ['cinematic'],
      handle: '',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: '30',
      priceKrw: '4000',
      priceCents: '286',
    });
    expect(staleReject).toEqual({
      ok: false,
      code: 'invalid',
      detail: 'priceKrw: below the cost floor (4000 < 11700)',
    });
    expect((await loadPromptById(sql, row.id))!.runtimeSeconds).toBe(10);

    // 2. Sending 0/0 with 30s recomputes to 11,900 / 29,100
    expectOk(
      await harness.run('prompt.update', {
        id: row.id,
        slug: row.slug,
        title: row.title,
        titleKo: row.titleKo!,
        promptText: row.promptText,
        useCase: ['cinematic'],
        handle: '',
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '9:16',
        runtimeSeconds: '30',
        priceKrw: '0',
        priceCents: '0',
      }),
    );
    expect((await loadPromptById(sql, row.id))!).toMatchObject({
      runtimeSeconds: 30,
      priceKrw: 12100,
      priceCents: 865,
      price1080Krw: 29700,
      price1080Cents: 2122,
    });

    // 3. Attached 10s video reference must still be included in floor check when fixedReferencesJson is omitted
    const assetId = `ast_${'b'.repeat(32)}`;
    await sql.query(
      `insert into studio_reference_assets
         (id, kind, role, label, mime, bytes, sha256, storage_key, duration_seconds, reusable)
       values ($1, 'video', 'motion', '10s Motion Ref', 'video/mp4', 1024, $2, $3, 10, true)`,
      [assetId, 'a'.repeat(64), `${randomUUID()}/${assetId}.mp4`],
    );
    await sql.query(
      'insert into prompt_item_references (prompt_id, asset_id, position) values ($1, $2, 1)',
      [row.id, assetId],
    );
    const refUnderFloor = await harness.run('prompt.update', {
      id: row.id,
      slug: row.slug,
      title: row.title,
      titleKo: row.titleKo!,
      promptText: row.promptText,
      useCase: ['cinematic'],
      handle: '',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: '10',
      priceKrw: '4000',
      priceCents: '286',
    });
    expect(refUnderFloor).toEqual({
      ok: false,
      code: 'invalid',
      detail: 'priceKrw: below the cost floor (4000 < 4700)',
    });

    // 4. Null-runtime film: positive price refused; 0/0 saves 0 and stays non-sellable
    const pricedNoRuntime = await harness.run('prompt.create', {
      saveMode: 'draft',
      title: 'Priced No Length',
      titleKo: '길이 누락 유료',
      promptText: `Clean reel of {{selfie}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      useCase: ['cinematic'],
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      priceKrw: '5900',
      priceCents: '422',
    });
    expect(pricedNoRuntime).toEqual({
      ok: false,
      code: 'invalid',
      detail: 'runtimeSeconds: a priced film needs its length',
    });

    const freeNoRuntime = expectOk(
      await harness.run('prompt.create', {
        saveMode: 'draft',
        title: 'Free No Length',
        titleKo: '길이 누락 무료',
        promptText: `Clean reel of {{selfie}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        useCase: ['cinematic'],
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '9:16',
        priceKrw: '0',
        priceCents: '0',
      }),
    );
    const freeRow = (await loadPromptBySlug(sql, freeNoRuntime.detail!))!;
    expect(freeRow.priceKrw).toBe(0);
    expect(chargeKrwFor(freeRow, '720p')).toBeNull();
  });

  it('handles unparsed legacy seedream-5.0-pro 5-step recipes without throwing and matches 400 / 29', () => {
    const legacySteps = Array.from({ length: 5 }, (_, idx) => ({
      id: `shot${idx + 1}`,
      kind: 'image' as const,
      engine: 'seedream-5.0-pro' as unknown as Recipe['steps'][number]['engine'],
      inputs: ['selfie'],
      params: { aspect: '3:4' as const },
      prompt: `Bridal shot ${idx + 1} of {{selfie}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
    }));
    const unparsedRecipe = {
      version: 2 as const,
      slots: {
        selfie: { source: 'user' as const, kind: 'image' as const, required: true },
      },
      steps: legacySteps,
      output: { frames: legacySteps.map((s) => s.id) },
    };

    expect(() => stepCosts(unparsedRecipe)).not.toThrow();
    expect(quoteRecipeBase(unparsedRecipe, 0).floorKrw).toBe(400);
    expect(
      computeAutoTemplatePrices({
        medium: 'image',
        engine: 'seedream-5.0-pro',
        runtimeSeconds: null,
        aspectDefault: '3:4',
        recipe: unparsedRecipe,
      }),
    ).toEqual({
      priceKrw: 400,
      priceCents: 29,
      price1080Krw: 0,
      price1080Cents: 0,
      mode: 'recipe-image',
    });
    expect(
      templateImageSetInfo(
        { medium: 'image', engine: 'seedream-5.0-pro', priceKrw: 400 },
        unparsedRecipe,
      ).perFrameProviderUsd,
    ).toBe(0.043);
  });

  it('enforces floor on MCP create/update (and published length edits) while preserving price_locked', async () => {
    const sql = runner(harness.db);
    const ctx = {
      sql,
      store,
      adminUserId: ADMIN_VIEWER.userId!,
      origin: 'https://admin.twings.app',
    };

    const badCreate = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'admin_create_template_draft',
        arguments: {
          title: 'MCP Below Floor',
          titleKo: 'MCP 하한 미만',
          medium: 'video',
          cast: 'solo',
          engine: 'seedance-2.5',
          aspectDefault: '9:16',
          runtimeSeconds: 15,
          useCase: ['cinematic'],
          suggestedPriceKrw: 5800,
          suggestedPriceCents: 415,
          promptText: `${TEMPLATE_STYLING_DEFAULT_BLOCK}\n\nClean motion of @Image1.`,
        },
      },
    });
    const badCreatePayload =
      badCreate.kind === 'json' && !Array.isArray(badCreate.payload)
        ? JSON.parse((badCreate.payload.result as { content: Array<{ text: string }> }).content[0]!.text)
        : null;
    expect(badCreatePayload).toMatchObject({ ok: false, code: 'invalid' });
    expect(String(badCreatePayload.message)).toContain('below the cost floor');

    const okCreate = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'admin_create_template_draft',
        arguments: {
          title: 'MCP Valid 10s',
          titleKo: 'MCP 정상 10초',
          medium: 'video',
          cast: 'solo',
          engine: 'seedance-2.5',
          aspectDefault: '9:16',
          runtimeSeconds: 10,
          useCase: ['cinematic'],
          promptText: `${TEMPLATE_STYLING_DEFAULT_BLOCK}\n\nClean motion of @Image1.`,
        },
      },
    });
    const id = String(
      JSON.parse(
        ((okCreate as { kind: 'json'; payload: { result: { content: Array<{ text: string }> } } }).payload.result.content[0]!.text),
      ).id,
    );
    await sql.query("update prompt_items set status = 'published', published_at = now() where id = $1", [id]);

    // Changing runtime on published row so locked price (4000) falls under 30s floor (11700) must fail
    const badLenOnPublished = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'admin_update_template_draft',
        arguments: {
          id,
          runtimeSeconds: 30,
        },
      },
    });
    const badLenPayload =
      badLenOnPublished.kind === 'json' && !Array.isArray(badLenOnPublished.payload)
        ? JSON.parse((badLenOnPublished.payload.result as { content: Array<{ text: string }> }).content[0]!.text)
        : null;
    expect(badLenPayload).toMatchObject({ ok: false, code: 'invalid' });
    expect(String(badLenPayload.message)).toContain('4100 < 11700');

    // Sending suggestedPriceKrw on published row still returns price_locked
    const lockedRes = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'admin_update_template_draft',
        arguments: {
          id,
          suggestedPriceKrw: 15000,
        },
      },
    });
    const lockedPayload =
      lockedRes.kind === 'json' && !Array.isArray(lockedRes.payload)
        ? JSON.parse((lockedRes.payload.result as { content: Array<{ text: string }> }).content[0]!.text)
        : null;
    expect(lockedPayload).toMatchObject({ ok: false, code: 'price_locked' });
  });

  it('refuses prompt.approve and prompt.archive unarchive when SQL row is below floor, while allowing 0-KRW community rows', async () => {
    const sql = runner(harness.db);
    const bytes = await pngBytes();

    const sub = expectOk(
      await harness.run('prompt.create', {
        saveMode: 'draft',
        title: 'Approve Unarchive Floor Check',
        titleKo: '승인 보관해제 하한 검사',
        promptText: `Clean portrait reel of {{selfie}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        useCase: ['cinematic'],
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '9:16',
        runtimeSeconds: '15',
        priceKrw: '5900',
        priceCents: '422',
        poster: new File([new Uint8Array(bytes)], 'poster.png', { type: 'image/png' }),
      }),
    );
    const subRow = (await loadPromptBySlug(sql, sub.detail!))!;
    await sql.query('update prompt_items set price_krw = 5800 where id = $1', [subRow.id]);

    const refusedApprove = await harness.run('prompt.approve', {
      id: subRow.id,
      slug: subRow.slug,
      useCase: ['cinematic'],
    });
    expect(refusedApprove).toEqual({
      ok: false,
      code: 'invalid',
      detail: 'priceKrw: below the cost floor (5800 < 5900)',
    });

    await sql.query("update prompt_items set status = 'archived' where id = $1", [subRow.id]);
    const refusedUnarchive = await harness.run('prompt.archive', {
      id: subRow.id,
      archived: false,
    });
    expect(refusedUnarchive).toEqual({
      ok: false,
      code: 'invalid',
      detail: 'priceKrw: below the cost floor (5800 < 5900)',
    });

    // 0-KRW community row still approves and unarchives without refusal
    const commId = randomUUID();
    await sql.query(
      `insert into prompt_items
         (id, slug, source, status, models, title, title_ko, prompt_text, text_visibility, use_case, medium, cast_kind, runtime_seconds, engine, aspect_default, price_krw, price_cents, price_1080_krw, price_1080_cents)
       values ($1, 'community-zero-row', 'community', 'pending', array['seedance-2.5'], 'Community Clip', '커뮤니티 클립', $2, 'public', array['cinematic'], 'video', 'solo', 15, 'seedance-2.5', '9:16', 0, 0, 0, 0)`,
      [commId, `Community reel of {{selfie}}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`],
    );
    expectOk(
      await harness.run('prompt.approve', {
        id: commId,
        slug: 'community-zero-row',
        useCase: ['cinematic'],
      }),
    );
    expectOk(await harness.run('prompt.archive', { id: commId, archived: true }));
    expectOk(await harness.run('prompt.archive', { id: commId, archived: false }));
  });

  it('pins all backfill target figures and renders data-price-below-floor in AdminTemplateStudio SSR', async () => {
    const cases: Array<[string, Parameters<typeof computeAutoTemplatePrices>[0], Record<string, number>]> = [
      ['15s 9:16', { medium: 'video', engine: 'seedance-2.5', runtimeSeconds: 15, aspectDefault: '9:16' }, { priceKrw: 6100, priceCents: 436, price1080Krw: 14900, price1080Cents: 1065 }],
      ['15s 4:3', { medium: 'video', engine: 'seedance-2.5', runtimeSeconds: 15, aspectDefault: '4:3' }, { priceKrw: 6100, priceCents: 436, price1080Krw: 14900, price1080Cents: 1065 }],
      ['20s 9:16', { medium: 'video', engine: 'seedance-2.5', runtimeSeconds: 20, aspectDefault: '9:16' }, { priceKrw: 8100, priceCents: 579, price1080Krw: 19800, price1080Cents: 1415 }],
      ['20s 16:9', { medium: 'video', engine: 'seedance-2.5', runtimeSeconds: 20, aspectDefault: '16:9' }, { priceKrw: 8100, priceCents: 579, price1080Krw: 19800, price1080Cents: 1415 }],
      ['25s 4:3', { medium: 'video', engine: 'seedance-2.5', runtimeSeconds: 25, aspectDefault: '4:3' }, { priceKrw: 10200, priceCents: 729, price1080Krw: 24800, price1080Cents: 1772 }],
      ['30s 4:3', { medium: 'video', engine: 'seedance-2.5', runtimeSeconds: 30, aspectDefault: '4:3' }, { priceKrw: 12200, priceCents: 872, price1080Krw: 29800, price1080Cents: 2129 }],
      ['nano-banana-pro 5-image', { medium: 'image', engine: 'nano-banana-pro', runtimeSeconds: null, aspectDefault: '3:4', imageFrames: 5 }, { priceKrw: 1200, priceCents: 86, price1080Krw: 0, price1080Cents: 0 }],
    ];
    for (const [label, input, expected] of cases) {
      expect(computeAutoTemplatePrices(input), label).toMatchObject(expected);
      expect(checkTemplatePriceFloor(expected as { priceKrw: number; price1080Krw: number }, input).ok, label).toBe(true);
    }

    const belowRow: PromptRow = {
      id: randomUUID(),
      slug: 'below-floor-ssr-test',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      models: ['seedance-2.5'],
      title: 'Below Floor SSR',
      titleKo: '하한 미만 SSR',
      promptText: `Clean reel.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      processMd: null,
      processMdKo: null,
      sourceUrl: null,
      textVisibility: 'pro',
      media: null,
      useCase: ['cinematic'],
      featured: false,
      medium: 'video',
      cast: 'solo',
      priceCents: 415,
      priceKrw: 5800,
      price1080Cents: 0,
      price1080Krw: 0,
      runtimeSeconds: 15,
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      rejectReason: null,
      announcedAt: null,
      createdAt: '2026-12-08T00:00:00.000Z',
      publishedAt: null,
    };
    const html = await renderStudioHtml(belowRow);
    expect(html).toContain('data-price-below-floor');
    expect(html).toContain('5,900원');
    expect(html).toContain('disabled=""');
  });
});
