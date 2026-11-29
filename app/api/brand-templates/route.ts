import { NextRequest, NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getVerifiedEmail } from '@/lib/auth/verified-email';
import { getSqlRunner } from '@/lib/db/connect';
import { brandScope } from '@/components/brand-workspace/scope';
import { campaignOpsOpenForViewer } from '@/lib/brands/workspace/campaign-ops';
import { listOrgTemplatePasses } from '@/lib/brands/templates/service';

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
  const orgParam = request.nextUrl.searchParams.get('organizationId') ?? undefined;
  const { choice } = await brandScope({ sql, verifiedEmail }, viewer, orgParam);
  if (!choice || !campaignOpsOpenForViewer(choice)) {
    return NextResponse.json({ ok: false, code: 'not_found' }, { status: 404, headers: HEADERS });
  }
  const data = await listOrgTemplatePasses(sql, choice.id);
  return NextResponse.json({ ok: true, ...data }, { status: 200, headers: HEADERS });
}
