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
import { CAMPAIGN_DIRECTOR_SURFACE_ID } from '@/lib/a2ui/surfaces/campaign-intake';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

const RequestBodySchema = z.object({
  organizationId: z.string().uuid(),
  promptText: z.string().trim().min(2).max(600),
  locale: z.enum(['ko', 'en']).default('ko'),
  surfaceId: z
    .string()
    .regex(/^[a-zA-Z0-9._:-]{1,80}$/)
    .default(CAMPAIGN_DIRECTOR_SURFACE_ID),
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
    if (Number.isFinite(len) && len > 16_384) {
      return json({ ok: false, code: 'payload_too_large' }, 413);
    }
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 16_384) {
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

    const result = await enrichCampaignWithDirector({
      promptText: parsed.data.promptText,
      locale: parsed.data.locale,
      surfaceId: parsed.data.surfaceId,
    });

    return json({
      ok: true,
      mode: result.source === 'gemini' ? 'smart' : 'preset',
      surfaceId: parsed.data.surfaceId,
      messages: result.messages,
    });
  } catch (err) {
    console.error('[campaign-director]', err);
    return json({ ok: false, code: 'internal_error' }, 500);
  }
}
