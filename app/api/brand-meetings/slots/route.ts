import { NextRequest, NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getVerifiedEmail } from '@/lib/auth/verified-email';
import { getSqlRunner } from '@/lib/db/connect';
import { brandScope } from '@/components/brand-workspace/scope';
import { campaignOpsOpenForViewer } from '@/lib/brands/workspace/campaign-ops';
import { campaignOpsV2Ready } from '@/lib/campaigns/ops-v2-schema';
import { listAvailableMeetingSlots } from '@/lib/brands/meetings/service';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

export async function GET(request: NextRequest) {
  const viewer = await getViewer();
  const sql = await getSqlRunner();
  if (!viewer.userId || !sql) {
    return NextResponse.json({ ok: false, code: 'sign_in_required' }, { status: 401, headers: HEADERS });
  }
  const verifiedEmail = await getVerifiedEmail(viewer.userId);
  const organizationId = request.nextUrl.searchParams.get('organizationId') ?? undefined;
  const { choice } = await brandScope({ sql, verifiedEmail }, viewer, organizationId);
  if (!campaignOpsOpenForViewer(choice)) {
    return NextResponse.json({ ok: false, code: 'not_found' }, { status: 404, headers: HEADERS });
  }
  if (!(await campaignOpsV2Ready(sql))) {
    return NextResponse.json({ ok: false, code: 'unavailable' }, { status: 404, headers: HEADERS });
  }
  const fromDateKst = request.nextUrl.searchParams.get('fromDate') ?? undefined;
  const rawDays = Number.parseInt(request.nextUrl.searchParams.get('days') ?? '14', 10);
  const days = Number.isFinite(rawDays) ? Math.min(28, Math.max(1, rawDays)) : 14;
  const slots = await listAvailableMeetingSlots(sql, {
    ...(fromDateKst && /^\d{4}-\d{2}-\d{2}$/.test(fromDateKst) ? { fromDateKst } : {}),
    days,
  });
  return NextResponse.json({ ok: true, slots }, { status: 200, headers: HEADERS });
}
