import { getViewer } from '@/lib/auth/viewer';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { mayEnrollSubscription, subscriptionQaAllowed } from '@/lib/creator-subscriptions/access';
import { cancelScheduledDowngrade, scheduleDowngrade } from '@/lib/creator-subscriptions/downgrade';
import { logSubscriptionApiError, readSubscriptionJson, subscriptionFailure, subscriptionJson } from '@/lib/creator-subscriptions/http';
import { isSubscriptionPlan, planAllowsVideo } from '@/lib/creator-subscriptions/plans';
import { getSubscriptionSummary, planChangeSchemaReady, UUID } from '@/lib/creator-subscriptions/repo';
import { getSubscriptionContext, liveSubscriptionAvailability, subscriptionLiveQaReady } from '@/lib/creator-subscriptions/runtime';

/**
 * `POST   /api/creator-subscriptions/{id}/downgrade` — schedule a lower plan starting on the next billing date.
 * `DELETE /api/creator-subscriptions/{id}/downgrade` — cancel a pending downgrade before renewal runs.
 *
 * No immediate card payment occurs here; existing card subscribers keep their current plan until period end.
 * App Store subscriptions (`provider === 'apple'`) are rejected with `store_managed`.
 */
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  if (!isSameOrigin(request)) return subscriptionFailure('forbidden');
  const viewer = await getViewer();
  if (!viewer.userId) return subscriptionFailure('sign_in_required');
  const input = await readSubscriptionJson(request);
  const id = (await params).id;
  if (!input || !UUID.test(id) || !isSubscriptionPlan(input.toPlanId)) return subscriptionFailure('bad_request');
  if (input.consent !== true || typeof input.consentVersion !== 'string') return subscriptionFailure('consent_required');
  if (!planAllowsVideo(input.toPlanId) && input.starterImageOnlyAck !== true) return subscriptionFailure('starter_ack_required');
  try {
    const deps = await getSubscriptionContext();
    if (!deps || !await planChangeSchemaReady(deps.sql)) return subscriptionFailure('unavailable');
    if (deps.environment === 'test' && !subscriptionQaAllowed(viewer)) return subscriptionFailure('not_open');
    const availability = await liveSubscriptionAvailability();
    const liveQaReady = viewer.isAdmin && deps.environment === 'live' && process.env.CREATOR_SUBSCRIPTION_LIVE_QA === 'on' && await subscriptionLiveQaReady(deps.sql);
    const result = await scheduleDowngrade(deps, viewer, {
      subscriptionId: id,
      toPlanId: input.toPlanId,
      consentVersion: input.consentVersion,
      starterImageOnlyAck: input.starterImageOnlyAck === true,
      enrollmentOpen: mayEnrollSubscription(viewer, input.toPlanId, availability, deps.environment, process.env, liveQaReady),
    });
    if (!result.ok) return subscriptionFailure(result.code);
    return subscriptionJson({
      ok: true,
      subscription: await getSubscriptionSummary(deps.sql, viewer.userId, { environment: deps.environment, subscriptionId: result.subscriptionId }),
    });
  } catch (error) { logSubscriptionApiError('POST /api/creator-subscriptions/[id]/downgrade', error); return subscriptionFailure('unavailable'); }
}

export async function DELETE(request: Request, { params }: Context) {
  if (!isSameOrigin(request)) return subscriptionFailure('forbidden');
  const viewer = await getViewer();
  if (!viewer.userId) return subscriptionFailure('sign_in_required');
  const id = (await params).id;
  if (!UUID.test(id)) return subscriptionFailure('bad_request');
  try {
    const deps = await getSubscriptionContext();
    if (!deps || !await planChangeSchemaReady(deps.sql)) return subscriptionFailure('unavailable');
    if (deps.environment === 'test' && !subscriptionQaAllowed(viewer)) return subscriptionFailure('not_open');
    const result = await cancelScheduledDowngrade(deps, viewer, id);
    if (!result.ok) return subscriptionFailure(result.code);
    return subscriptionJson({
      ok: true,
      subscription: await getSubscriptionSummary(deps.sql, viewer.userId, { environment: deps.environment, subscriptionId: result.subscriptionId }),
    });
  } catch (error) { logSubscriptionApiError('DELETE /api/creator-subscriptions/[id]/downgrade', error); return subscriptionFailure('unavailable'); }
}
