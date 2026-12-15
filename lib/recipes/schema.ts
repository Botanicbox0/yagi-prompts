import { z } from 'zod';
import { IMAGE_ASPECTS, IMAGE_ENGINES, VIDEO_ASPECTS, engineProvider, isEngineId, isImageEngine, isVideoEngine, normalizeLegacyEngineId, type EngineId } from '@/lib/images/engines';
import { videoEngineSpec } from '@/lib/video/models';
import { MAX_ENGINE_PROMPT_CHARS, promptCharLimit, verifiedPromptCharLimit } from '@/lib/engines/prompt-limits';
import {
  BUILTIN_DIALOGUE_TOKEN_SET,
  DIALOGUE_LANGUAGES,
  compileRecipeStepDialogue,
  type DialogueLanguage,
} from './dialogue-compiler';

/**
 * Recipe v2 — a maker template as steps and slots (docs/PLATFORM-2.0.md §7.3).
 *
 *   slots   `selfie` is the ONE thing a customer gives (always `source: 'user'`); every other slot
 *           is a maker file (`source: 'creator'`, an `ast_…` handle into platform_format_assets).
 *   steps   at most two — an image then a film — or one to ten images (a carousel). Each step names
 *           an engine from the registry, the slots or EARLIER steps it reads (`inputs`), a prompt
 *           that refers to them only as `{{name}}`, and the engine's own parameters.
 *   output  `{ from }` one result, or `{ frames }` a carousel.
 *
 * `parseRecipe` is the only door: JSON from the editor, an import, the database and the pass all go
 * through it, so a recipe that reached a render has passed every rule below. Pure.
 */

export const RECIPE_VERSION = 2;
export const RECIPE_V3_VERSION = 3;
/** Ten since 2026-11-02 (founder): render_job_outputs must accept it first (0072). */
export const MAX_RECIPE_STEPS = 10;
export const MAX_VIDEO_SEGMENTS = 10;
export const MAX_STEP_INPUTS = 6;
/**
 * The most one step's prompt may hold on any engine: 20,000 characters, Seedance 2.5's limit PER CLIP (founder,
 * 2026-12-14). Each step is then held to its own engine's limit (`promptCharLimit`, lib/engines/prompt-limits.ts):
 * 20,000 on Seedance 2.5, 15,000 on MAGI-2, 8,000 elsewhere. A step is one generation, so the rule
 * is per step, never a total: a film of two clips has 20,000 for each. The recipe page promises the exact prompt
 * behind the post — a shortened copy would not be that.
 */
export const MAX_STEP_PROMPT_CHARS = MAX_ENGINE_PROMPT_CHARS;
export const MIN_STEP_PROMPT_CHARS = 10;
export const SELFIE_SLOT = 'selfie';

const NAME = /^[a-z][a-z0-9_]{0,23}$/;
const DIALOGUE_KEY_NAME = /^[a-z][a-z0-9_]{0,39}$/;
export const ASSET_HANDLE = /^ast_[0-9a-f]{32}$/;
const TOKEN = /\{\{\s*([^{}]*?)\s*\}\}/g;

/**
 * The engines a maker may pick. Every one has a known real-person path (`needsIdentity`: OpenAI and
 * Seedream take the photo's bytes, Seedance takes only a verified-library asset). GPT Image 2.6 Flare
 * and Nano Banana 3 (for front/back garment sheets and editorial stills) join the maker engine list.
 */
export const MAKER_ENGINE_IDS = ['gpt-image-2.6-flare', 'gpt-image-2', 'seedream-5.5', 'seedream-5.0-lite', 'nano-banana-3', 'seedance-2.0', 'seedance-2.5', 'happywan'] as const satisfies readonly EngineId[];
export type MakerEngineId = (typeof MAKER_ENGINE_IDS)[number];
export function isMakerEngine(value: unknown): value is MakerEngineId {
  return typeof value === 'string' && (MAKER_ENGINE_IDS as readonly string[]).includes(value);
}
/**
 * Engines only the studio's own recipes may name (founder, 2026-11-01: the image-set form needs Nano
 * Banana Pro). A maker's save and publish still parse strictly; `parseRecipe(raw, { studio: true })`
 * is for the paths that read a recipe the admin wrote.
 */
export const STUDIO_RECIPE_ENGINE_IDS = ['nano-banana-pro'] as const satisfies readonly EngineId[];
export function isStudioRecipeEngine(value: unknown): value is (typeof STUDIO_RECIPE_ENGINE_IDS)[number] {
  return typeof value === 'string' && (STUDIO_RECIPE_ENGINE_IDS as readonly string[]).includes(value);
}
export function makerEnginesFor(kind: 'image' | 'video'): MakerEngineId[] {
  return MAKER_ENGINE_IDS.filter((id) => (kind === 'image' ? isImageEngine(id) : isVideoEngine(id)));
}
/**
 * How a person reaches this engine: raw bytes (OpenAI, Gemini, Kling, Seedream) or a verified asset
 * (Seedance, ModelArk's films). The same rule as lib/identity/service.ts `needsIdentity` (pinned by a
 * test), kept here because the editor imports this file into the browser and the identity service is
 * server-only.
 */
export function identityPath(engine: EngineId): 'bytes' | 'asset' {
  return engineProvider(engine) === 'modelark' && isVideoEngine(engine) ? 'asset' : 'bytes';
}
/** The most image references one request may carry on this engine (the recipe caps at six anyway). */
export function maxImageInputs(engine: EngineId): number {
  if (isImageEngine(engine)) return Math.min(MAX_STEP_INPUTS, IMAGE_ENGINES[engine].maxReferenceImages);
  return Math.min(MAX_STEP_INPUTS, videoEngineSpec(engine).maxReferenceImages);
}

