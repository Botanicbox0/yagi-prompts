import type { SqlRunner } from '@/lib/db/sql-runner';
import { callGeminiJson, inlinePart, studioGeminiConfig, type GeminiPart } from '@/lib/brand-studio/enhancer/gemini';
import { IMAGE_ASPECTS, VIDEO_ASPECTS } from '@/lib/images/engines';
import { MAKER_ENGINE_IDS } from '@/lib/recipes/schema';
import {
  POST_PROCESS_AUDIO_LOUDNESS,
  POST_PROCESS_SUBTITLE_ANIMATIONS,
  POST_PROCESS_SUBTITLE_POSITIONS,
  POST_PROCESS_SUBTITLE_STYLES,
} from '@/lib/renders/post-process-contract';
import { TEMPLATE_AUDIENCES } from '@/lib/template-look/look';
import {
  MAKER_AI_MAX_IMAGE_BYTES,
  MakerCopilotReplySchema,
  TranslateTitleResponseSchema,
  sanitizeMakerCopilotPatch,
  type MakerCopilotReply,
  type MakerCopilotRequest,
} from './format-ai-contract';
import {
  MakerPostCopilotReplySchema,
  sanitizeMakerPostPatch,
  type MakerPostCopilotReply,
  type MakerPostCopilotRequest,
} from './post-ai-contract';

const MAKER_AI_HOURLY_LIMIT = 60;

/** Single Gemini gateway site for Creator Format Studio AI calls (`tests/ai-guard/inventory.ts`). */
async function runMakerFormatGemini(request: {
  system: string;
  parts: GeminiPart[];
  schema: Record<string, unknown>;
  thinking: 'LOW' | 'HIGH';
  timeoutMs: number;
}): Promise<{ ok: true; data: unknown; model: string } | { ok: false; code: 'api_key_missing' | 'provider_error'; detail?: string }> {
  const config = studioGeminiConfig(process.env);
  if (!config) return { ok: false, code: 'api_key_missing' };
  try {
    const data = await callGeminiJson(config, globalThis.fetch, request);
    return { ok: true, data, model: config.model };
  } catch (error) {
    return {
      ok: false,
      code: 'provider_error',
      detail: error instanceof Error ? error.message.slice(0, 180) : 'provider_error',
    };
  }
}

export async function enforceMakerAiRateLimit(sql: SqlRunner, userId: string): Promise<boolean> {
  const { rows } = await sql.query<{ hits: number }>(
    `insert into platform_rate_limits(user_id, window_start, hits)
     values($1, date_trunc('hour', now()), 1)
     on conflict(user_id, window_start) do update
       set hits = platform_rate_limits.hits + 1
     where platform_rate_limits.hits < $2
     returning hits`,
    [userId, MAKER_AI_HOURLY_LIMIT],
  );
  await sql
    .query("delete from platform_rate_limits where user_id=$1 and window_start<now()-interval '2 hours'", [userId])
    .catch(() => undefined);
  return rows.length > 0;
}

const TRANSLATE_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['titleEn', 'titleKo'],
  properties: {
    titleEn: { type: 'string' },
    titleKo: { type: 'string' },
  },
};

export async function translateFormatTitle(
  text: string,
): Promise<
  | { ok: true; titleEn: string; titleKo: string; detectedLanguage: 'ko' | 'en' }
  | { ok: false; code: 'api_key_missing' | 'provider_error'; detectedLanguage: 'ko' | 'en' }
> {
  const trimmed = text.trim();
  const detectedLanguage: 'ko' | 'en' = /[가-힣]/.test(trimmed) ? 'ko' : 'en';
  const system = [
    'You are a bilingual fashion/entertainment editorial copywriter for TWINGS.',
    'Translate or adapt a template title naturally between Korean and English.',
    'Keep the counterpart concise (3 to 60 characters), vivid, and natural to human readers—no literal machine phrasing, quotes, or brackets.',
    'If the input is Korean, keep `titleKo` faithful to the input and produce a crisp editorial `titleEn`.',
    'If the input is English, keep `titleEn` faithful to the input and produce a natural Korean `titleKo`.',
  ].join('\n');

  const res = await runMakerFormatGemini({
    system,
    parts: [{ text: JSON.stringify({ inputTitle: trimmed, detectedLanguage }) }],
    schema: TRANSLATE_RESPONSE_SCHEMA,
    thinking: 'LOW',
    timeoutMs: 12_000,
  });
  if (!res.ok) return { ok: false, code: res.code, detectedLanguage };

  const checked = TranslateTitleResponseSchema.safeParse(res.data);
  if (!checked.success) return { ok: false, code: 'provider_error', detectedLanguage };
  return {
    ok: true,
    titleEn: detectedLanguage === 'en' ? trimmed : checked.data.titleEn,
    titleKo: detectedLanguage === 'ko' ? trimmed : checked.data.titleKo,
    detectedLanguage,
  };
}

