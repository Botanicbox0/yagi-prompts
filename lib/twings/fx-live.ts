import { COST_ASSUMPTIONS } from './cost-model';
import { fetchLiveUsdKrwRate } from './fx-rate-alert';

/**
 * Server-side 15-minute cached live USD/KRW reader for `/admin/pricing` (`SPEC-2026-12-13` §1-3, §6-1).
 * Display-only: never modifies `COST_ASSUMPTIONS.krwPerUsd` or live customer prices.
 */

export const FX_CACHE_TTL_MS = 15 * 60 * 1000;

export interface LiveFxQuote {
  rateKrwPerUsd: number;
  source: 'live' | 'fallback';
  fetchedAtIso: string;
  stale: boolean;
  fallbackReason: 'fx_feed_unavailable' | null;
}

interface CachedEntry {
  rateKrwPerUsd: number;
  fetchedAtMs: number;
  fetchedAtIso: string;
}

let cachedLiveFx: CachedEntry | null = null;

export function resetLiveFxCacheForTests(): void {
  cachedLiveFx = null;
}

export async function getCachedLiveUsdKrwRate(options?: {
  fetcher?: typeof fetch;
  nowMs?: number;
  forceRefresh?: boolean;
}): Promise<LiveFxQuote> {
  const nowMs = options?.nowMs ?? Date.now();
  if (
    !options?.forceRefresh &&
    cachedLiveFx !== null &&
    nowMs - cachedLiveFx.fetchedAtMs < FX_CACHE_TTL_MS
  ) {
    return {
      rateKrwPerUsd: cachedLiveFx.rateKrwPerUsd,
      source: 'live',
      fetchedAtIso: cachedLiveFx.fetchedAtIso,
      stale: false,
      fallbackReason: null,
    };
  }

  const fetched = await fetchLiveUsdKrwRate(options?.fetcher).catch(() => null);
  if (fetched !== null && Number.isFinite(fetched) && fetched > 0) {
    const rounded = Math.round(fetched * 100) / 100;
    const fetchedAtIso = new Date(nowMs).toISOString();
    cachedLiveFx = { rateKrwPerUsd: rounded, fetchedAtMs: nowMs, fetchedAtIso };
    return {
      rateKrwPerUsd: rounded,
      source: 'live',
      fetchedAtIso,
      stale: false,
      fallbackReason: null,
    };
  }

  if (cachedLiveFx !== null) {
    return {
      rateKrwPerUsd: cachedLiveFx.rateKrwPerUsd,
      source: 'fallback',
      fetchedAtIso: cachedLiveFx.fetchedAtIso,
      stale: true,
      fallbackReason: 'fx_feed_unavailable',
    };
  }

  return {
    rateKrwPerUsd: COST_ASSUMPTIONS.krwPerUsd,
    source: 'fallback',
    fetchedAtIso: new Date(nowMs).toISOString(),
    stale: true,
    fallbackReason: 'fx_feed_unavailable',
  };
}
