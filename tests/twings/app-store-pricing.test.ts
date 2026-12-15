import { describe, expect, it } from 'vitest';
import { SUBSCRIPTION_PLANS, SUBSCRIPTION_PLAN_IDS, SUBSCRIPTION_PLAN_VERSION } from '@/lib/creator-subscriptions/plans';
import { COST_ASSUMPTIONS } from '@/lib/twings/cost-model';
import {
  CREATOR_PLANS,
  STORE_FEE_RATE_SMALL_BUSINESS,
  STORE_FEE_RATE_STANDARD,
  appStoreEconomics,
  storeSubscriptionEconomics,
} from '@/lib/twings/subscription-plan';
import { CREDIT_NET_KRW, FOUNDER_CREDIT_PLANS, IMAGE_MARGIN, VIDEO_MARGIN } from '@/lib/twings/template-price';
import { STORE_IAP_PACKS } from '@/lib/mobile/iap/catalog';
import { planForAppleProduct, planForGooglePlayProduct } from '@/lib/mobile/iap/subscription-catalog';

/**
 * The app-store & Google Play differential price table (updated 2026-12-16):
 *   - Image & HappyWan/video templates target an 8% margin (`cost / 0.92`).
 *   - 15% Small Business / Google Play subscriptions (`5,700 / 29,000 / 57,000 / 115,000원`)
 *     AND 30% Standard Apple fee tier (`6,900 / 34,900 / 69,000 / 139,000원`) BOTH protect >= 8%
 *     net settlement margin at 100% credit burn (zero negative margin).
 */

const costCeilingKrw = (id: (typeof SUBSCRIPTION_PLAN_IDS)[number]) =>
  SUBSCRIPTION_PLANS[id].monthlyUnits * 10 * (1 - 0.08);

