import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { RenderObjectNotFound, getRenderStore } from '@/lib/renders/store';
import { STUDIO_REF_ASSET_ID_RE } from '@/lib/renders/studio-reference-contract';
import { loadStudioReferenceById } from '@/lib/renders/studio-references';

export const dynamic = 'force-dynamic';

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

function refuse(status: 404 | 500): NextResponse {
  return new NextResponse(null, { status, headers: HEADERS });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const viewer = await getViewer();
  if (!viewer.isAdmin) return refuse(404);

  const { id } = await params;
  if (!STUDIO_REF_ASSET_ID_RE.test(id)) return refuse(404);

  const sql = await getSqlRunner();
  if (!sql) return refuse(404);

  const asset = await loadStudioReferenceById(sql, id);
  if (!asset) return refuse(404);

  const store = await getRenderStore();
  try {
    const signed = await store.url(asset.storageKey, 300);
    if (signed) {
      return new NextResponse(null, {
        status: 302,
        headers: { ...HEADERS, Location: signed },
      });
    }
    const bytes = await store.read(asset.storageKey);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        ...HEADERS,
        'Content-Type': asset.mime,
        'Content-Length': String(bytes.byteLength),
      },
    });
  } catch (error) {
    if (error instanceof RenderObjectNotFound) return refuse(404);
    return refuse(500);
  }
}
