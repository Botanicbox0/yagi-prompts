import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getVerifiedEmail } from '@/lib/auth/verified-email';
import { getViewer } from '@/lib/auth/viewer';
import { brandScope } from '@/components/brand-workspace/scope';
import { featureDenied, isSandboxedClientOrganization } from '@/lib/brands/features';
import { campaignOpsOpenForViewer } from '@/lib/brands/workspace/campaign-ops';
import { getSqlRunner } from '@/lib/db/connect';
import { resolveRequestUrl, sameOriginMutation } from '@/lib/routing/surfaces';
import { enrichCampaignWithDirector } from '@/lib/a2ui/director/provider';
import { allowDirectorRequest } from '@/lib/a2ui/director/rate-limit';
import { CampaignBriefDataSchema } from '@/lib/a2ui/catalog';
import { CAMPAIGN_DIRECTOR_SURFACE_ID } from '@/lib/a2ui/surfaces/campaign-intake';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_DIRECTOR_BODY_BYTES = 2_600_000;

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

const HistoryItemSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string().trim().min(1).max(1200),
});

const AttachmentMetaSchema = z.object({
  name: z.string().trim().min(1).max(160),
  mime: z.string().trim().min(1).max(120),
  sizeBytes: z.number().int().nonnegative().max(100_000_000),
  extractedText: z.string().max(4000).optional(),
  inlineDataBase64: z.string().max(1_400_000).optional(),
});

const RequestBodySchema = z.object({
  organizationId: z.string().uuid(),
  promptText: z.string().trim().min(1).max(1600),
  locale: z.enum(['ko', 'en']).default('ko'),
  surfaceId: z
    .string()
    .regex(/^[a-zA-Z0-9._:-]{1,80}$/)
    .default(CAMPAIGN_DIRECTOR_SURFACE_ID),
  history: z.array(HistoryItemSchema).max(8).optional(),
  currentBrief: CampaignBriefDataSchema.partial().optional(),
  attachments: z.array(AttachmentMetaSchema).max(5).optional(),
});

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: HEADERS });
}

export async function POST(request: NextRequest) {
  const origin = resolveRequestUrl(new URL(request.url), request.headers);
  if (!origin || !sameOriginMutation(origin, request.headers)) {
    return json({ ok: false, code: 'forbidden' }, 403);
  }

  try {
    const viewer = await getViewer();
    if (!viewer.userId) return json({ ok: false, code: 'sign_in_required' }, 401);

    const len = Number(request.headers.get('content-length') ?? 0);
    if (Number.isFinite(len) && len > MAX_DIRECTOR_BODY_BYTES) {
      return json({ ok: false, code: 'payload_too_large' }, 413);
    }
    const raw = await request.text();
    if (Buffer.byteLength(raw) > MAX_DIRECTOR_BODY_BYTES) {
      return json({ ok: false, code: 'payload_too_large' }, 413);
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      return json({ ok: false, code: 'invalid_json' }, 400);
    }

    const parsed = RequestBodySchema.safeParse(parsedJson);
    if (!parsed.success) {
      return json({ ok: false, code: 'invalid_input' }, 400);
    }

    const sql = await getSqlRunner();
    if (!sql) return json({ ok: false, code: 'storage_unavailable' }, 503);

    const verifiedEmail = await getVerifiedEmail(viewer.userId);
    const { selection, choice } = await brandScope({ sql, verifiedEmail }, viewer, parsed.data.organizationId);
    if (
      selection.state === 'unavailable' ||
      !choice ||
      isSandboxedClientOrganization(choice) ||
      featureDenied(choice.denied, 'generative_media') ||
      !campaignOpsOpenForViewer(choice)
    ) {
      return json({ ok: false, code: 'not_found' }, 404);
    }

    if (choice.role !== 'owner' && choice.role !== 'editor') {
      return json({ ok: false, code: 'forbidden' }, 403);
    }

    if (!allowDirectorRequest(viewer.userId)) {
      return NextResponse.json(
        { ok: false, code: 'rate_limited' },
        { status: 429, headers: { ...HEADERS, 'Retry-After': '60' } },
      );
    }

    const result = await enrichCampaignWithDirector({
      promptText: parsed.data.promptText,
      locale: parsed.data.locale,
      surfaceId: parsed.data.surfaceId,
      history: parsed.data.history,
      currentBrief: parsed.data.currentBrief,
      attachments: parsed.data.attachments,
      allowBrandOwned: !featureDenied(choice.denied, 'self_studio'),
    });

    return json({
      ok: true,
      mode: result.source === 'gemini' ? 'smart' : result.source === 'local_ollama' ? 'smart' : 'preset',
      surfaceId: parsed.data.surfaceId,
      messages: result.messages,
      reply: result.reply,
      quickReplies: result.quickReplies,
      patch: result.patch,
    });
  } catch (err) {
    console.error('[campaign-director]', err);
    return json({ ok: false, code: 'internal_error' }, 500);
  }
}
