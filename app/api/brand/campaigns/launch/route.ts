import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { launchCampaignFromBrandProject } from '@/lib/campaigns/brand-launch';
import { resolveRequestUrl, sameOriginMutation } from '@/lib/routing/surfaces';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

/**
 * POST /api/brand/campaigns/launch
 * Bridges an authorized Brand Project (`brand_projects`) into a live/draft consumer multi-creator
 * campaign on `twings.app` (`open_ugc` up to 5,000 creators or curated `brand_selects`).
 */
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

  const brandProjectId = String(body.brandProjectId ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(brandProjectId)) {
    return NextResponse.json({ ok: false, code: 'invalid_project' }, { status: 400, headers: HEADERS });
  }

  // Authorize: must be admin or an active member (owner/editor) of the project's brand organization.
  if (!viewer.isAdmin) {
    const memberCheck = await sql.query<{ ok: boolean }>(
      `select exists (
         select 1
           from brand_projects bp
           join brand_memberships m on m.organization_id = bp.organization_id
          where bp.id = $1
            and bp.client_visible = true
            and m.user_id = $2
            and m.status = 'active'
            and m.role in ('owner', 'editor')
       ) as ok`,
      [brandProjectId, viewer.userId],
    );
    if (!memberCheck.rows[0]?.ok) {
      return NextResponse.json({ ok: false, code: 'forbidden' }, { status: 403, headers: HEADERS });
    }
  }

  const selectionMode = body.selectionMode === 'brand_selects' ? 'brand_selects' : 'open_ugc';
  const participantCap = Math.max(1, Math.min(5000, Number(body.participantCap ?? 100) || 100));
  const perPostKrw = Math.max(0, Number(body.perPostKrw ?? 30000) || 0);
  const publishImmediately = body.publishImmediately === true;
  const platformsRaw = Array.isArray(body.platforms) ? body.platforms : ['instagram'];
  const platforms = platformsRaw.filter(
    (p): p is 'instagram' | 'tiktok' | 'youtube' => p === 'instagram' || p === 'tiktok' || p === 'youtube',
  );

  const out = await launchCampaignFromBrandProject(sql, {
    brandProjectId,
    selectionMode,
    participantCap,
    perPostKrw,
    platforms: platforms.length > 0 ? platforms : ['instagram'],
    publishImmediately,
  });

  if (!out.ok) {
    return NextResponse.json(out, { status: 400, headers: HEADERS });
  }
  return NextResponse.json(out, { headers: HEADERS });
}
