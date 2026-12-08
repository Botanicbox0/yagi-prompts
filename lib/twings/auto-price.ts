import {
  estimateImageUsd,
  isImageEngine,
  isVideoEngine,
  normalizeLegacyEngineId,
  resolveEngine,
} from '@/lib/images/engines';
import type { PromptRow } from '@/lib/prompts/repo';
import type { TemplateMedium } from '@/lib/prompts/schemas';
import {
  RecipePricingError,
  centsForKrw,
  quoteRecipe,
  quoteRecipeBase,
  quoteRecipeByResolution,
  quoteSelectiveRecipe,
} from '@/lib/recipes/pricing';
import { defaultRecipeResolution } from '@/lib/recipes/resolution';
import { outputSteps, type Recipe } from '@/lib/recipes/schema';
import { costFloor } from '@/lib/twings/cost-model';
import { defaultCreatorResolution, is1080pOnlyTemplate, type SubscriptionVideoResolution } from '@/lib/twings/resolution';
import { parseSelectedFrames, templateImageSetInfo } from '@/lib/twings/selective-frames';
import { baseKrw, breakEvenKrw, type PriceLevel } from '@/lib/twings/template-price';
import { UnknownVideoEngineError, quoteVideo, videoModelForEngine } from '@/lib/video/models';

export interface AutoTemplatePriceInput {
  medium: TemplateMedium;
  engine: string | null;
  runtimeSeconds: number | null;
  aspectDefault: string | null;
  referenceVideoSeconds?: number;
  recipe?: Recipe | null;
  imageFrames?: number;
}

export type AutoTemplatePriceMode =
  | 'recipe-image'
  | 'recipe-video-dual'
  | 'recipe-video-1080'
  | 'recipe-video-720'
  | 'image'
  | 'video-dual'
  | 'video-1080'
  | 'video-720';

export interface AutoTemplatePrices {
  priceKrw: number;
  priceCents: number;
  price1080Krw: number;
  price1080Cents: number;
  mode: AutoTemplatePriceMode;
}

export interface TemplatePriceFloor {
  priceKrw: number;
  price1080Krw: number;
  mode: AutoTemplatePriceMode;
}

export interface SubmittedTemplatePrices {
  priceKrw: number;
  priceCents: number;
  price1080Krw: number;
  price1080Cents: number;
}

function pricesAtLevel(input: AutoTemplatePriceInput, level: PriceLevel): AutoTemplatePrices | null {
  if (input.recipe != null) {
    try {
      const base = quoteRecipeBase(input.recipe, 0);
      const baseLevelKrw = baseKrw({ medium: base.medium, providerUsd: base.providerUsd }, level);
      if (base.medium === 'image') {
        return {
          priceKrw: baseLevelKrw,
          priceCents: centsForKrw(baseLevelKrw),
          price1080Krw: 0,
          price1080Cents: 0,
          mode: 'recipe-image',
        };
      }
      const quotes = quoteRecipeByResolution(input.recipe, 0);
      const sd = quotes['720p'];
      const hd = quotes['1080p'];
      if (sd && hd) {
        const sdKrw = baseKrw({ medium: 'video', providerUsd: sd.providerUsd }, level);
        const hdKrw = baseKrw({ medium: 'video', providerUsd: hd.providerUsd }, level);
        return {
          priceKrw: sdKrw,
          priceCents: centsForKrw(sdKrw),
          price1080Krw: hdKrw,
          price1080Cents: centsForKrw(hdKrw),
          mode: 'recipe-video-dual',
        };
      }
      if (hd && !sd) {
        const hdKrw = baseKrw({ medium: 'video', providerUsd: hd.providerUsd }, level);
        return {
          priceKrw: hdKrw,
          priceCents: centsForKrw(hdKrw),
          price1080Krw: 0,
          price1080Cents: 0,
          mode: 'recipe-video-1080',
        };
      }
      return {
        priceKrw: baseLevelKrw,
        priceCents: centsForKrw(baseLevelKrw),
        price1080Krw: 0,
        price1080Cents: 0,
        mode: 'recipe-video-720',
      };
    } catch (err) {
      if (err instanceof RecipePricingError) return null;
      throw err;
    }
  }

  if (input.medium === 'image') {
    const eng = resolveEngine(input.engine, 'image');
    if (!isImageEngine(eng)) return null;
    const frames = Math.max(1, Math.round(input.imageFrames ?? 1));
    const priceKrw = baseKrw({ medium: 'image', providerUsd: estimateImageUsd(eng, 1) * frames }, level);
    return {
      priceKrw,
      priceCents: centsForKrw(priceKrw),
      price1080Krw: 0,
      price1080Cents: 0,
      mode: 'image',
    };
  }

  if (input.engine !== null && !isVideoEngine(input.engine)) return null;
  if (input.runtimeSeconds === null || !Number.isFinite(input.runtimeSeconds) || input.runtimeSeconds <= 0) {
    return null;
  }
  const sec = Math.round(input.runtimeSeconds);
  const aspect = input.aspectDefault || '9:16';
  const only1080 = is1080pOnlyTemplate({ medium: 'video', engine: input.engine, runtimeSeconds: sec });
  const { model, seconds } = videoModelForEngine(input.engine, sec);
  const q1080 = costFloor({
    model,
    resolution: '1080p',
    seconds,
    aspect,
    referenceVideoSeconds: input.referenceVideoSeconds,
  });

  if (only1080) {
    if (!q1080) return null;
    const priceKrw = baseKrw({ medium: 'video', providerUsd: q1080.providerUsd }, level);
    return {
      priceKrw,
      priceCents: centsForKrw(priceKrw),
      price1080Krw: 0,
      price1080Cents: 0,
      mode: 'video-1080',
    };
  }

  const q720 = costFloor({
    model,
    resolution: '720p',
    seconds,
    aspect,
    referenceVideoSeconds: input.referenceVideoSeconds,
  });
  if (!q720) return null;
  const priceKrw = baseKrw({ medium: 'video', providerUsd: q720.providerUsd }, level);
  const price1080Krw = q1080 ? baseKrw({ medium: 'video', providerUsd: q1080.providerUsd }, level) : 0;
  return {
    priceKrw,
    priceCents: centsForKrw(priceKrw),
    price1080Krw,
    price1080Cents: price1080Krw > 0 ? centsForKrw(price1080Krw) : 0,
    mode: price1080Krw > 0 ? 'video-dual' : 'video-720',
  };
}

