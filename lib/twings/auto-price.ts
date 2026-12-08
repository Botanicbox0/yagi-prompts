import {
  estimateImageUsd,
  isImageEngine,
  isVideoEngine,
  resolveEngine,
} from '@/lib/images/engines';
import type { TemplateMedium } from '@/lib/prompts/schemas';
import {
  RecipePricingError,
  centsForKrw,
  quoteRecipeBase,
  quoteRecipeByResolution,
} from '@/lib/recipes/pricing';
import type { Recipe } from '@/lib/recipes/schema';
import { costFloor } from '@/lib/twings/cost-model';
import { is1080pOnlyTemplate } from '@/lib/twings/resolution';
import { baseKrw } from '@/lib/twings/template-price';
import { videoModelForEngine } from '@/lib/video/models';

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

export interface SubmittedTemplatePrices {
  priceKrw: number;
  priceCents: number;
  price1080Krw: number;
  price1080Cents: number;
}

/**
 * Deterministic single-source pricing for YAGI templates (both single-cut and Recipe v2).
 * Computes the base consumer price (KRW + USD cents) from the configured engine, runtime, aspect,
 * attached reference video seconds, and recipe steps, including 1080p pricing when offered.
 */
export function computeAutoTemplatePrices(input: AutoTemplatePriceInput): AutoTemplatePrices | null {
  if (input.recipe != null) {
    try {
      const base = quoteRecipeBase(input.recipe, 0);
      if (base.medium === 'image') {
        return {
          priceKrw: base.floorKrw,
          priceCents: centsForKrw(base.floorKrw),
          price1080Krw: 0,
          price1080Cents: 0,
          mode: 'recipe-image',
        };
      }
      const quotes = quoteRecipeByResolution(input.recipe, 0);
      const sd = quotes['720p'];
      const hd = quotes['1080p'];
      if (sd && hd) {
        return {
          priceKrw: sd.floorKrw,
          priceCents: centsForKrw(sd.floorKrw),
          price1080Krw: hd.floorKrw,
          price1080Cents: centsForKrw(hd.floorKrw),
          mode: 'recipe-video-dual',
        };
      }
      if (hd && !sd) {
        return {
          priceKrw: hd.floorKrw,
          priceCents: centsForKrw(hd.floorKrw),
          price1080Krw: 0,
          price1080Cents: 0,
          mode: 'recipe-video-1080',
        };
      }
      return {
        priceKrw: base.floorKrw,
        priceCents: centsForKrw(base.floorKrw),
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
    const priceKrw = baseKrw({ medium: 'image', providerUsd: estimateImageUsd(eng, 1) * frames });
    return {
      priceKrw,
      priceCents: centsForKrw(priceKrw),
      price1080Krw: 0,
      price1080Cents: 0,
      mode: 'image',
    };
  }

  if (input.engine !== null && !isVideoEngine(input.engine)) return null;
  const sec = input.runtimeSeconds !== null && input.runtimeSeconds > 0 ? Math.round(input.runtimeSeconds) : 5;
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
    const priceKrw = baseKrw({ medium: 'video', providerUsd: q1080.providerUsd });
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
  const priceKrw = baseKrw({ medium: 'video', providerUsd: q720.providerUsd });
  const price1080Krw = q1080 ? baseKrw({ medium: 'video', providerUsd: q1080.providerUsd }) : 0;
  return {
    priceKrw,
    priceCents: centsForKrw(priceKrw),
    price1080Krw,
    price1080Cents: price1080Krw > 0 ? centsForKrw(price1080Krw) : 0,
    mode: price1080Krw > 0 ? 'video-dual' : 'video-720',
  };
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
