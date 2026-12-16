import { z } from 'zod';
import { auditFoyegeDialoguePromptGuardrails } from '@/lib/template-director/foyege-dialogue-guardrails';
import {
  DIALOGUE_LANGUAGES,
  isDialogueLanguage,
  type DialogueLanguage,
} from './dialogue-compiler';
import {
  ASSET_HANDLE,
  RECIPE_V3_VERSION,
  parseRecipe,
  type Recipe,
  type RecipeDialogueMatrix,
  type RecipeSlot,
  type RecipeStep,
} from './schema';

/**
 * Video-Creator `template_manifest.json` -> TWINGS Recipe v3 importer.
 *
 * Pure, browser-safe module: accepts a Video-Creator manifest bundle (such as
 * `D:\dev\Video-Creator\projects\2026-12-16-yunseol-pet-sitcom-template\template_manifest.json`),
 * optionally paired with uploaded format asset handles (by relative path or slot name) and
 * optional raw Act prompt texts, producing a valid TWINGS `Recipe` draft + list of any missing
 * creator reference files the maker still needs to upload.
 */

const ManifestActSchema = z.object({
  id: z.string().trim().min(1).max(24),
  duration: z.number().int().min(2).max(45),
  title: z.string().trim().max(120).optional(),
  prompt: z.string().trim().optional(),
  /** Optional per-act scene plate relative path for Dual Scene Plate workflows (`scene_init` vs `scene_active`). */
  scene_plate: z.string().trim().max(260).optional(),
  /** Optional explicit `fixed_studio_slots` key bound to this act instead of all scene slots. */
  scene_slot: z.string().trim().max(40).optional(),
});

const ManifestWardrobeChoiceSchema = z.object({
  label_ko: z.string().trim().min(1).max(80).optional(),
  label_en: z.string().trim().min(1).max(80).optional(),
  labelKo: z.string().trim().min(1).max(80).optional(),
  labelEn: z.string().trim().min(1).max(80).optional(),
  asset: z.string().trim().max(260).optional(),
  description: z.string().trim().max(600).optional(),
});

const VideoCreatorManifestSchema = z.object({
  template_slug: z.string().trim().min(1).max(80).optional(),
  title: z.string().trim().max(120).optional(),
  title_ko: z.string().trim().max(120).optional(),
  version: z.string().trim().max(80).optional(),
  cast_kind: z.enum(['solo', 'pet', 'couple']).default('solo'),
  has_dialogue: z.boolean().optional(),
  aspect_ratio: z.enum(['16:9', '9:16', '4:5', '4:3', '1:1']).optional(),
  video_engine: z.enum(['happywan', 'seedance-2.5', 'seedance-2.0']).default('happywan'),
  required_user_slots: z.record(z.string(), z.unknown()).optional(),
  selectable_options: z
    .object({
      language: z
        .object({
          default_strategy: z.enum(['subscriber_region', 'fixed']).optional(),
          default_language: z.string().optional(),
          choices: z.array(z.string()).min(1).max(4).optional(),
        })
        .optional(),
      wardrobe: z
        .object({
          binding: z.string().optional(),
          neck_down_guard: z.boolean().optional(),
          selected_for_test: z.string().optional(),
          choices: z.record(z.string(), ManifestWardrobeChoiceSchema).optional(),
        })
        .optional(),
    })
    .optional(),
  fixed_studio_slots: z
    .record(
      z.string(),
      z.object({
        role: z.enum(['scene', 'look', 'product', 'mask']).optional(),
        aspect_ratio: z.enum(['16:9', '9:16', '4:5', '4:3', '1:1']).optional(),
        stationary_props_baked: z.boolean().optional(),
        path: z.string().optional(),
      }),
    )
    .optional(),
  acts: z.array(ManifestActSchema).min(1).max(10),
  dialogue: z.record(z.string(), z.unknown()).optional(),
});

export type VideoCreatorManifest = z.infer<typeof VideoCreatorManifestSchema>;

export interface ManifestMissingAsset {
  slot: string;
  role: 'look' | 'scene' | 'product' | 'mask';
  expectedPath: string;
  label: string;
}

export interface ImportedManifestResult {
  ok: true;
  slug: string;
  title: string;
  titleKo: string;
  castKind: 'solo' | 'pet' | 'couple';
  recipe: Recipe;
  missingAssets: ManifestMissingAsset[];
  warnings: string[];
}

export type ImportManifestOutcome =
  | ImportedManifestResult
  | { ok: false; error: string };

