import { outputSteps, type Recipe } from './schema';

/**
 * Slices a multi-frame carousel recipe so only the user-selected frame indices (and their transitive inputs) run.
 * If all frames or invalid selection is provided, returns the original recipe untouched.
 */
export function sliceCarouselRecipe(
  recipe: Recipe,
  selectedFrames: readonly number[] | null | undefined,
): Recipe {
  if (!('frames' in recipe.output) || !selectedFrames?.length) return recipe;
  const frames = outputSteps(recipe);
  const pickedIndices = Array.from(
    new Set(selectedFrames.filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < frames.length)),
  ).sort((a, b) => a - b);

  if (pickedIndices.length === 0 || pickedIndices.length >= frames.length) {
    return recipe;
  }

  const chosenOutputs = pickedIndices.map((idx) => frames[idx]!);
  const requiredIds = new Set<string>(chosenOutputs);
  for (let i = recipe.steps.length - 1; i >= 0; i -= 1) {
    const step = recipe.steps[i]!;
    if (requiredIds.has(step.id)) {
      for (const inp of step.inputs) {
        if (recipe.steps.some((s) => s.id === inp)) {
          requiredIds.add(inp);
        }
      }
    }
  }

  const filteredSteps = recipe.steps.filter((s) => requiredIds.has(s.id));
  if (filteredSteps.length === 0) return recipe;

  return {
    ...recipe,
    steps: filteredSteps,
    output: chosenOutputs.length === 1 ? { from: chosenOutputs[0]! } : { frames: chosenOutputs },
  };
}
