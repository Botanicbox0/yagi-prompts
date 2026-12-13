import { estimateImageUsd, estimateVideoUsd } from '@/lib/brand-studio/models';
import {
  HAPPYWAN_MIN_SECONDS,
  HAPPYWAN_POLICY_MAX_SECONDS,
  estimateHappyWanUsd,
} from '@/lib/sunra/happywan';

/**
 * Freestyle Studio unified credit pricing & flexible 1,000-credit top-up packs (2026-12-08 founder approved).
 *
 * Client-safe on purpose: zero env, zero db, zero fetch.
 * Aligns with the unified credit rule (1 credit = 10 KRW net revenue; ~11,500 KRW VAT incl. per 1,000 cr;
 * 7% image / 6% video margin).
 */
export const FREESTYLE_CREDIT_NET_KRW = 10;
export const FREESTYLE_KRW_PER_USD = 1400;
export const FREESTYLE_IMAGE_MARGIN = 0.07;
export const FREESTYLE_VIDEO_MARGIN = 0.06;
export const FREESTYLE_PACK_VALIDITY_DAYS = 365;

export const FREESTYLE_CREDIT_PACK_UNIT_CREDITS = 1_000;
export const FREESTYLE_CREDIT_PACK_UNIT_KRW = 11_500;
export const FREESTYLE_CREDIT_PACK_MIN_UNITS = 1;
export const FREESTYLE_CREDIT_PACK_MAX_UNITS = 100;
export const FREESTYLE_CREDIT_PACK_PRESET_UNITS = [1, 3, 5, 10] as const;

export type FreestyleCreditPackId = `pack_${number}k`;

export interface FreestyleCreditPack {
  id: FreestyleCreditPackId;
  units: number;
  amountKrw: number;
  credits: number;
  badge: 'popular' | 'best_value' | null;
}

const PACK_ID_RE = /^pack_([1-9]|[1-9][0-9]|100)k$/;

export function buildFreestyleCreditPack(units: number): FreestyleCreditPack | null {
  if (
    !Number.isInteger(units) ||
    units < FREESTYLE_CREDIT_PACK_MIN_UNITS ||
    units > FREESTYLE_CREDIT_PACK_MAX_UNITS
  ) {
    return null;
  }
  return {
    id: `pack_${units}k`,
    units,
    amountKrw: units * FREESTYLE_CREDIT_PACK_UNIT_KRW,
    credits: units * FREESTYLE_CREDIT_PACK_UNIT_CREDITS,
    badge: units === 3 ? 'popular' : units === 10 ? 'best_value' : null,
  };
}

export const FREESTYLE_CREDIT_PACKS: readonly FreestyleCreditPack[] =
  FREESTYLE_CREDIT_PACK_PRESET_UNITS.map((u) => buildFreestyleCreditPack(u)!);

export function parseFreestyleCreditPackId(packId: unknown): FreestyleCreditPack | null {
  if (typeof packId !== 'string') return null;
  const match = PACK_ID_RE.exec(packId.trim());
  if (!match) return null;
  const units = Number(match[1]);
  return buildFreestyleCreditPack(units);
}

export function getFreestyleCreditPack(packId: string): FreestyleCreditPack | null {
  return parseFreestyleCreditPackId(packId);
}

export function isFreestyleCreditPackId(packId: unknown): packId is FreestyleCreditPackId {
  return parseFreestyleCreditPackId(packId) !== null;
}

export function parseFreestyleCreditPackSelection(input: {
  packId?: unknown;
  units?: unknown;
}): FreestyleCreditPack | null {
  const hasUnits = input.units !== undefined && input.units !== null;
  const hasPackId = input.packId !== undefined && input.packId !== null && input.packId !== '';

  let fromUnits: FreestyleCreditPack | null = null;
  if (hasUnits) {
    if (typeof input.units !== 'number' || !Number.isInteger(input.units)) return null;
    fromUnits = buildFreestyleCreditPack(input.units);
    if (!fromUnits) return null;
  }

  let fromPackId: FreestyleCreditPack | null = null;
  if (hasPackId) {
    fromPackId = parseFreestyleCreditPackId(input.packId);
    if (!fromPackId) return null;
  }

  if (fromUnits && fromPackId) {
    return fromUnits.units === fromPackId.units ? fromUnits : null;
  }
  return fromUnits ?? fromPackId ?? null;
}

