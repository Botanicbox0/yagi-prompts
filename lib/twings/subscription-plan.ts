import type { PromptCard } from '@/lib/prompts/catalog';
import { VIDEO_ASPECTS, estimateImageUsd } from '@/lib/images/engines';
import { quoteArkVideo } from '@/lib/ark/pricing';
import { estimateHappyWanUsd } from '@/lib/sunra/happywan';
import {
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_PLAN_IDS,
  type StoreFeeTier,
} from '@/lib/creator-subscriptions/plans';
import type { SubscriptionPlanId } from '@/lib/creator-subscriptions/types';
import { COST_ASSUMPTIONS } from './cost-model';
import { templateCredits } from './credits';
import { engineOrdersOpen } from './resolution';
import {
  baseCredits,
  CREDIT_NET_KRW,
  FOUNDER_CREDIT_PLANS,
  IMAGE_MARGIN,
  PG_FEE_RATE,
  STORE_FEE_RATE_SMALL_BUSINESS,
  STORE_FEE_RATE_STANDARD,
  VIDEO_MARGIN,
  type PersonalVideoResolution,
} from './template-price';

export { STORE_FEE_RATE_SMALL_BUSINESS, STORE_FEE_RATE_STANDARD };

/**
 * 4-tier unified credit subscription pricing design (updated 2026-12-16: 8% target margin across
 * image & HappyWan/video templates + differential Web / Google Play 15% / iOS 15% & 30% store pricing).
 */
export const SUBSCRIPTION_TARGET_MARGIN = 0.08;

const VIDEO_WORST_API_KRW_PER_CREDIT =
  (quoteArkVideo({ model: 'seedance-2.5', seconds: 10, resolution: '720p', aspect: '9:16' })!.providerUsd *
    COST_ASSUMPTIONS.krwPerUsd) /
  baseCredits({
    medium: 'video',
    providerUsd: quoteArkVideo({ model: 'seedance-2.5', seconds: 10, resolution: '720p', aspect: '9:16' })!.providerUsd,
  });

const IMAGE_WORST_API_KRW_PER_CREDIT =
  (estimateImageUsd('nano-banana-2.1', 1) * 5 * COST_ASSUMPTIONS.krwPerUsd) /
  baseCredits({ medium: 'image', providerUsd: estimateImageUsd('nano-banana-2.1', 1) * 5 });

export type CreatorPlanId = SubscriptionPlanId;
export const CREATOR_PLAN_IDS = SUBSCRIPTION_PLAN_IDS;

export const CREATOR_PLANS = {
  starter: {
    ...COST_ASSUMPTIONS,
    pgFeeRate: PG_FEE_RATE,
    targetMargin: 0.08,
    priceKrw: SUBSCRIPTION_PLANS.starter.amountKrw,
    appStorePriceKrw: FOUNDER_CREDIT_PLANS.starter.appStorePriceKrw,
    appStoreStandard30PriceKrw: FOUNDER_CREDIT_PLANS.starter.appStoreStandard30PriceKrw,
    googlePlayPriceKrw: FOUNDER_CREDIT_PLANS.starter.googlePlayPriceKrw,
    monthlyCredits: FOUNDER_CREDIT_PLANS.starter.monthlyCredits,
    monthlyUnits: FOUNDER_CREDIT_PLANS.starter.monthlyCredits,
    allowsVideo: false,
    status: 'preparing',
    promptEditing: 'not-included',
  },
  creator: {
    ...COST_ASSUMPTIONS,
    pgFeeRate: PG_FEE_RATE,
    targetMargin: SUBSCRIPTION_TARGET_MARGIN,
    priceKrw: SUBSCRIPTION_PLANS.creator.amountKrw,
    appStorePriceKrw: FOUNDER_CREDIT_PLANS.creator.appStorePriceKrw,
    appStoreStandard30PriceKrw: FOUNDER_CREDIT_PLANS.creator.appStoreStandard30PriceKrw,
    googlePlayPriceKrw: FOUNDER_CREDIT_PLANS.creator.googlePlayPriceKrw,
    monthlyCredits: FOUNDER_CREDIT_PLANS.creator.monthlyCredits,
    monthlyUnits: FOUNDER_CREDIT_PLANS.creator.monthlyCredits,
    allowsVideo: true,
    status: 'preparing',
    promptEditing: 'not-included',
  },
  pro: {
    ...COST_ASSUMPTIONS,
    pgFeeRate: PG_FEE_RATE,
    targetMargin: SUBSCRIPTION_TARGET_MARGIN,
    priceKrw: SUBSCRIPTION_PLANS.pro.amountKrw,
    appStorePriceKrw: FOUNDER_CREDIT_PLANS.pro.appStorePriceKrw,
    appStoreStandard30PriceKrw: FOUNDER_CREDIT_PLANS.pro.appStoreStandard30PriceKrw,
    googlePlayPriceKrw: FOUNDER_CREDIT_PLANS.pro.googlePlayPriceKrw,
    monthlyCredits: FOUNDER_CREDIT_PLANS.pro.monthlyCredits,
    monthlyUnits: FOUNDER_CREDIT_PLANS.pro.monthlyCredits,
    allowsVideo: true,
    status: 'preparing',
    promptEditing: 'planned',
  },
  ultra: {
    ...COST_ASSUMPTIONS,
    pgFeeRate: PG_FEE_RATE,
    targetMargin: SUBSCRIPTION_TARGET_MARGIN,
    priceKrw: SUBSCRIPTION_PLANS.ultra.amountKrw,
    appStorePriceKrw: FOUNDER_CREDIT_PLANS.ultra.appStorePriceKrw,
    appStoreStandard30PriceKrw: FOUNDER_CREDIT_PLANS.ultra.appStoreStandard30PriceKrw,
    googlePlayPriceKrw: FOUNDER_CREDIT_PLANS.ultra.googlePlayPriceKrw,
    monthlyCredits: FOUNDER_CREDIT_PLANS.ultra.monthlyCredits,
    monthlyUnits: FOUNDER_CREDIT_PLANS.ultra.monthlyCredits,
    allowsVideo: true,
    status: 'preparing',
    promptEditing: 'planned',
  },
} as const;

