import { marginSplit } from '@/lib/creator-platform/economics';
import { quoteArkVideo } from '@/lib/ark/pricing';
import { SUBSCRIPTION_PLANS } from '@/lib/creator-subscriptions/plans';
import { estimateImageUsd, type ImageEngineId } from '@/lib/images/engines';
import { estimateHappyWanUsd } from '@/lib/sunra/happywan';
import { quoteVideo, videoResolutions, type VideoModelKey } from '@/lib/video/models';
import { COST_ASSUMPTIONS, IMAGE_MIN_PRICE_KRW, roundUpToHundred } from './cost-model';
import type { CreatorResolution } from './resolution';

/**
 * docs/PLATFORM-2.0.md §19.2 (founder decision, 2026-11-02) — what a template costs and what one
 * make of it earns its AI creative. One rule for the studio's own templates and the creatives' alike.
 *
 *   · The margin lives in the TEMPLATE, not in the plan. One credit is 10원 of revenue after VAT and
 *     the app-store fee, so a plan's monthly credits are its net revenue ÷ 10 and carry no margin.
 *   · Base credits: an image is its provider cost at a 7% margin, a film at a 6% margin (founder,
 *     2026-12-07: both inside the 5~8% band). Nano Banana 2.1 × 5 = 40, 10 s 720p = 345.
 *   · A creative may raise the price above the base, never lower it. The user spends more credits,
 *     the margin grows, and 80% of the WHOLE margin — base and raise — is the creative's
 *     (`marginSplit`, unchanged). A company account (`platform_creators.payout = 'company'`) keeps 100%.
 *
 * Until web subscriptions open (Toss autopay), the same base sells in won: credits × 10원 ÷ the share
 * of a card payment left after VAT and the contract PG fee, rounded up to 100원. That reproduces the
 * live 3,900원 / 5,900원 films at the band's lower edge, so no reviewed price moves.
 */

export const CREDIT_NET_KRW = 10;
/** Founder decision (2026-12-16): image & HappyWan/video templates target an 8% margin after VAT and fees. */
export const IMAGE_MARGIN = { min: 0.05, target: 0.08, max: 0.10 } as const;
export const IMAGE_MARKUP = {
  min: 1 / (1 - IMAGE_MARGIN.min),
  target: 1 / (1 - IMAGE_MARGIN.target),
  max: 1 / (1 - IMAGE_MARGIN.max),
} as const;
export const VIDEO_MARGIN = { min: 0.05, target: 0.08, max: 0.10 } as const;
/**
 * Contract card fee 3.74% incl. VAT → 3.4% after the input-tax credit (docs/TOSS-CONTRACT.md).
 * `COST_ASSUMPTIONS.pgFeeRate` keeps its provisional 3.3%: the approved 604-unit creator subscription
 * was priced on it, and moving it would change that contract.
 */
export const PG_FEE_RATE = 0.034;
/** What 1원 of a card payment leaves after VAT and the PG fee. */
export const NET_SHARE = 1 / (1 + COST_ASSUMPTIONS.vatRate) - PG_FEE_RATE;
/** The app store's commission under its Small Business Program (15%), taken from the price before tax. */
export const STORE_FEE_RATE_SMALL_BUSINESS = 0.15;
/** Standard App Store / Google Play 30% commission rate before Small Business approval or above $1M/yr. */
export const STORE_FEE_RATE_STANDARD = 0.30;
/** How much a creative may raise a template above its base, in won (the 0059 CHECK). */
export const RAISE_MAX_KRW = 5000;
export const RAISE_STEP_KRW = 100;

export type PriceMedium = 'image' | 'video';
export type PriceLevel = keyof typeof IMAGE_MARKUP;
export interface CostInput { medium: PriceMedium; providerUsd: number }

export function providerKrw(providerUsd: number): number {
  return providerUsd * COST_ASSUMPTIONS.krwPerUsd;
}

/** Break-even won price after VAT and contract card PG fee (provider cost covered at 0% margin). */
export function breakEvenKrw(providerUsd: number): number {
  if (!Number.isFinite(providerUsd) || providerUsd <= 0) return 0;
  return Math.ceil(providerKrw(providerUsd) / NET_SHARE);
}

/** Credits for one make at the base price; `min` is the band's lower edge (the admin's warning line). */
export function baseCredits(input: CostInput, level: PriceLevel = 'target'): number {
  const cost = providerKrw(input.providerUsd);
  const gross =
    input.medium === 'image'
      ? cost / (1 - IMAGE_MARGIN[level])
      : cost / (1 - VIDEO_MARGIN[level]);
  // Only float noise is shaved before rounding up.
  return Math.max(1, Math.ceil(gross / CREDIT_NET_KRW - 1e-9));
}

