import { NextResponse, type NextRequest } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { freestyleStudioOpen } from '@/lib/freestyle/flags';
import { FREESTYLE_HEADERS } from '@/lib/freestyle/http';
import { createFreestyleMediaStore, isStudioMediaKey, mimeForStudioKey } from '@/lib/freestyle/media';
import { loadPublicPresetSlotMedia } from '@/lib/freestyle/presets';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ slug: string; slotIndex: string }> };

const missing = () => new NextResponse(null, { status: 404, headers: FREESTYLE_HEADERS });

async function serve(_request: NextRequest, context: Context, head: boolean) {
  if (!freestyleStudioOpen()) return missing();
  const sql = await getSqlRunner();
  if (!sql) return new NextResponse(null, { status: 503, headers: FREESTYLE_HEADERS });

  const { slug, slotIndex: rawIdx } = await context.params;
  if (!/^\d+$/.test(rawIdx)) return missing();
  const slotIndex = Number.parseInt(rawIdx, 10);

  const viewer = await getViewer().catch(() => ({ userId: null }));
  const slot = await loadPublicPresetSlotMedia(sql, slug, slotIndex, viewer.userId);
  if (!slot || !isStudioMediaKey(slot.storageKey)) return missing();

  const media = createFreestyleMediaStore();
  let bytes: Uint8Array;
  try {
    bytes = await media.read(slot.storageKey);
  } catch {
    return missing();
  }

  return new NextResponse(head ? null : Buffer.from(bytes), {
    headers: {
      'Cache-Control': 'public, max-age=3600',
      'Content-Type': slot.mime || mimeForStudioKey(slot.storageKey),
      'Content-Length': String(bytes.byteLength),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
    },
  });
}

export const GET = (request: NextRequest, context: Context) => serve(request, context, false);
export const HEAD = (request: NextRequest, context: Context) => serve(request, context, true);
