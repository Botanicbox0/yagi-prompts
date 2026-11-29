import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { resolveRequestUrl, sameOriginMutation } from '@/lib/routing/surfaces';
import { recordTemplatePassSeatUsage } from '@/lib/brands/templates/service';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

const BodySchema = z
  .object({
    renderJobId: z.string().uuid().nullable().optional(),
  })
  .strict();

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  const origin = resolveRequestUrl(new URL(request.url), request.headers);
  if (!origin || !sameOriginMutation(origin, request.headers)) {
    return NextResponse.json({ ok: false, code: 'forbidden' }, { status: 403, headers: HEADERS });
  }
  const [{ code }, viewer, sql] = await Promise.all([params, getViewer(), getSqlRunner()]);
  if (!viewer.userId || !sql) {
    return NextResponse.json({ ok: false, code: 'sign_in_required' }, { status: 401, headers: HEADERS });
  }
  const body = await request.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, code: 'invalid' }, { status: 400, headers: HEADERS });
  }
  const result = await recordTemplatePassSeatUsage(
    { sql },
    viewer,
    code,
    parsed.data.renderJobId ?? null,
  );
  if (!result.ok) {
    const status =
      result.code === 'forbidden' || result.code === 'contract_required'
        ? 403
        : result.code === 'not_found' || result.code === 'unavailable'
          ? 404
          : 400;
    return NextResponse.json(result, { status, headers: HEADERS });
  }
  return NextResponse.json(result, { status: 201, headers: HEADERS });
}