/** The won price a number of credits sells at by card, 100원 steps; an image never below 200원. */
export function creditsToKrw(credits: number, medium: PriceMedium): number {
  const krw = roundUpToHundred(credits * CREDIT_NET_KRW / NET_SHARE - 1e-9);
  return medium === 'image' ? Math.max(IMAGE_MIN_PRICE_KRW, krw) : krw;
}

/** The base won price of a template: the lowest a creative may sell it at. */
export function baseKrw(input: CostInput, level: PriceLevel = 'target'): number {
  return creditsToKrw(baseCredits(input, level), input.medium);
}

export interface VideoTemplatePriceQuote {
  model: VideoModelKey;
  resolution: CreatorResolution;
  seconds: number;
  providerUsd: number;
  providerKrw: number;
  baseCredits: number;
  floorKrw: number;
  royaltyKrw: number;
  totalCredits: number;
  totalKrw: number;
}

/**
 * Quotes a single video template at `quoteVideo`'s cost row for `model` (MAGI-2 uses $0.08/s × 1.05,
 * defaulting to `'1080p'` because MAGI-2 only renders at 1080p). Returns null when the model cannot
 * render the requested resolution/duration/aspect.
 */
export function quoteVideoTemplatePrice(input: {
  model: VideoModelKey;
  resolution?: CreatorResolution;
  seconds: number;
  aspect?: string;
  royaltyKrw?: number;
}): VideoTemplatePriceQuote | null {
  const supported = videoResolutions(input.model);
  const resolution: CreatorResolution =
    input.resolution ?? (supported.includes('720p') ? '720p' : supported.includes('1080p') ? '1080p' : '720p');
  const quote = quoteVideo({
    model: input.model,
    resolution,
    seconds: input.seconds,
    aspect: input.aspect ?? '9:16',
  });
  if (!quote) return null;
  const bCredits = baseCredits({ medium: 'video', providerUsd: quote.providerUsd });
  const floorKrw = baseKrw({ medium: 'video', providerUsd: quote.providerUsd });
  const royaltyKrw = isRaise(input.royaltyKrw) ? input.royaltyKrw : 0;
  const raiseCredits =
    royaltyKrw > 0 ? Math.ceil((royaltyKrw * NET_SHARE) / CREDIT_NET_KRW - 1e-9) : 0;
  return {
    model: input.model,
    resolution,
    seconds: input.seconds,
    providerUsd: quote.providerUsd,
    providerKrw: Math.round(providerKrw(quote.providerUsd)),
    baseCredits: bCredits,
    floorKrw,
    royaltyKrw,
    totalCredits: bCredits + raiseCredits,
    totalKrw: floorKrw + royaltyKrw,
  };
}

export interface MakeEarning {
  /** Revenue left after VAT, the PG fee and the provider cost (never below 0). */
  margin: number;
  /** The AI creative's 80%, or 0 for a company account. */
  creator: number;
  platform: number;
}

/**
 * One card sale at `priceKrw`, split the way `settle` will split it. An ESTIMATE: settlement uses the
 * render's metered provider cost and that day's exchange rate, not this list price.
 */
export function makeEarning(input: CostInput & { priceKrw: number; company?: boolean }): MakeEarning {
  const revenue = Math.max(0, Math.round(input.priceKrw));
  const tax = revenue - Math.round(revenue / (1 + COST_ASSUMPTIONS.vatRate));
  const fees = Math.round(revenue * PG_FEE_RATE);
  const cost = Math.ceil(providerKrw(input.providerUsd));
  return marginSplit({ revenue, tax, fees, providerCost: cost, creator: !input.company });
}

/** A creative's raise: whole hundreds of won, from 0 to `RAISE_MAX_KRW`. */
export function isRaise(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= RAISE_MAX_KRW && value % RAISE_STEP_KRW === 0;
}

/**
 * Founder decision (2026-12-07) — 4-tier unified credit subscription table.
 * Web prices reflect the card fee (3.4%); the app-store prices carry the store's 15% Small Business fee so
 * the same credits keep a 5~8% margin there (lib/creator-subscriptions/plans.ts holds every price).
 * 1 credit = 10원 of net revenue budget; margin sits in the template (image 7%, video 6%).
 */