/**
 * Deterministic single-source pricing for YAGI templates (both single-cut and Recipe v2).
 * Computes the target consumer price (KRW + USD cents) from the configured engine, runtime, aspect,
 * attached reference video seconds, and recipe steps, including 1080p pricing when offered.
 */
export function computeAutoTemplatePrices(input: AutoTemplatePriceInput): AutoTemplatePrices | null {
  return pricesAtLevel(input, 'target');
}

/**
 * Lowest allowed won price (the 5% band floor) that an admin/MCP save may accept.
 * Returns null for a single-cut film lacking runtimeSeconds or an unquotable configuration.
 */
export function computeTemplatePriceFloor(input: AutoTemplatePriceInput): TemplatePriceFloor | null {
  const prices = pricesAtLevel(input, 'min');
  return prices
    ? { priceKrw: prices.priceKrw, price1080Krw: prices.price1080Krw, mode: prices.mode }
    : null;
}

/**
 * Validates that any positive template price meets the 5% cost floor and that a priced
 * single-cut film specifies its runtimeSeconds. 0-KRW non-sellable templates pass untouched.
 */
export function checkTemplatePriceFloor(
  prices: Pick<SubmittedTemplatePrices, 'priceKrw' | 'price1080Krw'>,
  input: AutoTemplatePriceInput,
): { ok: true } | { ok: false; detail: string } {
  if (prices.priceKrw <= 0 && prices.price1080Krw <= 0) {
    return { ok: true };
  }
  const floor = computeTemplatePriceFloor(input);
  if (floor === null) {
    if (
      input.medium === 'video' &&
      input.recipe == null &&
      (input.runtimeSeconds === null || !Number.isFinite(input.runtimeSeconds) || input.runtimeSeconds <= 0)
    ) {
      return { ok: false, detail: 'runtimeSeconds: a priced film needs its length' };
    }
    return { ok: false, detail: 'priceKrw: the cost of this template cannot be computed' };
  }
  if (prices.priceKrw > 0 && prices.priceKrw < floor.priceKrw) {
    return { ok: false, detail: `priceKrw: below the cost floor (${prices.priceKrw} < ${floor.priceKrw})` };
  }
  if (prices.price1080Krw > 0 && floor.price1080Krw > 0 && prices.price1080Krw < floor.price1080Krw) {
    return {
      ok: false,
      detail: `price1080Krw: below the 1080p cost floor (${prices.price1080Krw} < ${floor.price1080Krw})`,
    };
  }
  return { ok: true };
}

/**
 * Resolves submitted form/API prices with automatic cost-floor pricing backstop:
 * - When both `priceKrw` and `priceCents` are <= 0, fills base + 1080p prices from `computeAutoTemplatePrices`.
 * - When only `priceKrw > 0` (`priceCents <= 0`), computes missing USD cents while preserving explicit KRW.
 * - Otherwise preserves explicit operator prices unchanged (including intentional 720p-only `price1080Krw === 0`).
 */
export function resolveSubmittedTemplatePrices(
  submitted: SubmittedTemplatePrices,
  autoInput: AutoTemplatePriceInput,
): SubmittedTemplatePrices {
  if (submitted.priceKrw <= 0 && submitted.priceCents <= 0) {
    const auto = computeAutoTemplatePrices(autoInput);
    if (!auto) return submitted;
    return {
      priceKrw: auto.priceKrw,
      priceCents: auto.priceCents,
      price1080Krw: auto.price1080Krw,
      price1080Cents: auto.price1080Cents,
    };
  }
  if (submitted.priceKrw > 0 && submitted.priceCents <= 0) {
    return {
      ...submitted,
      priceCents: centsForKrw(submitted.priceKrw),
      ...(submitted.price1080Krw > 0 && submitted.price1080Cents <= 0
        ? { price1080Cents: centsForKrw(submitted.price1080Krw) }
        : {}),
    };
  }
  return submitted;
}

