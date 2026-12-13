import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { ASSET_HANDLE } from '@/lib/recipes/schema';
import { RenderObjectNotFound, extensionFor, getRenderStore } from '@/lib/renders/store';

/**
 * `GET /api/admin/format-assets/[id]/media` — admin-only media proxy for maker recipe v2
 * private assets (`platform_format_assets`) and reusable `studio_reference_assets` handles.
 *
 * Returns 404 (not 401/403) with `private, no-store` for all non-admins and never reads storage
 * keys from query params or embeds raw signed URLs into HTML.
 */
export const dynamic = 'force-dynamic';

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

const ALLOWED_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'audio/webm',
]);

function refuse(status: 404 | 500): NextResponse {
  return new NextResponse(null, { status, headers: HEADERS });
}

function attachment(filename: string): string {
  const ascii = filename.replace(/["\\]/g, '').replace(/[^\x20-\x7e]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

async function resolveAssetObject(
  id: string,
): Promise<{ key: string; mime: string } | null> {
  const sql = await getSqlRunner();
  if (sql === null) return null;

  const { rows: tableRows } = await sql.query<{
    format_assets: boolean;
    studio_assets: boolean;
  }>(
    `select
       to_regclass('public.platform_format_assets') is not null as format_assets,
       to_regclass('public.studio_reference_assets') is not null as studio_assets`,
  );
  const tables = tableRows[0];

  if (tables?.format_assets) {
    const { rows } = await sql.query<{ storage_key: string; mime: string }>(
      `select storage_key, mime
         from platform_format_assets
        where id = $1
        limit 1`,
      [id],
    );
    const row = rows[0];
    if (row && ALLOWED_MIMES.has(row.mime)) {
      return { key: row.storage_key, mime: row.mime };
    }
  }

  if (tables?.studio_assets) {
    const { rows } = await sql.query<{ storage_key: string; mime: string }>(
      `select storage_key, mime
         from studio_reference_assets
        where id = $1 and archived_at is null
        limit 1`,
      [id],
    );
    const row = rows[0];
    if (row && ALLOWED_MIMES.has(row.mime)) {
      return { key: row.storage_key, mime: row.mime };
    }
  }

  return null;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const viewer = await getViewer();
  if (!viewer.isAdmin) return refuse(404);

  const { id } = await params;
  if (!ASSET_HANDLE.test(id)) return refuse(404);

  const object = await resolveAssetObject(id);
  if (!object) return refuse(404);

  const url = new URL(request.url);
  const download = url.searchParams.get('download') === '1';
  const filename = `twings-asset-${id.slice(0, 12)}.${extensionFor(object.mime)}`;

  const store = await getRenderStore();
  try {
    const signed = await store.url(
      object.key,
      300,
      download ? { download: filename } : undefined,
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
      headers['Content-Disposition'] = attachment(filename);
    }
    return new NextResponse(new Uint8Array(bytes), { status: 200, headers });
  } catch (error) {
    if (error instanceof RenderObjectNotFound) return refuse(404);
    console.error(
      '[admin] format-asset media read failed',
      error instanceof Error ? `${error.name}: ${error.message}` : typeof error,
    );
    return refuse(500);
  }
}