export interface FounderCreditPlanSpec {
  id: 'starter' | 'creator' | 'pro' | 'ultra';
  nameKo: string;
  nameEn: string;
  /** Korean web storefront price in KRW (card fee 3.4%, VAT 10% included) */
  priceKrw: number;
  /** Korean app-store price in KRW under Small Business 15% (`SUBSCRIPTION_PLANS[id].appStoreAmountKrw`) */
  appStorePriceKrw: number;
  /** Korean app-store price in KRW under Standard 30% fee (`SUBSCRIPTION_PLANS[id].appStoreStandard30AmountKrw`) */
  appStoreStandard30PriceKrw: number;
  /** Korean Google Play subscription price in KRW (15% fee from Day 1) */
  googlePlayPriceKrw: number;
  /** App-store price in USD on a USD storefront, tax-exclusive (`SUBSCRIPTION_PLANS[id].appStoreAmountUsd`) */
  priceUsd: number;
  /** Standard 30%-fee App Store price in USD, tax-exclusive */
  appStoreStandard30PriceUsd: number;
  /** Net USD received after the store's 15% Small Business fee */
  netStoreRevenueUsd: number;
  monthlyCredits: number;
  allowsVideo: boolean;
  upscaleIncluded: boolean;
  /** Max 5-shot sets on Seedream 5.5 2K vs Nano Banana 2.1, at each engine's base credits */
  maxImageSetsSeedream55: number;
  maxImageSetsNanoBanana: number;
  /** Max individual images (1 shot) on Seedream 5.5 2K vs Nano Banana 2.1 */
  maxSingleImagesSeedream55: number;
  maxSingleImagesNanoBanana: number;
  /** Max 10s 480p Draft preview films (HappyWan default engine) */
  maxHappyWan10s480p: number;
  /** Max 10s 720p Standard high-quality films (HappyWan default engine) */
  maxHappyWan10s720p: number;
  /** Max 10s 1080p Masterpiece films (HappyWan default engine) */
  maxHappyWan10s1080p: number;
  /** Max 10s 480p Draft preview films (Seedance 2.5 benchmark) */
  maxDrafts10s480p: number;
  /** Max 10s 720p Standard high-quality films (Seedance 2.5 benchmark) */
  maxFilms10s720p: number;
  /** Max 15s 720p Standard films (Seedance 2.5 benchmark) */
  maxFilms15s720p: number;
  /** Max 10s 1080p Masterpiece flagship films (Seedance 2.5 benchmark) */
  maxFilms10s1080p: number;
}

const FOUNDER_PLAN_NAMES: Record<FounderCreditPlanSpec['id'], { ko: string; en: string; upscaleIncluded: boolean }> = {
  starter: { ko: 'Starter (이미지 전용)', en: 'Starter (Images Only)', upscaleIncluded: false },
  creator: { ko: 'Creator (크리에이터)', en: 'Creator', upscaleIncluded: false },
  pro: { ko: 'Pro (프로)', en: 'Pro', upscaleIncluded: true },
  ultra: { ko: 'Ultra (울트라)', en: 'Ultra', upscaleIncluded: true },
};

/** Credits of one reference make, from the same rule every template is priced by (`baseCredits`). */
function referenceImageCredits(engine: ImageEngineId, frames: number): number {
  return baseCredits({ medium: 'image', providerUsd: estimateImageUsd(engine, 1) * frames });
}
function referenceHappyWanCredits(seconds: number, resolution: '480p' | '720p' | '1080p'): number {
  return baseCredits({
    medium: 'video',
    providerUsd: estimateHappyWanUsd({ model: 'happywan', resolution, seconds, includeTopupFee: true }),
  });
}
function referenceFilmCredits(seconds: number, resolution: '480p' | '720p' | '1080p'): number {
  return baseCredits({ medium: 'video', providerUsd: quoteArkVideo({ model: 'seedance-2.5', resolution, seconds, aspect: '9:16' })!.providerUsd });
}

