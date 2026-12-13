import { marginSplit } from '@/lib/creator-platform/economics';
import {
  estimateImageUsd,
  isImageEngine,
  isVideoEngine,
  normalizeLegacyEngineId,
  resolveEngine,
} from '@/lib/images/engines';
import type { PromptSource, PromptStatus, TemplateMedium } from '@/lib/prompts/schemas';
import {
  RecipePricingError,
  quoteRecipeBase,
  quoteRecipeByResolution,
} from '@/lib/recipes/pricing';
import type { Recipe } from '@/lib/recipes/schema';
import { UnknownVideoEngineError, videoModelForEngine } from '@/lib/video/models';
import { COST_ASSUMPTIONS, IMAGE_MIN_PRICE_KRW, costFloor, roundUpToHundred } from './cost-model';
import { is1080pOnlyTemplate } from './resolution';
import {
  CREDIT_NET_KRW,
  IMAGE_MARGIN,
  NET_SHARE,
  PG_FEE_RATE,
  VIDEO_MARGIN,
  type PriceLevel,
  type PriceMedium,
} from './template-price';

/**
 * Read-only FX 1,400 -> 1,380 KRW/USD template repricing simulator (`SPEC-2026-12-13` §2, §6-1).
 *
 * CRITICAL SAFETY CONTRACT:
 *  - Pure simulation + CSV/Markdown export ONLY. Never mutates DB rows, `COST_ASSUMPTIONS`,
 *    `subscription-plan.ts`, `fx-rate-alert.ts`, `products.ts`, `usage-rate.ts`, or `credit-packs.ts`.
 *  - Reuses the exact margin bands (`VIDEO_MARGIN` min 5% / target 6%; `IMAGE_MARGIN` min 5% / target 7%),
 *    card fees (`PG_FEE_RATE = 3.4%`, VAT `10%`), and `CREDIT_NET_KRW = 10` as production pricing.
 */

export const DEFAULT_BASELINE_FX = COST_ASSUMPTIONS.krwPerUsd; // 1400
export const DEFAULT_PROPOSED_FX = 1380;

export type RepriceTierKind = 'image' | '720p' | '1080p';

export type RepriceRowStatus =
  | 'unquotable'
  | 'unpriced'
  | 'deficit_live'
  | 'below_1380_floor'
  | 'below_1400_floor'
  | 'ok';

export interface RepriceTemplateInput {
  id: string;
  slug: string;
  title: string;
  titleKo: string | null;
  status: PromptStatus;
  source: PromptSource;
  payoutMode?: 'company' | 'creator';
  medium: TemplateMedium;
  engine: string | null;
  runtimeSeconds: number | null;
  aspectDefault: string | null;
  priceKrw: number;
  price1080Krw: number;
  recipe?: Recipe | null;
  referenceVideoSeconds?: number;
  imageFrames?: number;
}

export interface RepriceSimulationRow {
  templateId: string;
  slug: string;
  displayTitle: string;
  templateStatus: PromptStatus;
  source: PromptSource;
  isExternalMaker: boolean;
  medium: PriceMedium;
  tier: RepriceTierKind;
  engine: string;
  runtimeSeconds: number | null;
  imageFrames: number | null;
  currentPriceKrw: number;
  providerUsd: number | null;
  floor1400Krw: number | null;
  proposed1400Krw: number | null;
  credits1400: number | null;
  floor1380Krw: number | null;
  proposed1380Krw: number | null;
  credits1380: number | null;
  /** `proposed1380Krw - currentPriceKrw` (negative means 1,380 proposed is lower than current price). */
  deltaVsCurrentKrw: number | null;
  /** `proposed1380Krw - proposed1400Krw` (negative means 1,380 lowers the recommended floor price). */
  deltaVs1400Krw: number | null;
  creditDelta1400To1380: number | null;
  cardNetRevenueKrw: number | null;
  cardMargin1380Krw: number | null;
  cardMargin1380Pct: number | null;
  cardLiveGrossMarginKrw: number | null;
  cardLiveGrossMarginPct: number | null;
  cardLivePlatformMarginKrw: number | null;
  cardLivePlatformMarginPct: number | null;
  creditLiveMarginKrw: number | null;
  creditLiveMarginPct: number | null;
  breakEvenFxKrwPerUsd: number | null;
  status: RepriceRowStatus;
  unquotableReason: string | null;
}

