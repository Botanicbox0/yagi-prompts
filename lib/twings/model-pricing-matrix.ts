import { quoteArkVideo } from '@/lib/ark/pricing';
import {
  IMAGE_ENGINE_IDS,
  IMAGE_ENGINES,
  estimateImageUsd,
  type ImageEngineId,
  type SeedreamResolutionTier,
} from '@/lib/images/engines';
import { KLING_MODELS } from '@/lib/kling/models';
import { SUNRA_TOPUP_FEE_MULTIPLIER } from '@/lib/sunra/fees';
import { HAPPYWAN_SPECS } from '@/lib/sunra/happywan';
import { MAGI2_USD_PER_SECOND } from '@/lib/sunra/magi2';
import { estimateSeedanceUsd } from '@/lib/sunra/seedance';
import { IMAGE_MIN_PRICE_KRW, roundUpToHundred } from './cost-model';
import {
  CREDIT_NET_KRW,
  IMAGE_MARGIN,
  NET_SHARE,
  VIDEO_MARGIN,
} from './template-price';

/**
 * Single-source model pricing matrix for `/admin/pricing` (`SPEC-2026-12-13` §1).
 *
 * Pure module: zero hardcoded upstream price literals — every video/image rate is derived directly
 * from `@/lib/sunra/happywan`, `@/lib/sunra/seedance`, `@/lib/sunra/magi2`, `@/lib/sunra/fees`,
 * `@/lib/ark/pricing`, `@/lib/kling/models`, and `@/lib/images/engines`.
 */

export type PricingSourceName = 'Sunra' | 'ModelArk' | 'Kling' | 'OpenAI' | 'Google';
export type VideoMatrixResolution = '480p' | '720p' | '1080p';

export interface VideoPricingMatrixRow {
  id: string;
  modelId: string;
  label: string;
  labelKo: string;
  source: PricingSourceName;
  providerDetail: string;
  isSunra: boolean;
  referenceVideoDiscount: boolean;
  referenceAspect: '9:16';
  /** Base USD per output second (no input video attachment). */
  usdPerSecond: Readonly<Partial<Record<VideoMatrixResolution, number>>>;
  /** Effective USD per output second when attaching a matching-length 10s reference video. */
  usdPerSecondWithRefVideo: Readonly<Partial<Record<VideoMatrixResolution, number>>> | null;
  minSeconds: number;
  maxSeconds: number;
  noteKo: string;
  noteEn: string;
}

export interface ImagePricingMatrixRow {
  id: ImageEngineId;
  modelId: string;
  label: string;
  source: PricingSourceName;
  isSunra: boolean;
  quality: string;
  /** USD for 0 reference images at default resolution. */
  baseUsdPerRender: number;
  /** USD per billed extra reference image (`max(0, refs - freeReferenceImages)`). */
  usdPerReference: number;
  freeReferenceImages: number;
  /** USD for 1 reference image (typical personal photo render) at default resolution. */
  usdPerRender1Ref: number;
  maxReferenceImages: number;
  /** Optional multi-tier USD (1 reference image) when engine exposes resolution tiers. */
  tierUsd1Ref: Readonly<Partial<Record<SeedreamResolutionTier, number>>> | null;
}

export interface ModelPricingMatrix {
  referenceAspect: '9:16';
  referenceSampleSeconds: 10;
  sunraTopupMultiplier: typeof SUNRA_TOPUP_FEE_MULTIPLIER;
  videoModels: readonly VideoPricingMatrixRow[];
  imageModels: readonly ImagePricingMatrixRow[];
}

export interface Video10sBreakdown {
  perSecondUsd: number;
  tenSecondUsd: number;
  perSecondKrw: number;
  tenSecondKrw: number;
  breakEven10sKrw: number;
  targetFloor10sKrw: number;
}

export interface ImageRenderBreakdown {
  perRenderUsd: number;
  perRenderKrw: number;
  breakEvenKrw: number;
  targetFloorKrw: number;
}

const REFERENCE_ASPECT = '9:16' as const;
const SAMPLE_SECONDS = 10 as const;

function roundRate(usd: number): number {
  return Math.round((usd + Number.EPSILON) * 10_000) / 10_000;
}

