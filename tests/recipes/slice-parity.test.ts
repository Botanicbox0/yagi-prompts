import { describe, expect, it } from 'vitest';
import { quoteRecipe, quoteSelectiveRecipe, stepCosts } from '@/lib/recipes/pricing';
import { outputSteps, parseRecipe, type Recipe } from '@/lib/recipes/schema';
import { sliceCarouselRecipe } from '@/lib/twings/selective-frames';
import { baseCredits } from '@/lib/twings/template-price';

/**
 * One slicer. The quote of a partial image set (`quoteSelectiveRecipe`) and the render pass
 * (`sliceCarouselRecipe`, lib/renders/service.ts) used to cut the set with two different functions; a
 * difference between them is a member charged for steps that do not run, or steps run that were not
 * charged. For EVERY subset of the frames, the cost of what the render pass runs equals what was quoted.
 */

function recipe(raw: Record<string, unknown>): Recipe {
  const checked = parseRecipe(raw, { studio: true });
  if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
  return checked.recipe;
}

const frame = (id: string, inputs: string[], engine = 'seedream-5.5') => ({
  id, kind: 'image', engine, inputs,
  prompt: `Editorial portrait ${id} featuring ${inputs.map((name) => `{{${name}}}`).join(' and ')} in studio light.`,
  params: { aspect: '3:4' },
});

/** Five independent frames, each reading the selfie. */
const plain = recipe({
  version: 2,
  slots: { selfie: { kind: 'image', source: 'user', required: true, role: 'person' } },
  steps: [1, 2, 3, 4, 5].map((n) => frame(`shot${n}`, ['selfie'])),
  output: { frames: ['shot1', 'shot2', 'shot3', 'shot4', 'shot5'] },
});

/** A character sheet nobody receives, read by three of four frames, on two engines with different costs. */
const withSheet = recipe({
  version: 2,
  slots: { selfie: { kind: 'image', source: 'user', required: true, role: 'person' } },
  steps: [
    frame('sheet', ['selfie'], 'gpt-image-2'),
    frame('look1', ['selfie', 'sheet']),
    frame('look2', ['sheet']),
    frame('look3', ['selfie'], 'gpt-image-2'),
    frame('look4', ['selfie', 'sheet']),
  ],
  output: { frames: ['look1', 'look2', 'look3', 'look4'] },
});

function subsets(n: number): number[][] {
  const all: number[][] = [];
  for (let mask = 1; mask < 1 << n; mask += 1) all.push(Array.from({ length: n }, (_, i) => i).filter((i) => mask & (1 << i)));
  return all;
}

const cost = (sliced: Recipe) => Math.round(stepCosts(sliced).reduce((sum, step) => sum + step.providerUsd, 0) * 10000) / 10000;

describe('the quote and the render pass cut an image set the same way', () => {
  for (const [name, set] of [['five independent frames', plain], ['frames sharing an intermediate sheet', withSheet]] as const) {
    it(`${name}: for every subset, the cost of the steps that run is the cost that was quoted`, () => {
      const total = 'frames' in set.output ? set.output.frames.length : 1;
      const full = quoteRecipe(set, 0);
      for (const picked of subsets(total)) {
        const executed = sliceCarouselRecipe(set, picked);
        const quote = quoteSelectiveRecipe(set, picked, 0);
        expect(quote.providerUsd, picked.join(',')).toBe(cost(executed));
        expect(quote.baseCredits, picked.join(',')).toBe(baseCredits({ medium: 'image', providerUsd: cost(executed) }));
        expect(quote.steps.map((step) => step.step), picked.join(',')).toEqual(executed.steps.map((step) => step.id));
        expect(quote.selectedFrameIndices).toEqual(picked);
        expect(quote.baseCredits).toBeLessThanOrEqual(full.baseCredits);
        // What the member receives is exactly the frames they picked, in order.
        const frames = 'frames' in set.output ? set.output.frames : [];
        expect(outputSteps(executed), picked.join(',')).toEqual(picked.length === total ? frames : picked.map((index) => frames[index]));
      }
      // The whole set is the recipe itself, untouched, on both sides.
      const everything = Array.from({ length: total }, (_, i) => i);
      expect(sliceCarouselRecipe(set, everything)).toBe(set);
      expect(quoteSelectiveRecipe(set, everything, 0)).toMatchObject({ providerUsd: full.providerUsd, baseCredits: full.baseCredits, savedCredits: 0 });
    });
  }

  it('keeps a step a picked frame reads and drops one only unpicked frames read', () => {
    // look3 reads the selfie alone: the sheet is not made, and not charged.
    expect(sliceCarouselRecipe(withSheet, [2]).steps.map((step) => step.id)).toEqual(['look3']);
    expect(quoteSelectiveRecipe(withSheet, [2], 0).steps.map((step) => step.step)).toEqual(['look3']);
    // look2 reads the sheet: both run, both are charged.
    expect(sliceCarouselRecipe(withSheet, [1]).steps.map((step) => step.id)).toEqual(['sheet', 'look2']);
    expect(quoteSelectiveRecipe(withSheet, [1], 0).steps.map((step) => step.step)).toEqual(['sheet', 'look2']);
    // Two frames that share the sheet pay for it once.
    expect(quoteSelectiveRecipe(withSheet, [0, 1], 0).steps.map((step) => step.step)).toEqual(['sheet', 'look1', 'look2']);
  });

  it('normalizes a messy selection the same on both sides', () => {
    const messy = [3, 1, 1, 9, -2];
    expect(quoteSelectiveRecipe(plain, messy, 0).selectedFrameIndices).toEqual([1, 3]);
    expect(quoteSelectiveRecipe(plain, messy, 0).providerUsd).toBe(cost(sliceCarouselRecipe(plain, [1, 3])));
    expect(sliceCarouselRecipe(plain, messy).steps.map((step) => step.id)).toEqual(['shot2', 'shot4']);
  });
});
