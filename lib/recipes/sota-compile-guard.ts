import { isVideoEngine, IMAGE_ASPECTS, VIDEO_ASPECTS, type EngineId, type ImageAspect, type VideoAspect } from '@/lib/images/engines';
import { promptCharLimit } from '@/lib/engines/prompt-limits';
import { videoEngineSpec } from '@/lib/video/models';
import { resolveAutoTemplateEngine, DEFAULT_GARMENT_SHEET_ENGINE } from './auto-engine';
import type { Recipe, RecipeSlot, RecipeSlotRole, RecipeStep } from './schema';
import type { TemplateAudience } from '@/lib/template-look/look';

export const THREE_PANEL_ANTI_PATTERN_RE =
  /(3[\s-]*panel|three[\s-]*panel|triptych|turnaround\s*sheet|character\s*(?:ref(?:erence)?\s*)?sheet|multi[\s-]*view\s*sheet|front[\s,/]+(?:three[\s-]*quarter|3\/4)[\s,/]+(?:side|profile)|contact\s*sheet\s*(?:portrait|face)|표정[\s·,]*3분할|3면도|삼면도|캐릭터\s*시트|얼굴\s*시트)/i;

const INTERMEDIATE_FACE_SHEET_RE =
  /(character\s*sheet|reference\s*sheet|turnaround|face\s*sheet|multi[\s-]*angle\s*portrait|정면[\s·,]*측면|인물\s*시트|레퍼런스\s*시트)/i;

/**
 * SOTA authoring rules aligned with Video-Creator `TWINGS-SOTA-BRIDGE.md`:
 * direct raw `{{selfie}}` anchor + optional face-masked front/back garment refs,
 * zero 3-panel character sheets, zero intermediate Seedream face wrapping for HappyWan,
 * and light-adaptive matte-satin skin physics without forced blush or bang/tone overrides.
 */
export const SOTA_DIRECT_SELFIE_RULES = [
  'Direct-Selfie Protagonist Architecture (MANDATORY):',
  '- Always feed the buyer raw `{{selfie}}` directly into the final image or video step as the primary identity anchor (`Image 1` / `{{selfie}}`).',
  '- NEVER generate or ask for a 3-panel character turnaround sheet, triptych, or intermediate Seedream portrait just to wrap/carry a real person face into HappyWan or Seedance video.',
  '- Wardrobe / Garment References (2 Approved Paths ONLY): (A) Person-Free Front/Back 2-Panel Garment Sheet — run an image step (`nano-banana-3` default, `16:9`, NO `{{selfie}}`) on `{{ref_1}}` to strip away the reference model/background and output a clean `#F7F7F8` 2-panel Front (left) + Back (right) flat/ghost outfit sheet (`{{garment_sheet}}`), then pass `["selfie", "garment_sheet"]` to HappyWan/Seedance; OR (B) Zero-Gen Direct Masked Ref — attach `{{ref_1}}` (`role: "look"`) directly ONLY after masking out the reference model face and hair in solid neutral `#808080` grey.',
  '- Skin & Hair Integrity (Light-Adaptive Matte-Satin Skin Law): preserve raw `{{selfie}}` bone structure, natural skin undertone, hairline/bangs presence, and micro-pore texture under matte-satin optical physics. Adapt specular response naturally to the scene (low-key moody `#14171C` studio vs clean natural daylight) with zero unprompted blush, heavy contouring, or cyan/neon spill onto skin.',
  '- Composition & Copy Safety: compose vertical 9:16 key framing inside the safe zone (`x ∈ [130, 950]`, `y ≤ 1440`), keep every clip prompt concise and within the active engine character cap (15,000 chars for HappyWan / Seedance 2.5), and never expose engine names, internal vendor names, or slot placeholders in customer-facing titles.',
].join('\n');