/**
 * Resolves 0-KRW/omitted prices and enforces the 5% cost floor on the resulting prices.
 * Never silently raises an operator-submitted positive price below floor; refuses instead.
 */
export function resolveTemplatePricesOrRefuse(
  submitted: SubmittedTemplatePrices,
  input: AutoTemplatePriceInput,
): { ok: true; prices: SubmittedTemplatePrices } | { ok: false; detail: string } {
  const prices = resolveSubmittedTemplatePrices(submitted, input);
  const check = checkTemplatePriceFloor(prices, input);
  if (!check.ok) return check;
  return { ok: true, prices };
}

export interface OrderBreakEvenInput {
  template: Pick<PromptRow, 'medium' | 'engine' | 'runtimeSeconds' | 'aspectDefault' | 'priceKrw'> & {
    media?: unknown;
    gallery?: ReadonlyArray<unknown> | null;
  };
  recipe: Recipe | null;
  resolution?: SubscriptionVideoResolution | null;
  aspect?: string | null;
  selectedFrames?: readonly number[] | null;
  fixedReferenceVideoSeconds?: number;
}

/**
 * Exact break-even won price (after VAT and card PG fee) for what a paid order will actually render.
 * Matches render-pass sizing (`recipeAtExecutionResolution`, `sliceCarouselRecipe`, runtime `?? 5`,
 * resolution, aspect, fixed reference video seconds). Returns `null` when cost cannot be quoted.
 */
export function orderBreakEvenKrw(input: OrderBreakEvenInput): number | null {
  const { template, recipe } = input;
  try {
    if (recipe !== null) {
      const delivered = new Set(outputSteps(recipe));
      const deliversFilm = recipe.steps.some((s) => s.kind === 'video' && delivered.has(s.id));
      if (deliversFilm) {
        if (template.medium !== 'video') return null;
        const res = input.resolution ?? defaultRecipeResolution(recipe);
        if (!res) return null;
        const quote = quoteRecipe(recipe, 0, res);
        return breakEvenKrw(quote.providerUsd);
      }
      if (template.medium !== 'image') return null;
      const totalFrames = 'frames' in recipe.output ? recipe.output.frames.length : 1;
      const normalized = parseSelectedFrames(input.selectedFrames ?? [], totalFrames);
      const quote = normalized
        ? quoteSelectiveRecipe(recipe, normalized, 0)
        : quoteRecipe(recipe, 0);
      return breakEvenKrw(quote.providerUsd);
    }

    if (template.medium === 'image') {
      const normalizedEngine = normalizeLegacyEngineId(template.engine);
      if (normalizedEngine !== null && !isImageEngine(normalizedEngine)) return null;
      const engine = resolveEngine(normalizedEngine, 'image');
      if (!isImageEngine(engine)) return null;
      const meta = templateImageSetInfo(template, null);
      const normalized = parseSelectedFrames(input.selectedFrames ?? [], meta.totalFrames);
      const frames =
        meta.totalFrames > 1 && normalized && normalized.length > 0
          ? normalized.length
          : meta.totalFrames;
      const providerUsd = Math.round(meta.perFrameProviderUsd * frames * 10000) / 10000;
      return breakEvenKrw(providerUsd);
    }

    const normalizedEngine = normalizeLegacyEngineId(template.engine);
    if (normalizedEngine !== null && !isVideoEngine(normalizedEngine)) return null;
    const rawSec =
      template.runtimeSeconds != null &&
      Number.isFinite(template.runtimeSeconds) &&
      template.runtimeSeconds > 0
        ? Math.round(template.runtimeSeconds)
        : 5;
    const res = input.resolution ?? defaultCreatorResolution(template);
    const { model, seconds } = videoModelForEngine(normalizedEngine, rawSec);
    const aspect = (input.aspect && input.aspect.trim()) || template.aspectDefault || '9:16';
    const refSec =
      typeof input.fixedReferenceVideoSeconds === 'number' &&
      Number.isFinite(input.fixedReferenceVideoSeconds) &&
      input.fixedReferenceVideoSeconds > 0
        ? input.fixedReferenceVideoSeconds
        : 0;
    const quote = quoteVideo({
      model,
      seconds,
      resolution: res,
      aspect,
      ...(refSec > 0 ? { referenceVideoSeconds: refSec } : {}),
    });
    if (!quote) return null;
    return breakEvenKrw(quote.providerUsd);
  } catch (err) {
    if (err instanceof RecipePricingError || err instanceof UnknownVideoEngineError) {
      return null;
    }
    throw err;
  }
}