function founderCreditPlan(id: FounderCreditPlanSpec['id']): FounderCreditPlanSpec {
  const plan = SUBSCRIPTION_PLANS[id];
  const credits = plan.monthlyUnits;
  const makes = (cost: number) => Math.floor(credits / cost);
  const films = (cost: number) => (plan.allowsVideo ? makes(cost) : 0);
  return {
    id,
    nameKo: FOUNDER_PLAN_NAMES[id].ko,
    nameEn: FOUNDER_PLAN_NAMES[id].en,
    priceKrw: plan.amountKrw,
    appStorePriceKrw: plan.appStoreAmountKrw,
    appStoreStandard30PriceKrw: plan.appStoreStandard30AmountKrw,
    googlePlayPriceKrw: plan.googlePlayAmountKrw,
    priceUsd: plan.appStoreAmountUsd,
    appStoreStandard30PriceUsd: plan.appStoreStandard30AmountUsd,
    netStoreRevenueUsd: Math.round(plan.appStoreAmountUsd * (1 - STORE_FEE_RATE_SMALL_BUSINESS) * 10000) / 10000,
    monthlyCredits: credits,
    allowsVideo: plan.allowsVideo,
    upscaleIncluded: FOUNDER_PLAN_NAMES[id].upscaleIncluded,
    maxImageSetsSeedream55: makes(referenceImageCredits('seedream-5.5', 5)),
    maxImageSetsNanoBanana: makes(referenceImageCredits('nano-banana-2.1', 5)),
    maxSingleImagesSeedream55: makes(referenceImageCredits('seedream-5.5', 1)),
    maxSingleImagesNanoBanana: makes(referenceImageCredits('nano-banana-2.1', 1)),
    maxHappyWan10s480p: films(referenceHappyWanCredits(10, '480p')),
    maxHappyWan10s720p: films(referenceHappyWanCredits(10, '720p')),
    maxHappyWan10s1080p: films(referenceHappyWanCredits(10, '1080p')),
    maxDrafts10s480p: films(referenceFilmCredits(10, '480p')),
    maxFilms10s720p: films(referenceFilmCredits(10, '720p')),
    maxFilms15s720p: films(referenceFilmCredits(15, '720p')),
    maxFilms10s1080p: films(referenceFilmCredits(10, '1080p')),
  };
}

/**
 * Derived, never typed in: prices and credits come from `SUBSCRIPTION_PLANS` (lib/creator-subscriptions/plans.ts)
 * and every "how many makes" figure from the same credit rule a template is priced by, so this table cannot
 * drift from what a member is charged.
 */
export const FOUNDER_CREDIT_PLANS: Record<FounderCreditPlanSpec['id'], FounderCreditPlanSpec> = {
  starter: founderCreditPlan('starter'),
  creator: founderCreditPlan('creator'),
  pro: founderCreditPlan('pro'),
  ultra: founderCreditPlan('ultra'),
};

export interface SelectiveImageSetQuoteInput {
  /** Per-frame provider USD (e.g., 0.09 for seedream-5.0-pro, 0.052 for nano-banana-2.1, 0.136 for nano-banana-pro) */
  perFrameProviderUsd: number;
  /** Total frames in the template set (typically 5, range 1..10) */
  totalFrames: number;
  /** 0-based indices of the frames the user chose to generate (at least 1) */
  selectedFrameIndices: readonly number[];
  /** Optional maker raise (`royalty_krw` on the full set, 0..5000 in 100원 steps) */
  royaltyKrw?: number;
}

export interface SelectiveImageSetQuote {
  totalFrames: number;
  selectedCount: number;
  selectedFrameIndices: number[];
  isPartialSelection: boolean;
  providerUsd: number;
  /** Base credits for the selected frames (provider cost at the image margin ÷ 10원) */
  baseCredits: number;
  /** Additional credits when a maker raised the template price */
  raiseCredits: number;
  /** Total credits charged for the selected frames */
  totalCredits: number;
  /** Full-set credits if all frames were selected */
  fullSetCredits: number;
  /** Credits saved by picking only the desired frames */
  savedCredits: number;
  /** Card single-purchase floor price in won for the selected frames (never below 200원) */
  floorKrw: number;
  /** Prorated maker raise in won (100원 steps) */
  proratedRoyaltyKrw: number;
  /** Total card single-purchase price in won for the selected frames */
  totalKrw: number;
  /** Full-set card price in won if all frames were selected */
  fullSetKrw: number;
  /** Won saved by picking only the desired frames */
  savedKrw: number;
}

/**
 * Computes exact credits and single-purchase KRW price when a user selects a subset of frames
 * (e.g. picking 2 or 3 shots out of a 5-shot editorial photo series).
 */
