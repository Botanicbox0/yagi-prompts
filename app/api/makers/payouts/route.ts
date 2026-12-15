import { NextRequest, NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { resolveRequestUrl, sameOriginMutation } from '@/lib/routing/surfaces';
import {
  loadMakerPayoutSummary,
  requestMakerPayout,
  saveMakerPayoutProfile,
  type MakerPayoutTaxType,
} from '@/lib/creator-platform/payouts-service';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

const VALID_TAX_TYPES = new Set<MakerPayoutTaxType>(['kr_individual_3_3', 'kr_business_vat', 'global_usd']);

export async function GET() {
  const viewer = await getViewer();
  if (!viewer.userId) {
    return NextResponse.json({ ok: false, code: 'sign_in_required' }, { status: 401, headers: HEADERS });
  }
  const sql = await getSqlRunner();
  if (!sql) {
    return NextResponse.json({ ok: false, code: 'db_unavailable' }, { status: 503, headers: HEADERS });
  }
  const summary = await loadMakerPayoutSummary(sql, viewer.userId);
  return NextResponse.json({ ok: true, summary }, { headers: HEADERS });
}

export async function POST(request: NextRequest) {
  const reqUrl = resolveRequestUrl(new URL(request.url), request.headers);
  if (!reqUrl || !sameOriginMutation(reqUrl, request.headers)) {
    return NextResponse.json({ ok: false, code: 'bad_origin' }, { status: 403, headers: HEADERS });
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
    return NextResponse.json({ ok: false, code: 'bad_json' }, { status: 400, headers: HEADERS });
  }

  const action = typeof body.action === 'string' ? body.action : '';

  if (action === 'save_profile') {
    const rawTaxType = typeof body.taxType === 'string' ? (body.taxType as MakerPayoutTaxType) : 'kr_individual_3_3';
    if (!VALID_TAX_TYPES.has(rawTaxType)) {
      return NextResponse.json({ ok: false, code: 'invalid_tax_type' }, { status: 400, headers: HEADERS });
    }
    const res = await saveMakerPayoutProfile(sql, viewer.userId, {
      taxType: rawTaxType,
      countryCode: typeof body.countryCode === 'string' ? body.countryCode : 'KR',
      legalName: typeof body.legalName === 'string' ? body.legalName : '',
      bankCode: typeof body.bankCode === 'string' ? body.bankCode : null,
      bankName: typeof body.bankName === 'string' ? body.bankName : null,
      accountNumber: typeof body.accountNumber === 'string' ? body.accountNumber : null,
      taxId: typeof body.taxId === 'string' ? body.taxId : null,
      globalPayoutMethod:
        body.globalPayoutMethod === 'paypal' || body.globalPayoutMethod === 'wise' || body.globalPayoutMethod === 'stripe_connect'
          ? body.globalPayoutMethod
          : null,
      globalPayoutHandle: typeof body.globalPayoutHandle === 'string' ? body.globalPayoutHandle : null,
    });
    if (!res.ok) {
      return NextResponse.json(res, { status: 400, headers: HEADERS });
    }
    const summary = await loadMakerPayoutSummary(sql, viewer.userId);
    return NextResponse.json({ ok: true, profile: res.profile, summary }, { headers: HEADERS });
  }

  if (action === 'request_cash' || action === 'convert_credits') {
    const kind = action === 'convert_credits' ? 'credit_bonus' : 'cash';
    const res = await requestMakerPayout(sql, viewer.userId, kind);
    if (!res.ok) {
      const status = res.code === 'schema_not_ready' ? 503 : 400;
      return NextResponse.json(res, { status, headers: HEADERS });
    }
    const summary = await loadMakerPayoutSummary(sql, viewer.userId);
    return NextResponse.json({ ...res, summary }, { headers: HEADERS });
  }

  return NextResponse.json({ ok: false, code: 'unknown_action' }, { status: 400, headers: HEADERS });
}