export function subscriptionEconomics(input: { planId?: CreatorPlanId; pgFeeRate?: number } = {}) {
  const plan = CREATOR_PLANS[input.planId ?? 'creator'];
  const revenueExVatKrw = plan.priceKrw / (1 + plan.vatRate);
  const perCreditApiKrw = plan.allowsVideo ? VIDEO_WORST_API_KRW_PER_CREDIT : IMAGE_WORST_API_KRW_PER_CREDIT;
  const generationBudgetKrw = plan.monthlyCredits * perCreditApiKrw;
  const pgFeeKrw = plan.priceKrw * (input.pgFeeRate ?? plan.pgFeeRate);
  const marginKrw = revenueExVatKrw - generationBudgetKrw - pgFeeKrw;
  return { revenueExVatKrw, generationBudgetKrw, pgFeeKrw, marginKrw, marginRate: marginKrw / revenueExVatKrw };
}

export interface AppStoreEconomics {
  currency: 'KRW' | 'USD';
  /** The store price a member pays: KRW with VAT included, USD before tax. */
  price: number;
  /** The price before tax, in `currency` — what the store's fee and the margin are measured on. */
  revenueExTax: number;
  /** What the store pays out after its 15% Small Business fee. */
  settlement: number;
  /** The most the plan's credits can cost to serve: every credit spent, at the template margin, with no rounding gain. */
  costCeiling: number;
  /** `(settlement − costCeiling) ÷ revenueExTax`: a floor, since real use is the same or cheaper. */
  marginRate: number;
}

/**
 * What a plan leaves when it is sold through the app store (founder decision 2026-12-07: 5~8% after the
 * store's fee). One credit is 10원 of net revenue and a template keeps its margin inside it, so the cost
 * ceiling is `credits × 10원 × (1 − template margin)`: films at 6% on a video plan, images at 7% on Starter.
 * KRW prices include 10% VAT; USD prices are tax-exclusive and the cost is converted at the design rate.
 */
export function appStoreEconomics(
  planId: CreatorPlanId,
  currency: 'KRW' | 'USD',
  feeTier: StoreFeeTier = 'small_business_15',
): AppStoreEconomics {
  const plan = SUBSCRIPTION_PLANS[planId];
  const templateMargin = plan.allowsVideo ? VIDEO_MARGIN.target : IMAGE_MARGIN.target;
  const costCeilingKrw = plan.monthlyUnits * CREDIT_NET_KRW * (1 - templateMargin);
  const feeRate = feeTier === 'standard_30' ? STORE_FEE_RATE_STANDARD : STORE_FEE_RATE_SMALL_BUSINESS;
  const price =
    feeTier === 'standard_30'
      ? (currency === 'KRW' ? plan.appStoreStandard30AmountKrw : plan.appStoreStandard30AmountUsd)
      : (currency === 'KRW' ? plan.appStoreAmountKrw : plan.appStoreAmountUsd);
  const revenueExTax = currency === 'KRW' ? price / (1 + COST_ASSUMPTIONS.vatRate) : price;
  const costCeiling = currency === 'KRW' ? costCeilingKrw : costCeilingKrw / COST_ASSUMPTIONS.krwPerUsd;
  const settlement = revenueExTax * (1 - feeRate);
  return { currency, price, revenueExTax, settlement, costCeiling, marginRate: (settlement - costCeiling) / revenueExTax };
}

