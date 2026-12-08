import { isVideoEngine } from '@/lib/images/engines';
import { videoModelForEngine, videoResolutions } from '@/lib/video/models';
import { outputSteps, type Recipe, type RecipeStep } from './schema';

/**
 * The resolution a recipe film is MADE at (founder, 2026-11-15: "720p와 1080p 화질 선택이 가능하게,
 * 그에 따라 차등 가격 — 구독 오픈 이후에는 크레딧").
 *
 * A recipe names one resolution on its film step. That is the resolution the creative wrote and
 * tested it at — it is not what a buyer pays for. The buyer's order names 720p or 1080p
 * (lib/twings/resolution.ts), the price and the credits follow that choice, and the film must be
 * rendered at exactly that. Before this file the render pass sent the recipe's own value to the
 * provider whatever the order said, so a 1080p recipe sold at the 720p price rendered at 1080p
 * (10 s 4:3: 7,972원 of provider cost against a 6,800원 sale).
 *
 * One function decides it for the render AND the quote, so the two cannot drift again: the price of
 * a resolution is the cost of `recipeAtResolution(recipe, thatResolution)`.
 *
 * Only the film a buyer receives moves. An intermediate film (a clip another step reads) keeps the
 * resolution its creative chose — it is an ingredient, not the product.
 */

export const FILM_RESOLUTIONS = ['720p', '1080p'] as const;
export type FilmResolution = (typeof FILM_RESOLUTIONS)[number];

export function isFilmResolution(value: unknown): value is FilmResolution {
  return typeof value === 'string' && (FILM_RESOLUTIONS as readonly string[]).includes(value);
}

type FilmStep = Extract<RecipeStep, { kind: 'video' }>;

/** The film step(s) the buyer receives. Empty for an image template or a carousel. */
function outputFilms(recipe: Recipe): FilmStep[] {
  const shown = new Set(outputSteps(recipe));
  return recipe.steps.filter((step): step is FilmStep => step.kind === 'video' && shown.has(step.id));
}

function engineResolutions(step: FilmStep): FilmResolution[] {
  if (!isVideoEngine(step.engine)) return [];
  const { model } = videoModelForEngine(step.engine, step.params.duration);
  const supported = videoResolutions(model) as readonly string[];
  return FILM_RESOLUTIONS.filter((resolution) => supported.includes(resolution));
}

/** The resolutions this recipe's film can be made at, 720p first (or ['1080p'] for 1080p-only). Empty when it makes no film. */
export function recipeResolutions(recipe: Recipe): FilmResolution[] {
  const films = outputFilms(recipe);
  if (films.length === 0) return [];
  return FILM_RESOLUTIONS.filter((resolution) => films.every((film) => engineResolutions(film).includes(resolution)));
}

/** The default resolution for this recipe (`720p` when offered, else `1080p` for 1080p-only engines). */
export function defaultRecipeResolution(recipe: Recipe): FilmResolution | null {
  return recipeResolutions(recipe)[0] ?? null;
}

/** Resolves an empty/missing requested resolution to the recipe's default; refuses unsupported ones. */
export function resolveRecipeResolution(recipe: Recipe, requested: string | null | undefined): FilmResolution | null {
  const supported = recipeResolutions(recipe);
  if (supported.length === 0) return null;
  const raw = (requested ?? '').trim();
  if (raw === '') return supported[0]!;
  return isFilmResolution(raw) && supported.includes(raw) ? raw : null;
}

/** The resolution the creative wrote the film at (test and review renders use it). */
export function authoredResolution(recipe: Recipe): FilmResolution | null {
  return outputFilms(recipe)[0]?.params.resolution ?? null;
}

/**
 * The recipe as it runs for an order at `resolution`. For a 1080p-only recipe, an empty/missing
 * choice resolves to `'1080p'` (never `'720p'`). For multi-resolution recipes, no resolution leaves
 * the recipe as authored; an unsupported resolution leaves the recipe as it is for the order gate
 * to reject.
 */
export function recipeAtResolution(recipe: Recipe, resolution: string | null | undefined): Recipe {
  const supported = recipeResolutions(recipe);
  const raw = resolution == null ? '' : resolution.trim();
  const target: FilmResolution | null =
    raw === ''
      ? (supported.length === 1 && supported[0] === '1080p' ? '1080p' : null)
      : (isFilmResolution(raw) && supported.includes(raw) ? raw : null);
  if (target === null) return recipe;
  const films = new Set(outputFilms(recipe).map((film) => film.id));
  if (recipe.steps.every((step) => !films.has(step.id) || (step.kind === 'video' && step.params.resolution === target))) return recipe;
  return {
    ...recipe,
    steps: recipe.steps.map((step) =>
      step.kind === 'video' && films.has(step.id) ? { ...step, params: { ...step.params, resolution: target } } : step),
  };
}

/**
 * The first film the buyer receives that is NOT set to `resolution`, or null when all are (and when the
 * recipe makes no film). The quote uses it to refuse a recipe that could not be sized to the resolution
 * it is being priced at, instead of pricing whatever the recipe happens to say.
 */
export function outputFilmNotAt(recipe: Recipe, resolution: string): { id: string; engine: string } | null {
  const film = outputFilms(recipe).find((step) => (step.params.resolution as string) !== resolution);
  return film ? { id: film.id, engine: film.engine } : null;
}

/** Whether every film the buyer receives can be made as a 480p draft. False when the recipe makes no film. */
function filmsSupportDraft(films: readonly FilmStep[]): boolean {
  return films.length > 0 && films.every((film) => {
    if (!isVideoEngine(film.engine)) return false;
    const { model } = videoModelForEngine(film.engine, film.params.duration);
    return (videoResolutions(model) as readonly string[]).includes('480p');
  });
}

/**
 * The resolutions a member may make this recipe's film at, lowest first: `recipeResolutions` plus the
 * 480p draft when every output film's engine renders it. The recipe's own output films decide this,
 * not the template row's engine. Empty when the recipe makes no film.
 */
export function recipeSubscriptionResolutions(recipe: Recipe): Array<FilmResolution | '480p'> {
  const films = outputFilms(recipe);
  const authored = recipeResolutions(recipe);
  if (authored.length === 0) return [];
  return filmsSupportDraft(films) ? ['480p', ...authored] : authored;
}

/**
 * Widens execution resolution for subscription Draft (`480p`) when supported by the output step's
 * engine, while keeping `recipeAtResolution` unchanged for authored `720p` | `1080p` quoting.
 */
export function recipeAtExecutionResolution(recipe: Recipe, resolution: string | null | undefined): Recipe {
  const raw = (resolution ?? '').trim();
  if (raw !== '480p') return recipeAtResolution(recipe, resolution);
  const films = outputFilms(recipe);
  if (films.length === 0) return recipe;
  if (!filmsSupportDraft(films)) return recipe;
  const filmIds = new Set(films.map((film) => film.id));
  return {
    ...recipe,
    steps: recipe.steps.map((step) =>
      step.kind === 'video' && filmIds.has(step.id)
        ? { ...step, params: { ...step.params, resolution: '480p' as unknown as FilmResolution } }
        : step,
    ),
  };
}