export interface RepriceSimulationSummary {
  totalRows: number;
  quotedRows: number;
  unpricedRows: number;
  unquotableRows: number;
  deficitLiveRows: number;
  below1380FloorRows: number;
  below1400FloorRows: number;
  okRows: number;
  avgDeltaVsCurrentKrw: number | null;
  avgDeltaVs1400Krw: number | null;
}

export interface RepriceSimulationReport {
  readOnlyNotice: string;
  generatedAtIso: string;
  baselineFx: number;
  proposedFx: number;
  liveFxKrwPerUsd: number;
  rows: readonly RepriceSimulationRow[];
  summary: RepriceSimulationSummary;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

/** Parameterized credit calculation matching `baseCredits` identically at `krwPerUsd = 1400`. */
export function creditsAtFx(
  providerUsd: number,
  medium: PriceMedium,
  krwPerUsd: number,
  level: PriceLevel = 'target',
): number {
  const costKrw = providerUsd * krwPerUsd;
  const margin = medium === 'image' ? IMAGE_MARGIN[level] : VIDEO_MARGIN[level];
  const gross = costKrw / (1 - margin);
  return Math.max(1, Math.ceil(gross / CREDIT_NET_KRW - 1e-9));
}

/** Parameterized KRW floor calculation matching `baseKrw` identically at `krwPerUsd = 1400`. */
export function priceKrwAtFx(
  providerUsd: number,
  medium: PriceMedium,
  krwPerUsd: number,
  level: PriceLevel = 'target',
): number {
  const credits = creditsAtFx(providerUsd, medium, krwPerUsd, level);
  const rawKrw = roundUpToHundred((credits * CREDIT_NET_KRW) / NET_SHARE - 1e-9);
  return medium === 'image' ? Math.max(IMAGE_MIN_PRICE_KRW, rawKrw) : rawKrw;
}

interface TierSpec {
  tier: RepriceTierKind;
  medium: PriceMedium;
  engineLabel: string;
  currentPriceKrw: number;
  providerUsd: number | null;
  unquotableReason: string | null;
}

function resolveTierSpecs(t: RepriceTemplateInput): TierSpec[] {
  if (t.recipe != null) {
    try {
      const base = quoteRecipeBase(t.recipe, 0);
      if (base.medium === 'image') {
        const frames = 'frames' in t.recipe.output ? t.recipe.output.frames.length : 1;
        return [
          {
            tier: 'image',
            medium: 'image',
            engineLabel: t.engine ?? `recipe (${frames}f)`,
            currentPriceKrw: t.priceKrw,
            providerUsd: round4(base.providerUsd),
            unquotableReason: null,
          },
        ];
      }
      const byRes = quoteRecipeByResolution(t.recipe, 0);
      const sd = byRes['720p'];
      const hd = byRes['1080p'];
      if (sd && hd) {
        const tiers: TierSpec[] = [
          {
            tier: '720p',
            medium: 'video',
            engineLabel: t.engine ?? 'recipe',
            currentPriceKrw: t.priceKrw,
            providerUsd: round4(sd.providerUsd),
            unquotableReason: null,
          },
        ];
        if (t.price1080Krw > 0) {
          tiers.push({
            tier: '1080p',
            medium: 'video',
            engineLabel: t.engine ?? 'recipe',
            currentPriceKrw: t.price1080Krw,
            providerUsd: round4(hd.providerUsd),
            unquotableReason: null,
          });
        }
        return tiers;
      }
      if (hd && !sd) {
        return [
          {
            tier: '1080p',
            medium: 'video',
            engineLabel: t.engine ?? 'recipe',
            currentPriceKrw: t.priceKrw,
            providerUsd: round4(hd.providerUsd),
            unquotableReason: null,
          },
        ];
      }
      return [
        {
          tier: '720p',
          medium: 'video',
          engineLabel: t.engine ?? 'recipe',
          currentPriceKrw: t.priceKrw,
          providerUsd: round4(base.providerUsd),
          unquotableReason: null,
        },
      ];
    } catch (err) {
      if (err instanceof RecipePricingError) {
        return [
          {
            tier: t.medium === 'image' ? 'image' : '720p',
            medium: t.medium,
            engineLabel: t.engine ?? err.engine,
            currentPriceKrw: t.priceKrw,
            providerUsd: null,
            unquotableReason: `${err.code}:${err.stepId}`,
          },
        ];
      }
      throw err;
    }
  }

  if (t.medium === 'image') {
    const normalized = normalizeLegacyEngineId(t.engine);
    if (normalized !== null && !isImageEngine(normalized)) {
      return [
        {
          tier: 'image',
          medium: 'image',
          engineLabel: t.engine ?? 'unknown',
          currentPriceKrw: t.priceKrw,
          providerUsd: null,
          unquotableReason: `unknown_image_engine:${String(t.engine)}`,
        },
      ];
    }
    const eng = resolveEngine(normalized, 'image');
    if (!isImageEngine(eng)) {
      return [
        {
          tier: 'image',
          medium: 'image',
          engineLabel: String(eng),
          currentPriceKrw: t.priceKrw,
          providerUsd: null,
          unquotableReason: 'unknown_image_engine',
        },
      ];
    }
    const frames = Math.max(1, Math.round(t.imageFrames ?? 1));
    const providerUsd = round4(estimateImageUsd(eng, 1) * frames);
    return [
      {
        tier: 'image',
        medium: 'image',
        engineLabel: eng,
        currentPriceKrw: t.priceKrw,
        providerUsd,
        unquotableReason: null,
      },
    ];
  }

  const normalized = normalizeLegacyEngineId(t.engine);
  if (normalized !== null && !isVideoEngine(normalized)) {
    return [
      {
        tier: '720p',
        medium: 'video',
        engineLabel: t.engine ?? 'unknown',
        currentPriceKrw: t.priceKrw,
        providerUsd: null,
        unquotableReason: `unknown_video_engine:${String(t.engine)}`,
      },
    ];
  }
  if (
    t.runtimeSeconds === null ||
    !Number.isFinite(t.runtimeSeconds) ||
    t.runtimeSeconds <= 0
  ) {
    return [
      {
        tier: '720p',
        medium: 'video',
        engineLabel: normalized ?? 'seedance-2.0',
        currentPriceKrw: t.priceKrw,
        providerUsd: null,
        unquotableReason: 'missing_runtime_seconds',
      },
    ];
  }

  try {
    const sec = Math.round(t.runtimeSeconds);
    const aspect = t.aspectDefault?.trim() || '9:16';
    const only1080 = is1080pOnlyTemplate({
      medium: 'video',
      engine: normalized,
      runtimeSeconds: sec,
    });
    const { model, seconds } = videoModelForEngine(normalized, sec);
    const q1080 = costFloor({
      model,
      resolution: '1080p',
      seconds,
      aspect,
      referenceVideoSeconds: t.referenceVideoSeconds,
    });
    if (only1080) {
      return [
        {
          tier: '1080p',
          medium: 'video',
          engineLabel: model,
          currentPriceKrw: t.priceKrw,
          providerUsd: q1080 ? round4(q1080.providerUsd) : null,
          unquotableReason: q1080 ? null : 'unquotable_1080p',
        },
      ];
    }
    const q720 = costFloor({
      model,
      resolution: '720p',
      seconds,
      aspect,
      referenceVideoSeconds: t.referenceVideoSeconds,
    });
    const out: TierSpec[] = [
      {
        tier: '720p',
        medium: 'video',
        engineLabel: model,
        currentPriceKrw: t.priceKrw,
        providerUsd: q720 ? round4(q720.providerUsd) : null,
        unquotableReason: q720 ? null : 'unquotable_720p',
      },
    ];
    if (t.price1080Krw > 0 && q1080) {
      out.push({
        tier: '1080p',
        medium: 'video',
        engineLabel: model,
        currentPriceKrw: t.price1080Krw,
        providerUsd: round4(q1080.providerUsd),
        unquotableReason: null,
      });
    }
    return out;
  } catch (err) {
    if (err instanceof UnknownVideoEngineError) {
      return [
        {
          tier: '720p',
          medium: 'video',
          engineLabel: err.engine,
          currentPriceKrw: t.priceKrw,
          providerUsd: null,
          unquotableReason: `unknown_video_engine:${err.engine}`,
        },
      ];
    }
    throw err;
  }
}

function buildRow(
  t: RepriceTemplateInput,
  tierSpec: TierSpec,
  baselineFx: number,
  proposedFx: number,
  liveFxKrwPerUsd: number,
): RepriceSimulationRow {
  const isExternalMaker = t.source === 'community' && t.payoutMode !== 'company';
  const displayTitle = (t.titleKo?.trim() || t.title).trim() || t.slug;
  const imageFrames =
    tierSpec.medium === 'image' ? Math.max(1, Math.round(t.imageFrames ?? 1)) : null;

  if (tierSpec.providerUsd === null || !Number.isFinite(tierSpec.providerUsd)) {
    return {
      templateId: t.id,
      slug: t.slug,
      displayTitle,
      templateStatus: t.status,
      source: t.source,
      isExternalMaker,
      medium: tierSpec.medium,
      tier: tierSpec.tier,
      engine: tierSpec.engineLabel,
      runtimeSeconds: t.runtimeSeconds,
      imageFrames,
      currentPriceKrw: tierSpec.currentPriceKrw,
      providerUsd: null,
      floor1400Krw: null,
      proposed1400Krw: null,
      credits1400: null,
      floor1380Krw: null,
      proposed1380Krw: null,
      credits1380: null,
      deltaVsCurrentKrw: null,
      deltaVs1400Krw: null,
      creditDelta1400To1380: null,
      cardNetRevenueKrw: null,
      cardMargin1380Krw: null,
      cardMargin1380Pct: null,
      cardLiveGrossMarginKrw: null,
      cardLiveGrossMarginPct: null,
      cardLivePlatformMarginKrw: null,
      cardLivePlatformMarginPct: null,
      creditLiveMarginKrw: null,
      creditLiveMarginPct: null,
      breakEvenFxKrwPerUsd: null,
      status: 'unquotable',
      unquotableReason: tierSpec.unquotableReason ?? 'unquotable',
    };
  }

  const providerUsd = tierSpec.providerUsd;
  const floor1400Krw = priceKrwAtFx(providerUsd, tierSpec.medium, baselineFx, 'min');
  const proposed1400Krw = priceKrwAtFx(providerUsd, tierSpec.medium, baselineFx, 'target');
  const credits1400 = creditsAtFx(providerUsd, tierSpec.medium, baselineFx, 'target');
  const floor1380Krw = priceKrwAtFx(providerUsd, tierSpec.medium, proposedFx, 'min');
  const proposed1380Krw = priceKrwAtFx(providerUsd, tierSpec.medium, proposedFx, 'target');
  const credits1380 = creditsAtFx(providerUsd, tierSpec.medium, proposedFx, 'target');
  const deltaVs1400Krw = proposed1380Krw - proposed1400Krw;
  const creditDelta1400To1380 = credits1380 - credits1400;

  const creditNetKrw = credits1380 * CREDIT_NET_KRW;
  const creditLiveCostKrw = Math.ceil(providerUsd * liveFxKrwPerUsd);
  const creditLiveMarginKrw = creditNetKrw - creditLiveCostKrw;
  const creditLiveMarginPct =
    creditNetKrw > 0 ? round1((creditLiveMarginKrw / creditNetKrw) * 100) : null;

  if (tierSpec.currentPriceKrw <= 0) {
    return {
      templateId: t.id,
      slug: t.slug,
      displayTitle,
      templateStatus: t.status,
      source: t.source,
      isExternalMaker,
      medium: tierSpec.medium,
      tier: tierSpec.tier,
      engine: tierSpec.engineLabel,
      runtimeSeconds: t.runtimeSeconds,
      imageFrames,
      currentPriceKrw: tierSpec.currentPriceKrw,
      providerUsd,
      floor1400Krw,
      proposed1400Krw,
      credits1400,
      floor1380Krw,
      proposed1380Krw,
      credits1380,
      deltaVsCurrentKrw: null,
      deltaVs1400Krw,
      creditDelta1400To1380,
      cardNetRevenueKrw: null,
      cardMargin1380Krw: null,
      cardMargin1380Pct: null,
      cardLiveGrossMarginKrw: null,
      cardLiveGrossMarginPct: null,
      cardLivePlatformMarginKrw: null,
      cardLivePlatformMarginPct: null,
      creditLiveMarginKrw,
      creditLiveMarginPct,
      breakEvenFxKrwPerUsd: null,
      status: 'unpriced',
      unquotableReason: null,
    };
  }

  const revenue = Math.round(tierSpec.currentPriceKrw);
  const tax = revenue - Math.round(revenue / (1 + COST_ASSUMPTIONS.vatRate));
  const fees = Math.round(revenue * PG_FEE_RATE);
  const cardNetRevenueKrw = revenue - tax - fees;

  const cost1380 = Math.ceil(providerUsd * proposedFx);
  const cardMargin1380Krw = cardNetRevenueKrw - cost1380;
  const cardMargin1380Pct =
    cardNetRevenueKrw > 0 ? round1((cardMargin1380Krw / cardNetRevenueKrw) * 100) : null;

  const costLive = Math.ceil(providerUsd * liveFxKrwPerUsd);
  const cardLiveGrossMarginKrw = cardNetRevenueKrw - costLive;
  const cardLiveGrossMarginPct =
    cardNetRevenueKrw > 0 ? round1((cardLiveGrossMarginKrw / cardNetRevenueKrw) * 100) : null;

  const cardLivePlatformMarginKrw =
    cardLiveGrossMarginKrw > 0
      ? marginSplit({
          revenue,
          tax,
          fees,
          providerCost: costLive,
          creator: isExternalMaker,
        }).platform
      : cardLiveGrossMarginKrw;
  const cardLivePlatformMarginPct =
    cardNetRevenueKrw > 0 ? round1((cardLivePlatformMarginKrw / cardNetRevenueKrw) * 100) : null;

  const breakEvenFxKrwPerUsd =
    providerUsd > 0 ? Math.floor(cardNetRevenueKrw / providerUsd) : null;

  let status: RepriceRowStatus = 'ok';
  if (cardLiveGrossMarginKrw < 0) status = 'deficit_live';
  else if (revenue < floor1380Krw) status = 'below_1380_floor';
  else if (revenue < floor1400Krw) status = 'below_1400_floor';

  return {
    templateId: t.id,
    slug: t.slug,
    displayTitle,
    templateStatus: t.status,
    source: t.source,
    isExternalMaker,
    medium: tierSpec.medium,
    tier: tierSpec.tier,
    engine: tierSpec.engineLabel,
    runtimeSeconds: t.runtimeSeconds,
    imageFrames,
    currentPriceKrw: revenue,
    providerUsd,
    floor1400Krw,
    proposed1400Krw,
    credits1400,
    floor1380Krw,
    proposed1380Krw,
    credits1380,
    deltaVsCurrentKrw: proposed1380Krw - revenue,
    deltaVs1400Krw,
    creditDelta1400To1380,
    cardNetRevenueKrw,
    cardMargin1380Krw,
    cardMargin1380Pct,
    cardLiveGrossMarginKrw,
    cardLiveGrossMarginPct,
    cardLivePlatformMarginKrw,
    cardLivePlatformMarginPct,
    creditLiveMarginKrw,
    creditLiveMarginPct,
    breakEvenFxKrwPerUsd,
    status,
    unquotableReason: null,
  };
}

/**
 * Generates a complete read-only repricing & margin consistency simulation across templates.
 */
export function simulateTemplateRepricingFx1380(
  templates: readonly RepriceTemplateInput[],
  options?: {
    baselineFx?: number;
    proposedFx?: number;
    liveFxKrwPerUsd?: number;
    now?: Date;
  },
): RepriceSimulationReport {
  const baselineFx =
    options?.baselineFx && Number.isFinite(options.baselineFx) && options.baselineFx > 0
      ? options.baselineFx
      : DEFAULT_BASELINE_FX;
  const proposedFx =
    options?.proposedFx && Number.isFinite(options.proposedFx) && options.proposedFx > 0
      ? options.proposedFx
      : DEFAULT_PROPOSED_FX;
  const liveFxKrwPerUsd =
    options?.liveFxKrwPerUsd &&
    Number.isFinite(options.liveFxKrwPerUsd) &&
    options.liveFxKrwPerUsd > 0
      ? options.liveFxKrwPerUsd
      : baselineFx;

  const rows: RepriceSimulationRow[] = [];
  for (const template of templates) {
    for (const tierSpec of resolveTierSpecs(template)) {
      rows.push(buildRow(template, tierSpec, baselineFx, proposedFx, liveFxKrwPerUsd));
    }
  }

  let quotedRows = 0;
  let unpricedRows = 0;
  let unquotableRows = 0;
  let deficitLiveRows = 0;
  let below1380FloorRows = 0;
  let below1400FloorRows = 0;
  let okRows = 0;
  const deltaCur: number[] = [];
  const delta1400: number[] = [];

  for (const row of rows) {
    if (row.status === 'unquotable') unquotableRows += 1;
    else {
      quotedRows += 1;
      if (row.deltaVs1400Krw !== null) delta1400.push(row.deltaVs1400Krw);
      if (row.deltaVsCurrentKrw !== null) deltaCur.push(row.deltaVsCurrentKrw);
      if (row.status === 'unpriced') unpricedRows += 1;
      else if (row.status === 'deficit_live') deficitLiveRows += 1;
      else if (row.status === 'below_1380_floor') below1380FloorRows += 1;
      else if (row.status === 'below_1400_floor') below1400FloorRows += 1;
      else okRows += 1;
    }
  }

  return {
    readOnlyNotice:
      'SIMULATION_ONLY: Does not alter live prompt_items.price_krw, COST_ASSUMPTIONS.krwPerUsd (1400), or active subscriptions.',
    generatedAtIso: (options?.now ?? new Date()).toISOString(),
    baselineFx,
    proposedFx,
    liveFxKrwPerUsd,
    rows,
    summary: {
      totalRows: rows.length,
      quotedRows,
      unpricedRows,
      unquotableRows,
      deficitLiveRows,
      below1380FloorRows,
      below1400FloorRows,
      okRows,
      avgDeltaVsCurrentKrw:
        deltaCur.length > 0
          ? Math.round(deltaCur.reduce((a, b) => a + b, 0) / deltaCur.length)
          : null,
      avgDeltaVs1400Krw:
        delta1400.length > 0
          ? Math.round(delta1400.reduce((a, b) => a + b, 0) / delta1400.length)
          : null,
    },
  };
}

function csvCell(value: string | number | boolean | null): string {
  if (value === null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let safe = value;
  if (/^[\s]*[=+\-@]|^[\t\r]/.test(safe)) {
    safe = `'${safe}`;
  }
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

/**
 * Exports the repricing simulation to UTF-8 BOM CSV with formula-injection protection.
 */
export function formatRepricingReportCsv(report: RepriceSimulationReport): string {
  const header = [
    'slug',
    'title',
    'template_status',
    'source',
    'external_maker_80_20',
    'medium',
    'tier',
    'engine',
    'runtime_s',
    'provider_usd',
    'current_krw',
    'floor_1400_krw',
    'proposed_1400_krw',
    'credits_1400',
    'floor_1380_krw',
    'proposed_1380_krw',
    'credits_1380',
    'delta_vs_current_krw',
    'delta_1400_to_1380_krw',
    'credit_delta',
    'margin_1380_pct',
    'live_gross_margin_pct',
    'live_platform_margin_pct',
    'credit_live_margin_pct',
    'break_even_fx_krw',
    'diagnostic_status',
  ];

  const lines = [header.join(',')];
  for (const r of report.rows) {
    lines.push(
      [
        r.slug,
        r.displayTitle,
        r.templateStatus,
        r.source,
        r.isExternalMaker,
        r.medium,
        r.tier,
        r.engine,
        r.runtimeSeconds,
        r.providerUsd,
        r.currentPriceKrw,
        r.floor1400Krw,
        r.proposed1400Krw,
        r.credits1400,
        r.floor1380Krw,
        r.proposed1380Krw,
        r.credits1380,
        r.deltaVsCurrentKrw,
        r.deltaVs1400Krw,
        r.creditDelta1400To1380,
        r.cardMargin1380Pct,
        r.cardLiveGrossMarginPct,
        r.cardLivePlatformMarginPct,
        r.creditLiveMarginPct,
        r.breakEvenFxKrwPerUsd,
        r.status,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

function mdSafe(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
}

function fmtKrw(n: number | null): string {
  return n === null ? '—' : `${n.toLocaleString('ko-KR')}원`;
}

function fmtPct(n: number | null): string {
  return n === null ? '—' : `${n.toFixed(1)}%`;
}

/**
 * Exports the repricing simulation to Markdown for founder/executive review (read-only).
 */
export function formatRepricingReportMarkdown(report: RepriceSimulationReport): string {
  const s = report.summary;
  const lines: string[] = [
    '# TWINGS FX 1,400 -> 1,380원 적정가 시뮬레이션 리포트 (읽기 전용)',
    '',
    `- 생성 시각: ${report.generatedAtIso}`,
    `- 비교 환율: 기준 ${report.baselineFx.toLocaleString('ko-KR')}원 · 제안 ${report.proposedFx.toLocaleString('ko-KR')}원 · 실시간 참고 ${report.liveFxKrwPerUsd.toLocaleString('ko-KR')}원`,
    `- 안내: **시뮬레이션 전용** — 실판매가(\`prompt_items.price_krw\`) 및 \`COST_ASSUMPTIONS.krwPerUsd\`는 변경되지 않았습니다.`,
    `- 요약: 전체 ${s.totalRows}건 (정상 ${s.okRows} · 1,400 하한 미만 ${s.below1400FloorRows} · 1,380 하한 미만 ${s.below1380FloorRows} · 실시간 적자 ${s.deficitLiveRows} · 미책정 ${s.unpricedRows} · 산정불가 ${s.unquotableRows})`,
    '',
    '| 템플릿 | 구분 | 현재가(₩) | 1,400 제안가 | 1,380 제안가 | 차액(Δ) | 크레딧(1400→1380) | 1,380 마진 | 실시간 실질 마진 | 손익분기 환율 | 상태 |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  ];

  for (const r of report.rows) {
    const crText =
      r.credits1400 !== null && r.credits1380 !== null
        ? `${r.credits1400} → ${r.credits1380}`
        : '—';
    const marginLive = r.isExternalMaker
      ? `${fmtPct(r.cardLivePlatformMarginPct)} (80:20 후)`
      : fmtPct(r.cardLiveGrossMarginPct);
    const deltaText =
      r.deltaVsCurrentKrw === null
        ? '—'
        : `${r.deltaVsCurrentKrw >= 0 ? '+' : ''}${r.deltaVsCurrentKrw.toLocaleString('ko-KR')}원`;
    const fxText =
      r.breakEvenFxKrwPerUsd === null ? '—' : `${r.breakEvenFxKrwPerUsd.toLocaleString('ko-KR')}원`;
    lines.push(
      `| ${mdSafe(r.displayTitle)} (\`${mdSafe(r.slug)}\`) | ${r.tier} · ${mdSafe(r.engine)} | ${fmtKrw(r.currentPriceKrw)} | ${fmtKrw(r.proposed1400Krw)} | ${fmtKrw(r.proposed1380Krw)} | ${deltaText} | ${crText} | ${fmtPct(r.cardMargin1380Pct)} | ${marginLive} | ${fxText} | ${r.status} |`,
    );
  }
  return lines.join('\n');
}
