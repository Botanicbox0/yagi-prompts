import { describe, expect, it } from 'vitest';
import { quoteRecipe, quoteSelectiveRecipe, stepCosts } from '@/lib/recipes/pricing';
import { recipeAtExecutionResolution, recipeSubscriptionResolutions } from '@/lib/recipes/resolution';
import { parseRecipe, type Recipe } from '@/lib/recipes/schema';
import { templateCredits } from '@/lib/twings/credits';
import {
  subscriptionCreditQuote,
  subscriptionQuoteResolutions,
  subscriptionRequiresVideo,
  type SubscriptionQuoteTemplate,
} from '@/lib/twings/subscription-credits';
import { baseCredits, quoteSelectiveImageSet } from '@/lib/twings/template-price';
import { estimateImageUsd } from '@/lib/images/engines';

/**
 * The one quote behind the credits a member is shown and the credits the ledger reserves
 * (lib/twings/subscription-credits.ts). The cases are the gaps it closes: a recipe film priced on the
 * row instead of the recipe, a 480p draft priced as authored, fixed reference video left out of a film's
 * credits, and an image-only plan judged by the row's medium alone.
 */

function recipe(raw: Record<string, unknown>): Recipe {
  const checked = parseRecipe(raw, { studio: true });
  if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
  return checked.recipe;
}

const film = (engine = 'seedance-2.5', resolution: '720p' | '1080p' = '720p', duration = 10) => recipe({
  version: 2,
  slots: { selfie: { kind: 'image', source: 'user', required: true } },
  steps: [{ id: 'film', kind: 'video', engine, inputs: ['selfie'], prompt: 'The person in {{selfie}} walks through a neon alley.', params: { aspect: '9:16', duration, resolution } }],
  output: { from: 'film' },
});
/** MAGI-2 is not an engine a maker may name, so (like tests/recipes/pricing-magi2.test.ts) the recipe is built by hand. */
const magiFilm = { ...film(), steps: [{ ...film().steps[0]!, engine: 'magi-2', params: { aspect: '9:16', duration: 10, resolution: '1080p' } }] } as Recipe;

const imageSet = (frames: number, engine = 'seedream-5.5') => recipe({
  version: 2,
  slots: { selfie: { kind: 'image', source: 'user', required: true, role: 'person' } },
  steps: Array.from({ length: frames }, (_, n) => ({ id: `shot${n + 1}`, kind: 'image', engine, inputs: ['selfie'], prompt: `Editorial portrait shot ${n + 1} featuring {{selfie}} in studio light.`, params: { aspect: '3:4' } })),
  output: frames === 1 ? { from: 'shot1' } : { frames: Array.from({ length: frames }, (_, n) => `shot${n + 1}`) },
});

const videoRow: SubscriptionQuoteTemplate = { medium: 'video', engine: 'seedance-2.5', runtimeSeconds: 10, aspectDefault: '9:16', priceKrw: 4000, media: {} };
const imageRow: SubscriptionQuoteTemplate = { medium: 'image', engine: 'seedream-5.5', runtimeSeconds: null, aspectDefault: '3:4', priceKrw: 500, media: {} };
/** The same film as a catalogue card sees it (the row-only estimate takes a card). */
const videoCard = { medium: 'video' as const, engine: 'seedance-2.5', runtimeSeconds: 10, aspectDefault: '9:16' };
const gallery = (n: number) => ({ gallery: Array.from({ length: n }, (_, i) => ({ src: `/${i + 1}.jpg`, mime: 'image/jpeg' })) });

const costOf = (sized: Recipe) => stepCosts(sized).reduce((sum, step) => sum + step.providerUsd, 0);