/**
 * `pet` and `partner` (docs/CAST-CATEGORIES.md §3): the two buyer photos beside the selfie. A pet is
 * not a person — no face check, no identity group, only the provider's moderation. A partner IS a
 * person, but never the account's own face, so it never goes to the verified library.
 */
export const RECIPE_SLOT_ROLES = ['person', 'product', 'scene', 'look', 'mask', 'pet', 'partner'] as const;
export type RecipeSlotRole = (typeof RECIPE_SLOT_ROLES)[number];
/** The fixed slot names of the two cast photos — one pet, one partner, each named after its role. */
export const PET_SLOT = 'pet';
export const PARTNER_SLOT = 'partner';

const Name = z.string().regex(NAME);
const SlotRole = z.enum(RECIPE_SLOT_ROLES).optional();
const UserSlot = z.object({ kind: z.literal('image'), source: z.literal('user'), required: z.boolean(), role: SlotRole }).strict();
const CreatorSlot = z.object({
  kind: z.enum(['image', 'video', 'audio']),
  source: z.literal('creator'),
  asset: z.string().regex(ASSET_HANDLE),
  role: SlotRole,
  durationSeconds: z.number().positive().max(120).optional(),
}).strict();
const Slot = z.discriminatedUnion('source', [UserSlot, CreatorSlot]);
const Prompt = z.string().trim().min(MIN_STEP_PROMPT_CHARS).max(MAX_STEP_PROMPT_CHARS);
/**
 * docs/PLATFORM-2.0.md §20.3 — what the creative says around the prompts, the way a tutorial post
 * does (an intro, a tip under a step, "post yours and tag me"). Display only: no engine ever reads
 * it, and it is shown exactly where the prompts are (members only, and only when disclosed).
 */
export const NOTE_MAX = 800;
export const INTRO_MAX = 1200;
export const OUTRO_MAX = 600;
/**
 * A recipe's size in UTF-8 bytes of its JSON (`Buffer.byteLength`, the unit it always had). Room for the largest
 * recipe the rules allow: every step at the largest prompt limit and every note full, in Korean at 3 bytes a
 * character (20,000 Korean characters are 60,000 bytes), plus 16,000 bytes for slots, ids, engines, params and an
 * export's indent. Makers and the studio get the same room since 2026-11-25 (it was 40,000 and 256,000): a recipe
 * whose steps are each within their limit is never refused for its size (Slack 1793592561.362499).
 */
const RECIPE_TEXT_BYTES = 3 * (MAX_RECIPE_STEPS * (MAX_STEP_PROMPT_CHARS + NOTE_MAX) + INTRO_MAX + OUTRO_MAX);
export const MAX_RECIPE_BYTES = RECIPE_TEXT_BYTES + 16_000;
/** The studio's own recipes (the image-set form, the import script). */
export const MAX_STUDIO_RECIPE_BYTES = MAX_RECIPE_BYTES;
const Note = z.string().trim().max(NOTE_MAX).optional();
const Notes = z.object({ intro: z.string().trim().max(INTRO_MAX).optional(), outro: z.string().trim().max(OUTRO_MAX).optional() }).strict();
const ImageStep = z.object({
  id: Name, kind: z.literal('image'),
  engine: z.preprocess((v) => (typeof v === 'string' ? normalizeLegacyEngineId(v) : v), z.string().max(40)),
  inputs: z.array(Name).min(1).max(MAX_STEP_INPUTS), prompt: Prompt, note: Note,
  params: z.object({ aspect: z.enum(IMAGE_ASPECTS) }).strict(),
}).strict();
const VideoStep = z.object({
  id: Name, kind: z.literal('video'), engine: z.string().max(40), inputs: z.array(Name).min(1).max(MAX_STEP_INPUTS), prompt: Prompt, note: Note,
  params: z.object({ aspect: z.enum(VIDEO_ASPECTS), duration: z.number().int(), resolution: z.enum(['720p', '1080p']) }).strict(),
}).strict();
const Step = z.discriminatedUnion('kind', [ImageStep, VideoStep]);
const GuideStep = z.object({
  title: z.string().trim().min(1).max(120),
  kind: z.enum(['image', 'video']),
  meta: z.string().trim().max(80).optional(),
  prompt: Prompt,
  note: Note,
}).strict();
const VideoSegment = z.object({
  from: Name,
  startSeconds: z.number().min(0).max(120).optional(),
  endSeconds: z.number().positive().max(120).optional(),
}).strict();
const StitchedVideoOutput = z.object({
  segments: z.array(VideoSegment).min(1).max(MAX_VIDEO_SEGMENTS),
  audio: Name.optional(),
  audioStartSeconds: z.number().min(0).max(600).optional(),
  lutAsset: z.string().regex(ASSET_HANDLE).optional(),
  lutPreset: z.enum(['vintage_35mm_warm', 'kodak_2383_soft', 'neutral_film']).optional(),
}).strict();
const Output = z.union([
  z.object({ from: Name }).strict(),
  z.object({ frames: z.array(Name).min(1).max(MAX_RECIPE_STEPS) }).strict(),
  StitchedVideoOutput,
]);
const DialogueLanguageEnum = z.enum(DIALOGUE_LANGUAGES);
const RecipeLanguageOptionSchema = z.object({
  defaultStrategy: z.enum(['subscriber_region', 'fixed']).optional(),
  defaultLanguage: DialogueLanguageEnum.optional(),
  choices: z.array(DialogueLanguageEnum).min(1).max(4),
}).strict();
const RecipeWardrobeChoiceSchema = z.object({
  id: Name,
  labelKo: z.string().trim().min(1).max(80),
  labelEn: z.string().trim().min(1).max(80),
  asset: z.string().regex(ASSET_HANDLE).optional(),
  description: z.string().trim().max(600).optional(),
}).strict();
const RecipeWardrobeOptionSchema = z.object({
  slot: Name.optional(),
  neckDownGuard: z.boolean().optional(),
  defaultId: Name.optional(),
  choices: z.array(RecipeWardrobeChoiceSchema).min(1).max(12),
}).strict();
const RecipeOptionsSchema = z.object({
  language: RecipeLanguageOptionSchema.optional(),
  wardrobe: RecipeWardrobeOptionSchema.optional(),
}).strict();
const DialogueLineMap = z.record(z.string().regex(DIALOGUE_KEY_NAME), z.string().max(1200));
const DialogueByGenderSchema = z.object({
  male: DialogueLineMap,
  female: DialogueLineMap,
}).strict();
const RecipeDialogueMatrixSchema = z.object({
  ko: DialogueByGenderSchema.optional(),
  en: DialogueByGenderSchema.optional(),
  ja: DialogueByGenderSchema.optional(),
  fr: DialogueByGenderSchema.optional(),
}).strict();
const RecipeShape = z.object({
  version: z.union([z.literal(RECIPE_VERSION), z.literal(RECIPE_V3_VERSION)]),
  slots: z.record(Name, Slot),
  steps: z.array(Step).min(1).max(MAX_RECIPE_STEPS),
  output: Output,
  notes: Notes.optional(),
  guide: z.array(GuideStep).min(1).max(16).optional(),
  hasDialogue: z.boolean().optional(),
  options: RecipeOptionsSchema.optional(),
  dialogue: RecipeDialogueMatrixSchema.optional(),
}).strict();