export const GARMENT_TWO_PANEL_SHEET_PROMPT = [
  'Create an ultra-clean, seamless wide 16:9 2-panel studio garment layout sheet on a flat uniform off-white background (`#F7F7F8`), completely removing the original street/room background, stickers, graphics, and the human model.',
  'Panel structure (sharp edge-to-edge white gutter down the center):',
  '- LEFT PANEL: Straight-on FRONT view of the complete outfit ensemble (upper garment, lower garment/skirt/pants, outerwear, belt/bag/accessories, footwear if visible) arranged in natural upright wearer volume on an invisible ghost silhouette, accurately preserving every button, collar, seam, plaid/pattern alignment, pocket, hardware, and fabric texture.',
  '- RIGHT PANEL: Straight-on BACK view of the exact same complete outfit ensemble at matching scale and alignment, showing a conservative, physically consistent back silhouette, hems, fasteners, and fabric drape.',
  'STRICTLY PROHIBITED: zero human model, zero face, zero head, zero hair, zero neck, zero hands, zero skin, zero mannequin bust, zero hanger, zero text or watermarks.',
].join('\n');

export function buildTwoPanelGarmentSheetPrompt(outfitToken: string, detailHint?: string): string {
  const safeHint = detailHint
    ? detailHint
        .replace(/\{\{selfie\}\}/gi, 'the garment look')
        .replace(THREE_PANEL_ANTI_PATTERN_RE, '2-panel garment layout')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 220)
    : '';
  const parts = [
    `Reference outfit source: ${outfitToken}.`,
    GARMENT_TWO_PANEL_SHEET_PROMPT,
    safeHint ? `Preserve garment styling context: ${safeHint}` : '',
  ].filter(Boolean);
  return parts.join('\n\n');
}

export interface ThreePanelBypassCheck {
  detected: boolean;
  reason: string | null;
}

export function hasThreePanelFaceBypass(input: unknown): ThreePanelBypassCheck {
  if (typeof input === 'string') {
    if (THREE_PANEL_ANTI_PATTERN_RE.test(input)) {
      return {
        detected: true,
        reason: 'three_panel_character_sheet_prohibited',
      };
    }
    return { detected: false, reason: null };
  }

  if (input && typeof input === 'object') {
    const rec = input as Partial<Recipe>;
    const steps = Array.isArray(rec.steps) ? rec.steps : [];
    for (const step of steps) {
      if (step && typeof step.prompt === 'string' && THREE_PANEL_ANTI_PATTERN_RE.test(step.prompt)) {
        return {
          detected: true,
          reason: 'three_panel_character_sheet_prohibited',
        };
      }
    }
    const imageStepsById = new Map<string, RecipeStep>();
    for (const step of steps) {
      if (step?.kind === 'image' && typeof step.id === 'string') {
        imageStepsById.set(step.id, step);
      }
    }
    for (const step of steps) {
      if (step?.kind === 'video' && (step.engine === 'happywan' || step.engine === 'seedance-2.5' || step.engine === 'seedance-2.0')) {
        const inputs = Array.isArray(step.inputs) ? step.inputs : [];
        const hasDirectSelfie = inputs.includes('selfie');
        for (const dep of inputs) {
          const prior = imageStepsById.get(dep);
          if (
            prior &&
            Array.isArray(prior.inputs) &&
            prior.inputs.includes('selfie') &&
            !hasDirectSelfie &&
            typeof prior.prompt === 'string' &&
            INTERMEDIATE_FACE_SHEET_RE.test(prior.prompt)
          ) {
            return {
              detected: true,
              reason: 'intermediate_face_portrait_bypass_prohibited',
            };
          }
        }
      }
    }
  }

  return { detected: false, reason: null };
}

export interface GarmentSlotSpec {
  name: string;
  asset: string;
  role?: RecipeSlotRole;
}

export interface DirectSelfieDraftInput {
  medium: 'image' | 'video';
  look?: TemplateAudience;
  prompt: string;
  title?: string;
  titleKo?: string;
  modelSelection?: string | null;
  durationSeconds?: number;
  aspect?: string | null;
  garmentSlots?: readonly GarmentSlotSpec[];
  garmentMode?: 'two_panel_sheet' | 'grey_masked_direct';
  stepNote?: string;
}

