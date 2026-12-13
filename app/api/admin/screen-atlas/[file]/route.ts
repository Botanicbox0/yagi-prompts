import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth/viewer';

export const dynamic = 'force-dynamic';

const ALLOWED_FILE_RE = /^(?:manifest\.json|[a-z0-9-]+-(?:desktop|mobile)\.webp)$/;

const PRIVATE_HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

function notFoundResponse(): NextResponse {
  return new NextResponse(null, { status: 404, headers: PRIVATE_HEADERS });
}

/**
 * `GET /api/admin/screen-atlas/[file]` — Serves captured WebP screenshots and capture manifest
 * strictly to authenticated admins from `docs/design/atlas-shots/`.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ file: string }> },
): Promise<NextResponse> {
  try {
    await requireAdmin();
  } catch {
    return notFoundResponse();
  }

  const { file } = await context.params;
  if (!ALLOWED_FILE_RE.test(file)) {
    return notFoundResponse();
  }

  const diskPath = join(process.cwd(), 'docs', 'design', 'atlas-shots', file);
  let bytes: Buffer;
  try {
    bytes = await readFile(diskPath);
  } catch {
    return notFoundResponse();
  }

  const contentType = file.endsWith('.json')
    ? 'application/json; charset=utf-8'
    : 'image/webp';

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      ...PRIVATE_HEADERS,
      'Content-Type': contentType,
      'Content-Length': String(bytes.byteLength),
    },
  });
}