export type RecipeSlot = z.infer<typeof Slot>;
export type RecipeStep = z.infer<typeof Step>;
export type RecipeGuideStep = z.infer<typeof GuideStep>;
export type RecipeVideoSegment = z.infer<typeof VideoSegment>;
export type ImageRecipeStep = z.infer<typeof ImageStep>;
export type VideoRecipeStep = z.infer<typeof VideoStep>;
export type RecipeLanguageOption = z.infer<typeof RecipeLanguageOptionSchema>;
export type RecipeWardrobeChoice = z.infer<typeof RecipeWardrobeChoiceSchema>;
export type RecipeWardrobeOption = z.infer<typeof RecipeWardrobeOptionSchema>;
export type RecipeOptions = z.infer<typeof RecipeOptionsSchema>;
export type RecipeDialogueMatrix = z.infer<typeof RecipeDialogueMatrixSchema>;
export type Recipe = z.infer<typeof RecipeShape>;
export type RecipeMedium = 'image' | 'video' | 'carousel';

export type RecipeIssueCode =
  | 'too_large' | 'shape'
  | 'selfie_missing' | 'user_slot' | 'name_clash' | 'duplicate_step' | 'unused_slot'
  | 'engine' | 'engine_kind' | 'unknown_input' | 'forward_input' | 'video_input' | 'too_many_inputs'
  | 'bad_token' | 'unknown_token' | 'unused_input' | 'raw_handle'
  | 'step_layout' | 'output' | 'no_identity' | 'duration' | 'resolution' | 'aspect'
  // docs/CAST-CATEGORIES.md §3 — the pet and partner slots.
  | 'cast_slot' | 'cast_mix' | 'no_pet' | 'no_partner' | 'partner_asset';
export interface RecipeIssue { code: RecipeIssueCode; step?: string; slot?: string }
export type RecipeCheck = { ok: true; recipe: Recipe; medium: RecipeMedium } | { ok: false; issues: RecipeIssue[] };

/** `{{name}}` occurrences in a prompt, in order; null when a brace pair is not a valid name. */
export function promptTokens(prompt: string, allowExtendedDialogueNames = false): string[] | null {
  const names: string[] = [];
  const pattern = allowExtendedDialogueNames ? DIALOGUE_KEY_NAME : NAME;
  for (const match of prompt.matchAll(TOKEN)) {
    if (!pattern.test(match[1]!)) return null;
    names.push(match[1]!);
  }
  // A lone `{{` or `}}` left after removing the valid pairs is a typo, not text.
  if (/\{\{|\}\}/.test(prompt.replace(TOKEN, ''))) return null;
  return names;
}

/** Allowed non-slot compile tokens declared by a Recipe v3 dialogue/options block. */
export function recipeCompileTokens(recipe: Pick<Recipe, 'hasDialogue' | 'options' | 'dialogue' | 'slots'>): Set<string> {
  const allowed = new Set<string>();
  const usesDialogueOrOptions = Boolean(recipe.hasDialogue || recipe.dialogue || recipe.options);
  if (!usesDialogueOrOptions) return allowed;
  for (const token of BUILTIN_DIALOGUE_TOKEN_SET) allowed.add(token);
  if (recipe.dialogue) {
    for (const lang of DIALOGUE_LANGUAGES) {
      const entry = recipe.dialogue[lang];
      if (!entry) continue;
      for (const key of Object.keys(entry.male)) allowed.add(key);
      for (const key of Object.keys(entry.female)) allowed.add(key);
    }
  }
  return allowed;
}

export function outputSteps(recipe: Recipe): string[] {
  if ('from' in recipe.output) return [recipe.output.from];
  if ('frames' in recipe.output) return recipe.output.frames;
  return recipe.output.segments.map((segment) => segment.from);
}

export function recipeMedium(recipe: Recipe): RecipeMedium {
  if ('frames' in recipe.output) return 'carousel';
  if ('segments' in recipe.output) return 'video';
  return recipe.steps.find((step) => step.id === (recipe.output as { from: string }).from)?.kind === 'video' ? 'video' : 'image';
}

export function recipeOutputAudioSlot(recipe: Recipe): string | null {
  return 'segments' in recipe.output && recipe.output.audio ? recipe.output.audio : null;
}

export function recipeRequiresVideoAssembly(recipe: Recipe): boolean {
  return 'segments' in recipe.output;
}

