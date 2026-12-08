import { getViewer } from '@/lib/auth/viewer';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { getSqlRunner } from '@/lib/db/connect';
import { freestyleCreditPacksOpen } from '@/lib/freestyle/flags';
import { freestyleJson } from '@/lib/freestyle/http';
import {
  loadOwnCreditPackOrder,
  recordCreditPackConsent,
} from '@/lib/freestyle/pack-payments';
import { STORE_CHECKOUT_UNAVAILABLE, storeCheckoutRefused } from '@/lib/mobile/store-bridge';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  if (storeCheckoutRefused(request)) {
    return freestyleJson({ ok: false, code: STORE_CHECKOUT_UNAVAILABLE }, 403);
  }
  if (!freestyleCreditPacksOpen()) {
    return freestyleJson({ ok: false, code: 'not_open' }, 404);
  }
  if (!isSameOrigin(request)) {
    return freestyleJson({ ok: false, code: 'forbidden' }, 403);
  }
  const viewer = await getViewer();
  if (!viewer.userId) {
    return freestyleJson({ ok: false, code: 'sign_in_required' }, 401);
  }

  let body: { consent?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }
  if (body.consent !== true) {
    return freestyleJson({ ok: false, code: 'consent_required' }, 400);
  }

  const sql = await getSqlRunner();
  if (!sql) {
    return freestyleJson({ ok: false, code: 'unavailable' }, 503);
  }

  const { id } = await params;
  const order = await loadOwnCreditPackOrder(sql, viewer, id);
  if (!order) return freestyleJson({ ok: false, code: 'not_found' }, 404);
  if (order.status !== 'pending') return freestyleJson({ ok: false, code: 'conflict' }, 409);

  const recorded = await recordCreditPackConsent(sql, viewer, id);
  if (!recorded) return freestyleJson({ ok: false, code: 'conflict' }, 409);

  return freestyleJson({ ok: true });
}
