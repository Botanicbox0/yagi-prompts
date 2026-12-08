import { describe, expect, it } from 'vitest';
import { SUBSCRIPTION_PLANS, SUBSCRIPTION_PLAN_IDS, SUBSCRIPTION_PLAN_VERSION } from '@/lib/creator-subscriptions/plans';
import { COST_ASSUMPTIONS } from '@/lib/twings/cost-model';
import { CREATOR_PLANS, STORE_FEE_RATE_SMALL_BUSINESS, appStoreEconomics } from '@/lib/twings/subscription-plan';
import { CREDIT_NET_KRW, FOUNDER_CREDIT_PLANS, IMAGE_MARGIN, VIDEO_MARGIN } from '@/lib/twings/template-price';

/**
 * The app-store price table (founder decision 2026-12-07): the same credits as the web plan, at a price
 * that leaves 5~8% after the store's 15% Small Business fee. The margin is recomputed here from the plan
 * table alone, with every credit spent and no rounding gain, so it is a floor.
 *
 *   KRW (VAT included):  R = P ÷ 1.1,  settlement = 0.85 R,  margin = (0.85 R − B) ÷ R
 *   USD (tax-exclusive): R = P,        settlement = 0.85 P,  margin = (0.85 P − B ÷ 1400) ÷ P
 *   B = credits × 10원 × (1 − template margin): films 6% on a video plan, images 7% on Starter.
 */

const costCeilingKrw = (id: (typeof SUBSCRIPTION_PLAN_IDS)[number]) =>
  SUBSCRIPTION_PLANS[id].monthlyUnits * 10 * (1 - (SUBSCRIPTION_PLANS[id].allowsVideo ? 0.06 : 0.07));

