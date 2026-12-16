import { freestyleErrorStatus, freestyleJson, requireFreestyleRoute } from '@/lib/freestyle/http';
import { createFreestylePreset, listMakerFreestylePresets } from '@/lib/freestyle/presets';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireFreestyleRoute(request);
  if (!auth.ok) return auth.response;

  const presets = await listMakerFreestylePresets(auth.deps.sql, auth.viewer.userId);
  return freestyleJson({ ok: true, presets });
}

export async function POST(request: Request) {
  const auth = await requireFreestyleRoute(request, { requireSameOrigin: true });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  const result = await createFreestylePreset(auth.deps, auth.viewer.userId, body);
  if (!result.ok) {
    const status =
      result.code === 'rights_required' ||
      result.code === 'prompt_too_long' ||
      result.code === 'outfit_mask_required'
        ? 400
        : freestyleErrorStatus(result.code);
    return freestyleJson(result, status);
  }
  return freestyleJson({ ok: true, preset: result.preset }, 201);
}
