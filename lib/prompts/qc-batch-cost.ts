import {
  estimateImageUsd,
  isImageEngine,
  isVideoEngine,
  normalizeLegacyEngineId,
  resolveEngine,
} from '@/lib/images/engines';
import type { TemplateMedium } from '@/lib/prompts/schemas';
import {
  RecipePricingError,
  quoteRecipeBase,
  quoteRecipeByResolution,
} from '@/lib/recipes/pricing';
import type { Recipe } from '@/lib/recipes/schema';
import { COST_ASSUMPTIONS, costFloor } from '@/lib/twings/cost-model';
import { is1080pOnlyTemplate } from '@/lib/twings/resolution';
import { templateImageSetInfo } from '@/lib/twings/selective-frames';
import { UnknownVideoEngineError, videoModelForEngine } from '@/lib/video/models';

/**
 * Batch QC cost & safety limits (`SPEC-2026-12-13` §4, §6-4).
 *
 * Uses exact single-source rates (`quoteRecipeByResolution`, `costFloor`, `estimateImageUsd`,
 * and `COST_ASSUMPTIONS.krwPerUsd` = 1,400 KRW/USD). Never hardcodes model prices.
 */
export const QC_BATCH_MAX_ITEMS = 10;
export const QC_BATCH_CONCURRENCY = 2;

export interface TemplateQcCostEstimateInput {
  medium: TemplateMedium;
  engine: string | null;
  runtimeSeconds: number | null;
  aspectDefault: string | null;
  recipe: Recipe | null;
  referenceVideoSeconds?: number;
  imageFrames?: number;
}

export interface TemplateQcCostEstimate {
  estimatedUsd: number | null;
  estimatedKrw: number | null;
  resolutionLabel: string;
}

function roundUsd4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10_000) / 10_000;
}

export function estimateTemplateQcCost(
  input: TemplateQcCostEstimateInput,
): TemplateQcCostEstimate {
  const refSec =
    typeof input.referenceVideoSeconds === 'number' &&
    Number.isFinite(input.referenceVideoSeconds) &&
    input.referenceVideoSeconds > 0
      ? input.referenceVideoSeconds
      : 0;

  if (input.recipe !== null) {
    try {
      const base = quoteRecipeBase(input.recipe, refSec);
      if (base.medium === 'image') {
        const usd = roundUsd4(base.providerUsd);
        return {
          estimatedUsd: usd,
          estimatedKrw: Math.ceil(usd * COST_ASSUMPTIONS.krwPerUsd),
          resolutionLabel: 'image',
        };
      }
      const byRes = quoteRecipeByResolution(input.recipe, refSec);
      const sd = byRes['720p'];
      const hd = byRes['1080p'];
      const chosen = sd ?? hd;
      if (!chosen) {
        const usd = roundUsd4(base.providerUsd);
        return {
          estimatedUsd: usd,
          estimatedKrw: Math.ceil(usd * COST_ASSUMPTIONS.krwPerUsd),
          resolutionLabel: '720p',
        };
      }
      const usd = roundUsd4(chosen.providerUsd);
      return {
        estimatedUsd: usd,
        estimatedKrw: Math.ceil(usd * COST_ASSUMPTIONS.krwPerUsd),
        resolutionLabel: sd ? '720p' : '1080p',
      };
    } catch (err) {
      if (err instanceof RecipePricingError) {
        return {
          estimatedUsd: null,
          estimatedKrw: null,
          resolutionLabel: input.medium === 'image' ? 'image' : '720p',
        };
      }
      throw err;
    }
  }

  if (input.medium === 'image') {
    const normalized = normalizeLegacyEngineId(input.engine);
    if (normalized !== null && !isImageEngine(normalized)) {
      return { estimatedUsd: null, estimatedKrw: null, resolutionLabel: 'image' };
    }
    const engine = resolveEngine(normalized, 'image');
    if (!isImageEngine(engine)) {
      return { estimatedUsd: null, estimatedKrw: null, resolutionLabel: 'image' };
    }
    const frames = Math.max(1, Math.round(input.imageFrames ?? 1));
    const perFrame = templateImageSetInfo(
      { medium: 'image', engine, priceKrw: 0, media: null, gallery: null },
      null,
    ).perFrameProviderUsd;
    const usd = roundUsd4((Number.isFinite(perFrame) && perFrame > 0 ? perFrame : estimateImageUsd(engine, 1)) * frames);
    return {
      estimatedUsd: usd,
      estimatedKrw: Math.ceil(usd * COST_ASSUMPTIONS.krwPerUsd),
      resolutionLabel: 'image',
    };
  }

  const normalized = normalizeLegacyEngineId(input.engine);
  if (normalized !== null && !isVideoEngine(normalized)) {
    return { estimatedUsd: null, estimatedKrw: null, resolutionLabel: '720p' };
  }

  const rawSec =
    input.runtimeSeconds !== null &&
    Number.isFinite(input.runtimeSeconds) &&
    input.runtimeSeconds > 0
      ? Math.round(input.runtimeSeconds)
      : 5;
  const aspect = input.aspectDefault?.trim() || '9:16';
  const resolution = is1080pOnlyTemplate({
    medium: 'video',
    engine: normalized,
    runtimeSeconds: rawSec,
  })
    ? '1080p'
    : '720p';

  try {
    const { model, seconds } = videoModelForEngine(normalized, rawSec);
    const quote = costFloor({
      model,
      resolution,
      seconds,
      aspect,
      referenceVideoSeconds: refSec,
    });
    if (!quote) {
      return { estimatedUsd: null, estimatedKrw: null, resolutionLabel: resolution };
    }
    const usd = roundUsd4(quote.providerUsd);
    return {
      estimatedUsd: usd,
      estimatedKrw: Math.ceil(usd * COST_ASSUMPTIONS.krwPerUsd),
      resolutionLabel: resolution,
    };
  } catch (err) {
    if (err instanceof UnknownVideoEngineError) {
      return { estimatedUsd: null, estimatedKrw: null, resolutionLabel: resolution };
    }
    throw err;
  }
}
