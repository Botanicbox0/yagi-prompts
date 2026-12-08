import { getViewer } from '@/lib/auth/viewer';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { mayEnrollSubscription, subscriptionQaAllowed } from '@/lib/creator-subscriptions/access';
import { logSubscriptionApiError, readSubscriptionJson, subscriptionFailure, subscriptionJson } from '@/lib/creator-subscriptions/http';
import { isSubscriptionPlan } from '@/lib/creator-subscriptions/plans';
import { getSubscriptionSummary, planChangeSchemaReady, UUID } from '@/lib/creator-subscriptions/repo';
import { getSubscriptionContext, liveSubscriptionAvailability, subscriptionLiveQaReady } from '@/lib/creator-subscriptions/runtime';
import { beginUpgrade, chargeUpgrade, quoteUpgrade } from '@/lib/creator-subscriptions/upgrade';
import { STORE_CHECKOUT_UNAVAILABLE, storeCheckoutRefused } from '@/lib/mobile/store-bridge';
import { sameOriginMutation } from '@/lib/routing/surfaces';

/**
 * `GET  /api/creator-subscriptions/{id}/upgrade?to=creator` — what moving up costs now and adds now.
 * `POST /api/creator-subscriptions/{id}/upgrade` — charge the difference and change the plan.
 *
 * Card subscribers on the web only: a store binary is refused here as it is at the edge, and a subscription
 * the App Store sells answers `store_managed`. Every answer is `private, no-store` (subscriptionJson).
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  if (storeCheckoutRefused(request)) return subscriptionFailure(STORE_CHECKOUT_UNAVAILABLE);
  // A same-origin read carries no Origin header; a cross-site one is refused by what the browser does send.
  if (!sameOriginMutation(new URL(request.url), request.headers)) return subscriptionFailure('forbidden');
  const viewer = await getViewer();
  if (!viewer.userId) return subscriptionFailure('sign_in_required');
  const to = new URL(request.url).searchParams.get('to');
  const id = (await params).id;
  if (!UUID.test(id) || !isSubscriptionPlan(to)) return subscriptionFailure('bad_request');
  try {
    const deps = await getSubscriptionContext();
    if (!deps || !await planChangeSchemaReady(deps.sql)) return subscriptionFailure('unavailable');
    if (deps.environment === 'test' && !subscriptionQaAllowed(viewer)) return subscriptionFailure('not_open');
    const result = await quoteUpgrade(deps, viewer, { subscriptionId: id, toPlanId: to });
    return result.ok ? subscriptionJson({ ok: true, quote: result.quote }) : subscriptionFailure(result.code);
  } catch (error) { logSubscriptionApiError('GET /api/creator-subscriptions/[id]/upgrade', error); return subscriptionFailure('unavailable'); }
}

export async function POST(request: Request, { params }: Context) {
  if (storeCheckoutRefused(request)) return subscriptionFailure(STORE_CHECKOUT_UNAVAILABLE);
  if (!isSameOrigin(request)) return subscriptionFailure('forbidden');
  const viewer = await getViewer();
  if (!viewer.userId) return subscriptionFailure('sign_in_required');
  const input = await readSubscriptionJson(request);
  const id = (await params).id;
  if (!input || !UUID.test(id) || !isSubscriptionPlan(input.toPlanId) || typeof input.requestId !== 'string' || !UUID.test(input.requestId)
    || typeof input.expectedAmountKrw !== 'number' || !Number.isSafeInteger(input.expectedAmountKrw) || input.expectedAmountKrw <= 0)
    return subscriptionFailure('bad_request');
  if (input.consent !== true || typeof input.consentVersion !== 'string') return subscriptionFailure('consent_required');
  try {
    const deps = await getSubscriptionContext();
    if (!deps || !await planChangeSchemaReady(deps.sql)) return subscriptionFailure('unavailable');
    if (deps.environment === 'test' && !subscriptionQaAllowed(viewer)) return subscriptionFailure('not_open');
    const availability = await liveSubscriptionAvailability();
    const liveQaReady = viewer.isAdmin && deps.environment === 'live' && process.env.CREATOR_SUBSCRIPTION_LIVE_QA === 'on' && await subscriptionLiveQaReady(deps.sql);
    const begun = await beginUpgrade(deps, viewer, {
      subscriptionId: id, toPlanId: input.toPlanId, requestId: input.requestId, consentVersion: input.consentVersion,
      expectedAmountKrw: input.expectedAmountKrw,
      enrollmentOpen: mayEnrollSubscription(viewer, input.toPlanId, availability, deps.environment, process.env, liveQaReady),
    });
    if (!begun.ok) return subscriptionFailure(begun.code);
    // Ownership, the plan, the amount and the period were all decided under locks above; this sends the one order.
    const result = await chargeUpgrade(deps, begun.changeId);
    if (!result.ok) return subscriptionFailure(result.code);
    return subscriptionJson({ ok: true, subscription: await getSubscriptionSummary(deps.sql, viewer.userId, { environment: deps.environment, subscriptionId: result.subscriptionId }) });
  } catch (error) { logSubscriptionApiError('POST /api/creator-subscriptions/[id]/upgrade', error); return subscriptionFailure('unavailable'); }
}