const COPILOT_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['assistantMessage', 'warnings'],
  properties: {
    assistantMessage: { type: 'string' },
    warnings: { type: 'array', items: { type: 'string' } },
    patch: {
      type: 'object',
      nullable: true,
      properties: {
        mode: { type: 'string', enum: ['append', 'replace'] },
        title: { type: 'string' },
        titleKo: { type: 'string' },
        medium: { type: 'string', enum: ['video', 'image', 'carousel'] },
        look: { type: 'string', enum: [...TEMPLATE_AUDIENCES] },
        intro: { type: 'string' },
        outro: { type: 'string' },
        useStitchedSegments: { type: 'boolean' },
        audioRefIndex: { type: 'integer', nullable: true },
        audioStartSeconds: { type: 'number' },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            required: ['kind', 'engine', 'text', 'aspect', 'duration', 'resolution'],
            properties: {
              kind: { type: 'string', enum: ['image', 'video'] },
              engine: { type: 'string', enum: [...MAKER_ENGINE_IDS] },
              text: { type: 'string' },
              aspect: { type: 'string' },
              duration: { type: 'integer' },
              resolution: { type: 'string', enum: ['720p', '1080p'] },
              note: { type: 'string' },
            },
          },
        },
        postProcessSpec: {
          type: 'object',
          nullable: true,
          properties: {
            version: { type: 'integer' },
            enabled: { type: 'boolean' },
            renderer: { type: 'string', enum: ['ffmpeg'] },
            letterboxBlack: { type: 'boolean' },
            audioLoudness: { type: 'string', enum: [...POST_PROCESS_AUDIO_LOUDNESS] },
            subtitles: {
              type: 'array',
              items: {
                type: 'object',
                required: ['id', 'text', 'startSec', 'endSec'],
                properties: {
                  id: { type: 'string' },
                  text: { type: 'string' },
                  startSec: { type: 'number' },
                  endSec: { type: 'number' },
                  position: { type: 'string', enum: [...POST_PROCESS_SUBTITLE_POSITIONS] },
                  style: { type: 'string', enum: [...POST_PROCESS_SUBTITLE_STYLES] },
                  animation: { type: 'string', enum: [...POST_PROCESS_SUBTITLE_ANIMATIONS] },
                },
              },
            },
          },
        },
      },
    },
  },
};

export async function assistMakerWorkflow(
  request: MakerCopilotRequest,
): Promise<
  | { ok: true; model: string; reply: MakerCopilotReply }
  | { ok: false; code: 'api_key_missing' | 'provider_error'; detail?: string }
> {
  const tokenSelfie = request.locale === 'ko' ? '[내 사진]' : '[My photo]';
  const tokenRefFmt = request.locale === 'ko' ? '[참조 N]' : '[Reference N]';
  const tokenStepFmt = request.locale === 'ko' ? '[N단계 결과]' : '[Step N result]';
  const refs = request.currentState?.references ?? [];
  const audioIndices = refs.filter((r) => r.kind === 'audio').map((r) => r.index);

  const system = [
    'You are the TWINGS Creator Studio Copilot helping creators structure image/video templates.',
    `Reply warmly and concisely in ${request.locale === 'ko' ? 'natural Korean' : 'natural English'} inside \`assistantMessage\`. Never mention internal terms like JSON, Schema, Cloud Run, FFmpeg, R2, or raw handlebars \`{{...}}\`.`,
    `ALWAYS write human placeholder tokens inside step prompts (\`patch.steps[].text\`):`,
    `- Customer face/identity token: \`${tokenSelfie}\` (every final result must carry ${tokenSelfie}, directly or via an earlier image step).`,
    `- Uploaded reference files (in order 1..N): \`${tokenRefFmt}\` (e.g. [참조 1] or [Reference 1]). Only reference indices present in \`currentState.references\` (non-audio for visual steps).`,
    `- Output of an earlier image step (1..M): \`${tokenStepFmt}\`. Never feed a video step into another step.`,
    `Allowed engines (${MAKER_ENGINE_IDS.join(', ')}):`,
    `- Image: gpt-image-2.5-flare, gpt-image-2, seedream-5.5, seedream-5.0-lite (aspects: ${IMAGE_ASPECTS.join(', ')}; max 8,000 chars).`,
    `- Video: seedance-2.5 (4–30s, 720p/1080p, max 20,000 chars per clip), seedance-2.0 (4–15s, 720p, max 8,000 chars) (aspects: ${VIDEO_ASPECTS.join(', ')}).`,
    'For multi-clip stitched video workflows, output multiple `video` steps in sequence, set `patch.useStitchedSegments: true`, and if an audio reference exists in `references` you may bind `patch.audioRefIndex`.',
    'Never include company logos or HTML in `postProcessSpec` (only `letterboxBlack`, `audioLoudness`, and safe-zone `subtitles` with `renderer: "ffmpeg"`).',
    'If the user only asks a question without wanting form edits, set `patch: null`. When generating or improving prompts/workflow, populate `patch` so one-click apply fills the studio form.',
  ].join('\n');

  const parts: GeminiPart[] = [
    {
      text: JSON.stringify({
        currentState: request.currentState ?? {},
        conversation: request.messages,
      }),
    },
  ];
  for (const img of request.attachedImages ?? []) {
    const cleaned = img.base64.replace(/^data:[^;]+;base64,/i, '');
    const bytes = new Uint8Array(Buffer.from(cleaned, 'base64'));
    if (bytes.byteLength > 0 && bytes.byteLength <= MAKER_AI_MAX_IMAGE_BYTES) {
      parts.push(inlinePart(bytes, img.mime));
    }
  }

  const res = await runMakerFormatGemini({
    system,
    parts,
    schema: COPILOT_RESPONSE_SCHEMA,
    thinking: 'HIGH',
    timeoutMs: 40_000,
  });
  if (!res.ok) return res;

  const checked = MakerCopilotReplySchema.safeParse(res.data);
  if (!checked.success) return { ok: false, code: 'provider_error', detail: 'Malformed copilot reply' };

  const sanitizedPatch = sanitizeMakerCopilotPatch(checked.data.patch, refs.length, audioIndices);
  return {
    ok: true,
    model: res.model,
    reply: {
      assistantMessage: checked.data.assistantMessage,
      warnings: checked.data.warnings,
      patch: sanitizedPatch,
    },
  };
}