function sanitizeKey(raw: string, fallback: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^[^a-z]+/, '')
    .slice(0, 24);
  return cleaned || fallback;
}

function slugToTitle(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

const PLACEHOLDER_HANDLE = (seed: number) =>
  `ast_${seed.toString(16).padStart(32, '0').slice(0, 32)}`;

/**
 * Converts a Video-Creator `template_manifest.json` object or JSON string into a structured TWINGS
 * Recipe v3 ready for `RecipeEditor`.
 *
 * When `assetHandlesByKey` contains already-uploaded `ast_...` handles (keyed by slot name or
 * manifest relative path), those exact handles are wired directly; any unuploaded files get
 * deterministic placeholder handles and are returned in `missingAssets` so the UI prompts upload.
 */
export function importVideoCreatorManifest(
  raw: unknown,
  opts?: {
    assetHandlesByKey?: Record<string, string>;
    actPromptsById?: Record<string, string>;
    resolution?: '720p' | '1080p';
  },
): ImportManifestOutcome {
  let candidate: unknown = raw;
  if (typeof raw === 'string') {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return { ok: false, error: '유효한 JSON 형식이 아닙니다.' };
    }
  }
  const parsed = VideoCreatorManifestSchema.safeParse(candidate);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error: `매니페스트 형식 오류 (${first?.path.join('.') || 'root'}): ${first?.message ?? 'invalid'}`,
    };
  }

  const m = parsed.data;
  const handles = opts?.assetHandlesByKey ?? {};
  const resolution = opts?.resolution ?? '720p';
  const missingAssets: ManifestMissingAsset[] = [];
  const warnings: string[] = [];
  let placeholderCounter = 1;

  const resolveHandle = (
    slot: string,
    expectedPath: string | undefined,
    role: 'look' | 'scene' | 'product' | 'mask',
    label: string,
  ): string => {
    const direct = handles[slot] ?? (expectedPath ? handles[expectedPath] : undefined);
    if (direct && ASSET_HANDLE.test(direct)) return direct;
    const handle = PLACEHOLDER_HANDLE(placeholderCounter++);
    missingAssets.push({ slot, role, expectedPath: expectedPath ?? '', label });
    return handle;
  };

  const slots: Record<string, RecipeSlot> = {};
  const hasSelfie = Boolean(m.required_user_slots?.selfie) || m.cast_kind !== 'pet' || Boolean(m.required_user_slots && 'selfie' in m.required_user_slots);
  if (hasSelfie) {
    slots.selfie = { kind: 'image', source: 'user', required: true, role: 'person' };
  }
  if (m.cast_kind === 'pet' || Boolean(m.required_user_slots?.pet)) {
    slots.pet = { kind: 'image', source: 'user', required: true, role: 'pet' };
  } else if (m.cast_kind === 'couple' || Boolean(m.required_user_slots?.partner)) {
    slots.partner = { kind: 'image', source: 'user', required: true, role: 'partner' };
  }

  const wardrobeOption = m.selectable_options?.wardrobe;
  const wardrobeChoices: Array<{ id: string; labelKo: string; labelEn: string; asset?: string; description?: string }> = [];
  let wardrobeSlotName: string | undefined;
  if (wardrobeOption?.choices && Object.keys(wardrobeOption.choices).length > 0) {
    wardrobeSlotName = 'wardrobe';
    const entries = Object.entries(wardrobeOption.choices);
    let defaultAssetHandle: string | null = null;
    for (const [rawId, ch] of entries) {
      const id = sanitizeKey(rawId, 'look');
      const labelKo = ch.label_ko ?? ch.labelKo ?? id;
      const labelEn = ch.label_en ?? ch.labelEn ?? labelKo;
      let choiceAsset: string | undefined;
      if (ch.asset) {
        const h = resolveHandle(
          id === sanitizeKey(wardrobeOption.selected_for_test ?? entries[0]![0], 'look') ? 'wardrobe' : `wardrobe_${id}`,
          ch.asset,
          'look',
          labelKo,
        );
        choiceAsset = h;
        if (!defaultAssetHandle || rawId === wardrobeOption.selected_for_test) defaultAssetHandle = h;
      }
      wardrobeChoices.push({
        id,
        labelKo,
        labelEn,
        ...(choiceAsset ? { asset: choiceAsset } : {}),
        ...(ch.description ? { description: ch.description } : {}),
      });
    }
    const primaryHandle = defaultAssetHandle ?? resolveHandle('wardrobe', undefined, 'look', '기본 의상');
    slots[wardrobeSlotName] = { kind: 'image', source: 'creator', asset: primaryHandle, role: 'look' };
  }

  const fixedSlots = m.fixed_studio_slots ?? {};
  const sceneAspect =
    m.aspect_ratio ??
    Object.values(fixedSlots).find((s) => s.aspect_ratio)?.aspect_ratio ??
    '16:9';
  const videoAspect: '9:16' | '16:9' | '1:1' | '4:3' | '3:4' =
    sceneAspect === '4:5' ? '9:16' : sceneAspect;
  const creatorSlotIds: string[] = wardrobeSlotName ? [wardrobeSlotName] : [];
  const sceneSlotByPath = new Map<string, string>();
  const sceneSlotNames: string[] = [];
  for (const [rawName, cfg] of Object.entries(fixedSlots)) {
    const slotName = sanitizeKey(rawName, 'scene');
    if (slots[slotName]) continue;
    const role = cfg.role ?? 'scene';
    const handle = resolveHandle(slotName, cfg.path, role, slotName);
    slots[slotName] = { kind: 'image', source: 'creator', asset: handle, role };
    creatorSlotIds.push(slotName);
    if (role === 'scene') {
      sceneSlotNames.push(slotName);
      if (cfg.path) sceneSlotByPath.set(cfg.path.trim(), slotName);
    }
    if (role === 'scene' && cfg.stationary_props_baked === false) {
      warnings.push(`공간 플레이트(${slotName})에 상시 소품 고정이 꺼져 있습니다. 와이드 컷 소품 유실 방지를 위해 소품 고정을 권장합니다.`);
    }
  }

  // Dual Scene Plate support: register any distinct per-act `scene_plate` paths not already in `fixed_studio_slots`.
  const actSceneSlotByIndex: Array<string | null> = m.acts.map((act, idx) => {
    if (act.scene_slot) {
      const explicit = sanitizeKey(act.scene_slot, 'scene');
      if (slots[explicit]) return explicit;
    }
    const rawPath = act.scene_plate?.trim();
    if (!rawPath) return null;
    const existing = sceneSlotByPath.get(rawPath);
    if (existing) return existing;
    const baseName = idx === 0 ? 'scene_init' : sceneSlotNames.length === 1 ? 'scene_active' : `scene_${idx + 1}`;
    let slotName = sanitizeKey(baseName, `scene_${idx + 1}`);
    let suffix = 2;
    while (slots[slotName]) {
      slotName = sanitizeKey(`${baseName}_${suffix++}`, `scene_${idx + 1}`);
    }
    const handle = resolveHandle(slotName, rawPath, 'scene', slotName);
    slots[slotName] = { kind: 'image', source: 'creator', asset: handle, role: 'scene' };
    creatorSlotIds.push(slotName);
    sceneSlotNames.push(slotName);
    sceneSlotByPath.set(rawPath, slotName);
    return slotName;
  });

  const hasPerActSceneRouting = actSceneSlotByIndex.some((s) => s !== null);
  const nonSceneInputs = Object.keys(slots).filter((name) => slots[name]?.role !== 'scene');
  const defaultSceneSlot = sceneSlotNames[0] ?? null;

  const langChoices: DialogueLanguage[] = (m.selectable_options?.language?.choices ?? [])
    .filter((code): code is DialogueLanguage => isDialogueLanguage(code));
  const normalizedLangChoices: DialogueLanguage[] =
    langChoices.length > 0 ? langChoices : m.has_dialogue ? [...DIALOGUE_LANGUAGES] : [];

  const steps: RecipeStep[] = m.acts.map((act, idx) => {
    const stepId = sanitizeKey(act.id, `act${idx + 1}`);
    const stepSceneSlot = actSceneSlotByIndex[idx] ?? defaultSceneSlot;
    const stepInputs = hasPerActSceneRouting
      ? [...nonSceneInputs, ...(stepSceneSlot ? [stepSceneSlot] : [])]
      : Object.keys(slots);
    const tokenRefs = stepInputs.map((name) => `{{${name}}}`).join(', ');
    const providedPrompt = opts?.actPromptsById?.[act.id] ?? opts?.actPromptsById?.[stepId] ?? act.prompt;
    let promptText = providedPrompt?.trim() ?? '';
    if (!promptText) {
      const dialogueSuffix = m.has_dialogue
        ? ' Spoken dialogue strictly in {{language_name_en}} featuring {{pet_name_vocative}} with {{woman_voice}} and {{pet_voice}}.'
        : '';
      promptText = `Act ${idx + 1}${act.title ? ` (${act.title})` : ''}: Photoreal live-action sequence using ${tokenRefs}.${dialogueSuffix}`;
    } else {
      // Rewrite any @imageN handles from raw Video-Creator txt prompts into recipe slot tokens.
      stepInputs.forEach((slotName, slotIdx) => {
        const re = new RegExp(`@image${slotIdx + 1}\\b`, 'gi');
        promptText = promptText.replace(re, `{{${slotName}}}`);
      });
    }
    return {
      id: stepId,
      kind: 'video' as const,
      engine: m.video_engine,
      inputs: [...stepInputs],
      prompt: promptText,
      params: {
        aspect: videoAspect,
        duration: act.duration,
        resolution,
      },
    };
  });

  const dialogueMatrix: RecipeDialogueMatrix | undefined = (() => {
    if (!m.dialogue || typeof m.dialogue !== 'object') return undefined;
    const out: RecipeDialogueMatrix = {};
    for (const lang of DIALOGUE_LANGUAGES) {
      const entry = (m.dialogue as Record<string, unknown>)[lang];
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      if (rec.male && typeof rec.male === 'object' && rec.female && typeof rec.female === 'object') {
        out[lang] = {
          male: Object.fromEntries(
            Object.entries(rec.male as Record<string, unknown>).filter(([, v]) => typeof v === 'string') as Array<[string, string]>,
          ),
          female: Object.fromEntries(
            Object.entries(rec.female as Record<string, unknown>).filter(([, v]) => typeof v === 'string') as Array<[string, string]>,
          ),
        };
      }
    }
    return Object.keys(out).length > 0 ? out : undefined;
  })();

  const draftRecipe: Recipe = {
    version: RECIPE_V3_VERSION,
    slots,
    steps,
    output:
      steps.length === 1
        ? { from: steps[0]!.id }
        : { segments: steps.map((s) => ({ from: s.id })) },
    ...(m.has_dialogue ? { hasDialogue: true } : {}),
    ...(normalizedLangChoices.length > 0 || wardrobeChoices.length > 0
      ? {
          options: {
            ...(normalizedLangChoices.length > 0
              ? {
                  language: {
                    defaultStrategy: m.selectable_options?.language?.default_strategy ?? 'subscriber_region',
                    ...(isDialogueLanguage(m.selectable_options?.language?.default_language)
                      ? { defaultLanguage: m.selectable_options!.language!.default_language }
                      : {}),
                    choices: normalizedLangChoices,
                  },
                }
              : {}),
            ...(wardrobeChoices.length > 0
              ? {
                  wardrobe: {
                    ...(wardrobeSlotName ? { slot: wardrobeSlotName } : {}),
                    neckDownGuard: wardrobeOption?.neck_down_guard !== false,
                    ...(wardrobeOption?.selected_for_test
                      ? { defaultId: sanitizeKey(wardrobeOption.selected_for_test, wardrobeChoices[0]!.id) }
                      : { defaultId: wardrobeChoices[0]!.id }),
                    choices: wardrobeChoices,
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(dialogueMatrix ? { dialogue: dialogueMatrix } : {}),
  };

  const checked = parseRecipe(draftRecipe, { studio: true });
  if (!checked.ok) {
    return {
      ok: false,
      error: `임포트된 레시피 검증 실패: ${checked.issues.map((i) => `${i.code}${i.step ? `(${i.step})` : ''}`).join(', ')}`,
    };
  }

  const koLines = dialogueMatrix?.ko
    ? [...Object.values(dialogueMatrix.ko.female), ...Object.values(dialogueMatrix.ko.male)]
    : [];
  const guardrailAudit = auditFoyegeDialoguePromptGuardrails({
    steps: steps.map((s, idx) => ({
      id: s.id,
      durationSec: s.kind === 'video' ? s.params.duration : 0,
      prompt: s.prompt,
      sceneSlot: actSceneSlotByIndex[idx] ?? defaultSceneSlot,
    })),
    noBgm: true,
    koDialogueLines: koLines,
  });
  for (const v of guardrailAudit) {
    warnings.push(`[${v.ruleId}] ${v.detail}`);
  }

  const slug = m.template_slug ?? 'imported-story-template';
  const title = m.title?.trim() || slugToTitle(slug);
  const titleKo = m.title_ko?.trim() || title;

  return {
    ok: true,
    slug,
    title,
    titleKo,
    castKind: m.cast_kind,
    recipe: checked.recipe,
    missingAssets,
    warnings,
  };
}
