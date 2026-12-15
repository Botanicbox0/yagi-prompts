/**
 * TWINGS Set Reskin Authoring Helper — "Stationary Hero Props Baked-In" principle.
 *
 * Verified in Video-Creator multi-act sitcom experiments (v1 empty table -> v2 2K baked props):
 *   - Empty-table scene plates suffer tabletop prop disappearance in wide chase/ending shots.
 *   - Generating the 2K set plate (`nano-banana-3`) with ONLY people and pets removed while
 *     keeping all stationary tabletop/hero props baked permanently into the architectural plate
 *     eliminated prop vanishing across 75 seconds (0/3 acts) without colliding with Act 1 state
 *     transitions (opening lids, pouring wine).
 */

export const STATIONARY_PROPS_SCENE_PLATE_RULE =
  'Scene Plate = Person/Pet-Free + Stationary Hero Props Baked-In (nano-banana-3 2K): remove ONLY people and pets while keeping every stationary tabletop/hero prop permanently baked in place across all wide and chase cuts.';

export interface ScenePlatePromptInput {
  roomDescription: string;
  stationaryProps: readonly string[];
  aspectRatio?: '16:9' | '9:16' | '4:5' | '1:1';
  lightingMood?: string;
}

/**
 * Generates a `nano-banana-3` 2K set-plate reskin prompt that strips human & pet subjects while
 * permanently baking stationary hero props into the spatial plate.
 */
export function buildStationaryPropsScenePlatePrompt(input: ScenePlatePromptInput): string {
  const room = input.roomDescription.trim() || 'warm lived-in interior studio set';
  const props = input.stationaryProps.map((p) => p.trim()).filter(Boolean);
  const propsSentence =
    props.length > 0
      ? `Keep and permanently bake ALL stationary tabletop and hero props in their exact resting positions: ${props.join(', ')}. Do NOT clear, simplify, or remove these tabletop props.`
      : 'Keep all stationary hero props baked permanently in their exact resting positions on furniture and tables; never clear the table.';
  const lighting = input.lightingMood?.trim() || 'consistent motivated practical lighting with natural lens falloff and subtle 35mm film grain';
  const aspect = input.aspectRatio ?? '16:9';

  return [
    `Wide empty architectural production-design set plate (${aspect}, 2K photoreal live-action still) of ${room}.`,
    'SUBJECT REMOVAL RULE: Remove ONLY all people and pets completely so the room is 100% person-free and pet-free (no reflections, shadows, or stray limbs of any person or animal).',
    `STATIONARY HERO PROPS BAKED-IN RULE: ${propsSentence}`,
    `LIGHTING & CAMERA: Eye-level steady architectural framing preserving exact furniture geometry, doorway positions, wall textures, and ${lighting}.`,
  ].join('\n\n');
}

/**
 * Generates the per-Act spatial & tabletop-prop lock sentence for multi-act video prompts so wide
 * and chase shots never clear the baked props from the set plate.
 */
export function buildStationaryPropsActLockLine(sceneSlotToken: string, stationaryProps: readonly string[]): string {
  const propsList = stationaryProps.map((p) => p.trim()).filter(Boolean).join(', ');
  const detail = propsList ? ` (${propsList})` : '';
  return `${sceneSlotToken} is the sole spatial, production-design, and stationary tabletop-prop authority: lock its exact layout AND keep all baked stationary props${detail} permanently in place across every wide, chase, and ending shot. Never clear or make the tabletop props vanish.`;
}
