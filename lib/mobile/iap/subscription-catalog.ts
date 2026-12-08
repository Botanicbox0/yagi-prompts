import { SUBSCRIPTION_PLAN_IDS, SUBSCRIPTION_PLANS } from '@/lib/creator-subscriptions/plans';
import type { SubscriptionPlanId } from '@/lib/creator-subscriptions/types';

/**
 * The App Store side of the four monthly plans: one auto-renewable product per plan, all in ONE subscription
 * group, ranked so the store treats a move to a costlier plan as an upgrade (level 1 is the highest:
 * ultra = 1, pro = 2, creator = 3, starter = 4). Everything is derived from `SUBSCRIPTION_PLANS`; no product
 * id, price or credit amount is restated here.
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
}

export const APPLE_SUBSCRIPTION_PRODUCTS: readonly AppleSubscriptionProduct[] = SUBSCRIPTION_PLAN_IDS.map((planId, index) => ({
  planId,
  productId: SUBSCRIPTION_PLANS[planId].appStoreProductId,
  level: SUBSCRIPTION_PLAN_IDS.length - index,
  monthlyCredits: SUBSCRIPTION_PLANS[planId].monthlyUnits,
  allowsVideo: SUBSCRIPTION_PLANS[planId].allowsVideo,
  fallbackPriceKrw: SUBSCRIPTION_PLANS[planId].appStoreAmountKrw,
}));

export function planForAppleProduct(productId: unknown): SubscriptionPlanId | null {
  if (typeof productId !== 'string') return null;
  return APPLE_SUBSCRIPTION_PRODUCTS.find((product) => product.productId === productId)?.planId ?? null;
}

export function appleProductForPlan(planId: SubscriptionPlanId): AppleSubscriptionProduct {
  return APPLE_SUBSCRIPTION_PRODUCTS.find((product) => product.planId === planId)!;
}

/** `to` sits above `from` in the store's group (a smaller level number is a higher tier). */
export function isHigherAppleTier(to: SubscriptionPlanId, from: SubscriptionPlanId): boolean {
  return appleProductForPlan(to).level < appleProductForPlan(from).level;
}
