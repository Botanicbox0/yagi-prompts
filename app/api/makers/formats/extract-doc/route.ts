import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { getSqlRunner } from '@/lib/db/connect';
import { openMakerEnabled, platformAccess } from '@/lib/creator-platform/runtime';
import { PlatformError } from '@/lib/creator-platform/contract';
import { readBoundedBody } from '@/lib/creator-subscriptions/http';
import { MAKER_AI_MAX_DOCX_BYTES, extractDocumentContext } from '@/lib/makers/doc-extract';
import { makerGate } from '@/lib/recipes/maker';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;
const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const STATUS: Record<string, number> = {
  sign_in_required: 401,
  forbidden: 403,
  not_open: 403,
  too_large: 413,
  bad_file: 415,
  empty: 400,
  unavailable: 503,
};

/**
 * `POST /api/makers/formats/extract-doc?name=<filename>` — extracts `.docx`, `.txt`/`.md`/`.json`/`.csv`
 * text or validates `.pdf` bytes for universal chat attachments in Creator Format Studio.
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return json({ code: 'forbidden' }, 403);
  const viewer = await getViewer();
  if (!viewer.userId) return json({ code: 'sign_in_required' }, 401);

  try {
    const sql = await getSqlRunner();
    if (!sql) return json({ code: 'unavailable' }, 503);
    const [access, openMaker] = await Promise.all([platformAccess(sql), openMakerEnabled(sql)]);
    await makerGate(sql, viewer, { creators: access.creators || openMaker });

    const bytes = await readBoundedBody(request, MAKER_AI_MAX_DOCX_BYTES);
    if (!bytes) return json({ code: 'too_large' }, 413);

    const url = new URL(request.url);
    const name = decodeURIComponent(url.searchParams.get('name') ?? 'document');
    const mime = request.headers.get('content-type') ?? '';
    const extracted = extractDocumentContext({ name, mime, bytes });
    if (!extracted.ok) {
      return json({ ok: false, code: extracted.code }, STATUS[extracted.code] ?? 400);
    }
    return json({ ok: true, document: extracted.document }, 200);
  } catch (error) {
    if (error instanceof PlatformError) return json({ code: error.code }, STATUS[error.code] ?? 409);
    return json({ code: 'unavailable' }, 503);
  }
}
