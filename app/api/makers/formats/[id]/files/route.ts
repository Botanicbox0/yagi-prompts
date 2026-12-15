import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { readBoundedBody } from '@/lib/creator-subscriptions/http';
import { platformAccess, openMakerEnabled } from '@/lib/creator-platform/runtime';
import { PlatformError } from '@/lib/creator-platform/contract';
import { MAKER_AV_FILE_MAX_BYTES, MAKER_FILE_MAX_BYTES } from '@/lib/recipes/assets';
import { uploadMakerFile } from '@/lib/recipes/maker';
import { getRenderStore } from '@/lib/renders/store';

/**
 * `POST /api/makers/formats/{id}/files?role=reference|example` — one file as the raw request body.
 * Up to 4 MB for images and 200 MB for video/audio; the type is verified from magic bytes inside `storeMakerFile`.
 */
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const STATUS: Record<string, number> = { sign_in_required: 401, forbidden: 403, not_open: 403, not_found: 404, too_large: 413, bad_file: 415, limit_reached: 409, conflict: 409, rate_limited: 429 };

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return json({ code: 'forbidden' }, 403);
  const viewer = await getViewer();
  if (!viewer.userId) return json({ code: 'sign_in_required' }, 401);
  const url = new URL(request.url);
  const role = url.searchParams.get('role');
  if (role !== 'reference' && role !== 'example') return json({ code: 'invalid' }, 400);
  const containsPerson = role === 'reference' && url.searchParams.get('containsPerson') === '1';
  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
  const limit = contentType.startsWith('image/') ? MAKER_FILE_MAX_BYTES : MAKER_AV_FILE_MAX_BYTES;
  try {
    const bytes = await readBoundedBody(request, limit);
    if (!bytes) return json({ code: 'too_large' }, 413);
    const sql = await getSqlRunner();
    if (!sql) return json({ code: 'unavailable' }, 503);
    const [access, openMaker] = await Promise.all([platformAccess(sql), openMakerEnabled(sql)]);
    const { id } = await params;
    const draftMeta = {
      title: url.searchParams.get('title') ?? undefined,
      titleKo: url.searchParams.get('titleKo') ?? undefined,
      look: url.searchParams.get('look') ?? undefined,
      medium: url.searchParams.get('medium') ?? undefined,
    };
    const file = await uploadMakerFile(
      { sql, store: await getRenderStore() },
      viewer,
      { formatId: id, role, bytes, containsPerson, draftMeta },
      { creators: access.creators || openMaker },
    );
    return json({ ok: true, file }, 201);
  } catch (error) {
    if (error instanceof PlatformError) return json({ code: error.code }, STATUS[error.code] ?? 409);
    return json({ code: 'unavailable' }, 503);
  }
}