function arkRates(
  model: 'seedance-2.5' | 'seedance-2.0',
  referenceVideoSeconds = 0,
): Partial<Record<VideoMatrixResolution, number>> {
  const out: Partial<Record<VideoMatrixResolution, number>> = {};
  for (const resolution of ['480p', '720p', '1080p'] as const) {
    const q = quoteArkVideo({
      model,
      resolution,
      seconds: SAMPLE_SECONDS,
      aspect: REFERENCE_ASPECT,
      ...(referenceVideoSeconds > 0 ? { referenceVideoSeconds } : {}),
    });
    if (q) out[resolution] = roundRate(q.providerUsd / SAMPLE_SECONDS);
  }
  return out;
}

function sunraSeedanceRates(
  referenceVideoSeconds = 0,
): Record<VideoMatrixResolution, number> {
  return {
    '480p': roundRate(
      estimateSeedanceUsd({
        resolution: '480p',
        seconds: SAMPLE_SECONDS,
        referenceVideoSeconds,
      }) / SAMPLE_SECONDS,
    ),
    '720p': roundRate(
      estimateSeedanceUsd({
        resolution: '720p',
        seconds: SAMPLE_SECONDS,
        referenceVideoSeconds,
      }) / SAMPLE_SECONDS,
    ),
    '1080p': roundRate(
      estimateSeedanceUsd({
        resolution: '1080p',
        seconds: SAMPLE_SECONDS,
        referenceVideoSeconds,
      }) / SAMPLE_SECONDS,
    ),
  };
}

function sourceForImageProvider(provider: 'openai' | 'google' | 'modelark' | 'sunra'): PricingSourceName {
  if (provider === 'openai') return 'OpenAI';
  if (provider === 'google') return 'Google';
  if (provider === 'sunra') return 'Sunra';
  return 'ModelArk';
}

/**
 * Builds the canonical video + image provider pricing table from existing codebase single sources.
 */
