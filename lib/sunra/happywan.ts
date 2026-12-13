/**
 * HappyWan (`alibaba/happywan/generate`) on Sunra's API & account lanes.
 * Pure: no network, no environment, no database, no Node imports (`models.ts` re-exports
 * the estimator and is imported by client components).
 */
import { roundUpToCent, type SeedanceResolution } from './seedance';

export const HAPPYWAN_ENDPOINT = 'alibaba/happywan/generate' as const;
export const HAPPYWAN_RESOLUTIONS = ['480p', '720p', '1080p'] as const;
export const HAPPYWAN_MIN_SECONDS = 2;
export const HAPPYWAN_MAX_SECONDS = 45;

export type HappyWanResolution = SeedanceResolution;

/** Sunra list price (USD per output second; input video is billed at 100% of the output rate). */
const HAPPYWAN_USD_PER_SECOND: Record<HappyWanResolution, number> = {
  '480p': 0.05,
  '720p': 0.1,
  '1080p': 0.2,
};

/**
 * What one HappyWan reference-edit run is billed, in USD:
 * `(outputSeconds + referenceVideoSeconds) * rate(resolution)`, rounded up to the cent.
 */
export function estimateHappyWanUsd(input: {
  resolution: HappyWanResolution;
  seconds: number;
  referenceVideoSeconds: number;
}): number {
  const outputSeconds = Number.isFinite(input.seconds) && input.seconds > 0 ? input.seconds : 1;
  const refSeconds = Number.isFinite(input.referenceVideoSeconds) && input.referenceVideoSeconds > 0 ? input.referenceVideoSeconds : 0;
  const rate = HAPPYWAN_USD_PER_SECOND[input.resolution] ?? HAPPYWAN_USD_PER_SECOND['720p'];
  return roundUpToCent((outputSeconds + refSeconds) * rate);
}
