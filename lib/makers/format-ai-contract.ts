import { z } from 'zod';
import { IMAGE_ASPECTS, VIDEO_ASPECTS, isImageEngine, isVideoEngine } from '@/lib/images/engines';
import { sanitizeMakerPostProcessSpec } from '@/lib/recipes/post-process';
import {
  INTRO_MAX,
  MAX_RECIPE_STEPS,
  MAX_STEP_PROMPT_CHARS,
  MAX_VIDEO_SEGMENTS,
  MIN_STEP_PROMPT_CHARS,
  NOTE_MAX,
  OUTRO_MAX,
  isMakerEngine,
  makerEnginesFor,
} from '@/lib/recipes/schema';
import { PostProcessSpecSchema } from '@/lib/renders/post-process-contract';
import { TEMPLATE_AUDIENCES } from '@/lib/template-look/look';
import { resolveAutoTemplateEngine } from '@/lib/recipes/auto-engine';
import { videoEngineSpec } from '@/lib/video/models';

/**
 * Browser-safe Zod contracts & sanitizer for the Creator Format Studio's AI helpers:
 * - Bilingual title auto-translation (`/api/makers/formats/translate-title`)
 * - AI Workflow Copilot (`/api/makers/formats/copilot`)
 */

export const MAKER_AI_MAX_IMAGES = 4;
export const MAKER_AI_MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAKER_AI_MAX_DOCS = 3;
export const MAKER_AI_MAX_PDF_BYTES = 12 * 1024 * 1024;
export const MAKER_AI_MAX_DOC_CHARS = 24_000;
export const MAKER_AI_MAX_MEDIA = 6;
export const MAKER_AI_MAX_AV_BYTES = 200 * 1024 * 1024;

export const TranslateTitleRequestSchema = z.object({
  text: z.string().trim().min(2).max(120),
});

export const TranslateTitleResponseSchema = z.object({
  titleEn: z.string().trim().min(2).max(120),
  titleKo: z.string().trim().min(1).max(120),
});

export const MakerCopilotStepPatchSchema = z.object({
  kind: z.enum(['image', 'video']),
  engine: z.string().trim().min(1).max(40),
  text: z.string().trim().min(MIN_STEP_PROMPT_CHARS).max(MAX_STEP_PROMPT_CHARS),
  aspect: z.string().trim().min(1).max(16).default('9:16'),
  duration: z.number().int().min(2).max(45).default(10),
  resolution: z.enum(['720p', '1080p']).default('720p'),
  note: z.string().trim().max(NOTE_MAX).optional(),
});
export type MakerCopilotStepPatch = z.infer<typeof MakerCopilotStepPatchSchema>;

export const MakerCopilotPatchSchema = z.object({
  title: z.string().trim().min(3).max(120).optional(),
  titleKo: z.string().trim().min(1).max(120).optional(),
  medium: z.enum(['video', 'image', 'carousel']).optional(),
  look: z.enum(TEMPLATE_AUDIENCES).optional(),
  intro: z.string().trim().max(INTRO_MAX).optional(),
  outro: z.string().trim().max(OUTRO_MAX).optional(),
  steps: z.array(MakerCopilotStepPatchSchema).min(1).max(MAX_RECIPE_STEPS).optional(),
  useStitchedSegments: z.boolean().optional(),
  audioRefIndex: z.number().int().min(1).max(6).nullable().optional(),
  audioStartSeconds: z.number().min(0).max(600).optional(),
  postProcessSpec: PostProcessSpecSchema.nullable().optional(),
});
export type MakerCopilotPatch = z.infer<typeof MakerCopilotPatchSchema>;

export const MakerCopilotReplySchema = z.object({
  assistantMessage: z.string().trim().min(1).max(4000),
  warnings: z.array(z.string().max(240)).max(8).default([]),
  patch: MakerCopilotPatchSchema.nullable().default(null),
});
export type MakerCopilotReply = z.infer<typeof MakerCopilotReplySchema>;

export const MakerCopilotRequestSchema = z.object({
  locale: z.enum(['ko', 'en']).default('ko'),
  modelPreference: z.string().trim().max(40).optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(16_000),
      }),
    )
    .min(1)
    .max(16),
  currentState: z
    .object({
      title: z.string().max(120).optional(),
      titleKo: z.string().max(120).optional(),
      medium: z.enum(['video', 'image', 'carousel']).optional(),
      look: z.enum(TEMPLATE_AUDIENCES).optional(),
      modelPreference: z.string().trim().max(40).optional(),
      steps: z
        .array(
          z.object({
            kind: z.enum(['image', 'video']),
            engine: z.string().max(40),
            text: z.string().max(MAX_STEP_PROMPT_CHARS),
            aspect: z.string().max(16),
            duration: z.number(),
            resolution: z.string(),
          }),
        )
        .max(MAX_RECIPE_STEPS)
        .optional(),
      references: z
        .array(
          z.object({
            index: z.number().int().min(1).max(6),
            kind: z.enum(['image', 'video', 'audio']),
            containsPerson: z.boolean().optional(),
          }),
        )
        .max(6)
        .optional(),
    })
    .optional(),
  attachedImages: z
    .array(
      z.object({
        name: z.string().trim().max(160).optional(),
        mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
        base64: z.string().max(Math.ceil((MAKER_AI_MAX_IMAGE_BYTES * 4) / 3) + 128),
      }),
    )
    .max(MAKER_AI_MAX_IMAGES)
    .optional(),
  attachedDocuments: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(160),
        kind: z.enum(['pdf', 'docx', 'text']),
        mime: z.string().trim().min(1).max(120),
        textContent: z.string().max(MAKER_AI_MAX_DOC_CHARS).optional(),
        base64: z.string().max(Math.ceil((MAKER_AI_MAX_PDF_BYTES * 4) / 3) + 128).optional(),
      }),
    )
    .max(MAKER_AI_MAX_DOCS)
    .optional(),
  attachedMedia: z
    .array(
      z.object({
        assetId: z.string().trim().max(48).optional(),
        name: z.string().trim().min(1).max(160),
        kind: z.enum(['video', 'audio']),
        mime: z.string().trim().min(1).max(80),
        bytes: z.number().int().positive().max(MAKER_AI_MAX_AV_BYTES),
        durationSec: z.number().min(0).max(3600).optional(),
        role: z.enum(['reference', 'example']).optional(),
      }),
    )
    .max(MAKER_AI_MAX_MEDIA)
    .optional(),
});
export type MakerCopilotRequest = z.infer<typeof MakerCopilotRequestSchema>;

