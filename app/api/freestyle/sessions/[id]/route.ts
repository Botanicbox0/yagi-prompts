import { freestyleJson, requireFreestyleRoute } from '@/lib/freestyle/http';
import {
  deleteFreestyleSession,
  loadFreestyleSession,
  updateFreestyleSessionSettings,
} from '@/lib/freestyle/runner';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  const auth = await requireFreestyleRoute();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const session = await loadFreestyleSession(auth.deps, auth.viewer.userId, id);
  if (!session) return freestyleJson({ ok: false, code: 'not_found' }, 404);
  return freestyleJson({ ok: true, session });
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

  const session = await updateFreestyleSessionSettings(auth.deps, auth.viewer.userId, id, {
    ...(typeof body.title === 'string' ? { title: body.title } : {}),
    ...(body.settings && typeof body.settings === 'object' ? { settings: body.settings } : {}),
  });
  if (!session) return freestyleJson({ ok: false, code: 'invalid' }, 400);
  return freestyleJson({ ok: true, session });
}

export async function DELETE(request: Request, { params }: Context) {
  const auth = await requireFreestyleRoute(request, { requireSameOrigin: true });
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const removed = await deleteFreestyleSession(auth.deps, auth.viewer.userId, id);
  if (!removed) return freestyleJson({ ok: false, code: 'not_found' }, 404);
  return freestyleJson({ ok: true });
}
