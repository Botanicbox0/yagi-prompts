import { FreestyleSourceContextSchema } from '@/lib/freestyle/contracts';
import { freestyleErrorStatus, freestyleJson, requireFreestyleRoute } from '@/lib/freestyle/http';
import { materializeSessionFromPreset } from '@/lib/freestyle/presets';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireFreestyleRoute(request, { requireSameOrigin: true });
  if (!auth.ok) return auth.response;

  let body: { preset?: unknown; locale?: unknown; sourceContext?: unknown };
  try {
    body = (await request.json()) as { preset?: unknown; locale?: unknown; sourceContext?: unknown };
  } catch {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }
  const presetSlugOrId = typeof body.preset === 'string' ? body.preset.trim() : '';
  if (!presetSlugOrId) {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }
  const parsedSource = body.sourceContext
    ? FreestyleSourceContextSchema.safeParse(body.sourceContext)
    : null;

  const result = await materializeSessionFromPreset(auth.deps, auth.viewer.userId, {
    presetSlugOrId,
    locale: body.locale === 'en' ? 'en' : 'ko',
    ...(parsedSource?.success ? { sourceContext: parsedSource.data } : {}),
  });
  if (!result.ok) {
    return freestyleJson(result, freestyleErrorStatus(result.code));
  }
  return freestyleJson({ ok: true, session: result.session, preset: result.preset }, 201);
}
