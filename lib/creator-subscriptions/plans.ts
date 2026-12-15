import type { StoredSubscriptionPlanId, SubscriptionPlanId } from './types';

/** Approved 4-tier unified-credit contract values (2026-12-07). Existing charges keep their stored amount/credits. */
export const SUBSCRIPTION_PLAN_VERSION = 'creator-2026-12-07-v2';

export const SUBSCRIPTION_PLAN_IDS = ['starter', 'creator', 'pro', 'ultra'] as const;

/**
 * The one table of plan money. `amountKrw` is the web price (card, VAT included) and is the contract value
 * `SUBSCRIPTION_PLAN_VERSION` names. The app-store prices give the SAME credits through a store that keeps
 * 15% (Small Business Program): `appStoreAmountKrw` is the Korean storefront price (VAT included) and
 * `appStoreAmountUsd` the tax-exclusive price of a USD storefront, each chosen so the margin left after the
 * store's fee stays in the 5~8% band (tests/twings/app-store-pricing.test.ts recomputes it; lib/twings/
 * subscription-plan.ts `appStoreEconomics`). Whether each is a price point the store offers is confirmed
 * in the store's console before a product is created. Nothing else may restate these numbers.
 */
export type StoreFeeTier = 'small_business_15' | 'standard_30';

export function resolveAppleStoreFeeTier(
  env: Record<string, string | undefined> = process.env,
): StoreFeeTier {
  return env.APPLE_STORE_FEE_TIER === 'standard_30' ? 'standard_30' : 'small_business_15';
}

export const SUBSCRIPTION_PLANS: Record<
  SubscriptionPlanId,
  {
    amountKrw: number;
    appStoreAmountKrw: number;
    appStoreAmountUsd: number;
    /** Standard 30% Apple commission storefront price (used before Small Business 15% approval or above $1M/yr). */
    appStoreStandard30AmountKrw: number;
    appStoreStandard30AmountUsd: number;
    /** The auto-renewable product of this plan in the store's subscription group (15% Small Business). */
    appStoreProductId: `app.twings.sub.${SubscriptionPlanId}.monthly`;
    /** Alternate 30%-commission App Store product SKU so switching tiers never breaks existing subscriptions. */
    appStoreStandard30ProductId: `app.twings.sub.${SubscriptionPlanId}.monthly.std`;
    /** Google Play Billing subscription SKU & storefront prices (Google Play charges 15% on subscriptions from Day 1). */
    googlePlayProductId: `play.twings.sub.${SubscriptionPlanId}.monthly`;
    googlePlayAmountKrw: number;
    googlePlayAmountUsd: number;
    monthlyUnits: number;
    allowsVideo: boolean;
    allowsPromptEditing: boolean;
    name: string;
  }
> = {
  starter: {
    amountKrw: 4900,
    appStoreAmountKrw: 5700,
    appStoreAmountUsd: 3.69,
    appStoreStandard30AmountKrw: 6900,
    appStoreStandard30AmountUsd: 4.49,
    appStoreProductId: 'app.twings.sub.starter.monthly',
    appStoreStandard30ProductId: 'app.twings.sub.starter.monthly.std',
    googlePlayProductId: 'play.twings.sub.starter.monthly',
    googlePlayAmountKrw: 5700,
    googlePlayAmountUsd: 3.69,
    monthlyUnits: 430,
    allowsVideo: false,
    allowsPromptEditing: false,
    name: 'TWINGS Starter',
  },
  creator: {
    amountKrw: 24900,
    appStoreAmountKrw: 29000,
    appStoreAmountUsd: 18.99,
    appStoreStandard30AmountKrw: 34900,
    appStoreStandard30AmountUsd: 22.99,
    appStoreProductId: 'app.twings.sub.creator.monthly',
    appStoreStandard30ProductId: 'app.twings.sub.creator.monthly.std',
    googlePlayProductId: 'play.twings.sub.creator.monthly',
    googlePlayAmountKrw: 29000,
    googlePlayAmountUsd: 18.99,
    monthlyUnits: 2180,
    allowsVideo: true,
    allowsPromptEditing: false,
    name: 'TWINGS Creator',
  },
  pro: {
    amountKrw: 49000,
    appStoreAmountKrw: 57000,
    appStoreAmountUsd: 36.99,
    appStoreStandard30AmountKrw: 69000,
    appStoreStandard30AmountUsd: 44.99,
    appStoreProductId: 'app.twings.sub.pro.monthly',
    appStoreStandard30ProductId: 'app.twings.sub.pro.monthly.std',
    googlePlayProductId: 'play.twings.sub.pro.monthly',
    googlePlayAmountKrw: 57000,
    googlePlayAmountUsd: 36.99,
    monthlyUnits: 4300,
    allowsVideo: true,
    allowsPromptEditing: true,
    name: 'TWINGS Pro',
  },
  ultra: {
    amountKrw: 99000,
    appStoreAmountKrw: 115000,
    appStoreAmountUsd: 74.99,
    appStoreStandard30AmountKrw: 139000,
    appStoreStandard30AmountUsd: 89.99,
    appStoreProductId: 'app.twings.sub.ultra.monthly',
    appStoreStandard30ProductId: 'app.twings.sub.ultra.monthly.std',
    googlePlayProductId: 'play.twings.sub.ultra.monthly',
    googlePlayAmountKrw: 115000,
    googlePlayAmountUsd: 74.99,
    monthlyUnits: 8700,
    allowsVideo: true,
    allowsPromptEditing: true,
    name: 'TWINGS Ultra',
  },
} as const;

export function isSubscriptionPlan(value: unknown): value is SubscriptionPlanId {
  return value === 'starter' || value === 'creator' || value === 'pro' || value === 'ultra';
}

export function normalizeSubscriptionPlanId(value: StoredSubscriptionPlanId): SubscriptionPlanId {
  return value === 'premium' ? 'pro' : value;
}

export function planAllowsVideo(planId: StoredSubscriptionPlanId): boolean {
  return planId !== 'starter';
}

export function isEditEligiblePlan(planId: StoredSubscriptionPlanId): boolean {
  return planId === 'pro' || planId === 'ultra' || planId === 'premium';
}

/** Plans below `from`, lowest first (client-safe). */
export function downgradeTargets(from: SubscriptionPlanId): SubscriptionPlanId[] {
  const rank = SUBSCRIPTION_PLAN_IDS.indexOf(from);
  return SUBSCRIPTION_PLAN_IDS.filter((_, index) => index < rank);
}

/** Korean calendar months, always derived from the ORIGINAL anchor (including time of day). */
export function billingBoundary(anchor: Date, months: number): Date {
  if (!Number.isInteger(months) || months < 0 || !Number.isFinite(anchor.getTime())) throw new Error('Invalid billing anchor');
  const korean = new Date(anchor.getTime() + 9 * 3600_000);
  const month = korean.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(korean.getUTCFullYear(), month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(korean.getUTCFullYear(), month, Math.min(korean.getUTCDate(), lastDay),
    korean.getUTCHours(), korean.getUTCMinutes(), korean.getUTCSeconds(), korean.getUTCMilliseconds()) - 9 * 3600_000);
}

export function currentBillingIndex(anchor: Date, now: Date): number {
  const a = new Date(anchor.getTime() + 9 * 3600_000);
  const n = new Date(now.getTime() + 9 * 3600_000);
  let index = Math.max(0, (n.getUTCFullYear() - a.getUTCFullYear()) * 12 + n.getUTCMonth() - a.getUTCMonth());
  if (billingBoundary(anchor, index) > now) index = Math.max(0, index - 1);
  return index;
}