export function buildModelPricingMatrix(): ModelPricingMatrix {
  const videoModels: VideoPricingMatrixRow[] = [
    {
      id: 'happywan',
      modelId: HAPPYWAN_SPECS.happywan.endpoint,
      label: HAPPYWAN_SPECS.happywan.label,
      labelKo: 'HappyWan',
      source: 'Sunra',
      providerDetail: 'Alibaba HappyWan · Sunra Queue',
      isSunra: true,
      referenceVideoDiscount: false,
      referenceAspect: REFERENCE_ASPECT,
      usdPerSecond: { ...HAPPYWAN_SPECS.happywan.usdPerSecond },
      usdPerSecondWithRefVideo: null,
      minSeconds: HAPPYWAN_SPECS.happywan.minSeconds,
      maxSeconds: HAPPYWAN_SPECS.happywan.policyMaxSeconds,
      noteKo: 'Sunra estimate_cost 실측 5/10/20 cr/s (480p/720p/1080p), edit(-1) 길이 추적 지원',
      noteEn: '5/10/20 cr/s (480p/720p/1080p); supports edit (-1 follow-source) mode',
    },
    {
      id: 'happywan-prime',
      modelId: HAPPYWAN_SPECS['happywan-prime'].endpoint,
      label: HAPPYWAN_SPECS['happywan-prime'].label,
      labelKo: 'HappyWan Prime',
      source: 'Sunra',
      providerDetail: 'Alibaba HappyWan Prime · Sunra Queue',
      isSunra: true,
      referenceVideoDiscount: false,
      referenceAspect: REFERENCE_ASPECT,
      usdPerSecond: { ...HAPPYWAN_SPECS['happywan-prime'].usdPerSecond },
      usdPerSecondWithRefVideo: null,
      minSeconds: HAPPYWAN_SPECS['happywan-prime'].minSeconds,
      maxSeconds: HAPPYWAN_SPECS['happywan-prime'].policyMaxSeconds,
      noteKo: 'Sunra estimate_cost 실측 7/14/28 cr/s (480p/720p/1080p)',
      noteEn: '7/14/28 cr/s across 480p/720p/1080p before 5% top-up fee',
    },
    {
      id: 'seedance-2.5',
      modelId: 'dreamina-seedance-2-5-260628',
      label: 'Seedance 2.5 (ModelArk)',
      labelKo: 'Seedance 2.5 (ModelArk 직연동)',
      source: 'ModelArk',
      providerDetail: 'BytePlus ModelArk 토큰 과금 (9:16 · 10초 기준)',
      isSunra: false,
      referenceVideoDiscount: true,
      referenceAspect: REFERENCE_ASPECT,
      usdPerSecond: arkRates('seedance-2.5', 0),
      usdPerSecondWithRefVideo: arkRates('seedance-2.5', SAMPLE_SECONDS),
      minSeconds: 4,
      maxSeconds: 30,
      noteKo: '영상 참조 첨부 시 토큰 단가 약 40% 인하 ($10.7→$6.4/M, 1080p $11.7→$7.0/M) + 입력 영상 길이 합산 과금',
      noteEn: 'Ref video lowers token rate ~40% ($10.7→$6.4/M) while billing input video duration',
    },
    {
      id: 'seedance-2.5-sunra',
      modelId: 'bytedance/seedance-2.5/reference-to-video',
      label: 'Seedance 2.5 (Sunra)',
      labelKo: 'Seedance 2.5 (Sunra 경유)',
      source: 'Sunra',
      providerDetail: 'Sunra Seedance 2.5 토큰 과금 (24fps+1f 기준)',
      isSunra: true,
      referenceVideoDiscount: true,
      referenceAspect: REFERENCE_ASPECT,
      usdPerSecond: sunraSeedanceRates(0),
      usdPerSecondWithRefVideo: sunraSeedanceRates(SAMPLE_SECONDS),
      minSeconds: 4,
      maxSeconds: 30,
      noteKo: 'ModelArk 경유 대조용 · 1프레임(+1f) 포함 센트 올림',
      noteEn: 'Sunra proxy lane for ModelArk parity comparison (+1 frame, cent rounded up)',
    },
    {
      id: 'seedance-2.0',
      modelId: 'dreamina-seedance-2-0-260128',
      label: 'Seedance 2.0',
      labelKo: 'Seedance 2.0 (ModelArk)',
      source: 'ModelArk',
      providerDetail: 'BytePlus ModelArk 토큰 과금 (9:16 · 10초 기준)',
      isSunra: false,
      referenceVideoDiscount: true,
      referenceAspect: REFERENCE_ASPECT,
      usdPerSecond: arkRates('seedance-2.0', 0),
      usdPerSecondWithRefVideo: arkRates('seedance-2.0', SAMPLE_SECONDS),
      minSeconds: 4,
      maxSeconds: 15,
      noteKo: '영상 참조 첨부 시 토큰 단가 약 40% 인하 ($7.0→$4.2/M, 1080p $7.7→$4.6/M) · 최대 15초',
      noteEn: 'Ref video lowers token rate ~40% ($7.0→$4.2/M); capped at 15s',
    },
    {
      id: 'magi-2',
      modelId: 'sand/magi-2/reference-to-video',
      label: 'MAGI-2',
      labelKo: 'MAGI-2',
      source: 'Sunra',
      providerDetail: 'Sand.ai MAGI-2 · Sunra Queue (1080p 전용)',
      isSunra: true,
      referenceVideoDiscount: false,
      referenceAspect: REFERENCE_ASPECT,
      usdPerSecond: { '1080p': MAGI2_USD_PER_SECOND },
      usdPerSecondWithRefVideo: null,
      minSeconds: 4,
      maxSeconds: 30,
      noteKo: '1080p 단일 해상도 · 오디오 포함 $0.08/s',
      noteEn: '1080p only · $0.08/s with native audio',
    },
    {
      id: 'kling-3.0-omni',
      modelId: KLING_MODELS['kling-3.0-omni'].id,
      label: KLING_MODELS['kling-3.0-omni'].label,
      labelKo: KLING_MODELS['kling-3.0-omni'].label,
      source: 'Kling',
      providerDetail: 'Kling Direct API · 오디오 포함',
      isSunra: false,
      referenceVideoDiscount: false,
      referenceAspect: REFERENCE_ASPECT,
      usdPerSecond: { ...KLING_MODELS['kling-3.0-omni'].usdPerSecond },
      usdPerSecondWithRefVideo: null,
      minSeconds: KLING_MODELS['kling-3.0-omni'].minDurationSeconds,
      maxSeconds: KLING_MODELS['kling-3.0-omni'].maxDurationSeconds,
      noteKo: '720p/1080p 지원 · native 오디오 기준 초당 단가',
      noteEn: '720p/1080p flat per-second rate with native audio',
    },
    {
      id: 'kling-4.0',
      modelId: KLING_MODELS['kling-4.0'].id,
      label: KLING_MODELS['kling-4.0'].label,
      labelKo: KLING_MODELS['kling-4.0'].label,
      source: 'Kling',
      providerDetail: 'Kling Direct API · 4.0',
      isSunra: false,
      referenceVideoDiscount: false,
      referenceAspect: REFERENCE_ASPECT,
      usdPerSecond: { ...KLING_MODELS['kling-4.0'].usdPerSecond },
      usdPerSecondWithRefVideo: null,
      minSeconds: KLING_MODELS['kling-4.0'].minDurationSeconds,
      maxSeconds: KLING_MODELS['kling-4.0'].maxDurationSeconds,
      noteKo: '최대 30초 · 키프레임 10개 / 레퍼런스 총 15개 지원',
      noteEn: 'Up to 30s · supports 10 keyframes / 15 total references',
    },
  ];

  const imageModels: ImagePricingMatrixRow[] = IMAGE_ENGINE_IDS.map((id) => {
    const spec = IMAGE_ENGINES[id];
    const freeRefs = spec.freeReferenceImages ?? 0;
    const tierUsd1Ref = spec.resolutions
      ? (Object.fromEntries(
          spec.resolutions.map((tier) => [tier, estimateImageUsd(id, 1, tier)]),
        ) as Partial<Record<SeedreamResolutionTier, number>>)
      : null;

    return {
      id,
      modelId: spec.model,
      label: spec.label,
      source: sourceForImageProvider(spec.provider),
      isSunra: spec.provider === 'sunra',
      quality: spec.quality ?? '2K',
      baseUsdPerRender: spec.usdPerRender,
      usdPerReference: spec.usdPerReference,
      freeReferenceImages: freeRefs,
      usdPerRender1Ref: estimateImageUsd(id, 1),
      maxReferenceImages: spec.maxReferenceImages,
      tierUsd1Ref,
    };
  });

  return {
    referenceAspect: REFERENCE_ASPECT,
    referenceSampleSeconds: SAMPLE_SECONDS,
    sunraTopupMultiplier: SUNRA_TOPUP_FEE_MULTIPLIER,
    videoModels,
    imageModels,
  };
}

