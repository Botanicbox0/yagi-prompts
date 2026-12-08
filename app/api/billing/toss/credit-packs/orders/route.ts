import { getViewer } from '@/lib/auth/viewer';
import { getTossGateway } from '@/lib/billing/toss-gateway';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { getSqlRunner } from '@/lib/db/connect';
import { parseFreestyleCreditPackSelection } from '@/lib/freestyle/credit-packs';
import { freestyleCreditPacksOpen } from '@/lib/freestyle/flags';
import { freestyleErrorStatus, freestyleJson } from '@/lib/freestyle/http';
import { createCreditPackOrder } from '@/lib/freestyle/pack-payments';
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

  let body: { packId?: unknown; units?: unknown; locale?: unknown; returnSessionId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  const pack = parseFreestyleCreditPackSelection({ packId: body.packId, units: body.units });
  if (!pack) {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  const [sql, gateway] = await Promise.all([getSqlRunner(), Promise.resolve(getTossGateway())]);
  if (!sql || !gateway) {
    return freestyleJson({ ok: false, code: 'unavailable' }, 503);
  }

  const locale = body.locale === 'en' ? 'en' : 'ko';
  const returnSessionId =
    typeof body.returnSessionId === 'string' ? body.returnSessionId : null;

  const result = await createCreditPackOrder({ sql, gateway }, viewer, {
    packId: pack.id,
    units: pack.units,
    locale,
    returnSessionId,
  });
  if (!result.ok) {
    return freestyleJson(result, freestyleErrorStatus(result.code));
  }

  return freestyleJson({
    ok: true,
    orderId: result.order.id,
    amountKrw: result.order.amountKrw,
    credits: result.order.credits,
    checkoutUrl: `/billing/credit-packs/${result.order.id}`,
  });
}