/** Clamps any AI-proposed patch strictly to active `MAKER_ENGINE_IDS`, aspects, durations, and safe post-process options. */
export function sanitizeMakerCopilotPatch(
  rawPatch: MakerCopilotPatch | null | undefined,
  referenceCount: number,
  audioIndices: readonly number[] = [],
): MakerCopilotPatch | null {
  if (!rawPatch) return null;
  const defaultImageEngine = makerEnginesFor('image')[0]!;
  const defaultVideoEngine = 'happywan' as const;

  let steps = rawPatch.steps?.map((step) => {
    const requestedAuto = step.engine === 'auto';
    const autoResolved = resolveAutoTemplateEngine({
      medium: step.kind,
      selection: 'auto',
      durationSeconds: step.duration,
      promptHint: step.text,
    }).engine;
    const validKindEngine = requestedAuto
      ? autoResolved
      : isMakerEngine(step.engine) &&
          (step.kind === 'image' ? isImageEngine(step.engine) : isVideoEngine(step.engine))
        ? step.engine
        : step.kind === 'image'
          ? defaultImageEngine
          : defaultVideoEngine;

    if (step.kind === 'image') {
      const aspect = (IMAGE_ASPECTS as readonly string[]).includes(step.aspect) ? step.aspect : '4:5';
      return {
        kind: 'image' as const,
        engine: validKindEngine,
        text: step.text.slice(0, MAX_STEP_PROMPT_CHARS),
        aspect,
        duration: 10,
        resolution: '720p' as const,
        ...(step.note ? { note: step.note } : {}),
      };
    }

    const spec = isVideoEngine(validKindEngine) ? videoEngineSpec(validKindEngine) : null;
    const aspect =
      spec?.aspects && !spec.aspects.includes(step.aspect as (typeof VIDEO_ASPECTS)[number])
        ? spec.aspects[0]!
        : (VIDEO_ASPECTS as readonly string[]).includes(step.aspect)
          ? step.aspect
          : '9:16';
    const minDur = spec?.minDurationSeconds ?? 4;
    const maxDur = spec?.maxDurationSeconds ?? 30;
    const duration = Math.max(minDur, Math.min(maxDur, Math.round(step.duration)));
    const allowedRes = spec?.resolutions.filter((r): r is '720p' | '1080p' => r === '720p' || r === '1080p') ?? ['720p'];
    const resolution = allowedRes.includes(step.resolution) ? step.resolution : allowedRes[0]!;

    return {
      kind: 'video' as const,
      engine: validKindEngine,
      text: step.text.slice(0, MAX_STEP_PROMPT_CHARS),
      aspect,
      duration,
      resolution,
      ...(step.note ? { note: step.note } : {}),
    };
  });

  if (steps && rawPatch.medium === 'video') {
    const videoCount = steps.filter((s) => s.kind === 'video').length;
    if (videoCount > MAX_VIDEO_SEGMENTS) {
      let seenVideos = 0;
      steps = steps.filter((s) => (s.kind === 'video' ? ++seenVideos <= MAX_VIDEO_SEGMENTS : true));
    }
  }

  const audioRefIndex =
    rawPatch.audioRefIndex &&
    rawPatch.audioRefIndex >= 1 &&
    rawPatch.audioRefIndex <= referenceCount &&
    audioIndices.includes(rawPatch.audioRefIndex)
      ? rawPatch.audioRefIndex
      : null;

  const postProcessSpec =
    rawPatch.postProcessSpec === undefined ? undefined : sanitizeMakerPostProcessSpec(rawPatch.postProcessSpec);

  return {
    ...(rawPatch.title ? { title: rawPatch.title } : {}),
    ...(rawPatch.titleKo ? { titleKo: rawPatch.titleKo } : {}),
    ...(rawPatch.medium ? { medium: rawPatch.medium } : {}),
    ...(rawPatch.look ? { look: rawPatch.look } : {}),
    ...(rawPatch.intro !== undefined ? { intro: rawPatch.intro } : {}),
    ...(rawPatch.outro !== undefined ? { outro: rawPatch.outro } : {}),
    ...(steps?.length ? { steps } : {}),
    ...(rawPatch.useStitchedSegments !== undefined ? { useStitchedSegments: rawPatch.useStitchedSegments } : {}),
    ...(rawPatch.audioRefIndex !== undefined ? { audioRefIndex } : {}),
    ...(audioRefIndex && rawPatch.audioStartSeconds !== undefined
      ? { audioStartSeconds: Math.max(0, Math.min(600, rawPatch.audioStartSeconds)) }
      : {}),
    ...(postProcessSpec !== undefined ? { postProcessSpec } : {}),
  };
}
