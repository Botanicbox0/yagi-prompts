import { getViewer } from '@/lib/auth/viewer';
import type { FakeTossGateway } from '@/lib/billing/toss-fake';
import { getTossGateway } from '@/lib/billing/toss-gateway';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { getSqlRunner } from '@/lib/db/connect';
import { freestyleCreditPacksOpen } from '@/lib/freestyle/flags';
import { freestyleErrorStatus, freestyleJson } from '@/lib/freestyle/http';
import {
  confirmCreditPackOrder,
  loadOwnCreditPackOrder,
} from '@/lib/freestyle/pack-payments';
import { STORE_CHECKOUT_UNAVAILABLE, storeCheckoutRefused } from '@/lib/mobile/store-bridge';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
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

  let body: { orderId?: unknown; paymentKey?: unknown; amount?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  const [sql, gateway] = await Promise.all([getSqlRunner(), Promise.resolve(getTossGateway())]);
  if (!sql || !gateway) {
    return freestyleJson({ ok: false, code: 'unavailable' }, 503);
  }

  const orderId = typeof body.orderId === 'string' ? body.orderId : '';
  const order = await loadOwnCreditPackOrder(sql, viewer, orderId);
  if (!order) {
    return freestyleJson({ ok: false, code: 'not_found' }, 404);
  }

  let paymentKey = typeof body.paymentKey === 'string' ? body.paymentKey : '';
  if (gateway.kind === 'fake') {
    const fake = gateway as FakeTossGateway;
    fake.authorize(order.id, order.amount_krw);
    paymentKey = fake.keyFor(order.id);
  }

  const result = await confirmCreditPackOrder({ sql, gateway }, viewer, {
    orderId: order.id,
    paymentKey,
    amount: Number(body.amount),
  });
  if (!result.ok) {
    return freestyleJson(result, freestyleErrorStatus(result.code));
  }

  const returnUrl = `/${order.locale}/direct${
    result.returnSessionId
      ? `?session=${encodeURIComponent(result.returnSessionId)}&topup=success`
      : '?topup=success'
  }`;

  return freestyleJson({
    ok: true,
    orderId: result.orderId,
    credits: result.credits,
    packId: result.packId,
    alreadyPaid: result.alreadyPaid,
    returnUrl,
  });
}
