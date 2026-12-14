import { z } from 'zod';
import { SEEDANCE_25_PROMPT_CHARS, promptCharLimit } from '@/lib/engines/prompt-limits';
import {
  IMAGE_ASPECTS,
  isImageAspect,
  isImageEngine,
  isVideoAspect,
  isVideoEngine,
  VIDEO_ASPECTS,
  type ImageAspect,
  type VideoAspect,
} from '@/lib/images/engines';
import { videoEngineSpec } from '@/lib/video/models';
import { TEMPLATE_CASTS, TEMPLATE_MEDIA, USE_CASES, slugify, type TemplateCast, type TemplateMedium } from '@/lib/prompts/schemas';
import { TEMPLATE_AUDIENCES } from '@/lib/template-look/look';
import { checkLockBlock } from '@/lib/template-director/locks';
import { checkStylingBlock } from '@/lib/template-director/styling';
import {
  MAX_STEP_INPUTS,
  MAX_VIDEO_SEGMENTS,
  PARTNER_SLOT,
  PET_SLOT,
  SELFIE_SLOT,
  isMakerEngine,
  isStudioRecipeEngine,
  legacyPromptText,
  outputSteps,
  parseRecipe,
  primaryStep,
  recipeCast,
  recipeMedium,
  recipeRuntimeSeconds,
  recipeShapeHints,
  type Recipe,
  type RecipeSlot,
  type RecipeSlotRole,
  type RecipeStep,
} from '@/lib/recipes/schema';
import { resolveAutoTemplateEngine } from '@/lib/recipes/auto-engine';
import { hasThreePanelFaceBypass } from '@/lib/recipes/sota-compile-guard';
import { PostProcessSpecSchema, type PostProcessSpec } from '@/lib/renders/post-process-contract';
import {
  STUDIO_REF_ASSET_ID_RE,
  STUDIO_REF_MAX_ATTACHED,
  validatePromptFixedReferences,
  type StudioRefKind,
  type StudioRefRole,
} from '@/lib/renders/studio-reference-contract';

/**
 * Browser-safe schemas and SOTA validators for the Admin Template AI Copilot
 * (both local Admin MCP drafts and the workflow chat assistant).
 */

export const CopilotWorkflowStepSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]{0,23}$/, 'invalid step id'),
  kind: z.enum(['image', 'video']),
  engine: z.string().trim().min(1).max(60),
  aspect: z.string().trim().min(1).max(16),
  duration: z.number().int().min(2).max(45).optional(),
  resolution: z.enum(['720p', '1080p']).optional(),
  prompt: z.string().trim().min(10).max(SEEDANCE_25_PROMPT_CHARS),
  inputAssetIds: z.array(z.string().regex(STUDIO_REF_ASSET_ID_RE)).max(MAX_STEP_INPUTS).default([]),
  trimStartSec: z.number().min(0).max(120).optional(),
  trimEndSec: z.number().positive().max(120).optional(),
});
export type CopilotWorkflowStep = z.infer<typeof CopilotWorkflowStepSchema>;

export const TemplateCopilotDraftSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  titleKo: z.string().trim().min(1).max(160).optional(),
  slug: z.string().trim().min(2).max(120).optional(),
  medium: z.enum(TEMPLATE_MEDIA).optional(),
  cast: z.enum(TEMPLATE_CASTS).optional(),
  engine: z.string().trim().min(1).max(60).optional(),
  aspectDefault: z.string().trim().min(1).max(16).optional(),
  runtimeSeconds: z.number().int().min(4).max(60).nullable().optional(),
  useCase: z.array(z.enum(USE_CASES)).max(4).optional(),
  look: z.enum(TEMPLATE_AUDIENCES).optional(),
  promptText: z.string().min(10).max(40_000).optional(),
  processMd: z.string().max(400_000).nullable().optional(),
  processMdKo: z.string().max(400_000).nullable().optional(),
  suggestedPriceKrw: z.number().int().min(0).max(500_000).optional(),
  suggestedPriceCents: z.number().int().min(0).max(50_000).optional(),
  suggestedPrice1080Krw: z.number().int().min(0).max(500_000).optional(),
  suggestedPrice1080Cents: z.number().int().min(0).max(50_000).optional(),
  fixedReferenceIds: z.array(z.string().regex(STUDIO_REF_ASSET_ID_RE)).max(STUDIO_REF_MAX_ATTACHED).optional(),
  workflowSteps: z.array(CopilotWorkflowStepSchema).min(1).max(MAX_VIDEO_SEGMENTS).optional(),
  outputAudioAssetId: z.string().regex(STUDIO_REF_ASSET_ID_RE).nullable().optional(),
  outputAudioStartSec: z.number().min(0).max(600).nullable().optional(),
  postProcessSpec: PostProcessSpecSchema.nullable().optional(),
  companyMakerId: z.string().uuid().nullable().optional(),
  companyMakerHandle: z.string().trim().min(1).max(40).nullable().optional(),
  textVisibility: z.enum(['hidden', 'pro', 'public']).optional(),
});
export type TemplateCopilotDraft = z.infer<typeof TemplateCopilotDraftSchema>;

