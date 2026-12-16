import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getSessionUser, isAuthConfigured } from '@/lib/supabase/auth-client';
import {
  confirmGlobalAccountIdentity,
  confirmPhoneVerificationOtp,
  loadCreatorTrustStatus,
  saveCreatorSnsHandles,
  saveUserCountry,
  sendPhoneVerificationOtp,
} from '@/lib/identity/phone-verify';
import { resolveRequestUrl, sameOriginMutation } from '@/lib/routing/surfaces';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function GET() {
  const viewer = await getViewer();
  if (!viewer.userId) {
    return NextResponse.json({ ok: false, code: 'sign_in_required' }, { status: 401, headers: HEADERS });
  }
  const sql = await getSqlRunner();
  if (!sql) {
    return NextResponse.json({ ok: false, code: 'db_unavailable' }, { status: 503, headers: HEADERS });
  }
  const status = await loadCreatorTrustStatus(sql, viewer.userId);
  return NextResponse.json({ ok: true, status }, { headers: HEADERS });
}

export async function POST(request: Request) {
  const reqUrl = resolveRequestUrl(new URL(request.url), request.headers);
  if (!reqUrl || !sameOriginMutation(reqUrl, request.headers)) {
    return NextResponse.json({ ok: false, code: 'forbidden_origin' }, { status: 403, headers: HEADERS });
  }
  const viewer = await getViewer();
  if (!viewer.userId) {
    return NextResponse.json({ ok: false, code: 'sign_in_required' }, { status: 401, headers: HEADERS });
  }
  const sql = await getSqlRunner();
  if (!sql) {
    return NextResponse.json({ ok: false, code: 'db_unavailable' }, { status: 503, headers: HEADERS });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, code: 'invalid_json' }, { status: 400, headers: HEADERS });
  }

  const action = String(body.action ?? '');

  if (action === 'save_country') {
    const res = await saveUserCountry(sql, viewer.userId, String(body.countryCode ?? ''));
    if (!res.ok) {
      return NextResponse.json(res, { status: 400, headers: HEADERS });
    }
    const status = await loadCreatorTrustStatus(sql, viewer.userId);
    return NextResponse.json({ ok: true, status }, { headers: HEADERS });
  }

  if (action === 'send_otp') {
    const locale = body.locale === 'en' ? 'en' : 'ko';
    const res = await sendPhoneVerificationOtp(sql, {
      userId: viewer.userId,
      rawPhone: String(body.phone ?? ''),
      countryCode: typeof body.countryCode === 'string' ? body.countryCode : null,
      locale,
    });
    if (!res.ok) {
      const status =
        res.code === 'rate_limited'
          ? 429
          : res.code === 'phone_account_limit_reached'
            ? 409
            : 400;
      return NextResponse.json(res, { status, headers: HEADERS });
    }
    return NextResponse.json(res, { headers: HEADERS });
  }

  if (action === 'verify_otp') {
    const res = await confirmPhoneVerificationOtp(sql, {
      userId: viewer.userId,
      challengeId: String(body.challengeId ?? ''),
      code: String(body.code ?? ''),
      countryCode: typeof body.countryCode === 'string' ? body.countryCode : null,
    });
    if (!res.ok) {
      const status = res.code === 'phone_account_limit_reached' ? 409 : 400;
      return NextResponse.json(res, { status, headers: HEADERS });
    }
    const status = await loadCreatorTrustStatus(sql, viewer.userId);
    return NextResponse.json({ ok: true, status }, { headers: HEADERS });
  }

  if (action === 'verify_global_identity') {
    let emailVerified = Boolean(viewer.email);
    if (isAuthConfigured() && process.env.PLAYBOOK_MODE !== 'local') {
      const sessionUser = await getSessionUser().catch(() => null);
      const provider = String((sessionUser?.app_metadata as Record<string, unknown> | undefined)?.provider ?? '');
      emailVerified = Boolean(
        sessionUser?.email_confirmed_at ||
          provider === 'google' ||
          provider === 'apple' ||
          provider === 'kakao',
      );
    }
    const res = await confirmGlobalAccountIdentity(sql, {
      userId: viewer.userId,
      countryCode: typeof body.countryCode === 'string' ? body.countryCode : null,
      emailVerified,
    });
    if (!res.ok) {
      return NextResponse.json(res, { status: 400, headers: HEADERS });
    }
    const status = await loadCreatorTrustStatus(sql, viewer.userId);
    return NextResponse.json({ ok: true, status }, { headers: HEADERS });
  }

  if (action === 'save_sns_handles') {
    const handles = Array.isArray(body.handles) ? body.handles.map((v) => String(v ?? '')) : [];
    const res = await saveCreatorSnsHandles(sql, viewer.userId, handles);
    if (!res.ok) {
      return NextResponse.json(res, { status: 400, headers: HEADERS });
    }
    const status = await loadCreatorTrustStatus(sql, viewer.userId);
    return NextResponse.json({ ok: true, status }, { headers: HEADERS });
  }

  return NextResponse.json({ ok: false, code: 'unknown_action' }, { status: 400, headers: HEADERS });
}
