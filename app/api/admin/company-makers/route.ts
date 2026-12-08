import { NextResponse, type NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/auth/viewer';
import { revalidateMakerProfile } from '@/lib/cache';
import { getSqlRunner } from '@/lib/db/connect';
import { listCompanyMakers } from '@/lib/makers/company';
import {
  createCompanyMaker,
  updateCompanyMaker,
  type CompanyMakerAdminError,
} from '@/lib/makers/company-admin';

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
  if (site !== null && site !== 'same-origin' && site !== 'none') return false;
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  try {
    const requestHost = request.headers.get('host') || new URL(request.url).host;
    return new URL(origin).host === requestHost;
  } catch {
    return false;
  }
}

function errorStatus(error: CompanyMakerAdminError): number {
  switch (error) {
    case 'forbidden':
    case 'not_found':
      return 404;
    case 'handle_taken':
      return 409;
    case 'unavailable':
    case 'auth_failed':
      return 503;
    default:
      return 400;
  }
}

async function parseJsonObject(request: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function GET(): Promise<NextResponse> {
  try {
    await requireAdmin();
  } catch {
    return notFound();
  }

  const sql = await getSqlRunner();
  if (!sql) {
    return NextResponse.json({ ok: false, error: 'unavailable' }, { status: 503, headers: HEADERS });
  }

  const makers = await listCompanyMakers(sql);
  return NextResponse.json({ ok: true, makers }, { headers: HEADERS });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let viewer;
  try {
    viewer = await requireAdmin();
  } catch {
    return notFound();
  }
  if (!viewer.userId || !sameOrigin(request)) return notFound();

  const sql = await getSqlRunner();
  if (!sql) {
    return NextResponse.json({ ok: false, error: 'unavailable' }, { status: 503, headers: HEADERS });
  }

  const body = await parseJsonObject(request);
  if (!body) {
    return NextResponse.json({ ok: false, error: 'bad_request' }, { status: 400, headers: HEADERS });
  }

  const result = await createCompanyMaker(sql, viewer.userId, {
    displayName: body.displayName,
    ...(body.handle !== undefined ? { handle: body.handle } : {}),
    ...(body.headline !== undefined ? { headline: body.headline } : {}),
    ...(body.bio !== undefined ? { bio: body.bio } : {}),
    ...(body.publicProfile !== undefined ? { publicProfile: body.publicProfile } : {}),
  });

  if (!result.ok) {
    if (result.error === 'forbidden') return notFound();
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: errorStatus(result.error), headers: HEADERS },
    );
  }

  try {
    revalidateMakerProfile(result.affectedHandles);
  } catch {
    // Next cache store is absent when invoking route handlers directly in unit tests.
  }

  const makers = await listCompanyMakers(sql);
  return NextResponse.json(
    { ok: true, maker: result.maker, makers },
    { status: 201, headers: HEADERS },
  );
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  let viewer;
  try {
    viewer = await requireAdmin();
  } catch {
    return notFound();
  }
  if (!viewer.userId || !sameOrigin(request)) return notFound();

  const sql = await getSqlRunner();
  if (!sql) {
    return NextResponse.json({ ok: false, error: 'unavailable' }, { status: 503, headers: HEADERS });
  }

  const body = await parseJsonObject(request);
  if (!body) {
    return NextResponse.json({ ok: false, error: 'bad_request' }, { status: 400, headers: HEADERS });
  }

  const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
  if (!userId) {
    return NextResponse.json({ ok: false, error: 'not_found' }, { status: 404, headers: HEADERS });
  }

  const result = await updateCompanyMaker(sql, viewer.userId, {
    userId,
    ...('displayName' in body ? { displayName: body.displayName } : {}),
    ...('handle' in body ? { handle: body.handle } : {}),
    ...('headline' in body ? { headline: body.headline } : {}),
    ...('bio' in body ? { bio: body.bio } : {}),
    ...('publicProfile' in body ? { publicProfile: body.publicProfile } : {}),
  });

  if (!result.ok) {
    if (result.error === 'forbidden') return notFound();
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: errorStatus(result.error), headers: HEADERS },
    );
  }

  try {
    revalidateMakerProfile(result.affectedHandles);
  } catch {
    // Next cache store is absent when invoking route handlers directly in unit tests.
  }

  const makers = await listCompanyMakers(sql);
  return NextResponse.json(
    {
      ok: true,
      maker: result.maker,
      previousHandle: result.previousHandle,
      syncedTemplateCount: result.syncedTemplateCount,
      makers,
    },
    { status: 200, headers: HEADERS },
  );
}