export function recipeRuntimeSeconds(recipe: Recipe): number | null {
  if ('frames' in recipe.output) return null;
  if ('segments' in recipe.output) {
    let total = 0;
    for (const segment of recipe.output.segments) {
      const step = recipe.steps.find((s) => s.id === segment.from);
      if (step?.kind !== 'video') continue;
      const start = segment.startSeconds ?? 0;
      const end = segment.endSeconds ?? step.params.duration;
      total += Math.max(0, end - start);
    }
    return total > 0 ? Math.max(1, Math.round(total)) : null;
  }
  if ('from' in recipe.output) {
    const fromId = recipe.output.from;
    const step = recipe.steps.find((s) => s.id === fromId);
    return step?.kind === 'video' ? step.params.duration : null;
  }
  return null;
}

/** The step whose result is the template's result (a carousel's first frame). */
export function primaryStep(recipe: Recipe): RecipeStep {
  return recipe.steps.find((step) => step.id === outputSteps(recipe)[0])!;
}

/** Semantic role of a recipe slot (consumer `selfie` is always `'person'`). */
export function slotRole(name: string, slot: RecipeSlot): RecipeSlotRole {
  if (name === SELFIE_SLOT) return 'person';
  return slot.role ?? 'scene';
}

/** Slot names that carry a real person's face (`selfie`, any `role: 'person'` slot, and the partner). A pet is never one. */
export function personSlots(recipe: Pick<Recipe, 'slots'>): Set<string> {
  const person = new Set<string>();
  for (const [name, slot] of Object.entries(recipe.slots)) {
    if (name === SELFIE_SLOT || slot.role === 'person' || slot.role === 'partner') person.add(name);
  }
  return person;
}

/** The slot names with this role. */
function slotsWithRole(recipe: Pick<Recipe, 'slots'>, role: RecipeSlotRole): Set<string> {
  return new Set(Object.entries(recipe.slots).filter(([, slot]) => slot.role === role).map(([name]) => name));
}

/** `seeds` plus every step that (transitively) read one of them. */
function carriedBy(recipe: Recipe, seeds: Set<string>): Set<string> {
  const carried = new Set(seeds);
  for (const step of recipe.steps) if (step.inputs.some((input) => carried.has(input))) carried.add(step.id);
  return carried;
}

/** Inputs that carry the pet: the pet slot, or a step that (transitively) read it. */
export function petInputs(recipe: Recipe): Set<string> {
  return carriedBy(recipe, slotsWithRole(recipe, 'pet'));
}

/** Inputs that carry the partner's face: the partner slot, or a step that (transitively) read it. */
export function partnerInputs(recipe: Recipe): Set<string> {
  return carriedBy(recipe, slotsWithRole(recipe, 'partner'));
}

/** Inputs that carry the buyer's own face (the selfie or a `role: 'person'` slot), never the partner's. */
function buyerInputs(recipe: Recipe): Set<string> {
  const seeds = new Set(Object.entries(recipe.slots).filter(([name, slot]) => name === SELFIE_SLOT || slot.role === 'person').map(([name]) => name));
  return carriedBy(recipe, seeds);
}

/** docs/CAST-CATEGORIES.md — who the recipe features: a partner makes it a couple, a pet a pet template. */
export function recipeCast(recipe: Pick<Recipe, 'slots'>): 'solo' | 'couple' | 'pet' {
  if (slotsWithRole(recipe, 'partner').size > 0) return 'couple';
  if (slotsWithRole(recipe, 'pet').size > 0) return 'pet';
  return 'solo';
}

/** What the make step asks the buyer for. Display-safe: names no prompt, engine or file. */
export interface RecipeMakeInputs { selfie: boolean; pet: boolean; partner: boolean }
export function recipeMakeInputs(recipe: Pick<Recipe, 'slots'>): RecipeMakeInputs {
  return {
    selfie: recipe.slots[SELFIE_SLOT] !== undefined,
    pet: slotsWithRole(recipe, 'pet').size > 0,
    partner: slotsWithRole(recipe, 'partner').size > 0,
  };
}

/** True when the recipe includes any person slot (so face consent & identity checks apply). */
export function recipeHasPerson(recipe: Pick<Recipe, 'slots'>): boolean {
  return personSlots(recipe).size > 0;
}

/** Inputs that carry a person's face: a person slot (`selfie` or `role: 'person'`), or a step that (transitively) read it. */
export function personInputs(recipe: Recipe): Set<string> {
  const person = personSlots(recipe);
  for (const step of recipe.steps) if (step.inputs.some((input) => person.has(input))) person.add(step.id);
  return person;
}

/** Does any step send a person's face to a ModelArk engine (so the verified library is needed)? */
export function recipeNeedsIdentity(recipe: Recipe): boolean {
  const person = personInputs(recipe);
  if (person.size === 0) return false;
  return recipe.steps.some((step) => (isMakerEngine(step.engine) || isStudioRecipeEngine(step.engine)) && identityPath(step.engine) === 'asset' && step.inputs.some((input) => person.has(input)));
}

/** A set frame's words the way the recipe stores them: the buyer's photo, "Image 1", as its token. */
export function setFrameStepPrompt(prompt: string): string {
  return prompt.replace(/\bImage 1\b/g, `{{${SELFIE_SLOT}}}`);
}

/** A set frame's words over its (image) engine's limit, counted the way the recipe stores them. */
export function setPromptTooLong(prompt: string, engine: string | null = null): boolean {
  return setFrameStepPrompt(prompt).trim().length > promptCharLimit(engine);
}

export interface ParseRecipeOptions {
  studio?: boolean;
  /**
   * Brand/studio faceless recipes (BRAND-PRODUCT §8·§9): allows recipes whose slots are only
   * `product | scene | look | mask` without a `selfie` slot. Whenever a `selfie` or `role: 'person'`
   * slot IS present, all identity/consent/output rules remain strictly enforced.
   */
  allowFaceless?: boolean;
  /**
   * Personal customizable templates: keeps `selfie` mandatory (`required: true, role: 'person'`),
   * and allows up to two additional non-person user reference slots (`look | product | scene`).
   */
  allowUserReferenceSlots?: boolean;
}