/**
 * Computes per-second & 10s generation cost, break-even card floor, and 6% target floor for one video rate cell.
 */
export function computeVideo10sBreakdown(input: {
  usdPerSecond: number;
  krwPerUsd: number;
  isSunra: boolean;
  includeSunraFee: boolean;
}): Video10sBreakdown {
  const mult = input.isSunra && input.includeSunraFee ? SUNRA_TOPUP_FEE_MULTIPLIER : 1;
  const perSecondUsd = roundRate(input.usdPerSecond * mult);
  const tenSecondUsd = roundRate(perSecondUsd * SAMPLE_SECONDS);
  const perSecondKrw = Math.round(perSecondUsd * input.krwPerUsd);
  const tenSecondKrw = Math.round(tenSecondUsd * input.krwPerUsd);
  const breakEven10sKrw = Math.ceil((tenSecondUsd * input.krwPerUsd) / NET_SHARE);
  const targetCredits = Math.max(
    1,
    Math.ceil((tenSecondUsd * input.krwPerUsd) / (1 - VIDEO_MARGIN.target) / CREDIT_NET_KRW - 1e-9),
  );
  const targetFloor10sKrw = roundUpToHundred((targetCredits * CREDIT_NET_KRW) / NET_SHARE - 1e-9);
  return {
    perSecondUsd,
    tenSecondUsd,
    perSecondKrw,
    tenSecondKrw,
    breakEven10sKrw,
    targetFloor10sKrw,
  };
}

/**
 * Computes 1-reference render cost, break-even card floor, and 7% target floor (min 200 KRW) for an image row.
 */
export function computeImageRenderBreakdown(input: {
  usdPerRender1Ref: number;
  krwPerUsd: number;
  isSunra: boolean;
  includeSunraFee: boolean;
}): ImageRenderBreakdown {
  const mult = input.isSunra && input.includeSunraFee ? SUNRA_TOPUP_FEE_MULTIPLIER : 1;
  const perRenderUsd = roundRate(input.usdPerRender1Ref * mult);
  const perRenderKrw = Math.round(perRenderUsd * input.krwPerUsd);
  const breakEvenKrw = Math.ceil((perRenderUsd * input.krwPerUsd) / NET_SHARE);
  const targetCredits = Math.max(
    1,
    Math.ceil((perRenderUsd * input.krwPerUsd) / (1 - IMAGE_MARGIN.target) / CREDIT_NET_KRW - 1e-9),
  );
  const targetFloorKrw = Math.max(
    IMAGE_MIN_PRICE_KRW,
    roundUpToHundred((targetCredits * CREDIT_NET_KRW) / NET_SHARE - 1e-9),
  );
  return {
    perRenderUsd,
    perRenderKrw,
    breakEvenKrw,
    targetFloorKrw,
  };
}