describe('app-store plan prices', () => {
  it('are the approved table, with one product per plan', () => {
    expect(Object.fromEntries(SUBSCRIPTION_PLAN_IDS.map((id) => [id, SUBSCRIPTION_PLANS[id].appStoreAmountKrw])))
      .toEqual({ starter: 5700, creator: 29000, pro: 57000, ultra: 115000 });
    expect(Object.fromEntries(SUBSCRIPTION_PLAN_IDS.map((id) => [id, SUBSCRIPTION_PLANS[id].appStoreAmountUsd])))
      .toEqual({ starter: 3.69, creator: 18.99, pro: 36.99, ultra: 74.99 });
    for (const id of SUBSCRIPTION_PLAN_IDS) expect(SUBSCRIPTION_PLANS[id].appStoreProductId).toBe(`app.twings.sub.${id}.monthly`);
    expect(new Set(SUBSCRIPTION_PLAN_IDS.map((id) => SUBSCRIPTION_PLANS[id].appStoreProductId)).size).toBe(4);
    // The web contract did not move, so its version did not either.
    expect(Object.fromEntries(SUBSCRIPTION_PLAN_IDS.map((id) => [id, SUBSCRIPTION_PLANS[id].amountKrw])))
      .toEqual({ starter: 4900, creator: 24900, pro: 49000, ultra: 99000 });
    expect(SUBSCRIPTION_PLAN_VERSION).toBe('creator-2026-12-07-v2');
  });

  it('leave a 5~8% margin after the 15% store fee, on every plan, in won and in dollars', () => {
    expect(STORE_FEE_RATE_SMALL_BUSINESS).toBe(0.15);
    expect([IMAGE_MARGIN.target, VIDEO_MARGIN.target, CREDIT_NET_KRW, COST_ASSUMPTIONS.krwPerUsd, COST_ASSUMPTIONS.vatRate]).toEqual([0.07, 0.06, 10, 1400, 0.1]);
    for (const id of SUBSCRIPTION_PLAN_IDS) {
      const plan = SUBSCRIPTION_PLANS[id];
      // Recomputed here, independently of `appStoreEconomics`.
      const krwRevenue = plan.appStoreAmountKrw / 1.1;
      const krwMargin = (0.85 * krwRevenue - costCeilingKrw(id)) / krwRevenue;
      const usdMargin = (0.85 * plan.appStoreAmountUsd - costCeilingKrw(id) / 1400) / plan.appStoreAmountUsd;
      for (const [currency, margin] of [['KRW', krwMargin], ['USD', usdMargin]] as const) {
        expect(margin, `${id} ${currency}`).toBeGreaterThanOrEqual(0.05);
        expect(margin, `${id} ${currency}`).toBeLessThanOrEqual(0.08);
        const economics = appStoreEconomics(id, currency);
        expect(economics.marginRate, `${id} ${currency}`).toBeCloseTo(margin, 10);
        expect(economics.currency).toBe(currency);
      }
      // The settlement covers the credits at their 10원 face value, in both currencies.
      const krw = appStoreEconomics(id, 'KRW');
      const usd = appStoreEconomics(id, 'USD');
      expect(krw.settlement, id).toBeGreaterThanOrEqual(plan.monthlyUnits * 10);
      expect(usd.settlement * 1400, id).toBeGreaterThanOrEqual(plan.monthlyUnits * 10);
      expect(krw.settlement).toBeCloseTo(0.85 * krwRevenue, 6);
      expect(usd.settlement).toBeCloseTo(0.85 * plan.appStoreAmountUsd, 10);
      expect(krw.costCeiling).toBeCloseTo(costCeilingKrw(id), 6);
      expect(usd.costCeiling).toBeCloseTo(costCeilingKrw(id) / 1400, 10);
      expect(krw.price).toBe(plan.appStoreAmountKrw);
      expect(usd.price).toBe(plan.appStoreAmountUsd);
    }
  });

  it('matches the figures the price table was approved on', () => {
    const percent = (id: (typeof SUBSCRIPTION_PLAN_IDS)[number], currency: 'KRW' | 'USD') => Math.round(appStoreEconomics(id, currency).marginRate * 10000) / 100;
    expect(SUBSCRIPTION_PLAN_IDS.map((id) => percent(id, 'KRW'))).toEqual([7.83, 7.27, 7, 6.78]);
    expect(SUBSCRIPTION_PLAN_IDS.map((id) => percent(id, 'USD'))).toEqual([7.59, 7.92, 6.95, 7.1]);
    expect(SUBSCRIPTION_PLAN_IDS.map((id) => Math.round(appStoreEconomics(id, 'KRW').settlement * 10) / 10)).toEqual([4404.5, 22409.1, 44045.5, 88863.6]);
    expect(SUBSCRIPTION_PLAN_IDS.map((id) => Math.round(appStoreEconomics(id, 'USD').settlement * 10000) / 10000)).toEqual([3.1365, 16.1415, 31.4415, 63.7415]);
  });

  it('would catch a price outside the band: the prices this table replaced were too high, one step lower too thin', () => {
    const krwMarginAt = (id: (typeof SUBSCRIPTION_PLAN_IDS)[number], price: number) => (0.85 * (price / 1.1) - costCeilingKrw(id)) / (price / 1.1);
    const usdMarginAt = (id: (typeof SUBSCRIPTION_PLAN_IDS)[number], price: number) => (0.85 * price - costCeilingKrw(id) / 1400) / price;
    // Before: 5,900 / 59,000 / 119,000원 and $4.99 / $19.99 / $39.99 / $79.99 sat above 8%.
    expect(krwMarginAt('starter', 5900)).toBeGreaterThan(0.08);
    expect(krwMarginAt('pro', 59000)).toBeGreaterThan(0.08);
    expect(krwMarginAt('ultra', 119000)).toBeGreaterThan(0.08);
    for (const [id, price] of [['starter', 4.99], ['creator', 19.99], ['pro', 39.99], ['ultra', 79.99]] as const) expect(usdMarginAt(id, price), id).toBeGreaterThan(0.08);
    // And a price that no longer covers the credits falls below the floor.
    expect(krwMarginAt('starter', 5400)).toBeLessThan(0.05);
    expect(usdMarginAt('starter', 3.49)).toBeLessThan(0.05);
  });

  it('is the only place the numbers are typed: the display tables read it', () => {
    for (const id of SUBSCRIPTION_PLAN_IDS) {
      const plan = SUBSCRIPTION_PLANS[id];
      expect(FOUNDER_CREDIT_PLANS[id]).toMatchObject({
        priceKrw: plan.amountKrw, appStorePriceKrw: plan.appStoreAmountKrw, priceUsd: plan.appStoreAmountUsd,
        monthlyCredits: plan.monthlyUnits, allowsVideo: plan.allowsVideo,
      });
      expect(FOUNDER_CREDIT_PLANS[id].netStoreRevenueUsd).toBeCloseTo(plan.appStoreAmountUsd * 0.85, 4);
      expect(CREATOR_PLANS[id]).toMatchObject({ priceKrw: plan.amountKrw, appStorePriceKrw: plan.appStoreAmountKrw, monthlyCredits: plan.monthlyUnits });
    }
    // The "how many makes" figures follow the credit rule, not typed constants.
    expect(FOUNDER_CREDIT_PLANS.starter).toMatchObject({ maxDrafts10s480p: 0, maxFilms10s720p: 0, maxFilms15s720p: 0, maxFilms10s1080p: 0 });
    expect(FOUNDER_CREDIT_PLANS.creator).toMatchObject({
      maxImageSetsSeedream55: Math.floor(2180 / 33), maxImageSetsNanoBanana: Math.floor(2180 / 40),
      maxSingleImagesSeedream55: Math.floor(2180 / 7), maxSingleImagesNanoBanana: Math.floor(2180 / 8),
      maxDrafts10s480p: Math.floor(2180 / 154), maxFilms10s720p: Math.floor(2180 / 345),
      maxFilms15s720p: Math.floor(2180 / 517), maxFilms10s1080p: Math.floor(2180 / 847),
    });
  });
});