export function parseRecipe(raw: unknown, options: ParseRecipeOptions = {}): RecipeCheck {
  const maxBytes = options.studio ? MAX_STUDIO_RECIPE_BYTES : MAX_RECIPE_BYTES;
  if (typeof raw === 'string') {
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) return { ok: false, issues: [{ code: 'too_large' }] };
    try { raw = JSON.parse(raw); } catch { return { ok: false, issues: [{ code: 'shape' }] }; }
  } else if (Buffer.byteLength(JSON.stringify(raw ?? null), 'utf8') > maxBytes) return { ok: false, issues: [{ code: 'too_large' }] };
  const parsed = RecipeShape.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: [{ code: 'shape' }] };
  const recipe = parsed.data;
  const issues: RecipeIssue[] = [];
  const slots = Object.entries(recipe.slots);

  // Slots: in consumer/maker mode `selfie` is the one user input; in faceless brand mode, `selfie` is optional
  // when no person is in the shot, while any `selfie` or `person` slot keeps the full identity rules.
  // docs/CAST-CATEGORIES.md §3: a solo or couple recipe requires the selfie; a pet-only recipe requires
  // the pet instead. A partner slot never stands in for the selfie.
  const selfie = recipe.slots[SELFIE_SLOT];
  const castSlots = slots.filter(([, slot]) => slot.role === 'pet' || slot.role === 'partner');
  const hasPet = castSlots.some(([, slot]) => slot.role === 'pet');
  const hasPartner = castSlots.some(([, slot]) => slot.role === 'partner');
  if (selfie) {
    if (selfie.source !== 'user' || selfie.required !== true || (selfie.role !== undefined && selfie.role !== 'person')) {
      issues.push({ code: 'selfie_missing' });
    }
  } else if (!options.allowFaceless && !(hasPet && !hasPartner)) {
    issues.push({ code: 'selfie_missing' });
  }
  for (const [name, slot] of castSlots) {
    // One pet, one partner, each a required buyer photo under its own name.
    const fixedName = slot.role === 'pet' ? PET_SLOT : PARTNER_SLOT;
    if (name !== fixedName || slot.source !== 'user' || slot.required !== true) issues.push({ code: 'cast_slot', slot: name });
  }
  if (hasPet && hasPartner) issues.push({ code: 'cast_mix' });
  let extraUserSlots = 0;
  for (const [name, slot] of slots) {
    if (slot.source === 'creator' && slot.kind === 'image' && slot.durationSeconds !== undefined) {
      issues.push({ code: 'shape', slot: name });
    }
    if (slot.source === 'user' && name !== SELFIE_SLOT && slot.role !== 'pet' && slot.role !== 'partner') {
      extraUserSlots += 1;
      const validExtraRole = slot.role && slot.role !== 'person';
      const allowedByFaceless = options.allowFaceless && slot.required === true && validExtraRole;
      const allowedByPersonalCustom =
        options.allowUserReferenceSlots &&
        extraUserSlots <= 2 &&
        (slot.role === 'look' || slot.role === 'product' || slot.role === 'scene');
      if (!allowedByFaceless && !allowedByPersonalCustom) {
        issues.push({ code: 'user_slot', slot: name });
      }
    }
  }

  const seen = new Map<string, RecipeStep>();
  const used = new Set<string>();
  const compileTokens = recipeCompileTokens(recipe);
  const allowDialogueTokens = compileTokens.size > 0;
  recipe.steps.forEach((step, index) => {
    if (recipe.slots[step.id]) issues.push({ code: 'name_clash', step: step.id });
    if (seen.has(step.id)) issues.push({ code: 'duplicate_step', step: step.id });
    if (!isMakerEngine(step.engine) && !(options.studio && isStudioRecipeEngine(step.engine))) issues.push({ code: 'engine', step: step.id });
    else if (step.kind === 'image' ? !isImageEngine(step.engine) : !isVideoEngine(step.engine)) issues.push({ code: 'engine_kind', step: step.id });
    // One step is one generation (one clip): its prompt is held to its own engine's limit, never a recipe total.
    if (step.prompt.length > promptCharLimit(step.engine)) issues.push({ code: 'shape', step: step.id });
    if (new Set(step.inputs).size !== step.inputs.length) issues.push({ code: 'unknown_input', step: step.id });
    let images = 0;
    for (const input of step.inputs) {
      const slot = recipe.slots[input];
      const earlier = seen.get(input);
      if (slot) {
        used.add(input);
        if (slot.kind === 'video' || slot.kind === 'audio') { if (step.kind !== 'video') issues.push({ code: 'video_input', step: step.id }); }
        else images += 1;
      } else if (earlier) {
        used.add(input);
        if (earlier.kind !== 'image') issues.push({ code: 'video_input', step: step.id });
        images += 1;
      } else if (recipe.steps.some((other, at) => other.id === input && at >= index)) issues.push({ code: 'forward_input', step: step.id });
      else issues.push({ code: 'unknown_input', step: step.id });
    }
    if (isEngineId(step.engine) && images > maxImageInputs(step.engine)) issues.push({ code: 'too_many_inputs', step: step.id });

    // Tokens: only the step's own inputs (or declared v3 dialogue/pet compile tokens), each input at least once; never an engine's own handle syntax.
    const tokens = promptTokens(step.prompt, allowDialogueTokens);
    if (tokens === null) issues.push({ code: 'bad_token', step: step.id });
    else {
      if (tokens.some((token) => !step.inputs.includes(token) && !compileTokens.has(token))) issues.push({ code: 'unknown_token', step: step.id });
      if (step.inputs.some((input) => !tokens.includes(input))) issues.push({ code: 'unused_input', step: step.id });
    }
    if (/@(image|video|audio)\s*\d/i.test(step.prompt)) issues.push({ code: 'raw_handle', step: step.id });

    if (step.kind === 'video' && isVideoEngine(step.engine)) {
      // The engine's own range (a 2.0 step is not quietly moved to 2.5), the model's resolutions and frames.
      const spec = videoEngineSpec(step.engine);
      if (step.params.duration < spec.minDurationSeconds || step.params.duration > spec.maxDurationSeconds) issues.push({ code: 'duration', step: step.id });
      if (!spec.resolutions.includes(step.params.resolution)) issues.push({ code: 'resolution', step: step.id });
      if (spec.aspects !== null && !spec.aspects.includes(step.params.aspect)) issues.push({ code: 'aspect', step: step.id });
    }
    seen.set(step.id, step);
  });
  // Founder 2026-11-25: on an engine with a verified limit a step is also counted as the engine reads it (its person
  // line included, lib/engines/prompt-limits.ts), so a step written at exactly 15,000 cannot go out longer.
  for (const step of recipe.steps) {
    const limit = verifiedPromptCharLimit(step.engine);
    const flagged = issues.some((issue) => issue.code === 'shape' && issue.step === step.id);
    if (limit !== null && !flagged) {
      const baseEnginePrompt = engineStepPrompt(recipe, step);
      let worstLength = baseEnginePrompt.length;
      if (allowDialogueTokens) {
        const langs: DialogueLanguage[] = recipe.options?.language?.choices?.length
          ? recipe.options.language.choices
          : recipe.dialogue
            ? DIALOGUE_LANGUAGES.filter((l) => Boolean(recipe.dialogue?.[l]))
            : ['ko'];
        const wardrobeIds = recipe.options?.wardrobe?.choices?.length
          ? recipe.options.wardrobe.choices.map((c) => c.id)
          : [undefined];
        const maxPetName = '가'.repeat(30);
        for (const lang of langs.length ? langs : (['ko'] as DialogueLanguage[])) {
          for (const petGender of ['female', 'male'] as const) {
            for (const wardrobeId of wardrobeIds) {
              const compiled = compileRecipeStepDialogue({
                prompt: baseEnginePrompt,
                hasDialogue: recipe.hasDialogue,
                isVideoStep: step.kind === 'video',
                language: lang,
                petName: maxPetName,
                petGender,
                wardrobeId,
                options: recipe.options,
                dialogue: recipe.dialogue,
              });
              if (compiled.length > worstLength) worstLength = compiled.length;
            }
          }
        }
      }
      if (worstLength > limit) issues.push({ code: 'shape', step: step.id });
    }
  }
  if ('segments' in recipe.output && recipe.output.audio) {
    const audioSlot = recipe.slots[recipe.output.audio];
    if (audioSlot && audioSlot.source === 'creator' && audioSlot.kind === 'audio') {
      used.add(recipe.output.audio);
    }
  }
  const personSlotSet = personSlots(recipe);
  for (const [name] of slots) if (!used.has(name)) issues.push(personSlotSet.has(name) ? { code: 'no_identity' } : { code: 'unused_slot', slot: name });

  // Layout: one image, one film, an image then a film — a carousel of 1..10 images — or stitched video segments.
  const kinds = recipe.steps.map((step) => step.kind);
  if ('from' in recipe.output) {
    const layout = kinds.join(',');
    if (!['image', 'video', 'image,video'].includes(layout)) issues.push({ code: 'step_layout' });
    if (recipe.output.from !== recipe.steps[recipe.steps.length - 1]?.id) issues.push({ code: 'output' });
  } else if ('frames' in recipe.output) {
    if (kinds.some((kind) => kind !== 'image')) issues.push({ code: 'step_layout' });
    const frames = recipe.output.frames;
    if (new Set(frames).size !== frames.length || frames.some((frame) => !seen.has(frame))) issues.push({ code: 'output' });
    // A step nobody shows and nobody reads is money spent on nothing.
    const read = new Set(recipe.steps.flatMap((step) => step.inputs));
    for (const step of recipe.steps) if (!frames.includes(step.id) && !read.has(step.id)) issues.push({ code: 'output', step: step.id });
  } else {
    const videoSteps = kinds.filter((kind) => kind === 'video').length;
    if (videoSteps === 0 || videoSteps > MAX_VIDEO_SEGMENTS) issues.push({ code: 'step_layout' });
    const segmentStepIds = recipe.output.segments.map((segment) => segment.from);
    for (const segment of recipe.output.segments) {
      const step = seen.get(segment.from);
      if (!step || step.kind !== 'video') {
        issues.push({ code: 'output', step: segment.from });
        continue;
      }
      const start = segment.startSeconds ?? 0;
      const end = segment.endSeconds ?? step.params.duration;
      if (start < 0 || end <= start || end > step.params.duration) {
        issues.push({ code: 'duration', step: segment.from });
      }
    }
    const read = new Set(recipe.steps.flatMap((step) => step.inputs));
    for (const step of recipe.steps) {
      if (!segmentStepIds.includes(step.id) && !read.has(step.id)) {
        issues.push({ code: 'output', step: step.id });
      }
    }
    if (recipe.output.audio) {
      const audioSlot = recipe.slots[recipe.output.audio];
      if (!audioSlot || audioSlot.source !== 'creator' || audioSlot.kind !== 'audio') {
        issues.push({ code: 'output', slot: recipe.output.audio });
      }
    } else if (recipe.output.audioStartSeconds !== undefined) {
      issues.push({ code: 'output' });
    }
  }

  // Whenever a person slot is present (or in consumer mode), every result must feature the person —
  // except a pet-only recipe, whose results feature the pet (checked below).
  // For a single stitched video (`segments`), the assembled film as a whole must include the required
  // cast (at least one segment carries each cast member), allowing pet-only Act 1 clips without
  // leaking the owner's face onto bystanders before the owner+pet finale Act.
  const person = personInputs(recipe);
  const outIds = outputSteps(recipe);
  const isStitchedFilm = 'segments' in recipe.output;
  if (personSlotSet.size > 0 || (!options.allowFaceless && !hasPet)) {
    if (isStitchedFilm) {
      const validOut = outIds.filter((id) => seen.has(id));
      if (validOut.length > 0 && !validOut.some((id) => person.has(id))) {
        issues.push({ code: 'no_identity', step: validOut[validOut.length - 1] });
      }
    } else {
      for (const id of outIds) if (seen.has(id) && !person.has(id)) issues.push({ code: 'no_identity', step: id });
    }
  }
  // The cast is in every result: a pet template's frames all show the pet, a couple's both people.
  const pets = petInputs(recipe), partners = partnerInputs(recipe);
  if (isStitchedFilm) {
    const validOut = outIds.filter((id) => seen.has(id));
    if (validOut.length > 0) {
      if (hasPet && !validOut.some((id) => pets.has(id))) issues.push({ code: 'no_pet', step: validOut[0] });
      if (hasPartner && !validOut.some((id) => partners.has(id))) issues.push({ code: 'no_partner', step: validOut[0] });
    }
  } else {
    for (const id of outIds) {
      if (!seen.has(id)) continue;
      if (hasPet && !pets.has(id)) issues.push({ code: 'no_pet', step: id });
      if (hasPartner && !partners.has(id)) issues.push({ code: 'no_partner', step: id });
    }
  }
  // The verified library holds the account's own face and nothing else: no step may send the partner
  // (or anything made from the partner) to an engine that registers faces there.
  for (const step of recipe.steps) {
    if (isEngineId(step.engine) && identityPath(step.engine) === 'asset' && step.inputs.some((input) => partners.has(input))) {
      issues.push({ code: 'partner_asset', step: step.id });
    }
  }

  return issues.length ? { ok: false, issues } : { ok: true, recipe, medium: recipeMedium(recipe) };
}

