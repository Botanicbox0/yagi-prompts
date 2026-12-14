import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { readBoundedBody } from '@/lib/creator-subscriptions/http';
import { PlatformError } from '@/lib/creator-platform/contract';
import { openMakerEnabled, platformAccess } from '@/lib/creator-platform/runtime';
import { importMakerSourceToFormat } from '@/lib/makers/import-source';
import { makerGate } from '@/lib/recipes/maker';
import { getRenderStore } from '@/lib/renders/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const STATUS: Record<string, number> = {
  sign_in_required: 401,
  forbidden: 403,
  not_open: 403,
  not_found: 404,
  conflict: 409,
  invalid: 400,
  too_large: 413,
  fashion_face_mask_required: 409,
  unavailable: 503,
};

const ImportSourceBodySchema = z.object({
  formatId: z.string().uuid(),
  sourceKind: z.enum(['studio_run', 'blog_post']),
  sourceId: z.string().uuid(),
  workId: z.string().trim().min(1).max(64).optional(),
});

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ code: 'forbidden' }, { status: 403, headers: HEADERS });
  }
  const viewer = await getViewer();
  if (!viewer.userId) {
    return NextResponse.json({ code: 'sign_in_required' }, { status: 401, headers: HEADERS });
  }

  const bytes = await readBoundedBody(request, 4_000);
  if (!bytes) {
    return NextResponse.json({ code: 'too_large' }, { status: 413, headers: HEADERS });
  }

  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return NextResponse.json({ code: 'invalid' }, { status: 400, headers: HEADERS });
  }
  const parsed = ImportSourceBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ code: 'invalid' }, { status: 400, headers: HEADERS });
  }

  try {
    const sql = await getSqlRunner();
    if (!sql) {
      return NextResponse.json({ code: 'unavailable' }, { status: 503, headers: HEADERS });
    }
    const [access, openMaker] = await Promise.all([platformAccess(sql), openMakerEnabled(sql)]);
    const userId = await makerGate(sql, viewer, { creators: access.creators || openMaker });
    const store = await getRenderStore();
    const res = await importMakerSourceToFormat(
      { sql, store },
      {
        userId,
        formatId: parsed.data.formatId,
        sourceKind: parsed.data.sourceKind,
        sourceId: parsed.data.sourceId,
        ...(parsed.data.workId ? { workId: parsed.data.workId } : {}),
        autoCreateFormat: true,
      },
    );
    if (!res.ok) {
      return NextResponse.json({ ok: false, code: res.code }, { status: STATUS[res.code] ?? 400, headers: HEADERS });
    }
    return NextResponse.json(res, { headers: HEADERS });
  } catch (error) {
    if (error instanceof PlatformError) {
      return NextResponse.json({ code: error.code }, { status: STATUS[error.code] ?? 409, headers: HEADERS });
    }
    return NextResponse.json({ code: 'unavailable' }, { status: 503, headers: HEADERS });
  }
}
