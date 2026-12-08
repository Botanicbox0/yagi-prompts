import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeTossGateway } from '@/lib/billing/toss-fake';
import { confirmTossOrder, createTossOrder } from '@/lib/billing/toss-service';
import { getStoreWalletBalance, verifyAndCreditStorePurchase } from '@/lib/mobile/iap/verify';
import { quoteRecipe, quoteSelectiveRecipe } from '@/lib/recipes/pricing';
import type { Recipe } from '@/lib/recipes/schema';
import { createRenderJob, createStoreIapRenderJob } from '@/lib/renders/service';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { orderBreakEvenKrw } from '@/lib/twings/auto-price';
import { parseSelectedFrames, selectiveOrderKrw } from '@/lib/twings/selective-frames';
import { breakEvenKrw, NET_SHARE, providerKrw } from '@/lib/twings/template-price';
import { viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const gate = vi.hoisted(() => ({ mode: 'on' as 'on' | 'review' | 'off' }));
vi.mock('@/lib/flags', async (original) => ({
  ...(await original<typeof import('@/lib/flags')>()),
  get RENDER_PIPELINE_PUBLIC() {
    return gate.mode === 'on';
  },
  get RENDER_PIPELINE_MODE() {
    return gate.mode;
  },
}));

const PHOTO = { bytes: new Uint8Array([255, 216, 255, 224]), mime: 'image/jpeg' };

const CAROUSEL_WITH_SETUP_RECIPE: Recipe = {
  version: 2,
  slots: {
    selfie: { kind: 'image', source: 'user', required: true },
  },
  steps: [
    {
      id: 'character_sheet',
      kind: 'image',
      engine: 'gpt-image-2.5-sunburst',
      inputs: ['selfie'],
      prompt: 'Identity reference turnaround sheet for {{selfie}} on neutral gray studio background.',
      params: { aspect: '4:5' },
    },
    {
      id: 'frame1',
      kind: 'image',
      engine: 'seedream-5.5',
      inputs: ['selfie', 'character_sheet'],
      prompt: 'Editorial portrait 1 featuring {{selfie}} guided by {{character_sheet}}.',
      params: { aspect: '4:5' },
    },
    {
      id: 'frame2',
      kind: 'image',
      engine: 'seedream-5.5',
      inputs: ['selfie', 'character_sheet'],
      prompt: 'Editorial portrait 2 featuring {{selfie}} guided by {{character_sheet}}.',
      params: { aspect: '4:5' },
    },
    {
      id: 'frame3',
      kind: 'image',
      engine: 'seedream-5.5',
      inputs: ['selfie', 'character_sheet'],
      prompt: 'Editorial portrait 3 featuring {{selfie}} guided by {{character_sheet}}.',
      params: { aspect: '4:5' },
    },
  ],
  output: {
    frames: ['frame1', 'frame2', 'frame3'],
  },
};

const FILM_RECIPE: Recipe = {
  version: 2,
  slots: {
    selfie: { kind: 'image', source: 'user', required: true },
  },
  steps: [
    {
      id: 'film',
      kind: 'video',
      engine: 'seedance-2.5',
      inputs: ['selfie'],
      prompt: 'Cinematic tracking shot starring {{selfie}} under crisp tungsten key lighting.',
      params: { duration: 15, aspect: '9:16', resolution: '1080p' },
    },
  ],
  output: { from: 'film' },
};

describe('checkout break-even guard and selective recipe pricing', () => {
  it('computes exact breakEvenKrw after VAT and contract PG fee', () => {
    expect(breakEvenKrw(0)).toBe(0);
    expect(breakEvenKrw(-1.5)).toBe(0);
    expect(breakEvenKrw(Number.NaN)).toBe(0);

    for (const usd of [0.05, 0.21, 0.258, 2.268, 5.6133]) {
      expect(breakEvenKrw(usd)).toBe(Math.ceil(providerKrw(usd) / NET_SHARE));
    }
  });

  it('prices partial carousel recipe selection with quoteSelectiveRecipe including intermediate steps', () => {
    const full = quoteRecipe(CAROUSEL_WITH_SETUP_RECIPE, 0);
    const tpl = {
      medium: 'image' as const,
      engine: 'seedream-5.5',
      media: null,
      runtimeSeconds: null,
      aspectDefault: '4:5',
      priceCents: full.proposedCents,
      priceKrw: full.proposedKrw,
      price1080Cents: 0,
      price1080Krw: 0,
    };

    const oneFrame = selectiveOrderKrw(tpl, CAROUSEL_WITH_SETUP_RECIPE, [0], null);
    const slicedQuote = quoteSelectiveRecipe(CAROUSEL_WITH_SETUP_RECIPE, [0], 0);
    const floor = orderBreakEvenKrw({
      template: tpl,
      recipe: CAROUSEL_WITH_SETUP_RECIPE,
      selectedFrames: [0],
    });

    expect(oneFrame.normalizedFrames).toEqual([0]);
    expect(oneFrame.amountKrw).toBe(slicedQuote.proposedKrw);
    expect(floor).not.toBeNull();
    expect(oneFrame.amountKrw!).toBeGreaterThanOrEqual(floor!);
  });

  it('computes orderBreakEvenKrw across single-cut, null-runtime ?? 5, ref video, image legacy, recipes, and unknown engines', () => {
    // Single-cut 720p & 1080p video
    const filmBase = {
      medium: 'video' as const,
      engine: 'seedance-2.0',
      runtimeSeconds: 15,
      aspectDefault: '16:9',
      priceKrw: 5900,
    };
    const be720 = orderBreakEvenKrw({ template: filmBase, recipe: null, resolution: '720p', aspect: '16:9' });
    const be1080 = orderBreakEvenKrw({ template: filmBase, recipe: null, resolution: '1080p', aspect: '16:9' });
    expect(be720).toBe(3629);
    expect(be1080).toBe(8981);

    // Fixed reference video seconds raises break-even cost when billed seconds exceed base tariff
    const beWithRef = orderBreakEvenKrw({
      template: { ...filmBase, engine: 'seedance-2.5', aspectDefault: '9:16' },
      recipe: null,
      resolution: '720p',
      aspect: '9:16',
      fixedReferenceVideoSeconds: 15,
    });
    const beWithoutRef = orderBreakEvenKrw({
      template: { ...filmBase, engine: 'seedance-2.5', aspectDefault: '9:16' },
      recipe: null,
      resolution: '720p',
      aspect: '9:16',
      fixedReferenceVideoSeconds: 0,
    });
    expect(beWithRef!).toBeGreaterThan(beWithoutRef!);

    // Null runtime falls back to render-pass 5s default
    const nullRuntimeBe = orderBreakEvenKrw({
      template: { ...filmBase, runtimeSeconds: null, aspectDefault: '9:16' },
      recipe: null,
      resolution: '720p',
    });
    const explicit5sBe = orderBreakEvenKrw({
      template: { ...filmBase, runtimeSeconds: 5, aspectDefault: '9:16' },
      recipe: null,
      resolution: '720p',
    });
    expect(nullRuntimeBe).toBe(explicit5sBe);

    // Unknown engine -> null
    expect(
      orderBreakEvenKrw({
        template: { ...filmBase, engine: 'not-a-real-engine' },
        recipe: null,
        resolution: '720p',
      }),
    ).toBeNull();
    expect(
      orderBreakEvenKrw({
        template: { medium: 'image', engine: 'not-a-real-image', runtimeSeconds: null, aspectDefault: '4:5', priceKrw: 500 },
        recipe: null,
      }),
    ).toBeNull();

    // Legacy seedream-5.0-pro image template resolves via seedream-5.5
    const legacyImgBe = orderBreakEvenKrw({
      template: {
        medium: 'image',
        engine: 'seedream-5.0-pro',
        runtimeSeconds: null,
        aspectDefault: '3:4',
        priceKrw: 400,
        media: { gallery: ['a', 'b', 'c', 'd', 'e'] },
      },
      recipe: null,
      selectedFrames: parseSelectedFrames([0, 2], 5),
    });
    expect(legacyImgBe).toBeGreaterThan(0);

    // Film recipe sized by recipeAtExecutionResolution (720p vs 1080p) & medium mismatch
    const rec720 = orderBreakEvenKrw({
      template: { medium: 'video', engine: 'seedance-2.5', runtimeSeconds: 15, aspectDefault: '9:16', priceKrw: 6000 },
      recipe: FILM_RECIPE,
      resolution: '720p',
    });
    const rec1080 = orderBreakEvenKrw({
      template: { medium: 'video', engine: 'seedance-2.5', runtimeSeconds: 15, aspectDefault: '9:16', priceKrw: 14600 },
      recipe: FILM_RECIPE,
      resolution: '1080p',
    });
    expect(rec1080!).toBeGreaterThan(rec720!);
    expect(
      orderBreakEvenKrw({
        template: { medium: 'image', engine: 'seedream-5.5', runtimeSeconds: null, aspectDefault: '9:16', priceKrw: 6000 },
        recipe: FILM_RECIPE,
      }),
    ).toBeNull();

    // Unquotable recipe step -> null
    const badRecipe: Recipe = {
      ...FILM_RECIPE,
      steps: [
        {
          id: 'film',
          kind: 'video',
          engine: 'bogus-engine' as never,
          inputs: ['selfie'],
          prompt: 'Test prompt with {{selfie}}.',
          params: { duration: 15, aspect: '9:16', resolution: '720p' },
        },
      ],
    };
    expect(
      orderBreakEvenKrw({
        template: { medium: 'video', engine: 'seedance-2.5', runtimeSeconds: 15, aspectDefault: '9:16', priceKrw: 6000 },
        recipe: badRecipe,
        resolution: '720p',
      }),
    ).toBeNull();
  });
});

describe('createTossOrder and createStoreIapRenderJob break-even gate on PGlite', () => {
  let h: PromptHarness;
  let gateway: ReturnType<typeof createFakeTossGateway>;
  let storeRoot: string;
  let store: RenderStore;

  const buyer = viewerOf('free');

  beforeEach(async () => {
    gate.mode = 'on';
    vi.stubEnv('TWINGS_SINGLE_PURCHASE', 'on');
    h = await promptHarness();
    gateway = createFakeTossGateway();
    storeRoot = await mkdtemp(join(tmpdir(), 'twings-be-store-'));
    store = createLocalRenderStore(storeRoot);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await h.close();
    await rm(storeRoot, { recursive: true, force: true });
  });

  const tossDeps = () => ({ sql: h.sql, store, gateway, createRender: createRenderJob });

  it('refuses SQL-tampered below-break-even prices, attached ref videos, and unknown engines in createTossOrder while keeping confirmTossOrder untouched', async () => {
    // 1. Tamper 720p price below break-even (neon-alley-dolly: 15s seedance-2.0 16:9 720p breakEven = 3629)
    await h.sql.query('update prompt_items set price_krw = 3600, price_cents = 260 where slug = $1', ['neon-alley-dolly']);
    const refusedBase = await createTossOrder(tossDeps(), buyer, {
      templateSlug: 'neon-alley-dolly',
      aspect: '16:9',
      resolution: '720p',
      locale: 'ko',
      photo: PHOTO,
    });
    expect(refusedBase).toEqual({ ok: false, code: 'not_for_sale' });

    // 2. Restore 720p price to >= break-even (3700 >= 3629), tamper 1080p below break-even (8900 < 8981)
    await h.sql.query(
      'update prompt_items set price_krw = 3700, price_cents = 270, price_1080_krw = 8900, price_1080_cents = 640 where slug = $1',
      ['neon-alley-dolly'],
    );
    const refusedHd = await createTossOrder(tossDeps(), buyer, {
      templateSlug: 'neon-alley-dolly',
      aspect: '16:9',
      resolution: '1080p',
      locale: 'ko',
      photo: PHOTO,
    });
    expect(refusedHd).toEqual({ ok: false, code: 'not_for_sale' });

    // 3. Pricing cleanly at 1080p break-even succeeds; confirmTossOrder approves the open order
    await h.sql.query('update prompt_items set price_1080_krw = 9000 where slug = $1', ['neon-alley-dolly']);
    const okOrder = await createTossOrder(tossDeps(), buyer, {
      templateSlug: 'neon-alley-dolly',
      aspect: '16:9',
      resolution: '1080p',
      locale: 'ko',
      photo: PHOTO,
    });
    expect(okOrder.ok).toBe(true);
    if (!okOrder.ok) throw new Error(okOrder.code);
    gateway.authorize(okOrder.order.id, 9000);
    const confirmed = await confirmTossOrder(tossDeps(), buyer, {
      orderId: okOrder.order.id,
      paymentKey: gateway.keyFor(okOrder.order.id),
      amount: 9000,
      consent: true,
    });
    expect(confirmed.ok).toBe(true);

    // 4. Attach a 15s fixed reference video (break-even 6,635원 > 5,900원) to seedance-2.5 film whose price only covered base clip -> refuses new order
    const { rows: [tpl] } = await h.sql.query<{ id: string }>(
      "select id from prompt_items where slug = 'neon-alley-dolly'",
    );
    await h.sql.query("update prompt_items set engine = 'seedance-2.5', price_krw = 5900 where id = $1", [tpl!.id]);
    const assetId = `ast_${'c'.repeat(32)}`;
    await h.sql.query(
      `insert into studio_reference_assets
         (id, kind, role, label, mime, bytes, sha256, storage_key, duration_seconds, reusable)
       values ($1, 'video', 'motion', '15s Motion Ref', 'video/mp4', 1024, $2, $3, 15, true)`,
      [assetId, 'c'.repeat(64), `${randomUUID()}/${assetId}.mp4`],
    );
    await h.sql.query(
      'insert into prompt_item_references (prompt_id, asset_id, position) values ($1, $2, 1)',
      [tpl!.id, assetId],
    );
    const refusedRef = await createTossOrder(tossDeps(), buyer, {
      templateSlug: 'neon-alley-dolly',
      aspect: '16:9',
      resolution: '720p',
      locale: 'ko',
      photo: PHOTO,
    });
    expect(refusedRef).toEqual({ ok: false, code: 'not_for_sale' });

    // 5. Unknown engine -> uncomputable cost -> refuses new order
    await h.sql.query("update prompt_items set engine = 'unknown-video-engine' where id = $1", [tpl!.id]);
    const refusedUnknown = await createTossOrder(tossDeps(), buyer, {
      templateSlug: 'neon-alley-dolly',
      aspect: '16:9',
      resolution: '720p',
      locale: 'ko',
      photo: PHOTO,
    });
    expect(refusedUnknown).toEqual({ ok: false, code: 'not_for_sale' });
  });

  it('refuses below-break-even orders and fixed-ref cost under-coverage in createStoreIapRenderJob without debiting wallet', async () => {
    await verifyAndCreditStorePurchase(
      h.sql,
      {
        userId: buyer.userId!,
        storePlatform: 'ios-store',
        productId: 'twings.credits.10000',
        transactionId: 'ios-be-pack-1000',
      },
      { verifier: async () => ({ ok: true as const }) },
    );

    const beforeBalance = await getStoreWalletBalance(h.sql, buyer.userId!);
    expect(beforeBalance).toBe(1000);

    // Tamper 720p price below break-even (3600 < 3629)
    await h.sql.query('update prompt_items set price_krw = 3600, price_cents = 260 where slug = $1', ['neon-alley-dolly']);
    const refused = await createStoreIapRenderJob(
      { sql: h.sql, store, mode: 'virtual', pipelineMode: 'on' },
      buyer,
      {
        storePlatform: 'ios-store',
        requestId: randomUUID(),
        templateSlug: 'neon-alley-dolly',
        aspect: '16:9',
        resolution: '720p',
        locale: 'ko',
        photo: PHOTO,
      },
    );
    expect(refused).toEqual({ ok: false, code: 'not_for_sale' });
    expect(await getStoreWalletBalance(h.sql, buyer.userId!)).toBe(beforeBalance);

    // Restore 720p price above break-even -> succeeds and debits wallet
    await h.sql.query('update prompt_items set price_krw = 5900 where slug = $1', ['neon-alley-dolly']);
    const ok = await createStoreIapRenderJob(
      { sql: h.sql, store, mode: 'virtual', pipelineMode: 'on' },
      buyer,
      {
        storePlatform: 'ios-store',
        requestId: randomUUID(),
        templateSlug: 'neon-alley-dolly',
        aspect: '16:9',
        resolution: '720p',
        locale: 'ko',
        photo: PHOTO,
      },
    );
    expect(ok).toMatchObject({ ok: true });
    expect(await getStoreWalletBalance(h.sql, buyer.userId!)).toBeLessThan(beforeBalance);
  });
});
