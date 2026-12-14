import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { PlatformError } from '@/lib/creator-platform/contract';
import { openMakerEnabled, platformAccess } from '@/lib/creator-platform/runtime';
import { listMakerImportSources } from '@/lib/makers/import-source';
import { makerGate } from '@/lib/recipes/maker';

export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const STATUS: Record<string, number> = {
  sign_in_required: 401,
  forbidden: 403,
  not_open: 403,
  unavailable: 503,
};

export async function GET() {
  const viewer = await getViewer();
  if (!viewer.userId) {
    return NextResponse.json({ code: 'sign_in_required' }, { status: 401, headers: HEADERS });
  }
  try {
    const sql = await getSqlRunner();
    if (!sql) {
      return NextResponse.json({ code: 'unavailable' }, { status: 503, headers: HEADERS });
    }
    const [access, openMaker] = await Promise.all([platformAccess(sql), openMakerEnabled(sql)]);
    const userId = await makerGate(sql, viewer, { creators: access.creators || openMaker });
    const sources = await listMakerImportSources(sql, userId);
    return NextResponse.json({ ok: true, ...sources }, { headers: HEADERS });
  } catch (error) {
    if (error instanceof PlatformError) {
      return NextResponse.json({ code: error.code }, { status: STATUS[error.code] ?? 403, headers: HEADERS });
    }
    return NextResponse.json({ code: 'unavailable' }, { status: 503, headers: HEADERS });
  }
}
