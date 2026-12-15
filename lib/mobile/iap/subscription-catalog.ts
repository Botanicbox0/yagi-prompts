import {
  SUBSCRIPTION_PLAN_IDS,
  SUBSCRIPTION_PLANS,
  type StoreFeeTier,
} from '@/lib/creator-subscriptions/plans';
import type { SubscriptionPlanId } from '@/lib/creator-subscriptions/types';

/**
 * The App Store & Google Play side of the four monthly plans: one auto-renewable product per plan,
 * all in ONE subscription group, ranked so the store treats a move to a costlier plan as an upgrade
 * (level 1 is the highest: ultra = 1, pro = 2, creator = 3, starter = 4). Everything is derived from
 * `SUBSCRIPTION_PLANS`; supports both 15% Small Business and 30% Standard Apple SKUs plus Google Play 15% SKUs.
 */
export interface AppleSubscriptionProduct {
  planId: SubscriptionPlanId;
  productId: string;
  /** The plan's rank inside the store's subscription group; 1 is the highest tier. */
  level: number;
  monthlyCredits: number;
  allowsVideo: boolean;
  /** The Korean storefront price (VAT included), shown until the store's own localized price arrives. */
  fallbackPriceKrw: number;
  feeTier: StoreFeeTier;
}

export const APPLE_SUBSCRIPTION_PRODUCTS: readonly AppleSubscriptionProduct[] = SUBSCRIPTION_PLAN_IDS.map((planId, index) => ({
  planId,
  productId: SUBSCRIPTION_PLANS[planId].appStoreProductId,
  level: SUBSCRIPTION_PLAN_IDS.length - index,
  monthlyCredits: SUBSCRIPTION_PLANS[planId].monthlyUnits,
  allowsVideo: SUBSCRIPTION_PLANS[planId].allowsVideo,
  fallbackPriceKrw: SUBSCRIPTION_PLANS[planId].appStoreAmountKrw,
  feeTier: 'small_business_15',
}));

export const APPLE_SUBSCRIPTION_STANDARD30_PRODUCTS: readonly AppleSubscriptionProduct[] = SUBSCRIPTION_PLAN_IDS.map((planId, index) => ({
  planId,
  productId: SUBSCRIPTION_PLANS[planId].appStoreStandard30ProductId,
  level: SUBSCRIPTION_PLAN_IDS.length - index,
  monthlyCredits: SUBSCRIPTION_PLANS[planId].monthlyUnits,
  allowsVideo: SUBSCRIPTION_PLANS[planId].allowsVideo,
  fallbackPriceKrw: SUBSCRIPTION_PLANS[planId].appStoreStandard30AmountKrw,
  feeTier: 'standard_30',
}));

export const GOOGLE_PLAY_SUBSCRIPTION_PRODUCTS: readonly AppleSubscriptionProduct[] = SUBSCRIPTION_PLAN_IDS.map((planId, index) => ({
  planId,
  productId: SUBSCRIPTION_PLANS[planId].googlePlayProductId,
  level: SUBSCRIPTION_PLAN_IDS.length - index,
  monthlyCredits: SUBSCRIPTION_PLANS[planId].monthlyUnits,
  allowsVideo: SUBSCRIPTION_PLANS[planId].allowsVideo,
  fallbackPriceKrw: SUBSCRIPTION_PLANS[planId].googlePlayAmountKrw,
  feeTier: 'small_business_15',
}));

export function planForAppleProduct(productId: unknown): SubscriptionPlanId | null {
  if (typeof productId !== 'string') return null;
  return (
    APPLE_SUBSCRIPTION_PRODUCTS.find((product) => product.productId === productId)?.planId ??
    APPLE_SUBSCRIPTION_STANDARD30_PRODUCTS.find((product) => product.productId === productId)?.planId ??
    null
  );
}

export function planForGooglePlayProduct(productId: unknown): SubscriptionPlanId | null {
  if (typeof productId !== 'string') return null;
  return GOOGLE_PLAY_SUBSCRIPTION_PRODUCTS.find((product) => product.productId === productId)?.planId ?? null;
}

export function appleProductForPlan(
  planId: SubscriptionPlanId,
  feeTier: StoreFeeTier = 'small_business_15',
): AppleSubscriptionProduct {
  const list = feeTier === 'standard_30' ? APPLE_SUBSCRIPTION_STANDARD30_PRODUCTS : APPLE_SUBSCRIPTION_PRODUCTS;
  return list.find((product) => product.planId === planId)!;
}

/** `to` sits above `from` in the store's group (a smaller level number is a higher tier). */
export function isHigherAppleTier(to: SubscriptionPlanId, from: SubscriptionPlanId): boolean {
  return appleProductForPlan(to).level < appleProductForPlan(from).level;
}
