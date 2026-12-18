import { FREESTYLE_LIMITS } from '@/lib/freestyle/contracts';
import { freestyleErrorStatus, freestyleJson, requireFreestyleRoute } from '@/lib/freestyle/http';
import {
  attachRunOutputAsset,
  attachSavedPetAsset,
  attachSavedSelfieAsset,
  confirmFreestyleFashionMask,
  deleteFreestyleAsset,
  updateFreestyleAsset,
  uploadFreestyleAsset,
} from '@/lib/freestyle/runner';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  const auth = await requireFreestyleRoute(request, { requireSameOrigin: true });
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const contentType = request.headers.get('content-type') ?? '';

  if (contentType.includes('multipart/form-data')) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return freestyleJson({ ok: false, code: 'invalid' }, 400);
    }
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return freestyleJson({ ok: false, code: 'bad_file' }, 400);
    }
    if (file.size === 0 || file.size > FREESTYLE_LIMITS.videoBytesMax) {
      return freestyleJson({ ok: false, code: 'too_large' }, 413);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const roleRaw = formData.get('role');
    const role = typeof roleRaw === 'string' ? roleRaw : undefined;
    const slotIndexRaw = formData.get('slotIndex');
    const slotIndexParsed =
      typeof slotIndexRaw === 'string' && /^\d+$/.test(slotIndexRaw.trim())
        ? Number.parseInt(slotIndexRaw.trim(), 10)
        : undefined;
    const rightsRaw = formData.get('rightsConfirmed');
    const rightsConfirmed = rightsRaw === 'true' || rightsRaw === '1';
    const autoMaskRaw = formData.get('autoMaskFashion');
    const autoMaskFashion = autoMaskRaw === 'true' || autoMaskRaw === '1';
    const localeRaw = formData.get('locale');
    const locale = localeRaw === 'en' ? 'en' : 'ko';

    const result = await uploadFreestyleAsset(auth.deps, auth.viewer.userId, id, {
      bytes,
      filename: file.name || 'upload',
      role,
      ...(slotIndexParsed !== undefined ? { slotIndex: slotIndexParsed } : {}),
      rightsConfirmed,
      autoMaskFashion,
      locale,
    });
    if (!result.ok) {
      return freestyleJson(result, freestyleErrorStatus(result.code));
    }
    return freestyleJson({ ok: true, asset: result.asset }, 201);
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  if (body.useSavedSelfie === true) {
    const slotIndex =
      typeof body.slotIndex === 'number' && Number.isInteger(body.slotIndex)
        ? body.slotIndex
        : undefined;
    const result = await attachSavedSelfieAsset(
      auth.deps,
      auth.viewer.userId,
      id,
      slotIndex !== undefined ? { slotIndex } : undefined,
    );
    if (!result.ok) {
      return freestyleJson(result, freestyleErrorStatus(result.code));
    }
    return freestyleJson({ ok: true, asset: result.asset }, 201);
  }

  if (typeof body.savedPetId === 'string') {
    const result = await attachSavedPetAsset(
      auth.deps,
      auth.viewer.userId,
      id,
      body.savedPetId,
    );
    if (!result.ok) {
      return freestyleJson(result, freestyleErrorStatus(result.code));
    }
    return freestyleJson({ ok: true, asset: result.asset }, 201);
  }

  if (typeof body.fromRunId === 'string') {
    const role = typeof body.role === 'string' ? body.role : undefined;
    const result = await attachRunOutputAsset(
      auth.deps,
      auth.viewer.userId,
      id,
      body.fromRunId,
      role,
    );
    if (!result.ok) {
      return freestyleJson(result, freestyleErrorStatus(result.code));
    }
    return freestyleJson({ ok: true, asset: result.asset }, 201);
  }

  return freestyleJson({ ok: false, code: 'invalid' }, 400);
}

export async function PATCH(request: Request, { params }: Context) {
  const auth = await requireFreestyleRoute(request, { requireSameOrigin: true });
  if (!auth.ok) return auth.response;

  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }
  if (typeof body.assetId !== 'string') {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  if (body.fashionMaskAction === 'mask' || body.fashionMaskAction === 'confirm_garment_only') {
    const masked = await confirmFreestyleFashionMask(auth.deps, auth.viewer.userId, id, body.assetId, {
      action: body.fashionMaskAction,
      ...(typeof body.cropTopPercent === 'number' ? { cropTopPercent: body.cropTopPercent } : {}),
      ...(body.maskMode === 'blur' ? { mode: 'blur' } : { mode: 'crop' }),
    });
    if (!masked.ok) {
      return freestyleJson(masked, freestyleErrorStatus(masked.code));
    }
    return freestyleJson({ ok: true, asset: masked.asset });
  }

  const asset = await updateFreestyleAsset(auth.deps, auth.viewer.userId, id, body.assetId, {
    ...(typeof body.role === 'string' ? { role: body.role } : {}),
    ...(body.rightsConfirmed === true ? { rightsConfirmed: true } : {}),
  });
  if (!asset) return freestyleJson({ ok: false, code: 'not_found' }, 404);
  return freestyleJson({ ok: true, asset });
}

export async function DELETE(request: Request, { params }: Context) {
  const auth = await requireFreestyleRoute(request, { requireSameOrigin: true });
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const { searchParams } = new URL(request.url);
  let assetId = searchParams.get('assetId');
  if (!assetId) {
    try {
      const body = (await request.json()) as { assetId?: unknown };
      if (typeof body.assetId === 'string') assetId = body.assetId;
    } catch {
      assetId = null;
    }
  }
  if (!assetId) return freestyleJson({ ok: false, code: 'invalid' }, 400);

  const removed = await deleteFreestyleAsset(auth.deps, auth.viewer.userId, id, assetId);
  if (!removed) return freestyleJson({ ok: false, code: 'not_found' }, 404);
  return freestyleJson({ ok: true });
}