export function quoteSelectiveImageSet(
  input: SelectiveImageSetQuoteInput
): SelectiveImageSetQuote {
  const totalFrames = Math.max(1, Math.min(10, Math.floor(input.totalFrames)));
  const uniqueValid = Array.from(
    new Set(
      input.selectedFrameIndices
        .map((i) => Math.floor(i))
        .filter((i) => i >= 0 && i < totalFrames)
    )
  ).sort((a, b) => a - b);

  // At least 1 frame must be selected; fallback to frame 0 if empty.
  const selectedFrameIndices = uniqueValid.length > 0 ? uniqueValid : [0];
  const selectedCount = selectedFrameIndices.length;
  const royaltyKrw = isRaise(input.royaltyKrw) ? input.royaltyKrw : 0;

  const selectedProviderUsd =
    Math.round(input.perFrameProviderUsd * selectedCount * 10000) / 10000;
  const fullProviderUsd =
    Math.round(input.perFrameProviderUsd * totalFrames * 10000) / 10000;

  const selectedBaseCredits = baseCredits({
    medium: 'image',
    providerUsd: selectedProviderUsd,
  });
  const fullBaseCredits = baseCredits({
    medium: 'image',
    providerUsd: fullProviderUsd,
  });

  const proratedRoyaltyKrw =
    selectedCount === totalFrames
      ? royaltyKrw
      : Math.round(((royaltyKrw * selectedCount) / totalFrames) / RAISE_STEP_KRW) *
        RAISE_STEP_KRW;

  const raiseCredits =
    proratedRoyaltyKrw > 0
      ? Math.ceil((proratedRoyaltyKrw * NET_SHARE) / CREDIT_NET_KRW - 1e-9)
      : 0;
  const fullRaiseCredits =
    royaltyKrw > 0
      ? Math.ceil((royaltyKrw * NET_SHARE) / CREDIT_NET_KRW - 1e-9)
      : 0;

  const totalCredits = selectedBaseCredits + raiseCredits;
  const fullSetCredits = fullBaseCredits + fullRaiseCredits;

  const floorKrw = baseKrw({ medium: 'image', providerUsd: selectedProviderUsd });
  const fullFloorKrw = baseKrw({ medium: 'image', providerUsd: fullProviderUsd });

  const totalKrw = floorKrw + proratedRoyaltyKrw;
  const fullSetKrw = fullFloorKrw + royaltyKrw;

  return {
    totalFrames,
    selectedCount,
    selectedFrameIndices,
    isPartialSelection: selectedCount < totalFrames,
    providerUsd: selectedProviderUsd,
    baseCredits: selectedBaseCredits,
    raiseCredits,
    totalCredits,
    fullSetCredits,
    savedCredits: Math.max(0, fullSetCredits - totalCredits),
    floorKrw,
    proratedRoyaltyKrw,
    totalKrw,
    fullSetKrw,
    savedKrw: Math.max(0, fullSetKrw - totalKrw),
  };
}

export interface MakerRevenueSimulation {
  medium: PriceMedium;
  providerUsd: number;
  floorKrw: number;
  royaltyKrw: number;
  salePriceKrw: number;
  baseCredits: number;
  totalCredits: number;
  perMake: MakeEarning;
  milestones: ReadonlyArray<{
    makes: number;
    creatorTotalKrw: number;
    platformTotalKrw: number;
  }>;
}

/**
 * Simulates how much an AI creative (Maker) earns when other users make videos/images with their template.
 * Uses the exact `makeEarning` / `marginSplit` 80:20 net margin formula stored in `platform_settlements`.
 */
export function simulateMakerTemplateRevenue(input: {
  medium: PriceMedium;
  providerUsd: number;
  royaltyKrw?: number;
}): MakerRevenueSimulation {
  const royaltyKrw = isRaise(input.royaltyKrw) ? input.royaltyKrw : 0;
  const floorKrw = baseKrw({ medium: input.medium, providerUsd: input.providerUsd });
  const salePriceKrw = floorKrw + royaltyKrw;
  const bCredits = baseCredits({ medium: input.medium, providerUsd: input.providerUsd });
  const raiseCredits =
    royaltyKrw > 0
      ? Math.ceil((royaltyKrw * NET_SHARE) / CREDIT_NET_KRW - 1e-9)
      : 0;
  const perMake = makeEarning({
    medium: input.medium,
    providerUsd: input.providerUsd,
    priceKrw: salePriceKrw,
  });

  const counts = [10, 50, 100, 500] as const;
  return {
    medium: input.medium,
    providerUsd: input.providerUsd,
    floorKrw,
    royaltyKrw,
    salePriceKrw,
    baseCredits: bCredits,
    totalCredits: bCredits + raiseCredits,
    perMake,
    milestones: counts.map((makes) => ({
      makes,
      creatorTotalKrw: perMake.creator * makes,
      platformTotalKrw: perMake.platform * makes,
    })),
  };
}

