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
  compileAdminWorkflowToRecipe,
  normalizeCopilotSlug,
  validateCopilotDraft,
} from '@/lib/admin/template-copilot-contract';
import { ADMIN_SOTA_GUIDELINES_TEXT } from '@/lib/admin/mcp-server';
import { centsForKrw } from '@/lib/recipes/pricing';
import { computeAutoTemplatePrices } from '@/lib/twings/auto-price';
import { TEMPLATE_CASTS, TEMPLATE_MEDIA, USE_CASES } from '@/lib/prompts/schemas';
import { TEMPLATE_AUDIENCES } from '@/lib/template-look/look';
import {
  STUDIO_REF_KINDS,
  STUDIO_REF_MAX_ATTACHED,
  STUDIO_REF_ROLES,
  totalReferenceVideoSeconds,
} from '@/lib/renders/studio-reference-contract';
import {
  POST_PROCESS_AUDIO_LOUDNESS,
  POST_PROCESS_AUDIO_MODES,
  POST_PROCESS_LOGO_POSITIONS,
  POST_PROCESS_LOGO_TIMINGS,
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
    .max(STUDIO_REF_MAX_ATTACHED)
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
        suggestedPrice1080Krw: { type: 'integer' },
        suggestedPrice1080Cents: { type: 'integer' },
        fixedReferenceIds: { type: 'array', items: { type: 'string' } },
        outputAudioAssetId: { type: 'string', nullable: true },
        outputAudioStartSec: { type: 'number', nullable: true },
        workflowSteps: {
          type: 'array',
          nullable: true,
          items: {
            type: 'object',
            required: ['id', 'kind', 'engine', 'aspect', 'prompt', 'inputAssetIds'],
            properties: {
              id: { type: 'string' },
              kind: { type: 'string', enum: ['image', 'video'] },
              engine: { type: 'string' },
              aspect: { type: 'string' },
              duration: { type: 'integer' },
              resolution: { type: 'string', enum: ['720p', '1080p'] },
              prompt: { type: 'string' },
              inputAssetIds: { type: 'array', items: { type: 'string' } },
              trimStartSec: { type: 'number' },
              trimEndSec: { type: 'number' },
            },
          },
        },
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
            audio: {
              type: 'object',
              nullable: true,
              properties: {
                assetId: { type: 'string' },
                mode: { type: 'string', enum: [...POST_PROCESS_AUDIO_MODES] },
                volume: { type: 'number' },
                originalVolume: { type: 'number' },
                startSec: { type: 'number' },
                fadeOutSec: { type: 'number' },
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
    'You are the TWINGS Chat-First Workflow Architect helping internal operators build high-converting TWINGS templates.',
    'Always reply in crisp Korean inside `assistantMessage` and output structured English prompts inside `draft.promptText` (or per-step `workflowSteps[].prompt`).',
    'Direct-Selfie & Engine Auto Policy: default video templates to `happywan` (native 2–45s; use multi-clip recipe only when exceeding 45s) and image templates to `seedream-5.5` (or `gpt-image-2.6-flare` for posters/typography). Always feed raw customer `{{selfie}}` directly into the main/final generation step; NEVER construct 3-panel character turnaround sheets or intermediate face-portrait Seedream steps of `{{selfie}}`.',
    'Wardrobe / Garment Reference Policy (2 Approved Paths ONLY): (A) Person-Free 2-Panel Garment Sheet — when an uploaded outfit photo includes a model or messy backdrop, generate a `nano-banana-3` (`16:9`, default; or `seedream-5.5`) image step reading ONLY `@Image2` (NO `{{selfie}}`) to output a clean studio Front (left) + Back (right) garment sheet with zero person/face/hair/mannequin, then pass `{{selfie}}` + `@Step1` to HappyWan/Seedance; OR (B) Zero-Gen Grey-Masked Ref — attach the outfit image directly ONLY after masking the model face and hair with solid `#808080` grey so no duplicate face or hair leaks into video.',
    'Light-Adaptive Matte-Satin Skin Law: preserve natural face bone structure, skin tone, hairline/bangs state, and micro-pores without unprompted rosy blush, artificial whitening, or cyan/neon spill onto skin. Tailor silhouette and wardrobe cues when `look` is `female`, `male`, or `any`.',
    'You can use all attached reference handles (`ast_...` for images up to 9 refs per cut / 24 total, videos 2-30s <=50MB, audio/BGM <=120s <=50MB, transparent PNG logos).',
    'Choose Single-Cut (`draft.promptText` + `draft.fixedReferenceIds` + optional `draft.postProcessSpec.audio` for BGM replace/mix) OR Multi-Clip Recipe (`draft.workflowSteps` up to 6 steps + optional `outputAudioAssetId` for stitched video audio). Multi-step `workflowSteps` must use recipe-compatible engines: `happywan`, `seedance-2.5`, or `seedance-2.0` (video), `gpt-image-2.6-flare`, `gpt-image-2`, `seedream-5.5`, `seedream-5.0-lite`, `nano-banana-3`, or `nano-banana-pro` (image), and cite step inputs using `{{selfie}}` / `@Image1..`.',
    'For person templates (`solo` or `couple`), ALWAYS include a valid `Template styling:` block. Put external BGM audio, logo PNG overlays, subtitles, and loudness targets inside `postProcessSpec` (do NOT bake flat vector logos or audio lyrics as raw text).',
    'If the operator asks a question only, set `draft` to null. When generating or updating a workflow, populate `draft` (including both `title` and `titleKo`) completely so one-click blueprint sync works.',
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

    if (reply.draft) {
      const draft = reply.draft;
      const fallbackMedium = parsed.data.currentForm?.medium ?? 'video';
      const fallbackCast = parsed.data.currentForm?.cast ?? 'solo';
      const draftMedium = draft.medium ?? fallbackMedium;
      const draftCast = draft.cast ?? fallbackCast;
      const requestedEngine = draft.engine ?? parsed.data.currentForm?.engine ?? 'auto';
      const draftRuntime =
        draftMedium === 'video' ? (draft.runtimeSeconds ?? parsed.data.currentForm?.runtimeSeconds ?? null) : null;
      const draftEngine =
        !requestedEngine || requestedEngine === 'auto'
          ? (await import('@/lib/recipes/auto-engine')).resolveAutoTemplateEngine({
              medium: draftMedium,
              selection: 'auto',
              durationSeconds: draftRuntime ?? 5,
              promptHint: draft.promptText,
            }).engine
          : requestedEngine;
      draft.engine = draftEngine;
      const draftAspect =
        draft.aspectDefault ?? parsed.data.currentForm?.aspectDefault ?? (draftMedium === 'image' ? '4:5' : '9:16');
      const attachedList = parsed.data.attachedReferences ?? [];
      const compiled = draft.workflowSteps?.length
        ? compileAdminWorkflowToRecipe({
            cast: draftCast,
            workflowSteps: draft.workflowSteps,
            attachedAssets: attachedList.map((item) => ({
              assetId: item.assetId,
              kind: item.kind,
              role: item.role,
              label: item.label,
              durationSeconds: item.durationSeconds ?? null,
            })),
            outputAudioAssetId: draft.outputAudioAssetId ?? null,
            outputAudioStartSec: draft.outputAudioStartSec ?? 0,
          })
        : null;
      const selectedRefs =
        draft.fixedReferenceIds && draft.fixedReferenceIds.length > 0
          ? attachedList.filter((item) => draft.fixedReferenceIds!.includes(item.assetId))
          : attachedList;
      const auto = computeAutoTemplatePrices({
        medium: compiled?.ok ? compiled.medium : draftMedium,
        engine: compiled?.ok ? compiled.engine : draftEngine,
        runtimeSeconds: compiled?.ok ? compiled.runtimeSeconds : draftRuntime,
        aspectDefault: compiled?.ok ? compiled.aspectDefault : draftAspect,
        referenceVideoSeconds: totalReferenceVideoSeconds(selectedRefs),
        recipe: compiled?.ok ? compiled.recipe : null,
        imageFrames:
          draft.workflowSteps?.length && (compiled?.ok ? compiled.medium : draftMedium) === 'image'
            ? Math.max(1, draft.workflowSteps.length)
            : undefined,
      });
      if (auto) {
        if (!draft.suggestedPriceKrw || draft.suggestedPriceKrw < auto.priceKrw) {
          draft.suggestedPriceKrw = auto.priceKrw;
          draft.suggestedPriceCents = auto.priceCents;
        } else if (!draft.suggestedPriceCents) {
          draft.suggestedPriceCents = centsForKrw(draft.suggestedPriceKrw);
        }
        if (auto.price1080Krw === 0) {
          draft.suggestedPrice1080Krw = 0;
          draft.suggestedPrice1080Cents = 0;
        } else if (!draft.suggestedPrice1080Krw || draft.suggestedPrice1080Krw < auto.price1080Krw) {
          draft.suggestedPrice1080Krw = auto.price1080Krw;
          draft.suggestedPrice1080Cents = auto.price1080Cents;
        } else if (!draft.suggestedPrice1080Cents) {
          draft.suggestedPrice1080Cents = centsForKrw(draft.suggestedPrice1080Krw);
        }
      } else {
        delete draft.suggestedPriceKrw;
        delete draft.suggestedPriceCents;
        delete draft.suggestedPrice1080Krw;
        delete draft.suggestedPrice1080Cents;
      }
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