describe('app-store & Google Play differential plan prices', () => {
  it('are the approved tables across Web, 15% Small Business / Play, and 30% Standard tiers', () => {
    expect(Object.fromEntries(SUBSCRIPTION_PLAN_IDS.map((id) => [id, SUBSCRIPTION_PLANS[id].appStoreAmountKrw])))
      .toEqual({ starter: 5700, creator: 29000, pro: 57000, ultra: 115000 });
    expect(Object.fromEntries(SUBSCRIPTION_PLAN_IDS.map((id) => [id, SUBSCRIPTION_PLANS[id].appStoreStandard30AmountKrw])))
      .toEqual({ starter: 6900, creator: 34900, pro: 69000, ultra: 139000 });
    expect(Object.fromEntries(SUBSCRIPTION_PLAN_IDS.map((id) => [id, SUBSCRIPTION_PLANS[id].googlePlayAmountKrw])))
      .toEqual({ starter: 5700, creator: 29000, pro: 57000, ultra: 115000 });
    expect(Object.fromEntries(SUBSCRIPTION_PLAN_IDS.map((id) => [id, SUBSCRIPTION_PLANS[id].appStoreAmountUsd])))
      .toEqual({ starter: 3.69, creator: 18.99, pro: 36.99, ultra: 74.99 });
    for (const id of SUBSCRIPTION_PLAN_IDS) {
      expect(SUBSCRIPTION_PLANS[id].appStoreProductId).toBe(`app.twings.sub.${id}.monthly`);
      expect(planForAppleProduct(SUBSCRIPTION_PLANS[id].appStoreProductId)).toBe(id);
      expect(planForAppleProduct(SUBSCRIPTION_PLANS[id].appStoreStandard30ProductId)).toBe(id);
      expect(planForGooglePlayProduct(SUBSCRIPTION_PLANS[id].googlePlayProductId)).toBe(id);
    }
    expect(Object.fromEntries(SUBSCRIPTION_PLAN_IDS.map((id) => [id, SUBSCRIPTION_PLANS[id].amountKrw])))
      .toEqual({ starter: 4900, creator: 24900, pro: 49000, ultra: 99000 });
    expect(SUBSCRIPTION_PLAN_VERSION).toBe('creator-2026-12-07-v2');
  });

  it('leave >= 8% margin after 15% Small Business / Play fee AND after 30% Standard Apple fee, in won and dollars', () => {
    expect(STORE_FEE_RATE_SMALL_BUSINESS).toBe(0.15);
    expect(STORE_FEE_RATE_STANDARD).toBe(0.30);
    expect([IMAGE_MARGIN.target, VIDEO_MARGIN.target, CREDIT_NET_KRW, COST_ASSUMPTIONS.krwPerUsd, COST_ASSUMPTIONS.vatRate]).toEqual([0.08, 0.08, 10, 1400, 0.1]);

    for (const id of SUBSCRIPTION_PLAN_IDS) {
      const plan = SUBSCRIPTION_PLANS[id];
      const krwRevenue = plan.appStoreAmountKrw / 1.1;
      const krwMargin = (0.85 * krwRevenue - costCeilingKrw(id)) / krwRevenue;
      const usdMargin = (0.85 * plan.appStoreAmountUsd - costCeilingKrw(id) / 1400) / plan.appStoreAmountUsd;
      for (const [currency, margin] of [['KRW', krwMargin], ['USD', usdMargin]] as const) {
        expect(margin, `${id} 15% ${currency}`).toBeGreaterThanOrEqual(0.08);
        expect(margin, `${id} 15% ${currency}`).toBeLessThanOrEqual(0.11);
        const economics = appStoreEconomics(id, currency, 'small_business_15');
        expect(economics.marginRate, `${id} 15% ${currency}`).toBeCloseTo(margin, 10);
      }

      // 30% Standard Apple commission tier must ALSO cover >= 10원/cr settlement & >= 8% settlement margin (no negative margin).
      for (const currency of ['KRW', 'USD'] as const) {
        const std = storeSubscriptionEconomics(id, currency, { platform: 'ios', feeTier: 'standard_30' });
        const settlementKrw = currency === 'KRW' ? std.settlement : std.settlement * 1400;
        expect(settlementKrw, `${id} 30% ${currency} settlement`).toBeGreaterThanOrEqual(plan.monthlyUnits * 10);
        expect(std.settlementMarginRate, `${id} 30% ${currency} settlement margin`).toBeGreaterThanOrEqual(0.08);
        expect(std.productId).toBe(plan.appStoreStandard30ProductId);

        const play = storeSubscriptionEconomics(id, currency, { platform: 'android' });
        expect(play.feeRate).toBe(0.15);
        expect(play.settlementMarginRate).toBeGreaterThanOrEqual(0.08);
        expect(play.productId).toBe(plan.googlePlayProductId);
      }
    }
  });

  it('guarantees consumable STORE_IAP_PACKS net >= 10 KRW per credit in both 15% and 30% store fee tiers', () => {
    for (const pack of STORE_IAP_PACKS) {
      const net15 = (pack.retailKrw / 1.1) * (1 - STORE_FEE_RATE_SMALL_BUSINESS);
      const net30 = (pack.standard30RetailKrw / 1.1) * (1 - STORE_FEE_RATE_STANDARD);
      expect(net15 / pack.credits, `${pack.productId} 15%`).toBeGreaterThanOrEqual(10);
      expect(net30 / pack.credits, `${pack.productId} 30%`).toBeGreaterThanOrEqual(10);
    }
  });

  it('is the only place the numbers are typed: the display tables read it', () => {
    for (const id of SUBSCRIPTION_PLAN_IDS) {
      const plan = SUBSCRIPTION_PLANS[id];
      expect(FOUNDER_CREDIT_PLANS[id]).toMatchObject({
        priceKrw: plan.amountKrw,
        appStorePriceKrw: plan.appStoreAmountKrw,
        appStoreStandard30PriceKrw: plan.appStoreStandard30AmountKrw,
        googlePlayPriceKrw: plan.googlePlayAmountKrw,
        priceUsd: plan.appStoreAmountUsd,
        monthlyCredits: plan.monthlyUnits,
        allowsVideo: plan.allowsVideo,
      });
      expect(FOUNDER_CREDIT_PLANS[id].netStoreRevenueUsd).toBeCloseTo(plan.appStoreAmountUsd * 0.85, 4);
      expect(CREATOR_PLANS[id]).toMatchObject({ priceKrw: plan.amountKrw, appStorePriceKrw: plan.appStoreAmountKrw, monthlyCredits: plan.monthlyUnits });
    }
    expect(FOUNDER_CREDIT_PLANS.starter).toMatchObject({ maxHappyWan10s720p: 0, maxDrafts10s480p: 0, maxFilms10s720p: 0, maxFilms15s720p: 0, maxFilms10s1080p: 0 });
    expect(FOUNDER_CREDIT_PLANS.creator).toMatchObject({
      maxImageSetsSeedream55: Math.floor(2180 / 33),
      maxImageSetsNanoBanana: Math.floor(2180 / 40),
      maxSingleImagesSeedream55: Math.floor(2180 / 7),
      maxSingleImagesNanoBanana: Math.floor(2180 / 8),
      maxHappyWan10s480p: Math.floor(2180 / 80),
      maxHappyWan10s720p: Math.floor(2180 / 160),
      maxHappyWan10s1080p: Math.floor(2180 / 320),
      maxDrafts10s480p: Math.floor(2180 / 157),
      maxFilms10s720p: Math.floor(2180 / 352),
      maxFilms15s720p: Math.floor(2180 / 528),
      maxFilms10s1080p: Math.floor(2180 / 866),
    });
  });
});