const MAX_SHAPE_HINTS = 8;
const MAX_SHAPE_HINT_CHARS = 160;
const MAX_HINT_VALUE_CHARS = 40;

function trimHintToken(value: string): string {
  return value.length > MAX_HINT_VALUE_CHARS ? `${value.slice(0, MAX_HINT_VALUE_CHARS - 1)}…` : value;
}

function formatShapePath(path: readonly PropertyKey[]): string {
  return path.length === 0 ? 'recipe' : path.map((segment) => trimHintToken(String(segment))).join('.');
}

type RecipeZodIssue = z.core.$ZodIssue;

function formatShapeReason(issue: RecipeZodIssue): string {
  const last = issue.path[issue.path.length - 1];
  if (last === 'asset' && issue.code === 'invalid_format') {
    return 'upload the file first with upload_file and put the returned ast_… id here';
  }
  switch (issue.code) {
    case 'invalid_type':
      return `expected ${issue.expected}`;
    case 'invalid_value':
      return `expected ${issue.values.map((v) => JSON.stringify(v)).join(' | ')}`;
    case 'invalid_format':
      return issue.format === 'regex' && issue.pattern ? `must match ${issue.pattern}` : `invalid ${issue.format}`;
    case 'too_small':
      return issue.origin === 'array'
        ? `must have at least ${issue.minimum} item(s)`
        : issue.origin === 'string'
          ? `must be at least ${issue.minimum} characters`
          : `must be >= ${issue.minimum}`;
    case 'too_big':
      return issue.origin === 'array'
        ? `must have at most ${issue.maximum} item(s)`
        : issue.origin === 'string'
          ? `must be at most ${issue.maximum} characters`
          : `must be <= ${issue.maximum}`;
    case 'unrecognized_keys':
      return `unexpected key(s): ${issue.keys.slice(0, 4).map(trimHintToken).join(', ')}`;
    case 'invalid_key':
      return 'invalid key name (lowercase letters, digits, underscores; max 24 chars)';
    case 'invalid_union':
      if (last === 'source') return 'expected "user" | "creator"';
      if (last === 'kind') return 'expected "image" | "video"';
      if (last === 'output') return 'must be { from }, { frames: [...] }, or { segments: [...] }';
      return 'does not match any allowed shape';
    default:
      return 'invalid value';
  }
}

