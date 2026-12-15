import { isImageEngine, isVideoEngine, resolveEngine } from '@/lib/images/engines';
import type { PromptRow } from '@/lib/prompts/repo';
import { quoteRecipe, quoteSelectiveRecipe } from '@/lib/recipes/pricing';
import { defaultRecipeResolution, recipeSubscriptionResolutions } from '@/lib/recipes/resolution';
import { outputSteps, type Recipe } from '@/lib/recipes/schema';
import { quoteVideo, videoModelForEngine } from '@/lib/video/models';
import {
  defaultCreatorResolution,
  isSubscriptionVideoResolution,
  subscriptionResolutions,
  type SubscriptionVideoResolution,
} from './resolution';
import { parseSelectedFrames, templateImageSetInfo } from './selective-frames';
import { baseCredits, CREDIT_NET_KRW, isRaise, NET_SHARE, quoteSelectiveImageSet } from './template-price';

/**
 * What one make of a template costs a member, in credits — the ONE function behind both the number a
 * member is shown (`/api/renders/access`, the template page) and the number the ledger reserves
 * (`createSubscriptionRenderJob`). Pure: no clock, no environment, no database.
 *
 * A template with a recipe is priced on what the recipe actually runs (every step, at the resolution the
 * member chose, on the frames they picked): `basis: 'recipe'`. A template without one is priced on its
 * row (engine, length, resolution, frames): `basis: 'template'`. `null` means the template cannot be
 * made on a plan as asked (`unsupported_template`), never a guess.
 *
 * `requiresVideo` is true when the make runs ANY film step, an intermediate one included, whatever the
 * row's medium says: that is what an image-only plan may not start.
 */

export type SubscriptionQuoteBasis = 'recipe' | 'template';

export interface SubscriptionCreditQuote {
  credits: number;
  /** Base platform credits covering provider cost + 8% margin before any maker raise. */
  baseCredits?: number;
  /** Extra credits added by the template maker's optional `royaltyKrw` raise (0 when unset). */
  raiseCredits?: number;
  providerUsd: number;
  basis: SubscriptionQuoteBasis;
  medium: 'image' | 'video';
  requiresVideo: boolean;
  resolution: SubscriptionVideoResolution | null;
  selectedFrames: number[] | null;
}

export type SubscriptionQuoteTemplate = Pick<PromptRow, 'medium' | 'engine' | 'runtimeSeconds' | 'aspectDefault' | 'priceKrw'> & {
  media?: unknown;
  gallery?: ReadonlyArray<unknown> | null;
  /** Optional maker-set raise in KRW (0..5,000원, 100원 steps) honored on credit renders too. */
  royaltyKrw?: number | null;
};

/** Whether a make of this template runs a film step (the row's medium, or any film step of its recipe). */
export function subscriptionRequiresVideo(template: Pick<PromptRow, 'medium'>, recipe: Recipe | null): boolean {
  return template.medium === 'video' || (recipe?.steps.some((step) => step.kind === 'video') ?? false);
}

/**
 * The resolutions a member may choose for this template, lowest first. A recipe template answers from
 * the engines of the films it delivers, not from the row's engine; an image answers none.
 */
export function subscriptionQuoteResolutions(
  template: Pick<PromptRow, 'medium' | 'engine' | 'runtimeSeconds'>,
  recipe: Recipe | null,
): SubscriptionVideoResolution[] {
  if (recipe) return template.medium === 'video' ? recipeSubscriptionResolutions(recipe) : [];
  return subscriptionResolutions(template);
}