export interface CompiledTemplateDraftResult {
  engine: EngineId;
  engineMode: 'auto' | 'manual';
  engineReason: string;
  medium: 'image' | 'video';
  look: TemplateAudience;
  title: string;
  titleKo: string;
  promptText: string;
  recipe: Recipe;
  compiledBy: 'gemini' | 'server_sota';
}

function normalizeImageAspect(raw?: string | null): ImageAspect {
  if (raw && (IMAGE_ASPECTS as readonly string[]).includes(raw)) return raw as ImageAspect;
  return '4:5';
}

function normalizeVideoAspect(raw?: string | null): VideoAspect {
  if (raw && (VIDEO_ASPECTS as readonly string[]).includes(raw)) return raw as VideoAspect;
  return '9:16';
}

function lookGuidancePhrase(look: TemplateAudience): string {
  if (look === 'female') {
    return 'Target silhouette & styling: sculpted female editorial styling preserving {{selfie}} natural facial geometry, hairline, eyebrows, and authentic skin tone.';
  }
  if (look === 'male') {
    return 'Target silhouette & styling: tailored male editorial styling preserving {{selfie}} natural jawline, brow line, hairline, and authentic skin tone.';
  }
  return 'Target silhouette & styling: gender-adaptive editorial styling preserving {{selfie}} exact facial proportions, natural hairline, and authentic skin tone.';
}

function safeExcerptTitle(prompt: string, medium: 'image' | 'video'): { title: string; titleKo: string } {
  const cleaned = prompt.replace(/\{\{[^}]+\}\}/g, '').replace(/\s+/g, ' ').trim();
  const base = cleaned.slice(0, 42).trim();
  if (!base) {
    return medium === 'video'
      ? { title: 'Editorial Portrait Film', titleKo: '에디토리얼 포트레이트 영상' }
      : { title: 'Editorial Portrait Cut', titleKo: '에디토리얼 포트레이트 화보' };
  }
  const hasHangul = /[가-힣]/.test(base);
  return hasHangul
    ? { title: medium === 'video' ? 'Editorial Motion Portrait' : 'Editorial Look Portrait', titleKo: base }
    : { title: base, titleKo: medium === 'video' ? '맞춤 에디토리얼 영상' : '맞춤 에디토리얼 화보' };
}

/**
 * Deterministic SOTA direct-selfie compiler fallback (also used by MCP & server when GEMINI_API_KEY
 * is absent in local mode or as a structured baseline before Gemini refinement).
 */
