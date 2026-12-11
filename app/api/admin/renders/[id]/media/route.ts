import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { resolveAdminRenderMediaObject, type AdminRenderMediaKind } from '@/lib/admin/render-media';
import { renderFrameParam } from '@/lib/renders/share';
import { RenderObjectNotFound, getRenderStore } from '@/lib/renders/store';

/**
 * `GET /api/admin/renders/[id]/media` — admin-only gateway for inspecting a render's original
 * input photo, live slot references, or generated result media.
 *
 * Returns 404 (not 401/403) when the viewer is not an admin so the endpoint never confirms its
 * existence to non-admins. Every response is `private, no-store` + `noindex, nofollow` +
 * `X-Content-Type-Options: nosniff`.
 */
export const dynamic = 'force-dynamic';

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

const KINDS: ReadonlySet<string> = new Set([
  'input',
  'result',
  'slot',
  'reference',
  'recipe_asset',
  'campaign_ref',
  'sub_ref',
]);

function parsePositivePos(raw: string | null): number | null | 'invalid' {
  if (raw === null) return null;
  if (!/^\d+$/.test(raw)) return 'invalid';
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 24 ? parsed : 'invalid';
}

function refuse(status: 404 | 500): NextResponse {
  return new NextResponse(null, { status, headers: HEADERS });
}

function attachment(filename: string): string {
  const ascii = filename.replace(/["\\]/g, '').replace(/[^\x20-\x7e]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const viewer = await getViewer();
  if (!viewer.isAdmin) return refuse(404);

  const { id } = await params;
  const url = new URL(request.url);
  const rawKind = url.searchParams.get('kind');
  if (!rawKind || !KINDS.has(rawKind)) return refuse(404);
  const kind = rawKind as AdminRenderMediaKind;

  const poster = url.searchParams.get('poster') === '1';
  const download = !poster && url.searchParams.get('download') === '1';
  const frame = renderFrameParam(url.searchParams.get('frame'));
  const slot = url.searchParams.get('slot');
  const pos = parsePositivePos(url.searchParams.get('pos'));
  const ref = url.searchParams.get('ref');

  if (frame === 'invalid' || pos === 'invalid') return refuse(404);
  if (kind !== 'result' && (poster || frame !== null)) return refuse(404);
  if (poster && frame !== null) return refuse(404);
  if (kind === 'slot' && !slot) return refuse(404);
  if ((kind === 'reference' || kind === 'campaign_ref' || kind === 'sub_ref') && pos === null) return refuse(404);
  if (kind === 'recipe_asset' && (!ref || !/^ast_[0-9a-f]{32}$/.test(ref))) return refuse(404);

  const sql = await getSqlRunner();
  if (sql === null) return refuse(404);

  const object = await resolveAdminRenderMediaObject(sql, {
    renderId: id,
    kind,
    frame,
    poster,
    slot,
    pos,
    ref,
  });
  if (!object) return refuse(404);

  const store = await getRenderStore();
  try {
    const signed = await store.url(
      object.key,
      300,
      download ? { download: object.filename } : undefined,
    );
    if (signed) {
      return new NextResponse(null, {
        status: 302,
        headers: { ...HEADERS, Location: signed },
      });
    }

    const bytes = await store.read(object.key);
    const headers: Record<string, string> = {
      ...HEADERS,
      'Content-Type': object.mime,
      'Content-Length': String(bytes.byteLength),
    };
    if (download) {
      headers['Content-Disposition'] = attachment(object.filename);
    }
    return new NextResponse(new Uint8Array(bytes), { status: 200, headers });
  } catch (error) {
    if (error instanceof RenderObjectNotFound) return refuse(404);
    console.error(
      '[admin] render media read failed',
      error instanceof Error ? `${error.name}: ${error.message}` : typeof error,
    );
    return refuse(500);
  }
}
