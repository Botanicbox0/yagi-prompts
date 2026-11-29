import { NextRequest, NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { resolveRequestUrl, sameOriginMutation } from '@/lib/routing/surfaces';
import { signTemplatePassContract } from '@/lib/brands/templates/service';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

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
  const body = await request.json().catch(() => null);
  const result = await signTemplatePassContract({ sql }, viewer, code, body);
  if (!result.ok) {
    const status =
      result.code === 'seats_full'
        ? 409
        : result.code === 'not_found' || result.code === 'expired' || result.code === 'unavailable'
          ? 404
          : 400;
    return NextResponse.json(result, { status, headers: HEADERS });
  }
  return NextResponse.json(result, { status: 201, headers: HEADERS });
}
