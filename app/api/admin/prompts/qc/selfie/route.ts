import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { readSavedSelfie } from '@/lib/identity/selfie-service';
import { getRenderStore } from '@/lib/renders/store';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

function refuse(): NextResponse {
  return new NextResponse(null, { status: 404, headers: HEADERS });
}

/**
 * `GET /api/admin/prompts/qc/selfie?id=<uuid>` — Streams one of the signed-in admin's own saved
 * selfies for selection inside the QC test runner on `admin.twings.app`.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const viewer = await getViewer();
  if (!viewer.isAdmin || !viewer.userId) return refuse();

  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!UUID_RE.test(id)) return refuse();

  const sql = await getSqlRunner();
  if (sql === null) return refuse();

  const store = await getRenderStore();
  const read = await readSavedSelfie(sql, store, viewer.userId, id);
  if (!read.ok) return refuse();

  return new NextResponse(new Uint8Array(read.photo.bytes), {
    status: 200,
    headers: {
      ...HEADERS,
      'Content-Type': read.photo.mime,
      'Content-Length': String(read.photo.bytes.byteLength),
    },
  });
}
