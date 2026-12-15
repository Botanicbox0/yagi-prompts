import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getRenderStore, RenderObjectNotFound } from '@/lib/renders/store';
import { ownPet, petSchemaReady } from '@/lib/identity/pet-service';

/**
 * Owner-only preview bytes for a saved pet photo (`/api/identity/pet/{id}/image`).
 */
export const dynamic = 'force-dynamic';
const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer.userId) return new Response(null, { status: 401, headers: HEADERS });
  try {
    const sql = await getSqlRunner();
    if (!sql || !(await petSchemaReady(sql))) return new Response(null, { status: 503, headers: HEADERS });
    const row = await ownPet(sql, viewer.userId, (await params).id);
    if (!row) return new Response(null, { status: 404, headers: HEADERS });
    const bytes = await (await getRenderStore()).read(row.input_key);
    return new Response(new Uint8Array(bytes), { headers: { ...HEADERS, 'Content-Type': 'image/png' } });
  } catch (error) {
    if (error instanceof RenderObjectNotFound) return new Response(null, { status: 404, headers: HEADERS });
    console.error('[identity] pet image failed', error instanceof Error ? `${error.name}: ${error.message}` : typeof error);
    return new Response(null, { status: 500, headers: HEADERS });
  }
}