export const TemplateCopilotReplySchema = z.object({
  assistantMessage: z.string().trim().min(1).max(4000),
  draft: TemplateCopilotDraftSchema.nullable().default(null),
  warnings: z.array(z.string().max(300)).max(12).default([]),
});
export type TemplateCopilotReply = z.infer<typeof TemplateCopilotReplySchema>;

export interface CopilotDraftValidation {
  ok: boolean;
  promptChars: number;
  promptLimitChars: number;
  errors: string[];
  warnings: string[];
}

export interface AttachedWorkflowAssetMeta {
  assetId: string;
  kind: StudioRefKind;
  role: StudioRefRole;
  label: string;
  containsPerson?: boolean;
  durationSeconds?: number | null;
}

export type CompiledAdminRecipeResult =
  | {
      ok: true;
      recipe: Recipe;
      legacyPromptText: string;
      medium: TemplateMedium;
      cast: TemplateCast;
      engine: string;
      aspectDefault: string;
      runtimeSeconds: number | null;
    }
  | {
      ok: false;
      errors: string[];
    };

function mapStudioRoleToRecipeRole(role: StudioRefRole): RecipeSlotRole {
  if (role === 'product' || role === 'scene' || role === 'look') return role;
  if (role === 'prop' || role === 'logo') return 'product';
  return 'scene';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasToken(prompt: string, slotName: string): boolean {
  return new RegExp(`\\{\\{\\s*${escapeRegExp(slotName)}\\s*\\}\\}`).test(prompt);
}

/**
 * Maps each creator asset ID referenced across `workflowSteps[].inputAssetIds` to its canonical
 * Recipe v2 slot key (`ref_1`, `ref_2`, …) in exact first-encounter step order.
 */
export function buildAdminRecipeSlotMap(
  workflowSteps: ReadonlyArray<Pick<CopilotWorkflowStep, 'inputAssetIds'>>,
): Map<string, string> {
  const map = new Map<string, string>();
  let nextRefIndex = 1;
  for (const step of workflowSteps) {
    for (const assetId of step.inputAssetIds) {
      if (!map.has(assetId)) {
        map.set(assetId, `ref_${nextRefIndex++}`);
      }
    }
  }
  return map;
}

/**
 * Compiles ordered Chat-First workflow steps + attached assets + optional stitched BGM
 * into a strict `Recipe` v2 structure verified with `parseRecipe(raw, { studio: true })`.
 */
export function compileAdminWorkflowToRecipe(args: {
  cast: TemplateCast;
  workflowSteps: readonly CopilotWorkflowStep[];
  attachedAssets: ReadonlyArray<AttachedWorkflowAssetMeta>;
  outputAudioAssetId?: string | null;
  outputAudioStartSec?: number | null;
}): CompiledAdminRecipeResult {
  if (args.workflowSteps.length === 0) {
    return { ok: false, errors: ['At least one workflow step is required'] };
  }

  const assetById = new Map<string, AttachedWorkflowAssetMeta>();
  for (const item of args.attachedAssets) {
    assetById.set(item.assetId, item);
  }

  const canonicalSlotMap = buildAdminRecipeSlotMap(args.workflowSteps);
  const errors: string[] = [];
  const slots: Record<string, RecipeSlot> = {};
  const assetSlotMap = new Map<string, string>();

  for (const step of args.workflowSteps) {
    if (!isMakerEngine(step.engine) && !isStudioRecipeEngine(step.engine)) {
      errors.push(`Step "${step.id}": engine "${step.engine}" is not supported inside multi-clip recipes`);
    }
    for (const assetId of step.inputAssetIds) {
      if (!assetSlotMap.has(assetId)) {
        const meta = assetById.get(assetId);
        if (!meta) {
          errors.push(`Step "${step.id}": unknown attached asset ${assetId}`);
          continue;
        }
        if (meta.containsPerson && meta.kind === 'image') {
          errors.push(`Step "${step.id}": fixed image "${meta.label}" cannot contain a real person`);
          continue;
        }
        const slotName = canonicalSlotMap.get(assetId)!;
        assetSlotMap.set(assetId, slotName);
        if (meta.kind === 'image') {
          slots[slotName] = {
            kind: 'image',
            source: 'creator',
            asset: assetId,
            role: mapStudioRoleToRecipeRole(meta.role),
          };
        } else {
          slots[slotName] = {
            kind: meta.kind,
            source: 'creator',
            asset: assetId,
            role: mapStudioRoleToRecipeRole(meta.role),
            ...(typeof meta.durationSeconds === 'number' && meta.durationSeconds > 0
              ? { durationSeconds: Math.min(120, Math.round(meta.durationSeconds * 10) / 10) }
              : {}),
          };
        }
      }
    }
  }

  if (args.cast === 'solo') {
    slots[SELFIE_SLOT] = { kind: 'image', source: 'user', required: true };
  } else if (args.cast === 'couple') {
    slots[SELFIE_SLOT] = { kind: 'image', source: 'user', required: true };
    slots[PARTNER_SLOT] = { kind: 'image', source: 'user', required: true, role: 'partner' };
  } else {
    slots[PET_SLOT] = { kind: 'image', source: 'user', required: true, role: 'pet' };
    const usesSelfie = args.workflowSteps.some(
      (s) => hasToken(s.prompt, SELFIE_SLOT) || /@image\s*2\b/i.test(s.prompt),
    );
    if (usesSelfie) {
      slots[SELFIE_SLOT] = { kind: 'image', source: 'user', required: true };
    }
  }

  const audioSlotName = 'bgm_audio';
  let hasStitchedAudio = false;
  if (args.outputAudioAssetId) {
    const audioMeta = assetById.get(args.outputAudioAssetId);
    if (!audioMeta || audioMeta.kind !== 'audio') {
      errors.push('Stitched BGM audio asset is missing or not an audio file');
    } else {
      hasStitchedAudio = true;
      slots[audioSlotName] = {
        kind: 'audio',
        source: 'creator',
        asset: audioMeta.assetId,
        role: 'scene',
        ...(typeof audioMeta.durationSeconds === 'number' && audioMeta.durationSeconds > 0
          ? { durationSeconds: Math.min(120, Math.round(audioMeta.durationSeconds * 10) / 10) }
          : {}),
      };
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const compiledSteps: RecipeStep[] = [];
  const earlierStepIds: string[] = [];

  for (let stepIdx = 0; stepIdx < args.workflowSteps.length; stepIdx++) {
    const step = args.workflowSteps[stepIdx]!;
    const referencedEarlier = earlierStepIds.filter((id) => hasToken(step.prompt, id));
    const laterStepCarriesSelfie = args.workflowSteps
      .slice(stepIdx + 1)
      .some((later) => hasToken(later.prompt, SELFIE_SLOT) || /@image\s*1\b/i.test(later.prompt));
    const isPersonFreePrepImage =
      step.kind === 'image' &&
      step.inputAssetIds.length > 0 &&
      !hasToken(step.prompt, SELFIE_SLOT) &&
      laterStepCarriesSelfie;

    const userSlots: string[] = [];
    if (!isPersonFreePrepImage) {
      if (args.cast === 'solo') {
        if (referencedEarlier.length === 0 || hasToken(step.prompt, SELFIE_SLOT) || /@image\s*1\b/i.test(step.prompt)) {
          userSlots.push(SELFIE_SLOT);
        }
      } else if (args.cast === 'couple') {
        if (referencedEarlier.length === 0 || hasToken(step.prompt, SELFIE_SLOT) || /@image\s*1\b/i.test(step.prompt)) {
          userSlots.push(SELFIE_SLOT);
        }
        if (referencedEarlier.length === 0 || hasToken(step.prompt, PARTNER_SLOT) || /@image\s*2\b/i.test(step.prompt)) {
          userSlots.push(PARTNER_SLOT);
        }
      } else {
        if (referencedEarlier.length === 0 || hasToken(step.prompt, PET_SLOT) || /@image\s*1\b/i.test(step.prompt)) {
          userSlots.push(PET_SLOT);
        }
        if (hasToken(step.prompt, SELFIE_SLOT)) {
          userSlots.push(SELFIE_SLOT);
        }
      }
    }

    const creatorSlotNames = step.inputAssetIds
      .map((id) => assetSlotMap.get(id))
      .filter((name): name is string => Boolean(name));

    const stepInputs = [...new Set([...userSlots, ...referencedEarlier, ...creatorSlotNames])];

    const localImages = stepInputs.filter((name) => {
      const s = slots[name];
      return s ? s.kind === 'image' : true;
    });
    const localVideos = stepInputs.filter((name) => slots[name]?.kind === 'video');
    const localAudios = stepInputs.filter((name) => slots[name]?.kind === 'audio');

    const promptText = step.prompt
      .replace(/@image\s*(\d+)\b/gi, (match, numStr: string) => {
        const target = localImages[Number(numStr) - 1];
        return target ? `{{${target}}}` : match;
      })
      .replace(/@video\s*(\d+)\b/gi, (match, numStr: string) => {
        const target = localVideos[Number(numStr) - 1];
        return target ? `{{${target}}}` : match;
      })
      .replace(/@audio\s*(\d+)\b/gi, (match, numStr: string) => {
        const target = localAudios[Number(numStr) - 1];
        return target ? `{{${target}}}` : match;
      });

    if (step.kind === 'image') {
      const aspect: ImageAspect = isImageAspect(step.aspect) ? step.aspect : '4:5';
      compiledSteps.push({
        id: step.id,
        kind: 'image',
        engine: isImageEngine(step.engine) ? step.engine : 'seedream-5.5',
        inputs: stepInputs,
        prompt: promptText,
        params: { aspect },
      });
    } else {
      const aspect: VideoAspect = isVideoAspect(step.aspect) ? step.aspect : '9:16';
      const resolvedVideoEngine = isVideoEngine(step.engine) ? step.engine : 'happywan';
      const spec = videoEngineSpec(resolvedVideoEngine);
      const clampedDuration = Math.max(
        spec.minDurationSeconds,
        Math.min(spec.maxDurationSeconds, Math.round(step.duration ?? 5)),
      );
      compiledSteps.push({
        id: step.id,
        kind: 'video',
        engine: resolvedVideoEngine,
        inputs: stepInputs,
        prompt: promptText,
        params: {
          aspect,
          duration: clampedDuration,
          resolution: step.resolution ?? '720p',
        },
      });
    }

    earlierStepIds.push(step.id);
  }

  const videoSteps = args.workflowSteps.filter((s) => s.kind === 'video');
  const needsSegments =
    videoSteps.length > 1 ||
    hasStitchedAudio ||
    videoSteps.some((s) => s.trimStartSec !== undefined || s.trimEndSec !== undefined);

  let output: Recipe['output'];
  if (args.workflowSteps.every((s) => s.kind === 'image') && args.workflowSteps.length >= 2) {
    output = { frames: compiledSteps.map((s) => s.id) };
  } else if (videoSteps.length > 0 && needsSegments) {
    output = {
      segments: videoSteps.map((s) => ({
        from: s.id,
        ...(s.trimStartSec !== undefined ? { startSeconds: s.trimStartSec } : {}),
        ...(s.trimEndSec !== undefined ? { endSeconds: s.trimEndSec } : {}),
      })),
      ...(hasStitchedAudio
        ? {
            audio: audioSlotName,
            ...(typeof args.outputAudioStartSec === 'number' && args.outputAudioStartSec > 0
              ? { audioStartSeconds: args.outputAudioStartSec }
              : {}),
          }
        : {}),
    };
  } else {
    output = { from: compiledSteps[compiledSteps.length - 1]!.id };
  }

  const candidate: Recipe = {
    version: 2,
    slots,
    steps: compiledSteps,
    output,
  };

  const checked = parseRecipe(candidate, { studio: true });
  if (!checked.ok) {
    const hints = recipeShapeHints(candidate);
    const issueMsgs = checked.issues.map(
      (i) => `${i.code}${i.step ? `(${i.step})` : ''}${i.slot ? `[${i.slot}]` : ''}`,
    );
    return { ok: false, errors: hints.length > 0 ? hints : issueMsgs };
  }

  const first = primaryStep(checked.recipe);
  const rMedium = recipeMedium(checked.recipe);
  const medium: TemplateMedium = rMedium === 'video' ? 'video' : 'image';
  const runtimeSeconds =
    medium === 'video'
      ? (recipeRuntimeSeconds(checked.recipe) ?? (first.kind === 'video' ? first.params.duration : null))
      : null;

  return {
    ok: true,
    recipe: checked.recipe,
    legacyPromptText: legacyPromptText(checked.recipe),
    medium,
    cast: recipeCast(checked.recipe),
    engine: first.engine,
    aspectDefault: first.params.aspect,
    runtimeSeconds,
  };
}

/** Converts an existing `Recipe` v2 object back into editable `CopilotWorkflowStep[]` + asset bindings. */
export function recipeToWorkflowSteps(recipe: Recipe): {
  steps: CopilotWorkflowStep[];
  outputAudioAssetId: string | null;
  outputAudioStartSec: number | null;
  assetIds: string[];
} {
  const segMap = new Map<string, { startSeconds?: number; endSeconds?: number }>();
  if ('segments' in recipe.output) {
    for (const seg of recipe.output.segments) {
      segMap.set(seg.from, seg);
    }
  }
  const outputAudioSlotName = 'segments' in recipe.output ? recipe.output.audio ?? null : null;
  const outputAudioSlot = outputAudioSlotName ? recipe.slots[outputAudioSlotName] : undefined;
  const outputAudioAssetId =
    outputAudioSlot && outputAudioSlot.source === 'creator' && outputAudioSlot.kind === 'audio'
      ? outputAudioSlot.asset
      : null;
  const outputAudioStartSec =
    'segments' in recipe.output && typeof recipe.output.audioStartSeconds === 'number'
      ? recipe.output.audioStartSeconds
      : null;

  const assetIds: string[] = [];
  for (const [slotName, slot] of Object.entries(recipe.slots)) {
    if (slot.source === 'creator' && slotName !== outputAudioSlotName && !assetIds.includes(slot.asset)) {
      assetIds.push(slot.asset);
    }
  }

  const steps: CopilotWorkflowStep[] = recipe.steps.map((step) => {
    const inputAssetIds = step.inputs
      .map((name) => recipe.slots[name])
      .filter((s): s is Extract<RecipeSlot, { source: 'creator' }> => Boolean(s && s.source === 'creator'))
      .map((s) => s.asset);
    const seg = segMap.get(step.id);
    if (step.kind === 'image') {
      return {
        id: step.id,
        kind: 'image',
        engine: step.engine,
        aspect: step.params.aspect,
        prompt: step.prompt,
        inputAssetIds,
      };
    }
    return {
      id: step.id,
      kind: 'video',
      engine: step.engine,
      aspect: step.params.aspect,
      duration: step.params.duration,
      resolution: step.params.resolution,
      prompt: step.prompt,
      inputAssetIds,
      ...(seg?.startSeconds !== undefined ? { trimStartSec: seg.startSeconds } : {}),
      ...(seg?.endSeconds !== undefined ? { trimEndSec: seg.endSeconds } : {}),
    };
  });

  return { steps, outputAudioAssetId, outputAudioStartSec, assetIds };
}

export function normalizeCopilotSlug(raw: string | undefined, fallbackTitle: string | undefined): string | undefined {
  const source = raw?.trim() || fallbackTitle?.trim() || '';
  if (!source) return undefined;
  const slug = slugify(source, 'template');
  return slug.length >= 2 ? slug.slice(0, 120) : undefined;
}

export function validateCopilotDraft(args: {
  draft: TemplateCopilotDraft;
  fallbackMedium?: TemplateMedium;
  fallbackCast?: TemplateCast;
  fallbackEngine?: string | null;
  attachedReferences?: ReadonlyArray<AttachedWorkflowAssetMeta>;
}): CopilotDraftValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const medium = args.draft.medium ?? args.fallbackMedium ?? 'video';
  const cast = args.draft.cast ?? args.fallbackCast ?? 'solo';
  const rawEngine = args.draft.engine ?? args.fallbackEngine ?? 'auto';
  const resolved = resolveAutoTemplateEngine({
    medium,
    selection: rawEngine,
    durationSeconds: args.draft.runtimeSeconds ?? undefined,
    promptHint: args.draft.promptText,
  });
  const engine = resolved.engine;
  const promptText = args.draft.promptText ?? '';
  let promptChars = promptText.length;
  let promptLimitChars = promptCharLimit(engine);

  if (args.draft.workflowSteps && args.draft.workflowSteps.length > 0) {
    const compiled = compileAdminWorkflowToRecipe({
      cast,
      workflowSteps: args.draft.workflowSteps,
      attachedAssets: args.attachedReferences ?? [],
      outputAudioAssetId: args.draft.outputAudioAssetId ?? null,
      outputAudioStartSec: args.draft.outputAudioStartSec ?? null,
    });
    if (!compiled.ok) {
      errors.push(...compiled.errors);
    } else {
      const bypass = cast !== 'pet' ? hasThreePanelFaceBypass(compiled.recipe) : { detected: false, reason: null };
      if (bypass.detected) {
        errors.push('Protagonist templates must feed {{selfie}} directly without 3-panel character sheets or intermediate face portrait steps.');
      }
      const outIds = new Set(outputSteps(compiled.recipe));
      let longest = 0;
      for (const step of compiled.recipe.steps) {
        longest = Math.max(longest, step.prompt.length);
        const stepLimit = promptCharLimit(step.engine);
        if (step.prompt.length > stepLimit) {
          errors.push(`Step ${step.id} exceeds ${stepLimit.toLocaleString('en-US')} characters`);
        }
        const lockCheck = checkLockBlock(step.prompt);
        if (lockCheck.state === 'malformed' || lockCheck.state === 'header_typo') {
          errors.push(`Step ${step.id} Template locks block has syntax errors`);
        }
        const stylingCheck = checkStylingBlock(step.prompt);
        if (stylingCheck.state === 'malformed') {
          errors.push(`Step ${step.id} Template styling block has syntax errors`);
        } else if (stylingCheck.state === 'none' && cast !== 'pet' && outIds.has(step.id)) {
          warnings.push(`Step ${step.id} requires a valid "Template styling:" block before publishing.`);
        }
      }
      promptChars = longest;
      promptLimitChars = promptCharLimit(compiled.engine);
    }
  } else {
    if (promptChars > promptLimitChars) {
      errors.push(`Prompt exceeds ${promptLimitChars.toLocaleString('en-US')} characters (${promptChars})`);
    }

    if (promptText.trim()) {
      const bypass = cast !== 'pet' ? hasThreePanelFaceBypass(promptText) : { detected: false, reason: null };
      if (bypass.detected) {
        errors.push('Protagonist templates must feed {{selfie}} directly without 3-panel character sheets or intermediate face turnaround prompts.');
      }
      const lockCheck = checkLockBlock(promptText);
      if (lockCheck.state === 'malformed' || lockCheck.state === 'header_typo') {
        errors.push(`Template locks block has syntax errors (${lockCheck.problems[0]?.kind ?? lockCheck.state})`);
      }

      const stylingCheck = checkStylingBlock(promptText);
      if (stylingCheck.state === 'malformed') {
        errors.push(`Template styling block has syntax errors (${stylingCheck.problems[0]?.kind ?? 'malformed'})`);
      } else if (stylingCheck.state === 'none' && cast !== 'pet') {
        warnings.push('New person templates require a valid "Template styling:" block before publishing.');
      }
    }

    if (args.attachedReferences && args.attachedReferences.length > 0 && promptText.trim()) {
      const refCheck = validatePromptFixedReferences({
        medium,
        cast,
        engine,
        promptText,
        items: args.attachedReferences,
      });
      errors.push(...refCheck.errors);
      if (refCheck.warnings.length > 0) {
        warnings.push(`Unreferenced attached assets in prompt: ${refCheck.warnings.join(', ')}`);
      }
    }
  }

  const pp: PostProcessSpec | null | undefined = args.draft.postProcessSpec;
  if (pp?.enabled && pp.logo && !STUDIO_REF_ASSET_ID_RE.test(pp.logo.assetId)) {
    errors.push('Invalid post-process logo assetId');
  }
  if (pp?.enabled && pp.audio && !STUDIO_REF_ASSET_ID_RE.test(pp.audio.assetId)) {
    errors.push('Invalid post-process audio assetId');
  }

  return {
    ok: errors.length === 0,
    promptChars,
    promptLimitChars,
    errors,
    warnings,
  };
}