export interface StoreSubscriptionEconomics extends AppStoreEconomics {
  platform: 'ios' | 'android';
  feeTier: StoreFeeTier;
  feeRate: number;
  productId: string;
  /** Margin as a share of actual net settlement received from the store (`(settlement - costCeiling) / settlement`). */
  settlementMarginRate: number;
}

/**
 * Unified differential pricing economics for iOS App Store (15% Small Business or 30% Standard)
 * and Google Play Store (15% Day-1 subscription fee). Guarantees >= 8% net margin at 100% credit burn.
 */
export function storeSubscriptionEconomics(
  planId: CreatorPlanId,
  currency: 'KRW' | 'USD',
  options: { platform: 'ios' | 'android'; feeTier?: StoreFeeTier } = { platform: 'ios', feeTier: 'small_business_15' },
): StoreSubscriptionEconomics {
  const plan = SUBSCRIPTION_PLANS[planId];
  // Google Play charges 15% on auto-renewing subscriptions from Day 1 for all developers.
  const feeTier: StoreFeeTier = options.platform === 'android' ? 'small_business_15' : (options.feeTier ?? 'small_business_15');
  const feeRate = feeTier === 'standard_30' ? STORE_FEE_RATE_STANDARD : STORE_FEE_RATE_SMALL_BUSINESS;
  const base = appStoreEconomics(planId, currency, feeTier);
  const productId =
    options.platform === 'android'
      ? plan.googlePlayProductId
      : feeTier === 'standard_30'
        ? plan.appStoreStandard30ProductId
        : plan.appStoreProductId;
  return {
    ...base,
    platform: options.platform,
    feeTier,
    feeRate,
    productId,
    settlementMarginRate: base.settlement > 0 ? (base.settlement - base.costCeiling) / base.settlement : 0,
  };
}

export function quoteSubscriptionVideo(
  input: { seconds: number; resolution: PersonalVideoResolution; aspect: string; model?: 'happywan' | 'seedance-2.5' },
  planId: CreatorPlanId = 'creator',
) {
  if (!Number.isInteger(input.seconds) || input.seconds < 4 || input.seconds > 30) return null;
  if (!(VIDEO_ASPECTS as readonly string[]).includes(input.aspect)) return null;
  const model = input.model ?? 'happywan';
  const quote =
    model === 'seedance-2.5'
      ? quoteArkVideo({ seconds: input.seconds, resolution: input.resolution, aspect: input.aspect, model: 'seedance-2.5' })
      : {
          providerUsd: estimateHappyWanUsd({
            model: 'happywan',
            resolution: input.resolution,
            seconds: input.seconds,
            includeTopupFee: true,
          }),
          providerTokens: null,
        };
  if (!quote) return null;
  const plan = CREATOR_PLANS[planId];
  const credits = baseCredits({ medium: 'video', providerUsd: quote.providerUsd });
  const maxPerMonth = plan.allowsVideo ? Math.floor(plan.monthlyCredits / credits) : 0;
  return {
    ...quote,
    credits,
    units: credits,
    maxPerMonth,
    monthlyPercent: (credits / plan.monthlyCredits) * 100,
  };
}

/**
 * Quotes how many credits and monthly makes a template costs for a given plan.
 * Covers images, 480p Draft, 720p Standard, 1080p Masterpiece, and every supported engine.
 * Returns `null` when the plan cannot run the medium (e.g. `starter` for video) or the template cannot be quoted.
 */
export function templateSubscriptionQuote(
  template: Pick<PromptCard, 'medium' | 'engine' | 'runtimeSeconds' | 'aspectDefault'> & { gallery?: PromptCard['gallery'] },
  planId: CreatorPlanId = 'creator',
  resolution?: PersonalVideoResolution,
) {
  const plan = CREATOR_PLANS[planId];
  if (!engineOrdersOpen(template)) return null;
  if (template.medium === 'video' && !plan.allowsVideo) return null;
  const credits = templateCredits(template, template.medium === 'video' ? resolution : undefined);
  if (credits === null || credits <= 0) return null;
  return {
    credits,
    units: credits,
    maxPerMonth: Math.floor(plan.monthlyCredits / credits),
    monthlyPercent: (credits / plan.monthlyCredits) * 100,
  };
}