export function buildDirectSelfieFallbackDraft(input: DirectSelfieDraftInput): CompiledTemplateDraftResult {
  const look: TemplateAudience = input.look ?? 'any';
  const resolved = resolveAutoTemplateEngine({
    medium: input.medium,
    selection: input.modelSelection ?? 'auto',
    durationSeconds: input.durationSeconds,
    promptHint: input.prompt,
  });
  const engineVideoSpec = isVideoEngine(resolved.engine) ? videoEngineSpec(resolved.engine) : null;
  const minDur = engineVideoSpec?.minDurationSeconds ?? 4;
  const maxDur = engineVideoSpec?.maxDurationSeconds ?? 45;
  const durationSeconds = Math.min(maxDur, Math.max(minDur, Math.round(input.durationSeconds ?? 5)));

  const garmentSlots = (input.garmentSlots ?? []).filter((slot) => slot.name && slot.asset);
  const garmentSlotNames = garmentSlots.map((slot) => slot.name);
  const effectiveGarmentMode: 'two_panel_sheet' | 'grey_masked_direct' =
    garmentSlots.length === 0
      ? 'grey_masked_direct'
      : input.garmentMode ?? (input.medium === 'video' ? 'two_panel_sheet' : 'grey_masked_direct');
  const useTwoPanelSheet = garmentSlots.length > 0 && effectiveGarmentMode === 'two_panel_sheet';

  const slots: Record<string, RecipeSlot> = {
    selfie: { kind: 'image', source: 'user', required: true, role: 'person' },
  };
  for (const g of garmentSlots) {
    slots[g.name] = {
      kind: 'image',
      source: 'creator',
      asset: g.asset,
      role: g.role ?? 'look',
    };
  }

  const rawPrompt = input.prompt.trim();
  const cleanedUserIntent = rawPrompt
    .replace(THREE_PANEL_ANTI_PATTERN_RE, 'direct optical selfie portrait')
    .replace(/\s+/g, ' ')
    .trim();

  const garmentDirective =
    garmentSlots.length === 0
      ? ''
      : useTwoPanelSheet
        ? 'Dress {{selfie}} naturally in the person-free 2-panel front/back garment sheet {{garment_sheet}}, preserving exact fabric texture, drape, stitching, front closures, and back silhouette with zero identity interference.'
        : `Dress {{selfie}} naturally in the face-and-hair grey-masked garment references (${garmentSlots.map((g) => `{{${g.name}}}`).join(', ')}), preserving exact fabric texture, drape, stitching, and print fidelity with zero garment-reference face or hair bleed.`;

  const corePrompt = cleanedUserIntent.includes('{{selfie}}')
    ? cleanedUserIntent
    : `Keep the exact identity, bone structure, hairline, and natural matte-satin skin texture of {{selfie}}. ${cleanedUserIntent}`;

  const stylingLines = [
    corePrompt,
    garmentDirective,
    lookGuidancePhrase(look),
    'Optical framing & lighting: light-adaptive matte-satin skin physics with true-to-life pores, zero forced blush or whitening, clean key illumination inside the vertical safe zone.',
    'Template styling: Natural matte-satin skin physics preserving {{selfie}} facial proportions and authentic tone with zero unprompted blush or heavy color cast.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const charLimit = promptCharLimit(resolved.engine);
  const compiledPrompt = stylingLines.slice(0, charLimit);

  const primaryInputs = useTwoPanelSheet ? ['selfie', 'garment_sheet'] : ['selfie', ...garmentSlotNames];
  const stepId = input.medium === 'video' ? 'film' : 'look_1';
  const primaryStep: RecipeStep =
    input.medium === 'video'
      ? {
          id: stepId,
          kind: 'video',
          engine: resolved.engine,
          inputs: primaryInputs,
          prompt: compiledPrompt,
          ...(input.stepNote ? { note: input.stepNote } : {}),
          params: {
            aspect: normalizeVideoAspect(input.aspect),
            duration: durationSeconds,
            resolution: '720p',
          },
        }
      : {
          id: stepId,
          kind: 'image',
          engine: resolved.engine,
          inputs: primaryInputs,
          prompt: compiledPrompt,
          ...(input.stepNote ? { note: input.stepNote } : {}),
          params: {
            aspect: normalizeImageAspect(input.aspect),
          },
        };

  const steps: RecipeStep[] = useTwoPanelSheet
    ? [
        {
          id: 'garment_sheet',
          kind: 'image',
          engine: DEFAULT_GARMENT_SHEET_ENGINE,
          inputs: garmentSlotNames,
          prompt: buildTwoPanelGarmentSheetPrompt(
            garmentSlotNames.map((n) => `{{${n}}}`).join(' and '),
            cleanedUserIntent,
          ),
          params: {
            aspect: '16:9',
          },
        },
        primaryStep,
      ]
    : [primaryStep];

  const fallbackTitles = safeExcerptTitle(rawPrompt, input.medium);
  const title = input.title?.trim() || fallbackTitles.title;
  const titleKo = input.titleKo?.trim() || fallbackTitles.titleKo;

  const recipe: Recipe = {
    version: 2,
    slots,
    steps,
    output: { from: stepId },
  };

  return {
    engine: resolved.engine,
    engineMode: resolved.mode,
    engineReason: resolved.reason,
    medium: input.medium,
    look,
    title,
    titleKo,
    promptText: compiledPrompt,
    recipe,
    compiledBy: 'server_sota',
  };
}