/**
 * Human- and agent-readable hints when a recipe fails `RecipeShape` validation.
 * Runs the same Zod schema as `parseRecipe`, caps output at 8 lines of at most 160 chars,
 * and never echoes prompt text or any input value longer than 40 characters.
 */
export function recipeShapeHints(raw: unknown): string[] {
  let value: unknown = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return ['recipe: not valid JSON'];
    }
  }
  const parsed = RecipeShape.safeParse(value);
  if (parsed.success) return [];
  const hints: string[] = [];
  for (const issue of parsed.error.issues) {
    if (hints.length >= MAX_SHAPE_HINTS) break;
    const line = `${formatShapePath(issue.path)}: ${formatShapeReason(issue)}`;
    hints.push(line.length > MAX_SHAPE_HINT_CHARS ? `${line.slice(0, MAX_SHAPE_HINT_CHARS - 1)}…` : line);
  }
  return hints;
}

/** Convenience wrapper for brand/studio recipes that may be faceless (product, scene, look, mask). */
export function parseBrandRecipe(raw: unknown): RecipeCheck {
  return parseRecipe(raw, { studio: true, allowFaceless: true });
}

/** Convenience wrapper for personal customizable templates (requires `selfie`, allows up to 2 extra user reference slots `look | product | scene`). */
export function parsePersonalCustomizableRecipe(raw: unknown): RecipeCheck {
  return parseRecipe(raw, { studio: true, allowUserReferenceSlots: true });
}

