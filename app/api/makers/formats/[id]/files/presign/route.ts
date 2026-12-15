import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { readBoundedBody } from '@/lib/creator-subscriptions/http';
import { PlatformError } from '@/lib/creator-platform/contract';
import { openMakerEnabled, platformAccess } from '@/lib/creator-platform/runtime';
import { presignMakerFormatUpload } from '@/lib/recipes/maker';
import { getRenderStore } from '@/lib/renders/store';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const STATUS: Record<string, number> = {
  sign_in_required: 401,
  forbidden: 403,
  not_open: 403,
  not_found: 404,
  conflict: 409,
  limit_reached: 409,
  too_large: 413,
  bad_file: 415,
  rate_limited: 429,
  invalid: 400,
  unavailable: 503,
};

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return json({ code: 'forbidden' }, 403);
  const viewer = await getViewer();
  if (!viewer.userId) return json({ code: 'sign_in_required' }, 401);

  const bytes = await readBoundedBody(request, 4_000);
  if (!bytes) return json({ code: 'too_large' }, 413);

  let body: { role?: unknown; mime?: unknown; bytes?: unknown; title?: unknown; titleKo?: unknown; look?: unknown; medium?: unknown };
  try {
    body = JSON.parse(new TextDecoder().decode(bytes)) as {
      role?: unknown;
      mime?: unknown;
      bytes?: unknown;
      title?: unknown;
      titleKo?: unknown;
      look?: unknown;
      medium?: unknown;
    };
  } catch {
    return json({ code: 'invalid' }, 400);
  }
  const role = body.role === 'example' ? 'example' : body.role === 'reference' ? 'reference' : null;
  if (!role) return json({ code: 'invalid' }, 400);

  try {
    const sql = await getSqlRunner();
    if (!sql) return json({ code: 'unavailable' }, 503);
    const [access, openMaker, store] = await Promise.all([
      platformAccess(sql),
      openMakerEnabled(sql),
      getRenderStore(),
    ]);
    const { id } = await params;
    const result = await presignMakerFormatUpload(
      { sql, store },
      viewer,
      {
        formatId: id,
        role,
        mime: body.mime,
        bytes: body.bytes,
        draftMeta: {
          title: body.title,
          titleKo: body.titleKo,
          look: body.look,
          medium: body.medium,
        },
      },
      { creators: access.creators || openMaker },
    );
    return json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof PlatformError) return json({ code: error.code }, STATUS[error.code] ?? 409);
    return json({ code: 'unavailable' }, 503);
  }
}