export function creditsFromProviderUsd(providerUsd: number, medium: 'image' | 'video'): number {
  if (!Number.isFinite(providerUsd) || providerUsd <= 0) return 1;
  const margin = medium === 'image' ? FREESTYLE_IMAGE_MARGIN : FREESTYLE_VIDEO_MARGIN;
  const grossKrw = (providerUsd * FREESTYLE_KRW_PER_USD) / (1 - margin);
  return Math.max(1, Math.ceil(grossKrw / FREESTYLE_CREDIT_NET_KRW - 1e-9));
}

export function quoteFreestyleImageCredits(input: {
  modelId: string;
  resolution?: string;
  references?: number;
  quality?: string | null;
  aspect?: string | null;
}): number {
  const providerUsd = estimateImageUsd({
    model: input.modelId,
    resolution: input.resolution ?? '2K',
    references: Math.max(0, input.references ?? 0),
    quality: input.quality ?? null,
    aspect: input.aspect ?? null,
  });
  return creditsFromProviderUsd(providerUsd, 'image');
}

export function quoteFreestyleCompareCredits(
  primary: {
    modelId: string;
    resolution?: string;
    references?: number;
    quality?: string | null;
    aspect?: string | null;
  },
  secondary: {
    modelId: string;
    resolution?: string;
    references?: number;
    quality?: string | null;
    aspect?: string | null;
  },
): { primaryCredits: number; secondaryCredits: number; totalCredits: number } {
  const primaryCredits = quoteFreestyleImageCredits(primary);
  const secondaryCredits = quoteFreestyleImageCredits(secondary);
  return {
    primaryCredits,
    secondaryCredits,
    totalCredits: primaryCredits + secondaryCredits,
  };
}

export type FreestyleVideoQuoteMode =
  | 'direct_reference'
  | 'blueprint'
  | 'image_to_video'
  | 'text_to_video'
  | 'finalize';

export function quoteFreestyleVideoCredits(input: {
  resolution: '480p' | '720p' | '1080p';
  seconds: number;
  videoMode: FreestyleVideoQuoteMode;
  referenceVideoSeconds?: number;
  finalizeFromDirectReference?: boolean;
}): number {
  const effectiveResolution = input.videoMode === 'finalize' ? '1080p' : input.resolution;
  const useRefSeconds =
    input.videoMode === 'direct_reference' ||
    (input.videoMode === 'finalize' && input.finalizeFromDirectReference === true);
  const refSeconds =
    useRefSeconds && typeof input.referenceVideoSeconds === 'number' && input.referenceVideoSeconds > 0
      ? input.referenceVideoSeconds
      : 0;

  const providerUsd = estimateVideoUsd({
    resolution: effectiveResolution,
    seconds: Math.max(4, Math.min(15, Math.round(input.seconds))),
    referenceVideoSeconds: refSeconds,
  });
  return creditsFromProviderUsd(providerUsd, 'video');
}

export function quoteFreestyleHappyWanCredits(input: {
  resolution: '480p' | '720p' | '1080p';
  seconds: number;
  referenceVideoSeconds?: number;
}): number {
  const clampedSeconds = Math.max(
    HAPPYWAN_MIN_SECONDS,
    Math.min(HAPPYWAN_POLICY_MAX_SECONDS, Math.round(input.seconds)),
  );
  const providerUsd = estimateHappyWanUsd({
    model: 'happywan',
    resolution: input.resolution,
    seconds: clampedSeconds,
    referenceVideoSeconds:
      typeof input.referenceVideoSeconds === 'number' && input.referenceVideoSeconds > 0
        ? input.referenceVideoSeconds
        : undefined,
    includeTopupFee: true,
  });
  return creditsFromProviderUsd(providerUsd, 'video');
}
