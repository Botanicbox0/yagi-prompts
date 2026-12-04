import { z } from 'zod';
import { SEEDANCE_25_PROMPT_CHARS } from '@/lib/engines/prompt-limits';
import { TEMPLATE_CASTS, TEMPLATE_MEDIA, USE_CASES, slugify, type TemplateCast, type TemplateMedium } from '@/lib/prompts/schemas';
import { TEMPLATE_AUDIENCES } from '@/lib/template-look/look';
import { checkLockBlock } from '@/lib/template-director/locks';
import { checkStylingBlock } from '@/lib/template-director/styling';
import { PostProcessSpecSchema, type PostProcessSpec } from '@/lib/renders/post-process-contract';
import {
  STUDIO_REF_ASSET_ID_RE,
  validatePromptFixedReferences,
  type StudioRefKind,
  type StudioRefRole,
} from '@/lib/renders/studio-reference-contract';

/**
 * Browser-safe schemas and SOTA validators for the Admin Template AI Copilot
 * (both local Admin MCP drafts and the right-sidebar Gemini 4 Hydrogen assistant).
 */

export const TemplateCopilotDraftSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  titleKo: z.string().trim().min(1).max(160).optional(),
  slug: z.string().trim().min(2).max(120).optional(),
  medium: z.enum(TEMPLATE_MEDIA).optional(),
  cast: z.enum(TEMPLATE_CASTS).optional(),
  engine: z.string().trim().min(1).max(60).optional(),
  aspectDefault: z.string().trim().min(1).max(16).optional(),
  runtimeSeconds: z.number().int().min(4).max(30).nullable().optional(),
  useCase: z.array(z.enum(USE_CASES)).max(4).optional(),
  look: z.enum(TEMPLATE_AUDIENCES).optional(),
  promptText: z.string().min(10).max(40_000).optional(),
  processMd: z.string().max(400_000).nullable().optional(),
  processMdKo: z.string().max(400_000).nullable().optional(),
  suggestedPriceKrw: z.number().int().min(0).max(500_000).optional(),
  suggestedPriceCents: z.number().int().min(0).max(50_000).optional(),
  fixedReferenceIds: z.array(z.string().regex(STUDIO_REF_ASSET_ID_RE)).max(8).optional(),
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
  attachedReferences?: ReadonlyArray<{
    assetId: string;
    kind: StudioRefKind;
    role: StudioRefRole;
    label: string;
    containsPerson?: boolean;
    durationSeconds?: number | null;
  }>;
}): CopilotDraftValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const medium = args.draft.medium ?? args.fallbackMedium ?? 'video';
  const cast = args.draft.cast ?? args.fallbackCast ?? 'solo';
  const engine = args.draft.engine ?? args.fallbackEngine ?? null;
  const promptText = args.draft.promptText ?? '';
  const promptChars = promptText.length;

  if (promptChars > SEEDANCE_25_PROMPT_CHARS) {
    errors.push(`Prompt exceeds ${SEEDANCE_25_PROMPT_CHARS.toLocaleString('en-US')} characters (${promptChars})`);
  }

  if (promptText.trim()) {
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

  const pp: PostProcessSpec | null | undefined = args.draft.postProcessSpec;
  if (pp?.enabled) {
    if (pp.logo && !STUDIO_REF_ASSET_ID_RE.test(pp.logo.assetId)) {
      errors.push('Invalid post-process logo assetId');
    }
    for (const ov of pp.overlays ?? []) {
      if (!STUDIO_REF_ASSET_ID_RE.test(ov.assetId)) {
        errors.push(`Invalid post-process overlay assetId (${ov.id})`);
      }
    }
    if (pp.audio && !STUDIO_REF_ASSET_ID_RE.test(pp.audio.assetId)) {
      errors.push('Invalid post-process audio assetId');
    }
    const declaredKeys = new Set((pp.userInputs ?? []).map((u) => u.key));
    for (const sub of pp.subtitles ?? []) {
      for (const match of sub.text.matchAll(/\{\{\s*([a-z][a-z0-9_]{0,23})\s*\}\}/g)) {
        if (!declaredKeys.has(match[1]!)) {
          errors.push(`Post-process subtitle "${sub.id}" references undeclared variable {{${match[1]}}}`);
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    promptChars,
    promptLimitChars: SEEDANCE_25_PROMPT_CHARS,
    errors,
    warnings,
  };
}