const POST_COPILOT_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['assistantMessage'],
  properties: {
    assistantMessage: { type: 'string' },
    patch: {
      type: 'object',
      nullable: true,
      properties: {
        mode: { type: 'string', enum: ['append', 'replace'] },
        title: { type: 'string' },
        summary: { type: 'string' },
        coverWorkId: { type: 'string', nullable: true },
        blocks: {
          type: 'array',
          items: {
            type: 'object',
            required: ['type'],
            properties: {
              type: { type: 'string', enum: ['heading', 'text', 'list', 'media', 'prompt', 'template'] },
              text: { type: 'string' },
              items: { type: 'array', items: { type: 'string' } },
              workId: { type: 'string' },
              caption: { type: 'string' },
              title: { type: 'string' },
              kind: { type: 'string', enum: ['image', 'video'] },
              meta: { type: 'string' },
              prompt: { type: 'string' },
              note: { type: 'string' },
              slug: { type: 'string' },
            },
          },
        },
      },
    },
  },
};

/**
 * Reuses `runMakerFormatGemini` so all Creator Format / Post Studio Gemini calls share one
 * single-site gateway (`tests/ai-guard/inventory.ts`).
 */
export async function assistMakerBlogPost(
  request: MakerPostCopilotRequest,
  options?: {
    allowedWorkIds?: ReadonlySet<string>;
    allowedTemplateSlugs?: ReadonlySet<string>;
  },
): Promise<
  | { ok: true; model: string; reply: MakerPostCopilotReply }
  | { ok: false; code: 'api_key_missing' | 'provider_error'; detail?: string }
> {
  const workIds = options?.allowedWorkIds ?? new Set(request.works.map((w) => w.id));
  const templateSlugs = options?.allowedTemplateSlugs ?? new Set(request.templates.map((t) => t.slug));

  const system = [
    'You are the TWINGS Community Blog Writing Assistant helping creators draft authentic making notes.',
    `Write \`assistantMessage\` and draft text cleanly in natural, human ${request.locale === 'ko' ? 'Korean' : 'English'}—clear, specific, and free of hype adjectives or robotic transitions.`,
    'You may freely name AI models or creative workflows inside post blocks (`text`, `heading`, `list`, `media`, `prompt`) when helpful.',
    'ONLY use exact `workId` values from the provided `works` list for `coverWorkId` and `media` blocks.',
    'ONLY use exact `slug` values from the provided `templates` list for `template` blocks, and when templates exist, prefer placing the linked `template` card near the bottom of `blocks` so readers can make it immediately.',
    'Inspect `draft.blocks` before proposing `patch`: when adding new sections or a template card onto an existing draft, set `patch.mode: "append"` and return ONLY the new blocks to add; use `patch.mode: "replace"` only when authoring an initial draft or explicitly rewriting all blocks.',
    'If the user only asks a short question with no draft changes requested, set `patch: null`.',
  ].join('\n');

  const res = await runMakerFormatGemini({
    system,
    parts: [
      {
        text: JSON.stringify({
          draft: request.draft,
          works: request.works,
          templates: request.templates,
          history: request.history,
          instruction: request.instruction,
        }),
      },
    ],
    schema: POST_COPILOT_RESPONSE_SCHEMA,
    thinking: 'LOW',
    timeoutMs: 30_000,
  });
  if (!res.ok) return res;

  const checked = MakerPostCopilotReplySchema.safeParse(res.data);
  if (!checked.success) return { ok: false, code: 'provider_error', detail: 'Malformed post copilot reply' };

  return {
    ok: true,
    model: res.model,
    reply: {
      assistantMessage: checked.data.assistantMessage,
      patch: sanitizeMakerPostPatch(checked.data.patch, workIds, templateSlugs),
    },
  };
}
