import { ChatTurnRequestSchema } from '@/lib/freestyle/contracts';
import { freestyleErrorStatus, freestyleJson, requireFreestyleRoute } from '@/lib/freestyle/http';
import { postFreestyleChatTurn } from '@/lib/freestyle/runner';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  const auth = await requireFreestyleRoute(request, { requireSameOrigin: true });
  if (!auth.ok) return auth.response;

  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  const parsed = ChatTurnRequestSchema.safeParse(body);
  if (!parsed.success) {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  const locale = body.locale === 'en' ? 'en' : body.locale === 'ko' ? 'ko' : undefined;
  const result = await postFreestyleChatTurn(auth.deps, auth.viewer.userId, id, {
    message: parsed.data.message,
    assetIds: parsed.data.assetIds,
    settings: parsed.data.settings,
    locale,
  });
  if (!result.ok) {
    return freestyleJson(result, freestyleErrorStatus(result.code));
  }
  return freestyleJson(result);
}
