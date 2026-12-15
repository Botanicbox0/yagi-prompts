import type { StoreFeeTier } from '@/lib/creator-subscriptions/plans';

export interface StoreIapPack {
  productId: string;
  credits: number;
  /** Korean storefront price (VAT 10% included) under 15% Small Business / Play 15% fee — nets >= 10.20원/cr. */
  retailKrw: number;
  /** Tax-exclusive USD storefront price under 15% fee. */
  retailUsd: number;
  /** Korean storefront price (VAT 10% included) under 30% Standard fee — nets >= 10.18원/cr. */
  standard30RetailKrw: number;
  /** Tax-exclusive USD storefront price under 30% Standard fee. */
  standard30RetailUsd: number;
  labelKo: string;
  labelEn: string;
}

/**
 * StoreKit 2 (iOS App Store) & Google Play Billing consumable credit packs.
 * Differential pricing compensates for 15% (Small Business) or 30% (Standard) store commission
 * so every credit nets >= 10 KRW after VAT & store fee (matching the 8% template margin floor).
 * Strictly isolated to native store wrappers (`ios-store` / `android-store`).
 */
export const STORE_IAP_PACKS: readonly StoreIapPack[] = [
  {
    productId: 'twings.credits.1000',
    credits: 100,
    retailKrw: 1_400,
    retailUsd: 0.99,
    standard30RetailKrw: 1_700,
    standard30RetailUsd: 1.19,
    labelKo: '100 크레딧',
    labelEn: '100 Credits',
  },
  {
    productId: 'twings.credits.3000',
    credits: 300,
    retailKrw: 4_000,
    retailUsd: 2.99,
    standard30RetailKrw: 4_900,
    standard30RetailUsd: 3.49,
    labelKo: '300 크레딧',
    labelEn: '300 Credits',
  },
  {
    productId: 'twings.credits.5000',
    credits: 500,
    retailKrw: 6_600,
    retailUsd: 4.99,
    standard30RetailKrw: 8_000,
    standard30RetailUsd: 5.99,
    labelKo: '500 크레딧',
    labelEn: '500 Credits',
  },
  {
    productId: 'twings.credits.10000',
    credits: 1_000,
    retailKrw: 13_200,
    retailUsd: 9.99,
    standard30RetailKrw: 16_000,
    standard30RetailUsd: 11.49,
    labelKo: '1,000 크레딧',
    labelEn: '1,000 Credits',
  },
  {
    productId: 'twings.credits.30000',
    credits: 3_000,
    retailKrw: 39_000,
    retailUsd: 28.99,
    standard30RetailKrw: 48_000,
    standard30RetailUsd: 33.99,
    labelKo: '3,000 크레딧',
    labelEn: '3,000 Credits',
  },
] as const;

export function storeIapPackPriceKrw(pack: StoreIapPack, feeTier: StoreFeeTier = 'small_business_15'): number {
  return feeTier === 'standard_30' ? pack.standard30RetailKrw : pack.retailKrw;
}

export function getStoreIapPack(productId: string): StoreIapPack | null {
  return STORE_IAP_PACKS.find((pack) => pack.productId === productId) ?? null;
}

/** Converts authoritative KRW template price to store IAP credits (1 credit = 10 KRW, min 10). */
export function creditsRequiredForKrw(krw: number): number {
  if (!Number.isFinite(krw) || krw <= 0) return 0;
  return Math.max(10, Math.ceil(krw / 10));
}
