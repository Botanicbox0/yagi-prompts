import { freestyleBillingEnvironment, getFreestyleCreditBalance } from '@/lib/freestyle/credits';
import { freestyleJson, requireFreestyleRoute } from '@/lib/freestyle/http';
import { pollFreestyleRun, selectFreestyleRun } from '@/lib/freestyle/runner';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ runId: string }> };

export async function POST(request: Request, { params }: Context) {
  const auth = await requireFreestyleRoute(request, { requireSameOrigin: true });
  if (!auth.ok) return auth.response;

  const { runId } = await params;
  const run = await pollFreestyleRun(auth.deps, auth.viewer.userId, runId);
  if (!run) return freestyleJson({ ok: false, code: 'not_found' }, 404);

  const env = freestyleBillingEnvironment(auth.deps.gatewayKind ?? null);
  const balance =
    run.status === 'succeeded' || run.status === 'failed' || run.status === 'cancelled'
      ? await getFreestyleCreditBalance(auth.sql, auth.viewer.userId, env)
      : null;

  return freestyleJson({ ok: true, run, balance });
}

export async function PATCH(request: Request, { params }: Context) {
  const auth = await requireFreestyleRoute(request, { requireSameOrigin: true });
  if (!auth.ok) return auth.response;

  const { runId } = await params;
  const run = await selectFreestyleRun(auth.deps, auth.viewer.userId, runId);
  if (!run) return freestyleJson({ ok: false, code: 'not_found' }, 404);
  return freestyleJson({ ok: true, run });
}