function roundUsd(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function isQuoteRefusal(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'RecipePricingError' || name === 'UnknownVideoEngineError';
}

export function subscriptionCreditQuote(input: {
  template: SubscriptionQuoteTemplate;
  recipe: Recipe | null;
  resolution?: string | null;
  selectedFrames?: readonly number[] | null;
  /** Seconds of fixed reference video the provider bills with the film. Read only for a film template without a recipe. */
  fixedReferenceVideoSeconds?: number;
  /** Optional maker raise override (defaults to `template.royaltyKrw` when present). */
  royaltyKrw?: number | null;
}): SubscriptionCreditQuote | null {
  const { template, recipe } = input;
  const requiresVideo = subscriptionRequiresVideo(template, recipe);
  const rawResolution = input.resolution == null ? '' : String(input.resolution).trim();
  const rawRoyalty = input.royaltyKrw !== undefined ? input.royaltyKrw : template.royaltyKrw;
  const royaltyKrw = isRaise(rawRoyalty) ? rawRoyalty : 0;
  const raiseCreditsFor = (krw: number) =>
    krw > 0 ? Math.ceil((krw * NET_SHARE) / CREDIT_NET_KRW - 1e-9) : 0;

  const finish = (
    quote: Omit<SubscriptionCreditQuote, 'requiresVideo' | 'providerUsd'> & { providerUsd: number },
  ): SubscriptionCreditQuote | null => {
    if (!Number.isSafeInteger(quote.credits) || quote.credits <= 0) return null;
    if (!Number.isFinite(quote.providerUsd) || quote.providerUsd < 0) return null;
    return { ...quote, providerUsd: roundUsd(quote.providerUsd), requiresVideo };
  };

  try {
    if (recipe) {
      const delivered = new Set(outputSteps(recipe));
      const deliversFilm = recipe.steps.some((step) => step.kind === 'video' && delivered.has(step.id));
      if (deliversFilm) {
        // The row and the recipe must agree on what the buyer receives.
        if (template.medium !== 'video') return null;
        const supported = recipeSubscriptionResolutions(recipe);
        const resolved = rawResolution === '' ? defaultRecipeResolution(recipe) : supported.find((option) => option === rawResolution) ?? null;
        if (resolved === null || !supported.includes(resolved)) return null;
        const quote = quoteRecipe(recipe, royaltyKrw, resolved);
        const raiseCr = raiseCreditsFor(royaltyKrw);
        return finish({
          credits: quote.baseCredits + raiseCr,
          baseCredits: quote.baseCredits,
          raiseCredits: raiseCr,
          providerUsd: quote.providerUsd,
          basis: 'recipe',
          medium: 'video',
          resolution: resolved,
          selectedFrames: null,
        });
      }
      if (template.medium !== 'image' || rawResolution !== '') return null;
      const totalFrames = 'frames' in recipe.output ? recipe.output.frames.length : 1;
      const normalized = parseSelectedFrames(input.selectedFrames ?? [], totalFrames);
      const quote = normalized ? quoteSelectiveRecipe(recipe, normalized, royaltyKrw) : quoteRecipe(recipe, royaltyKrw);
      const raiseCr =
        'raiseCredits' in quote && typeof quote.raiseCredits === 'number'
          ? quote.raiseCredits
          : raiseCreditsFor(royaltyKrw);
      return finish({
        credits: quote.baseCredits + raiseCr,
        baseCredits: quote.baseCredits,
        raiseCredits: raiseCr,
        providerUsd: quote.providerUsd,
        basis: 'recipe',
        medium: 'image',
        resolution: null,
        selectedFrames: normalized,
      });
    }

    const engine = resolveEngine(template.engine, template.medium);
    if (template.medium === 'image') {
      if (rawResolution !== '' || !isImageEngine(engine)) return null;
      const meta = templateImageSetInfo(template, null);
      const normalized = parseSelectedFrames(input.selectedFrames ?? [], meta.totalFrames);
      if (meta.totalFrames > 1 && normalized && normalized.length > 0) {
        const partial = quoteSelectiveImageSet({
          perFrameProviderUsd: meta.perFrameProviderUsd,
          totalFrames: meta.totalFrames,
          selectedFrameIndices: normalized,
          royaltyKrw,
        });
        return finish({
          credits: partial.totalCredits,
          baseCredits: partial.baseCredits,
          raiseCredits: partial.raiseCredits,
          providerUsd: partial.providerUsd,
          basis: 'template',
          medium: 'image',
          resolution: null,
          selectedFrames: normalized,
        });
      }
      const providerUsd = roundUsd(meta.perFrameProviderUsd * meta.totalFrames);
      const baseCr = baseCredits({ medium: 'image', providerUsd });
      const raiseCr = raiseCreditsFor(royaltyKrw);
      return finish({
        credits: baseCr + raiseCr,
        baseCredits: baseCr,
        raiseCredits: raiseCr,
        providerUsd,
        basis: 'template',
        medium: 'image',
        resolution: null,
        selectedFrames: normalized,
      });
    }

    if (!isVideoEngine(engine) || !template.runtimeSeconds || template.runtimeSeconds <= 0) return null;
    const supported = subscriptionResolutions(template);
    if (supported.length === 0) return null;
    const resolved = rawResolution === '' ? defaultCreatorResolution(template) : isSubscriptionVideoResolution(rawResolution) ? rawResolution : null;
    if (resolved === null || !supported.includes(resolved)) return null;
    const { model, seconds } = videoModelForEngine(engine, template.runtimeSeconds);
    const referenceVideoSeconds = input.fixedReferenceVideoSeconds;
    const quote = quoteVideo({
      model,
      seconds,
      resolution: resolved,
      aspect: template.aspectDefault ?? '9:16',
      ...(typeof referenceVideoSeconds === 'number' && Number.isFinite(referenceVideoSeconds) && referenceVideoSeconds > 0 ? { referenceVideoSeconds } : {}),
    });
    if (quote === null) return null;
    const baseCr = baseCredits({ medium: 'video', providerUsd: quote.providerUsd });
    const raiseCr = raiseCreditsFor(royaltyKrw);
    return finish({
      credits: baseCr + raiseCr,
      baseCredits: baseCr,
      raiseCredits: raiseCr,
      providerUsd: quote.providerUsd,
      basis: 'template',
      medium: 'video',
      resolution: resolved,
      selectedFrames: null,
    });
  } catch (error) {
    if (isQuoteRefusal(error)) return null;
    throw error;
  }
}
