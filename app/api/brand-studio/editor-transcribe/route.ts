import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getViewer } from '@/lib/auth/viewer';
import { StudioDenied, requireCreate, studioSeat } from '@/lib/brand-studio/access';
import { callGeminiJson, inlinePart, studioGeminiConfig } from '@/lib/brand-studio/enhancer/gemini';
import { studioJson, studioStatus } from '@/lib/brand-studio/http';
import { studioLog } from '@/lib/brand-studio/runtime';
import { getSqlRunner } from '@/lib/db/connect';
import { brandStudioV2Open } from '@/lib/flags';
import { resolveRequestUrl, sameOriginMutation } from '@/lib/routing/surfaces';

/**
 * Server speech-to-text endpoint for Editing Studio v2 (`자막` -> "AI 자동 자막 만들기").
 *
 * Security chain:
 *   1. `sameOriginMutation` -> 403
 *   2. `brandStudioV2Open()` -> 404
 *   3. `getViewer()` -> 401
 *   4. Multipart validation (`organizationId`, `audio <= 10MB`, allowed audio MIME) -> 400
 *   5. `studioSeat(..., { requireSelfStudio: true })` (refuse guest/Morphic/sandbox -> 404) + `requireCreate` (403)
 *   6. `studioGeminiConfig()` (503 if unconfigured) -> `callGeminiJson` with Zod segment validation
 */
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_AUDIO_BYTES = 10_000_000;
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mpeg',
  'audio/mp3',
  'audio/webm',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
]);

const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['segments'],
  properties: {
    segments: {
      type: 'array',
      maxItems: 120,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['startSec', 'endSec', 'text'],
        properties: {
          startSec: { type: 'number' },
          endSec: { type: 'number' },
          text: { type: 'string' },
        },
      },
    },
  },
} as const;

const RawOutputSchema = z.object({
  segments: z
    .array(
      z.object({
        startSec: z.number().finite().min(0),
        endSec: z.number().finite().min(0),
        text: z.string(),
      }),
    )
    .max(120),
});

function normalizeMime(raw: string): string {
  return raw.split(';')[0]!.trim().toLowerCase();
}

export async function POST(request: NextRequest) {
  const origin = resolveRequestUrl(new URL(request.url), request.headers);
  if (!origin || !sameOriginMutation(origin, request.headers)) {
    return studioJson({ ok: false, code: 'forbidden' }, 403);
  }
  if (!brandStudioV2Open()) return studioJson({ ok: false, code: 'studio_closed' }, 404);
  const viewer = await getViewer();
  if (!viewer.userId) return studioJson({ ok: false, code: 'sign_in_required' }, 401);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return studioJson({ ok: false, code: 'invalid' }, 400);
  }

  const organizationId = String(form.get('organizationId') ?? '').trim();
  if (!UUID.test(organizationId)) {
    return studioJson({ ok: false, code: 'not_found' }, 404);
  }

  const file = form.get('audio');
  if (!(file instanceof Blob) || file.size <= 44 || file.size > MAX_AUDIO_BYTES) {
    return studioJson({ ok: false, code: 'invalid' }, 400);
  }

  const mime = normalizeMime(file.type || 'audio/wav');
  if (!ALLOWED_AUDIO_MIMES.has(mime)) {
    return studioJson({ ok: false, code: 'invalid' }, 400);
  }

  const localeRaw = String(form.get('locale') ?? 'ko').trim().toLowerCase();
  const locale: 'ko' | 'en' = localeRaw === 'en' ? 'en' : 'ko';
  const durationRaw = Number(form.get('durationSec') ?? 60);
  const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.min(600, durationRaw) : 60;

  const sql = await getSqlRunner();
  if (!sql) return studioJson({ ok: false, code: 'provider_unavailable' }, 503);

  try {
    await sql.transaction(async (tx) => {
      const seat = await studioSeat(tx, viewer.userId, organizationId, { requireSelfStudio: true });
      if (seat.role === 'guest') throw new StudioDenied('not_found');
      requireCreate(seat);
    });
  } catch (error) {
    if (error instanceof StudioDenied) {
      return studioJson({ ok: false, code: error.code }, studioStatus(error.code));
    }
    studioLog('studio_editor_transcribe_auth_failed', {
      message: error instanceof Error ? error.message.slice(0, 200) : 'unknown',
    });
    return studioJson({ ok: false, code: 'failed' }, 500);
  }

  const gemini = studioGeminiConfig(process.env);
  if (!gemini) {
    return studioJson({ ok: false, code: 'provider_unavailable' }, 503);
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const system =
      'You transcribe spoken dialogue from a short-form brand video audio track into clean timed captions. ' +
      'Transcribe ONLY words clearly spoken in the audio in the original spoken language; return an empty segments array if silent or music-only. ' +
      'Keep each caption concise (<= 28 characters for Korean, <= 42 characters for English) and never invent speech. Output strict JSON matching the schema.';
    const instruction =
      locale === 'ko'
        ? `전체 길이 ${durationSec.toFixed(1)}초 오디오에서 발화 구간만 타임스탬프(startSec, endSec)와 함께 한국어·원어 자막으로 나눠 JSON으로 반환하세요.`
        : `Transcribe spoken lines from this ${durationSec.toFixed(1)}s audio into concise timed caption segments (startSec, endSec, text) in JSON.`;

    const raw = await callGeminiJson(gemini, fetch, {
      system,
      parts: [inlinePart(bytes, mime), { text: instruction }],
      schema: RESPONSE_SCHEMA as unknown as Record<string, unknown>,
      thinking: 'LOW',
      timeoutMs: 35_000,
    });

    const parsed = RawOutputSchema.safeParse(raw);
    if (!parsed.success) {
      return studioJson({ ok: false, code: 'failed' }, 500);
    }

    const segments = parsed.data.segments
      .map((seg) => {
        const text = seg.text.trim().slice(0, 80);
        const startSec = Math.max(0, Math.min(durationSec - 0.1, Math.round(seg.startSec * 100) / 100));
        const endSec = Math.max(startSec + 0.2, Math.min(durationSec, Math.round(seg.endSec * 100) / 100));
        return { startSec, endSec, text };
      })
      .filter((seg) => seg.text.length > 0 && seg.endSec > seg.startSec);

    return studioJson({ ok: true, segments }, 200);
  } catch (error) {
    studioLog('studio_editor_transcribe_failed', {
      message: error instanceof Error ? error.message.slice(0, 200) : 'unknown',
    });
    return studioJson({ ok: false, code: 'failed' }, 500);
  }
}