/**
 * 3-Tier Personal Video Resolution System (Founder Decision, 2026-11-05):
 * - `480p` (Draft 프리뷰 모드): Fast, low-credit test mode to verify facial likeness, outfit swap, and camera motion before committing to 720p or 1080p.
 * - `720p` (스탠다드 고화질): Sufficiently crisp, high-quality standard for Instagram Reels / TikTok / everyday social sharing.
 * - `1080p` (마스터피스 최고 화질): Expensive flagship master quality with maximum skin, fabric, and lighting detail.
 */
export const PERSONAL_VIDEO_RESOLUTIONS = ['480p', '720p', '1080p'] as const;
export type PersonalVideoResolution = (typeof PERSONAL_VIDEO_RESOLUTIONS)[number];

export interface VideoResolutionTierPositioning {
  resolution: PersonalVideoResolution;
  tierRole: 'draft_preview' | 'standard_high' | 'masterpiece_max';
  recommendedDefault: boolean;
  badgeKo: string;
  badgeEn: string;
  titleKo: string;
  titleEn: string;
  summaryKo: string;
  summaryEn: string;
  subtitleKo: string;
  subtitleEn: string;
}

export const VIDEO_RESOLUTION_TIER_SPECS: Readonly<
  Record<PersonalVideoResolution, VideoResolutionTierPositioning>
> = {
  '480p': {
    resolution: '480p',
    tierRole: 'draft_preview',
    recommendedDefault: false,
    badgeKo: 'Draft 모드 · 720p/1080p 전 가벼운 테스트',
    badgeEn: 'Draft Mode · Low-Credit Test Before 720p/1080p',
    titleKo: '480p Draft (사전 테스트)',
    titleEn: '480p Draft (Preview)',
    summaryKo:
      '본 720p나 1080p 제작에 앞서 내 얼굴 닮음새와 의상·연출 변경이 마음에 들게 나오는지 적은 크레딧(55% 절약)으로 먼저 확인하는 Draft 모드입니다.',
    summaryEn:
      'Test your facial likeness, outfit swap, and motion at 55% fewer credits before committing to 720p or 1080p.',
    subtitleKo: '본 영상 전 얼굴 닮음새·의상 변경 가볍게 확인 (55% 절약)',
    subtitleEn: 'Fast, low-credit likeness & edit preview (55% savings)'
  },
  '720p': {
    resolution: '720p',
    tierRole: 'standard_high',
    recommendedDefault: true,
    badgeKo: '기본 추천 · 충분히 좋은 영상 퀄리티',
    badgeEn: 'Recommended · Great High Quality',
    titleKo: '720p 고화질 (스탠다드 본편)',
    titleEn: '720p High Quality (Standard)',
    summaryKo:
      '인스타그램 릴스·틱톡 업로드와 소장용으로 충분히 선명하고 자연스러운 표준 고화질입니다.',
    summaryEn:
      'Crisp, natural high-definition quality ideal for Instagram Reels, TikTok, and personal sharing.',
    subtitleKo: '릴스·틱톡 업로드에 충분히 선명한 표준 고화질',
    subtitleEn: 'Crisp high quality for Reels, TikTok & everyday sharing'
  },
  '1080p': {
    resolution: '1080p',
    tierRole: 'masterpiece_max',
    recommendedDefault: false,
    badgeKo: '최고 퀄리티 마스터 · 하이엔드',
    badgeEn: 'Masterpiece · Highest Flagship Quality',
    titleKo: '1080p 마스터 (최고 화질)',
    titleEn: '1080p Masterpiece (Max Quality)',
    summaryKo:
      '크레딧 소모는 크지만 피부결·의상 직물·조명 디테일까지 가장 또렷하게 뽑아내는 최고 퀄리티 마스터 모드입니다.',
    summaryEn:
      'Premium credit tier delivering maximum sharpness across skin texture, fabric weave, and lighting.',
    subtitleKo: '피부결·패브릭 디테일까지 극대화한 플래그십 최고 화질',
    subtitleEn: 'Maximum skin & fabric detail flagship master quality'
  }
} as const;

export interface VideoResolutionTierQuote extends VideoResolutionTierPositioning {
  seconds: number;
  aspect: string;
  providerTokens: number;
  providerUsd: number;
  baseCredits: number;
  raiseCredits: number;
  totalCredits: number;
  floorKrw: number;
  totalKrw: number;
  /** Credits saved by choosing this tier instead of 720p (positive for 480p Draft). */
  savedCreditsVs720p: number;
  /** Credits saved by choosing this tier instead of 1080p. */
  savedCreditsVs1080p: number;
}

