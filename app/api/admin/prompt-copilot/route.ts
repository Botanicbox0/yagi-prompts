import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth/viewer';
import { callGeminiJson, inlinePart, studioGeminiConfig, type GeminiPart } from '@/lib/brand-studio/enhancer/gemini';
import {
  TEMPLATE_COPILOT_MAX_IMAGE_BYTES,
  TEMPLATE_COPILOT_MAX_IMAGES,
} from '@/lib/admin/template-copilot-limits';
import {
  TemplateCopilotReplySchema,
  normalizeCopilotSlug,
  validateCopilotDraft,
} from '@/lib/admin/template-copilot-contract';
import { ADMIN_SOTA_GUIDELINES_TEXT } from '@/lib/admin/mcp-server';
import { TEMPLATE_CASTS, TEMPLATE_MEDIA, USE_CASES } from '@/lib/prompts/schemas';
import { TEMPLATE_AUDIENCES } from '@/lib/template-look/look';
import { STUDIO_REF_KINDS, STUDIO_REF_ROLES } from '@/lib/renders/studio-reference-contract';
import {
  POST_PROCESS_AUDIO_LOUDNESS,
  POST_PROCESS_AUDIO_MODES,
  POST_PROCESS_LOGO_POSITIONS,
  POST_PROCESS_LOGO_TIMINGS,
  POST_PROCESS_OVERLAY_POSITIONS,
  POST_PROCESS_SUBTITLE_ANIMATIONS,
  POST_PROCESS_SUBTITLE_POSITIONS,
  POST_PROCESS_SUBTITLE_STYLES,
} from '@/lib/renders/post-process-contract';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
} as const;

const CopilotRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(6000),
      }),
    )
    .min(1)
    .max(20),
  currentForm: z
    .object({
      title: z.string().max(160).optional(),
      titleKo: z.string().max(160).optional(),
      slug: z.string().max(120).optional(),
      medium: z.enum(TEMPLATE_MEDIA).optional(),
      cast: z.enum(TEMPLATE_CASTS).optional(),
      engine: z.string().max(60).nullable().optional(),
      aspectDefault: z.string().max(16).nullable().optional(),
      runtimeSeconds: z.number().nullable().optional(),
      promptText: z.string().max(40_000).optional(),
    })
    .optional(),
  attachedReferences: z
    .array(
      z.object({
        assetId: z.string().max(60),
        kind: z.enum(STUDIO_REF_KINDS),
        role: z.enum(STUDIO_REF_ROLES),
        label: z.string().max(120),
        durationSeconds: z.number().nullable().optional(),
      }),
    )
    .max(8)
    .optional(),
  attachedImages: z
    .array(
      z.object({
        mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
        base64: z.string().max(Math.ceil((TEMPLATE_COPILOT_MAX_IMAGE_BYTES * 4) / 3) + 64),
      }),
    )
    .max(TEMPLATE_COPILOT_MAX_IMAGES)
    .optional(),
});

const GEMINI_COPILOT_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['assistantMessage', 'warnings'],
  properties: {
    assistantMessage: { type: 'string' },
    warnings: { type: 'array', items: { type: 'string' } },
    draft: {
      type: 'object',
      nullable: true,
      properties: {
        title: { type: 'string' },
        titleKo: { type: 'string' },
        slug: { type: 'string' },
        medium: { type: 'string', enum: [...TEMPLATE_MEDIA] },
        cast: { type: 'string', enum: [...TEMPLATE_CASTS] },
        engine: { type: 'string' },
        aspectDefault: { type: 'string' },
        runtimeSeconds: { type: 'integer' },
        useCase: { type: 'array', items: { type: 'string', enum: [...USE_CASES] } },
        look: { type: 'string', enum: [...TEMPLATE_AUDIENCES] },
        promptText: { type: 'string' },
        processMd: { type: 'string' },
        processMdKo: { type: 'string' },
        suggestedPriceKrw: { type: 'integer' },
        suggestedPriceCents: { type: 'integer' },
        postProcessSpec: {
          type: 'object',
          nullable: true,
          properties: {
            version: { type: 'integer' },
            enabled: { type: 'boolean' },
            renderer: { type: 'string', enum: ['ffmpeg', 'hyperframes'] },
            letterboxBlack: { type: 'boolean' },
            audioLoudness: { type: 'string', enum: [...POST_PROCESS_AUDIO_LOUDNESS] },
            logo: {
              type: 'object',
              nullable: true,
              properties: {
                assetId: { type: 'string' },
                position: { type: 'string', enum: [...POST_PROCESS_LOGO_POSITIONS] },
                widthPct: { type: 'number' },
                opacity: { type: 'number' },
                timing: { type: 'string', enum: [...POST_PROCESS_LOGO_TIMINGS] },
                endingSeconds: { type: 'number' },
              },
            },
            overlays: {
              type: 'array',
              items: {
                type: 'object',
                required: ['id', 'assetId'],
                properties: {
                  id: { type: 'string' },
                  assetId: { type: 'string' },
                  position: { type: 'string', enum: [...POST_PROCESS_OVERLAY_POSITIONS] },
                  widthPct: { type: 'number' },
                  x: { type: 'number' },
                  y: { type: 'number' },
                  opacity: { type: 'number' },
                  timing: { type: 'string', enum: [...POST_PROCESS_LOGO_TIMINGS] },
                  endingSeconds: { type: 'number' },
                  startSec: { type: 'number' },
                  endSec: { type: 'number' },
                },
              },
            },
            audio: {
              type: 'object',
              nullable: true,
              properties: {
                assetId: { type: 'string' },
                mode: { type: 'string', enum: [...POST_PROCESS_AUDIO_MODES] },
                volume: { type: 'number' },
                sourceVolume: { type: 'number' },
                startSec: { type: 'number' },
              },
            },
            userInputs: {
              type: 'array',
              items: {
                type: 'object',
                required: ['key', 'labelKo', 'labelEn'],
                properties: {
                  key: { type: 'string' },
                  labelKo: { type: 'string' },
                  labelEn: { type: 'string' },
                  placeholderKo: { type: 'string' },
                  placeholderEn: { type: 'string' },
                  required: { type: 'boolean' },
                  maxLength: { type: 'integer' },
                  defaultValue: { type: 'string' },
                },
              },
            },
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
                  x: { type: 'number' },
                  y: { type: 'number' },
                  widthPct: { type: 'number' },
                  fontSize: { type: 'integer' },
                  color: { type: 'string' },
                  backgroundColor: { type: 'string', nullable: true },
                },
              },
            },
          },
        },
      },
    },
  },
};

