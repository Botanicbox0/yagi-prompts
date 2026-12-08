import { freestyleJson, requireFreestyleRoute } from '@/lib/freestyle/http';
import { createFreestyleSession, listFreestyleSessions } from '@/lib/freestyle/runner';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireFreestyleRoute();
  if (!auth.ok) return auth.response;

  const sessions = await listFreestyleSessions(auth.sql, auth.viewer.userId);
  return freestyleJson({ ok: true, sessions });
}

export async function POST(request: Request) {
  const auth = await requireFreestyleRoute(request, { requireSameOrigin: true });
  if (!auth.ok) return auth.response;

  let body: { title?: string; locale?: 'ko' | 'en'; settings?: Record<string, unknown> } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const session = await createFreestyleSession(auth.sql, auth.viewer.userId, {
    locale: body.locale === 'en' ? 'en' : 'ko',
    title: typeof body.title === 'string' ? body.title : undefined,
    settings: body.settings as Parameters<typeof createFreestyleSession>[2] extends infer T
      ? T extends { settings?: infer S }
        ? S
        : never
      : never,
  });
  if (!session) return freestyleJson({ ok: false, code: 'unavailable' }, 503);
  return freestyleJson({ ok: true, session }, 201);
}
