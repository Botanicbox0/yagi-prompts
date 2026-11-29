import { NextResponse, type NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import {
  STUDIO_REF_ASSET_ID_RE,
  STUDIO_REF_ROLES,
  type StudioRefRole,
} from '@/lib/renders/studio-reference-contract';
import { studioReferencesSchemaReady, updateStudioReferenceAsset } from '@/lib/renders/studio-references';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
} as const;

function notFound(): NextResponse {
  return new NextResponse(null, { status: 404, headers: HEADERS });
}

function sameOrigin(request: NextRequest): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin' || site === 'none';
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  try {
    return new URL(origin).host === request.headers.get('host');
  } catch {
    return false;
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    await requireAdmin();
  } catch {
    return notFound();
  }
  if (!sameOrigin(request)) return notFound();

  const { id } = await params;
  if (!STUDIO_REF_ASSET_ID_RE.test(id)) {
    return NextResponse.json({ error: 'invalid_id' }, { status: 400, headers: HEADERS });
  }

  const sql = await getSqlRunner();
  if (!sql) {
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: HEADERS });
  }
  if (!(await studioReferencesSchemaReady(sql))) {
    return NextResponse.json({ error: 'schema_not_ready' }, { status: 503, headers: HEADERS });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'bad_request' }, { status: 400, headers: HEADERS });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400, headers: HEADERS });
  }

  const role =
    typeof body.role === 'string' && (STUDIO_REF_ROLES as readonly string[]).includes(body.role)
      ? (body.role as StudioRefRole)
      : undefined;

  const updated = await updateStudioReferenceAsset(sql, id, {
    ...(typeof body.label === 'string' ? { label: body.label } : {}),
    ...(role ? { role } : {}),
    ...(typeof body.reusable === 'boolean' ? { reusable: body.reusable } : {}),
    ...(typeof body.archive === 'boolean' ? { archive: body.archive } : {}),
  });
  if (!updated) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: HEADERS });
  }

  return NextResponse.json({ ok: true, asset: updated }, { headers: HEADERS });
}
