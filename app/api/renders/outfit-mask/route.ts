import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { cleanSlotPhoto, SLOT_PHOTO_MAX_BYTES } from '@/lib/renders/cast-inputs';
import { autoMaskOutfitReference, cropNeckDownOutfitReference } from '@/lib/renders/outfit-mask';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: HEADERS });
}

/**
 * `POST /api/renders/outfit-mask` — authenticated preview endpoint for customer outfit reference
 * images (`slot_look_ref`). Strips EXIF, detects any visible human face/head, composites `#808080`
 * gray masking when needed, and returns a live preview data URL so any template-customizer UI can
 * immediately confirm face masking before the user submits a render.
 */
export async function POST(request: Request): Promise<NextResponse> {
  if (!isSameOrigin(request)) return json({ ok: false, code: 'forbidden' }, 403);
  const viewer = await getViewer();
  if (viewer.userId === null) return json({ ok: false, code: 'sign_in_required' }, 401);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, code: 'bad_request' }, 400);
  }

  const file = form.get('file') ?? form.get('slot_look_ref');
  if (!(file instanceof File) || file.size <= 0) {
    return json({ ok: false, code: 'bad_slot_photo' }, 400);
  }
  if (file.size > SLOT_PHOTO_MAX_BYTES) {
    return json({ ok: false, code: 'photo_too_large' }, 413);
  }

  let cleaned;
  try {
    cleaned = await cleanSlotPhoto({
      bytes: new Uint8Array(await file.arrayBuffer()),
      mime: file.type,
    });
  } catch {
    return json({ ok: false, code: 'bad_slot_photo' }, 400);
  }

  const urlMode = new URL(request.url).searchParams.get('mode');
  const formMode = form.get('mode');
  const guardMode = (typeof formMode === 'string' ? formMode : urlMode) === 'neck_down_crop' ? 'neck_down_crop' : 'grey_mask';

  try {
    const result =
      guardMode === 'neck_down_crop'
        ? await cropNeckDownOutfitReference(cleaned)
        : await autoMaskOutfitReference(cleaned);
    const previewDataUrl = `data:${result.mime};base64,${Buffer.from(result.bytes).toString('base64')}`;
    return json(
      {
        ok: true,
        masked: result.masked,
        mode: result.mode,
        boxCount: result.boxCount,
        width: result.width,
        height: result.height,
        previewDataUrl,
      },
      200,
    );
  } catch {
    return json({ ok: false, code: 'bad_slot_photo' }, 400);
  }
}