export interface VideoResolutionTiersSummary {
  model: 'seedance-2.5' | 'seedance-2.0';
  seconds: number;
  aspect: string;
  royaltyKrw: number;
  tiers: Record<PersonalVideoResolution, VideoResolutionTierQuote>;
  draftWorkflow: {
    /** Credits saved by running 480p Draft instead of 720p Standard */
    draftSavedCreditsVs720p: number;
    /** Percentage of credits saved by 480p Draft vs 720p Standard */
    draftSavedPercentVs720p: number;
    /** Credits saved by running 480p Draft instead of 1080p Masterpiece */
    draftSavedCreditsVs1080p: number;
    /** Credits for 1x 480p Draft test + 1x 720p Standard final */
    draft480pPlus720pCredits: number;
    /** Alias for draft480pPlus720pCredits */
    draftThen720pTotalCredits: number;
    /** Credits for 1x 480p Draft test + 1x 1080p Masterpiece final */
    draft480pPlus1080pCredits: number;
    /** Credits saved by catching an edit issue in 480p Draft instead of wasting one 1080p render */
    savedByDraftVsBlind1080pRetryCredits: number;
  };
}

export type VideoResolutionMultiTierQuote = VideoResolutionTiersSummary;

/**
 * Quotes all 3 personal video resolutions (`480p Draft`, `720p Standard`, `1080p Masterpiece`)
 * in credits and KRW for a given duration and aspect ratio.
 */
export function quoteVideoResolutionTiers(input: {
  model?: 'seedance-2.5' | 'seedance-2.0';
  seconds: number;
  aspect?: string;
  royaltyKrw?: number;
}): VideoResolutionTiersSummary {
  const model = input.model ?? 'seedance-2.5';
  const maxSec = model === 'seedance-2.0' ? 15 : 30;
  const seconds = Math.max(4, Math.min(maxSec, Math.round(input.seconds)));
  const aspect = input.aspect ?? '9:16';
  const royaltyKrw = isRaise(input.royaltyKrw) ? input.royaltyKrw : 0;
  const raiseCredits =
    royaltyKrw > 0
      ? Math.ceil((royaltyKrw * NET_SHARE) / CREDIT_NET_KRW - 1e-9)
      : 0;

  const rawQuotes = Object.fromEntries(
    PERSONAL_VIDEO_RESOLUTIONS.map((res) => {
      const arkQuote =
        quoteArkVideo({ model, resolution: res, seconds, aspect }) ??
        quoteArkVideo({ model, resolution: res, seconds, aspect: '9:16' })!;
      const bCredits = baseCredits({ medium: 'video', providerUsd: arkQuote.providerUsd });
      const fKrw = baseKrw({ medium: 'video', providerUsd: arkQuote.providerUsd });
      return [
        res,
        {
          providerTokens: arkQuote.providerTokens,
          providerUsd: arkQuote.providerUsd,
          baseCredits: bCredits,
          raiseCredits,
          totalCredits: bCredits + raiseCredits,
          floorKrw: fKrw,
          totalKrw: fKrw + royaltyKrw
        }
      ];
    })
  ) as Record<
    PersonalVideoResolution,
    {
      providerTokens: number;
      providerUsd: number;
      baseCredits: number;
      raiseCredits: number;
      totalCredits: number;
      floorKrw: number;
      totalKrw: number;
    }
  >;

  const credits720 = rawQuotes['720p'].totalCredits;
  const credits1080 = rawQuotes['1080p'].totalCredits;

  const tiers = Object.fromEntries(
    PERSONAL_VIDEO_RESOLUTIONS.map((res) => {
      const q = rawQuotes[res];
      const spec = VIDEO_RESOLUTION_TIER_SPECS[res];
      const tierQuote: VideoResolutionTierQuote = {
        ...spec,
        seconds,
        aspect,
        ...q,
        savedCreditsVs720p: Math.max(0, credits720 - q.totalCredits),
        savedCreditsVs1080p: Math.max(0, credits1080 - q.totalCredits)
      };
      return [res, tierQuote];
    })
  ) as Record<PersonalVideoResolution, VideoResolutionTierQuote>;

  const draftSavedCreditsVs720p = Math.max(0, credits720 - tiers['480p'].totalCredits);
  const draftSavedPercentVs720p =
    credits720 > 0 ? Math.round((draftSavedCreditsVs720p / credits720) * 100) : 0;
  const draftSavedCreditsVs1080p = Math.max(0, credits1080 - tiers['480p'].totalCredits);
  const draft480pPlus720pCredits = tiers['480p'].totalCredits + tiers['720p'].totalCredits;

  return {
    model,
    seconds,
    aspect,
    royaltyKrw,
    tiers,
    draftWorkflow: {
      draftSavedCreditsVs720p,
      draftSavedPercentVs720p,
      draftSavedCreditsVs1080p,
      draft480pPlus720pCredits,
      draftThen720pTotalCredits: draft480pPlus720pCredits,
      draft480pPlus1080pCredits: tiers['480p'].totalCredits + tiers['1080p'].totalCredits,
      savedByDraftVsBlind1080pRetryCredits: draftSavedCreditsVs1080p
    }
  };
}

