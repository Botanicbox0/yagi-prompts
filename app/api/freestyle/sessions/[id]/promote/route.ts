import { PromoteTemplateRequestSchema } from '@/lib/freestyle/contracts';
import { freestyleErrorStatus, freestyleJson, requireFreestyleRoute } from '@/lib/freestyle/http';
import { promoteSessionToTemplateDraft } from '@/lib/freestyle/promote';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  const auth = await requireFreestyleRoute(request, { requireSameOrigin: true });
  if (!auth.ok) return auth.response;

  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  const parsed = PromoteTemplateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  const result = await promoteSessionToTemplateDraft(
    auth.deps,
    auth.viewer,
    id,
    parsed.data,
  );
  if (!result.ok) {
    return freestyleJson(result, freestyleErrorStatus(result.code));
  }
  return freestyleJson(result);
}