function notFound(): NextResponse {
  return new NextResponse(null, { status: 404, headers: HEADERS });
}

function sameOrigin(request: NextRequest): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin' || site === 'none';
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  try {
    return new URL(origin).host === request.headers.get('host');
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    await requireAdmin();
  } catch {
    return notFound();
  }
  if (!sameOrigin(request)) return notFound();

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ ok: false, code: 'invalid' }, { status: 400, headers: HEADERS });
  }

  const parsed = CopilotRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, code: 'invalid', detail: parsed.error.issues[0]?.message ?? 'invalid payload' },
      { status: 400, headers: HEADERS },
    );
  }

  const config = studioGeminiConfig(process.env);
  if (!config) {
    return NextResponse.json(
      {
        ok: false,
        code: 'api_key_missing',
        message: 'GEMINI_API_KEY is not configured. Use Local Admin MCP or set GEMINI_API_KEY on Vercel.',
      },
      { status: 200, headers: HEADERS },
    );
  }

  const parts: GeminiPart[] = [
    {
      text: JSON.stringify({
        currentForm: parsed.data.currentForm ?? {},
        attachedReferences: parsed.data.attachedReferences ?? [],
        conversation: parsed.data.messages,
      }),
    },
  ];
  for (const img of parsed.data.attachedImages ?? []) {
    const cleaned = img.base64.replace(/^data:[^;]+;base64,/i, '');
    const bytes = new Uint8Array(Buffer.from(cleaned, 'base64'));
    if (bytes.byteLength > 0 && bytes.byteLength <= TEMPLATE_COPILOT_MAX_IMAGE_BYTES) {
      parts.push(inlinePart(bytes, img.mime));
    }
  }

  const system = [
    'You are the TWINGS Admin Template Copilot helping internal operators prepare high-converting TWINGS templates.',
    'Always reply in crisp Korean inside `assistantMessage` and output structured English prompts inside `draft.promptText`.',
    'If the operator asks a question only, set `draft` to null. When generating or updating a template, populate `draft` completely so one-click form auto-fill works.',
    ADMIN_SOTA_GUIDELINES_TEXT,
  ].join('\n\n');

  try {
    const rawReply = await callGeminiJson(config, globalThis.fetch, {
      system,
      parts,
      schema: GEMINI_COPILOT_RESPONSE_SCHEMA,
      thinking: 'HIGH',
      timeoutMs: 45_000,
    });
    const checkedReply = TemplateCopilotReplySchema.safeParse(rawReply);
    if (!checkedReply.success) {
      return NextResponse.json(
        { ok: false, code: 'provider_error', detail: 'Malformed assistant draft response' },
        { status: 200, headers: HEADERS },
      );
    }

    const reply = checkedReply.data;
    if (reply.draft && !reply.draft.slug) {
      reply.draft.slug = normalizeCopilotSlug(reply.draft.slug, reply.draft.title);
    }

    const validation = reply.draft
      ? validateCopilotDraft({
          draft: reply.draft,
          fallbackMedium: parsed.data.currentForm?.medium,
          fallbackCast: parsed.data.currentForm?.cast,
          fallbackEngine: parsed.data.currentForm?.engine ?? null,
          attachedReferences: parsed.data.attachedReferences,
        })
      : null;

    return NextResponse.json(
      {
        ok: true,
        mode: 'gemini_api',
        model: config.model,
        reply,
        validation,
      },
      { headers: HEADERS },
    );
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        code: 'provider_error',
        detail: error instanceof Error ? error.message.slice(0, 200) : 'provider_error',
      },
      { status: 200, headers: HEADERS },
    );
  }
}