/**
 * Global Subscription & Anti-Abuse Architecture (Founder Decision, 2026-11-05):
 * Pre-baked into the pricing & credit engine so expanding to global App Store / Play Store / Stripe
 * requires zero database schema migrations and zero negative-margin surprises.
 */
export const GLOBAL_SUBSCRIPTION_GUARDRAILS = {
  /** Single worldwide credit ledger: 430 / 2,180 / 4,300 / 8,700 credits & template credit costs are identical across all countries. */
  unifiedGlobalCreditLedger: true,
  /** Global base pricing is tax-exclusive USD (`SUBSCRIPTION_PLANS[id].appStoreAmountUsd`) so EU/UK 20-25% VAT is added on top by the store rather than eating our margin. */
  globalPricingTaxMode: 'tax_exclusive_usd_base',
  /** Require 3D Secure 2 (3DS2) on all global web Stripe card checkouts to shift fraud liability and block stolen-card bots. */
  require3DSecureOnStripe: true,
  /** Maximum 1080p Masterpiece renders allowed within the first 24 hours of a new web card subscription (480p Draft & 720p Standard remain unrestricted). */
  max1080pRendersFirst24h: 2,
  /** First-payment cooling window in hours for high-cost 1080p velocity limiting. */
  firstPaymentVelocityWindowHours: 24,
  /** Minimum cash payout threshold in USD for overseas Makers (via Stripe Connect with W-8BEN). */
  globalMakerMinWithdrawalUsd: 50,
  /** Bonus multiplier when a Maker converts settlement earnings directly into TWINGS generation credits (zero wire fee / zero withholding friction). */
  makerCreditConversionBonusMultiplier: 1.1
} as const;

export interface GlobalRenderVelocityCheckInput {
  resolution: PersonalVideoResolution;
  channel: 'app_store' | 'play_store' | 'toss_kr' | 'stripe_global';
  hoursSinceFirstPayment: number;
  completed1080pCountInWindow: number;
}

export interface GlobalRenderVelocityCheckResult {
  allowed: boolean;
  reasonCode: 'ok' | 'first_24h_1080p_velocity_cap';
  recommendedFallbackResolution: '720p' | null;
}

/**
 * Protects against stolen-card chargeback bots on global web (`stripe_global`) that attempt to drain
 * an entire 3,720-credit plan on expensive 1080p renders within minutes of signup.
 * Native App Store / Play Store and Korean Toss payments are exempt, and 480p/720p are always allowed.
 */
export function evaluateGlobalRenderVelocityGuard(
  input: GlobalRenderVelocityCheckInput
): GlobalRenderVelocityCheckResult {
  if (
    input.channel === 'stripe_global' &&
    input.resolution === '1080p' &&
    input.hoursSinceFirstPayment < GLOBAL_SUBSCRIPTION_GUARDRAILS.firstPaymentVelocityWindowHours &&
    input.completed1080pCountInWindow >= GLOBAL_SUBSCRIPTION_GUARDRAILS.max1080pRendersFirst24h
  ) {
    return {
      allowed: false,
      reasonCode: 'first_24h_1080p_velocity_cap',
      recommendedFallbackResolution: '720p'
    };
  }
  return {
    allowed: true,
    reasonCode: 'ok',
    recommendedFallbackResolution: null
  };
}

/**
 * Prevents disposable VoIP/SMS bot farming of the 1 free onboarding image on global web.
 * Granted ONLY when Korean carrier identity verification (CI/DI) OR native mobile hardware attestation
 * (Apple App Attest / Google Play Integrity) is verified.
 */
export function canClaimFreeOnboardingImage(input: {
  krCarrierIdentityVerified: boolean;
  mobileHardwareAttested: boolean;
  alreadyClaimedCount: number;
}): boolean {
  if (input.alreadyClaimedCount > 0) return false;
  return input.krCarrierIdentityVerified || input.mobileHardwareAttested;
}