describe('subscriptionCreditQuote', () => {
  it('prices a recipe film at 480p, 720p and 1080p on exactly the steps the render pass runs at that resolution', () => {
    const authored = film('seedance-2.5', '1080p');
    expect(recipeSubscriptionResolutions(authored)).toEqual(['480p', '720p', '1080p']);
    expect(subscriptionQuoteResolutions(videoRow, authored)).toEqual(['480p', '720p', '1080p']);
    const credits: Record<string, number> = {};
    for (const resolution of ['480p', '720p', '1080p'] as const) {
      const sized = recipeAtExecutionResolution(authored, resolution);
      expect(sized.steps[0]).toMatchObject({ params: { resolution } });
      const quote = subscriptionCreditQuote({ template: videoRow, recipe: authored, resolution });
      expect(quote).toMatchObject({ basis: 'recipe', medium: 'video', requiresVideo: true, resolution, selectedFrames: null });
      expect(quote!.credits).toBe(baseCredits({ medium: 'video', providerUsd: costOf(sized) }));
      expect(quote!.providerUsd).toBeCloseTo(costOf(sized), 4);
      credits[resolution] = quote!.credits;
    }
    // 10 s 9:16 at 8% target margin: the draft is not priced as the film it was written as.
    expect(credits).toEqual({ '480p': 157, '720p': 352, '1080p': 866 });
    // Nothing chosen: the recipe's default (720p), whatever it was written at.
    expect(subscriptionCreditQuote({ template: videoRow, recipe: authored })).toMatchObject({ resolution: '720p', credits: 352 });
    expect(subscriptionCreditQuote({ template: videoRow, recipe: authored, resolution: '' })).toMatchObject({ resolution: '720p', credits: 352 });
  });

  it('reads the recipe, not the row: a row with another engine and length does not move the price', () => {
    const tenSeconds = film('seedance-2.5', '720p', 10);
    const staleRow: SubscriptionQuoteTemplate = { ...videoRow, engine: 'seedance-2.0', runtimeSeconds: 5 };
    expect(subscriptionCreditQuote({ template: staleRow, recipe: tenSeconds, resolution: '720p' })!.credits).toBe(352);
    // A row with no length at all is still quoted from its recipe (the row-only path would refuse it).
    expect(subscriptionCreditQuote({ template: { ...videoRow, runtimeSeconds: null }, recipe: tenSeconds })!.credits).toBe(352);
    expect(subscriptionCreditQuote({ template: { ...videoRow, runtimeSeconds: null }, recipe: null })).toBeNull();
    // Fixed reference video belongs to the row-only path: a recipe carries its own reference slots.
    expect(subscriptionCreditQuote({ template: videoRow, recipe: tenSeconds, fixedReferenceVideoSeconds: 12 })!.credits).toBe(352);
  });

  it('offers no 480p on an engine without it, refuses it when asked, and defaults a 1080p-only recipe to 1080p', () => {
    expect(recipeSubscriptionResolutions(magiFilm)).toEqual(['1080p']);
    expect(subscriptionQuoteResolutions(videoRow, magiFilm)).toEqual(['1080p']);
    expect(subscriptionCreditQuote({ template: videoRow, recipe: magiFilm, resolution: '480p' })).toBeNull();
    expect(subscriptionCreditQuote({ template: videoRow, recipe: magiFilm, resolution: '720p' })).toBeNull();
    expect(subscriptionCreditQuote({ template: videoRow, recipe: magiFilm })).toMatchObject({ resolution: '1080p', credits: 128, basis: 'recipe' });
    expect(subscriptionCreditQuote({ template: videoRow, recipe: magiFilm, resolution: '1080p' })).toMatchObject({ resolution: '1080p', credits: 128 });
    // The quote itself refuses a resolution the recipe could not be sized to, instead of pricing it as written.
    expect(() => quoteRecipe(magiFilm, 0, '480p')).toThrow(/unquotable_step/);
    expect(() => quoteRecipe(magiFilm, 0, '720p')).toThrow(/unquotable_step/);
    expect(quoteRecipe(magiFilm, 0, '1080p').baseCredits).toBe(128);
    // Unknown strings and an unknown engine: no quote, never a guess.
    expect(subscriptionCreditQuote({ template: videoRow, recipe: film(), resolution: '360p' })).toBeNull();
    const unknownEngine = { ...film(), steps: [{ ...film().steps[0]!, engine: 'nonexistent-video-engine' }] } as Recipe;
    expect(subscriptionCreditQuote({ template: videoRow, recipe: unknownEngine })).toBeNull();
  });

  it('adds fixed reference video to a film without a recipe: 12 s costs more than none', () => {
    const none = subscriptionCreditQuote({ template: videoRow, recipe: null, resolution: '720p' });
    const zero = subscriptionCreditQuote({ template: videoRow, recipe: null, resolution: '720p', fixedReferenceVideoSeconds: 0 });
    const twelve = subscriptionCreditQuote({ template: videoRow, recipe: null, resolution: '720p', fixedReferenceVideoSeconds: 12 });
    expect(none).toMatchObject({ basis: 'template', medium: 'video', requiresVideo: true, resolution: '720p', credits: 352 });
    expect(zero!.credits).toBe(352);
    expect(twelve!.credits).toBeGreaterThan(none!.credits);
    expect(twelve!.providerUsd).toBeGreaterThan(none!.providerUsd);
    // The row-only estimate takes the same input and lands on the same number.
    expect(templateCredits(videoCard, '720p', { referenceVideoSeconds: 12 })).toBe(twelve!.credits);
    expect(templateCredits(videoCard, '720p')).toBe(none!.credits);
    for (const resolution of subscriptionQuoteResolutions(videoRow, null)) {
      expect(subscriptionCreditQuote({ template: videoRow, recipe: null, resolution, fixedReferenceVideoSeconds: 12 })!.credits)
        .toBe(templateCredits(videoCard, resolution, { referenceVideoSeconds: 12 }));
    }
    expect(subscriptionQuoteResolutions(videoRow, null)).toEqual(['480p', '720p', '1080p']);
  });

  it('prices an image set whole or on the frames picked, with and without a recipe', () => {
    const five = imageSet(5);
    const whole = subscriptionCreditQuote({ template: imageRow, recipe: five });
    expect(whole).toMatchObject({ basis: 'recipe', medium: 'image', requiresVideo: false, resolution: null, selectedFrames: null });
    expect(whole!.credits).toBe(quoteRecipe(five, 0).baseCredits);
    const picked = subscriptionCreditQuote({ template: imageRow, recipe: five, selectedFrames: [3, 1] });
    expect(picked).toMatchObject({ selectedFrames: [1, 3] });
    expect(picked!.credits).toBe(quoteSelectiveRecipe(five, [1, 3], 0).baseCredits);
    expect(picked!.credits).toBeLessThan(whole!.credits);
    // Every frame picked, or indices out of range, is the whole set.
    expect(subscriptionCreditQuote({ template: imageRow, recipe: five, selectedFrames: [0, 1, 2, 3, 4] })).toEqual(whole);
    expect(subscriptionCreditQuote({ template: imageRow, recipe: five, selectedFrames: [9, 12] })).toEqual(whole);
    // An image takes no resolution.
    expect(subscriptionCreditQuote({ template: imageRow, recipe: five, resolution: '720p' })).toBeNull();
    expect(subscriptionQuoteResolutions(imageRow, five)).toEqual([]);

    // Without a recipe: the row's engine and the gallery's frame count, as before.
    expect(subscriptionCreditQuote({ template: imageRow, recipe: null })).toMatchObject({ basis: 'template', credits: 7, selectedFrames: null });
    const setRow = { ...imageRow, media: gallery(5) };
    expect(subscriptionCreditQuote({ template: setRow, recipe: null })).toMatchObject({ credits: 33 });
    const twoOfFive = quoteSelectiveImageSet({ perFrameProviderUsd: estimateImageUsd('seedream-5.5', 1), totalFrames: 5, selectedFrameIndices: [0, 3] });
    expect(subscriptionCreditQuote({ template: setRow, recipe: null, selectedFrames: [0, 3] })).toMatchObject({ credits: twoOfFive.baseCredits, selectedFrames: [0, 3] });
    expect(twoOfFive.baseCredits).toBeLessThan(33);
    expect(subscriptionCreditQuote({ template: setRow, recipe: null, resolution: '720p' })).toBeNull();
    expect(templateCredits({ medium: 'image', engine: 'seedream-5.5', runtimeSeconds: null, aspectDefault: '3:4', gallery: gallery(5).gallery as never })).toBe(33);
  });

  it('says a make needs a video plan whenever a film step runs, whatever the row calls its medium', () => {
    expect(subscriptionRequiresVideo({ medium: 'video' }, null)).toBe(true);
    expect(subscriptionRequiresVideo({ medium: 'image' }, null)).toBe(false);
    expect(subscriptionRequiresVideo({ medium: 'image' }, imageSet(3))).toBe(false);
    expect(subscriptionRequiresVideo({ medium: 'image' }, film())).toBe(true);
    // An image result with a film step along the way (built by hand: the schema does not allow it today).
    const still = imageSet(1).steps[0]!;
    const withClip = { ...imageSet(1), steps: [{ ...film().steps[0]!, id: 'clip' }, still] } as Recipe;
    expect(subscriptionRequiresVideo({ medium: 'image' }, withClip)).toBe(true);
    expect(subscriptionCreditQuote({ template: imageRow, recipe: withClip })).toMatchObject({ requiresVideo: true, medium: 'image', basis: 'recipe' });
    // The row and the recipe disagree on what is delivered: closed, not priced as either.
    expect(subscriptionCreditQuote({ template: imageRow, recipe: film() })).toBeNull();
    expect(subscriptionCreditQuote({ template: videoRow, recipe: imageSet(3) })).toBeNull();
  });
});