/** Creator asset handles a recipe points at (the submission checks each belongs to the format). */
export function recipeAssets(recipe: Recipe): string[] {
  const handles = new Set<string>();
  for (const slot of Object.values(recipe.slots)) {
    if (slot.source === 'creator') handles.add(slot.asset);
  }
  for (const choice of recipe.options?.wardrobe?.choices ?? []) {
    if (choice.asset) handles.add(choice.asset);
  }
  if ('segments' in recipe.output && recipe.output.lutAsset) {
    handles.add(recipe.output.lutAsset);
  }
  return [...handles];
}

/** The creator slots in declaration order — `[참조 1]`, `[참조 2]`, … on screen. */
export function creatorSlotNames(recipe: Pick<Recipe, 'slots'>): string[] {
  return Object.entries(recipe.slots).filter(([, slot]) => slot.source === 'creator').map(([name]) => name);
}

/**
 * A step's prompt as the engine reads it: `{{name}}` → its position among the request's references
 * ("Image 2", "Video 1"), plus one line naming which of them is the person whose face is kept.
 * The inputs' order IS the request's reference order (lib/recipes/execute.ts builds it the same way).
 */
export function engineStepPrompt(recipe: Recipe, step: RecipeStep): string {
  const person = personInputs(recipe);
  const position = new Map<string, string>();
  let images = 0, videos = 0, audios = 0;
  for (const input of step.inputs) {
    const kind = recipe.slots[input]?.kind ?? 'image';
    position.set(
      input,
      kind === 'video' ? `Video ${++videos}` : kind === 'audio' ? `Audio ${++audios}` : `Image ${++images}`,
    );
  }
  const text = step.prompt.replace(TOKEN, (match, name: string) => {
    const trimmed = name.trim();
    return position.get(trimmed) ?? match;
  });
  const lines: string[] = [];
  const faces = step.inputs.filter((input) => person.has(input));
  if (faces.length) {
    const named = faces.map((input) => position.get(input)!);
    const verb = named.length > 1 ? 'show' : 'shows';
    // docs/CAST-CATEGORIES.md §3: two people when the step carries both the buyer and the partner.
    const partners = partnerInputs(recipe), buyer = buyerInputs(recipe);
    const two = faces.some((input) => partners.has(input)) && faces.some((input) => buyer.has(input));
    lines.push(two
      ? `${named.join(', ')} ${verb} the two people to feature. Keep each person’s identity, face and features exactly as photographed, and keep them two distinct people.`
      : `${named.join(', ')} ${verb} the person to feature. Keep their identity, face and features exactly as photographed.`);
  }
  const pets = petInputs(recipe);
  const animals = step.inputs.filter((input) => pets.has(input) && !person.has(input)).map((input) => position.get(input)!);
  if (animals.length) {
    lines.push(`${animals.join(', ')} ${animals.length > 1 ? 'show' : 'shows'} the pet to feature. Keep its species, breed, coat colour, markings and proportions exactly as photographed.`);
  }
  return lines.length ? `${text}\n\n${lines.join('\n')}` : text;
}

/** The same prompt for a person to read: slots become `[내 사진]`, `[참조 1]`, steps `[1단계 결과]`. */
export function displayStepPrompt(recipe: Recipe, step: { prompt: string }, labels: { selfie: string; reference: string; step: string; pet?: string; partner?: string }): string {
  const creators = creatorSlotNames(recipe);
  const compileTokens = recipeCompileTokens(recipe);
  const petBaseLabel = labels.pet ?? '반려동물';
  return step.prompt.replace(TOKEN, (_match, raw: string) => {
    const name = raw.trim();
    if (name === SELFIE_SLOT) return `[${labels.selfie}]`;
    const role = recipe.slots[name]?.role;
    if (role === 'pet') return `[${labels.pet ?? labels.selfie}]`;
    if (role === 'partner') return `[${labels.partner ?? labels.selfie}]`;
    const creator = creators.indexOf(name);
    if (creator >= 0) return `[${labels.reference.replace('{n}', String(creator + 1))}]`;
    const at = recipe.steps.findIndex((other) => other.id === name);
    if (at >= 0) return `[${labels.step.replace('{n}', String(at + 1))}]`;
    if (compileTokens.has(name)) {
      if (name.startsWith('pet_name')) return `[${petBaseLabel} 이름]`;
      if (name === 'pet_gender') return `[${petBaseLabel} 성별]`;
      if (name === 'wardrobe_description') return '[선택 의상]';
      return '[맞춤 대사]';
    }
    return '';
  });
}

/** A recipe the way an import/export file holds it: the schema, nothing else, stable key order. */
export function exportRecipe(recipe: Recipe): string {
  return JSON.stringify(
    {
      version: recipe.version,
      slots: recipe.slots,
      steps: recipe.steps,
      output: recipe.output,
      ...(recipe.notes ? { notes: recipe.notes } : {}),
      ...(recipe.guide ? { guide: recipe.guide } : {}),
      ...(recipe.hasDialogue ? { hasDialogue: recipe.hasDialogue } : {}),
      ...(recipe.options ? { options: recipe.options } : {}),
      ...(recipe.dialogue ? { dialogue: recipe.dialogue } : {}),
    },
    null,
    2,
  );
}

/** The single-prompt fallback stored in prompt_text (legacy readers), in the catalogue's `@imageN` dialect. */
export function legacyPromptText(recipe: Recipe): string {
  const step = primaryStep(recipe);
  const rawEnginePrompt = engineStepPrompt(recipe, step);
  const compiled =
    recipe.hasDialogue || recipe.dialogue || recipe.options
      ? compileRecipeStepDialogue({
          prompt: rawEnginePrompt,
          hasDialogue: recipe.hasDialogue,
          isVideoStep: step.kind === 'video',
          options: recipe.options,
          dialogue: recipe.dialogue,
        })
      : rawEnginePrompt;
  return compiled.replace(/\bImage (\d+)\b/g, '@image$1').replace(/\bVideo (\d+)\b/g, '@video$1').replace(/\bAudio (\d+)\b/g, '@audio$1');
}
