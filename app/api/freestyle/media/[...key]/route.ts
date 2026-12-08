import { NextResponse, type NextRequest } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { freestyleStudioOpen } from '@/lib/freestyle/flags';
import { FREESTYLE_HEADERS } from '@/lib/freestyle/http';
import {
  createFreestyleMediaStore,
  isStudioMediaKey,
  mimeForStudioKey,
  studioMediaAttachmentHeader,
} from '@/lib/freestyle/media';
import { verifyFreestyleMediaOwnership } from '@/lib/freestyle/runner';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ key: string[] }> };

const missing = () => new NextResponse(null, { status: 404, headers: FREESTYLE_HEADERS });
const unauthorized = () => new NextResponse(null, { status: 401, headers: FREESTYLE_HEADERS });

async function serve(request: NextRequest, context: Context, head: boolean) {
  if (!freestyleStudioOpen()) return missing();
  const viewer = await getViewer();
  if (!viewer.userId) return unauthorized();
  const sql = await getSqlRunner();
  if (!sql) return new NextResponse(null, { status: 503, headers: FREESTYLE_HEADERS });

  const key = (await context.params).key.join('/');
  if (!isStudioMediaKey(key)) return missing();

  const owned = await verifyFreestyleMediaOwnership(sql, viewer.userId, key);
  if (!owned) return missing();

  const media = createFreestyleMediaStore();
  let bytes: Uint8Array;
  try {
    bytes = await media.read(key);
  } catch {
    return missing();
  }

  const contentType = owned.mime || mimeForStudioKey(key);
  const headers: Record<string, string> = {
    ...FREESTYLE_HEADERS,
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'",
  };
  if (request.nextUrl.searchParams.get('download') === '1') {
    headers['Content-Disposition'] = studioMediaAttachmentHeader(
      key,
      request.nextUrl.searchParams.get('name') ?? owned.filename,
    );
  }

  const total = bytes.byteLength;
  const range = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get('range')?.trim() ?? '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
    if (start > end || start >= total) {
      return new NextResponse(null, {
        status: 416,
        headers: { ...headers, 'Content-Range': `bytes */${total}` },
      });
    }
    const slice = bytes.subarray(start, end + 1);
    return new NextResponse(head ? null : Buffer.from(slice), {
      status: 206,
      headers: {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': String(slice.byteLength),
      },
    });
  }

  return new NextResponse(head ? null : Buffer.from(bytes), {
    headers: { ...headers, 'Content-Length': String(total) },
  });
}

export const GET = (request: NextRequest, context: Context) => serve(request, context, false);
export const HEAD = (request: NextRequest, context: Context) => serve(request, context, true);
