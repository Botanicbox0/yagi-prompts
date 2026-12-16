import { sanitizeFoyegePetDialoguePrompt } from '@/lib/template-director/foyege-dialogue-guardrails';

/**
 * TWINGS Set Reskin Authoring Helper — "Stationary Hero Props Baked-In" & Dual Scene Plate principles.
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
  const room = sanitizeFoyegePetDialoguePrompt(input.roomDescription.trim(), { noBgm: false }) || 'warm lived-in interior studio set';
  const props = input.stationaryProps
    .map((p) => sanitizeFoyegePetDialoguePrompt(p.trim(), { noBgm: false }))
    .filter(Boolean);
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
  const propsList = stationaryProps
    .map((p) => sanitizeFoyegePetDialoguePrompt(p.trim(), { noBgm: false }))
    .filter(Boolean)
    .join(', ');
  const detail = propsList ? ` (${propsList})` : '';
  return `${sceneSlotToken} is the sole spatial, production-design, and stationary tabletop-prop authority: lock its exact layout AND keep all baked stationary props${detail} permanently in place across every wide, chase, and ending shot. Never clear or make the tabletop props vanish.`;
}

export interface DualStateScenePlateInput {
  roomDescription: string;
  /** Props in their opening Clip 1 state (e.g., closed clear plastic lid, EMPTY stemmed wine glass). */
  initialProps: readonly string[];
  /** Props in their post-action Clip 2+ state (e.g., opened sushi tray, half-filled red wine glass). */
  activeProps: readonly string[];
  aspectRatio?: '16:9' | '9:16' | '4:5' | '1:1';
  lightingMood?: string;
}

/**
 * Generates pixel-matched Dual Scene Plate prompts (`scene_init` vs `scene_active`) so Act 1
 * state transitions (opening lids, pouring wine) stay 100% physically consistent with Act 2+ shots
 * while sanitizing animal-modified prop nouns (Rule 5).
 */
export function buildDualStateScenePlatePrompts(input: DualStateScenePlateInput): {
  sceneInitPrompt: string;
  sceneActivePrompt: string;
} {
  const base = buildStationaryPropsScenePlatePrompt({
    roomDescription: input.roomDescription,
    stationaryProps: input.initialProps,
    aspectRatio: input.aspectRatio,
    lightingMood: input.lightingMood,
  });
  const activeProps = input.activeProps
    .map((p) => sanitizeFoyegePetDialoguePrompt(p.trim(), { noBgm: false }))
    .filter(Boolean)
    .join(', ');

  return {
    sceneInitPrompt: `${base}\n\nSTATE PLATE ROLE (scene_init): Initial untouched opening state before unboxing or pouring.`,
    sceneActivePrompt: [
      `Pixel-matched architectural edit of scene_init (${input.aspectRatio ?? '16:9'}, 2K photoreal live-action still): keep camera angle, room geometry, walls, sofa, lighting, and every untouched object 100% pixel-identical.`,
      `STATE PLATE ROLE (scene_active): Update ONLY the transitioned tabletop props to their post-action active state: ${activeProps || 'opened container and poured glass'}. Keep 100% person-free and pet-free.`,
    ].join('\n\n'),
  };
}
