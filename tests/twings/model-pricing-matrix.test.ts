import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { quoteArkVideo } from '@/lib/ark/pricing';
import { IMAGE_ENGINE_IDS, IMAGE_ENGINES, estimateImageUsd } from '@/lib/images/engines';
import { KLING_MODELS } from '@/lib/kling/models';
import { HAPPYWAN_USD_PER_SECOND } from '@/lib/sunra/happywan';
import { MAGI2_USD_PER_SECOND } from '@/lib/sunra/magi2';
import { estimateSeedanceUsd } from '@/lib/sunra/seedance';
import { SUNRA_TOPUP_FEE_MULTIPLIER } from '@/lib/sunra/fees';
import { COST_ASSUMPTIONS } from '@/lib/twings/cost-model';
import {
  FX_CACHE_TTL_MS,
  getCachedLiveUsdKrwRate,
  resetLiveFxCacheForTests,
} from '@/lib/twings/fx-live';
import {
  buildModelPricingMatrix,
  computeImageRenderBreakdown,
  computeVideo10sBreakdown,
} from '@/lib/twings/model-pricing-matrix';
import { baseKrw } from '@/lib/twings/template-price';

describe('single-source model pricing matrix & cached live FX reader', () => {
  beforeEach(() => {
    resetLiveFxCacheForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetLiveFxCacheForTests();
  });

  it('derives video rates directly from HappyWan, ModelArk, Sunra Seedance, MAGI-2, and Kling contracts', () => {
    const matrix = buildModelPricingMatrix();
    expect(matrix.referenceAspect).toBe('9:16');
    expect(matrix.referenceSampleSeconds).toBe(10);
    expect(matrix.sunraTopupMultiplier).toBe(SUNRA_TOPUP_FEE_MULTIPLIER);

    const byId = new Map(matrix.videoModels.map((row) => [row.id, row]));

    expect(byId.get('happywan')?.source).toBe('Sunra');
    expect(byId.get('happywan')?.usdPerSecond).toEqual(HAPPYWAN_USD_PER_SECOND.happywan);

    expect(byId.get('happywan-prime')?.source).toBe('Sunra');
    expect(byId.get('happywan-prime')?.usdPerSecond).toEqual(
      HAPPYWAN_USD_PER_SECOND['happywan-prime'],
    );

    const ark25 = byId.get('seedance-2.5')!;
    expect(ark25.source).toBe('ModelArk');
    expect(ark25.referenceVideoDiscount).toBe(true);
    expect(ark25.usdPerSecond['720p']).toBeCloseTo(
      quoteArkVideo({ model: 'seedance-2.5', resolution: '720p', seconds: 10, aspect: '9:16' })!
        .providerUsd / 10,
      4,
    );
    expect(ark25.usdPerSecondWithRefVideo?.['720p']).toBeCloseTo(
      quoteArkVideo({
        model: 'seedance-2.5',
        resolution: '720p',
        seconds: 10,
        aspect: '9:16',
        referenceVideoSeconds: 10,
      })!.providerUsd / 10,
      4,
    );

    const sunra25 = byId.get('seedance-2.5-sunra')!;
    expect(sunra25.source).toBe('Sunra');
    expect(sunra25.isSunra).toBe(true);
    expect(sunra25.usdPerSecond['480p']).toBeCloseTo(
      estimateSeedanceUsd({ resolution: '480p', seconds: 10, referenceVideoSeconds: 0 }) / 10,
      4,
    );
    expect(sunra25.usdPerSecond['720p']).toBeCloseTo(
      estimateSeedanceUsd({ resolution: '720p', seconds: 10, referenceVideoSeconds: 0 }) / 10,
      4,
    );
    expect(sunra25.usdPerSecond['1080p']).toBeCloseTo(
      estimateSeedanceUsd({ resolution: '1080p', seconds: 10, referenceVideoSeconds: 0 }) / 10,
      4,
    );

    expect(byId.get('magi-2')?.source).toBe('Sunra');
    expect(byId.get('magi-2')?.usdPerSecond).toEqual({ '1080p': MAGI2_USD_PER_SECOND });

    expect(byId.get('kling-3.0-omni')?.source).toBe('Kling');
    expect(byId.get('kling-3.0-omni')?.usdPerSecond).toEqual(
      KLING_MODELS['kling-3.0-omni'].usdPerSecond,
    );
    expect(byId.get('kling-4.0')?.usdPerSecond).toEqual(KLING_MODELS['kling-4.0'].usdPerSecond);
  });

  it('derives every image engine row from IMAGE_ENGINES with accurate sources and 200 KRW floor', () => {
    const matrix = buildModelPricingMatrix();
    expect(matrix.imageModels.map((m) => m.id)).toEqual([...IMAGE_ENGINE_IDS]);

    for (const row of matrix.imageModels) {
      expect(row.modelId).toBe(IMAGE_ENGINES[row.id].model);
      expect(row.usdPerRender1Ref).toBeCloseTo(estimateImageUsd(row.id, 1), 6);
    }

    const seedream55 = matrix.imageModels.find((m) => m.id === 'seedream-5.5')!;
    expect(seedream55.source).toBe('Sunra');
    expect(seedream55.isSunra).toBe(true);
    expect(seedream55.tierUsd1Ref).toEqual({ '1K': 0.028, '1.5K': 0.028, '2K': 0.043 });

    const liteBreakdown = computeImageRenderBreakdown({
      usdPerRender1Ref: 0.035,
      krwPerUsd: 1380,
      isSunra: false,
      includeSunraFee: true,
    });
    expect(liteBreakdown.targetFloorKrw).toBeGreaterThanOrEqual(200);
  });

  it('computes 10s video breakdowns with optional Sunra +5% top-up fee and respects 15-min FX cache + fallback', async () => {
    const noFee = computeVideo10sBreakdown({
      usdPerSecond: 0.1,
      krwPerUsd: 1380,
      isSunra: true,
      includeSunraFee: false,
    });
    expect(noFee.perSecondUsd).toBe(0.1);
    expect(noFee.tenSecondUsd).toBe(1);
    expect(noFee.tenSecondKrw).toBe(1380);

    const withFee = computeVideo10sBreakdown({
      usdPerSecond: 0.1,
      krwPerUsd: 1380,
      isSunra: true,
      includeSunraFee: true,
    });
    expect(withFee.perSecondUsd).toBeCloseTo(0.105, 4);
    expect(withFee.tenSecondUsd).toBeCloseTo(1.05, 3);
    expect(withFee.breakEven10sKrw).toBeLessThan(withFee.targetFloor10sKrw);

    const fetcher = vi.fn(async () => {
      return new Response(JSON.stringify({ rates: { KRW: 1384.25 } }), { status: 200 });
    });

    const first = await getCachedLiveUsdKrwRate({
      fetcher: fetcher as unknown as typeof fetch,
      nowMs: 1_000_000,
    });
    expect(first).toMatchObject({
      rateKrwPerUsd: 1384.25,
      source: 'live',
      stale: false,
      fallbackReason: null,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Within 15 min TTL: cached without re-fetching.
    const second = await getCachedLiveUsdKrwRate({
      fetcher: fetcher as unknown as typeof fetch,
      nowMs: 1_000_000 + FX_CACHE_TTL_MS - 1000,
    });
    expect(second.rateKrwPerUsd).toBe(1384.25);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Offline with empty cache -> falls back cleanly to 1400 KRW baseline.
    resetLiveFxCacheForTests();
    const failFetcher = vi.fn(async () => {
      throw new Error('network down');
    });
    const fallback = await getCachedLiveUsdKrwRate({
      fetcher: failFetcher as unknown as typeof fetch,
      nowMs: 2_000_000,
    });
    expect(fallback).toMatchObject({
      rateKrwPerUsd: COST_ASSUMPTIONS.krwPerUsd,
      source: 'fallback',
      stale: true,
      fallbackReason: 'fx_feed_unavailable',
    });
  });

  it('matches baseKrw exact target floor with CREDIT_NET_KRW step at krwPerUsd=1400', () => {
    expect(
      computeVideo10sBreakdown({
        usdPerSecond: 0.1,
        krwPerUsd: 1400,
        isSunra: false,
        includeSunraFee: false,
      }).targetFloor10sKrw,
    ).toBe(baseKrw({ medium: 'video', providerUsd: 1 }, 'target'));

    expect(
      computeVideo10sBreakdown({
        usdPerSecond: 0.23112,
        krwPerUsd: 1400,
        isSunra: false,
        includeSunraFee: false,
      }).targetFloor10sKrw,
    ).toBe(baseKrw({ medium: 'video', providerUsd: 2.3112 }, 'target'));

    expect(
      computeImageRenderBreakdown({
        usdPerRender1Ref: 0.0524,
        krwPerUsd: 1400,
        isSunra: false,
        includeSunraFee: false,
      }).targetFloorKrw,
    ).toBe(baseKrw({ medium: 'image', providerUsd: 0.0524 }, 'target'));
  });
});
