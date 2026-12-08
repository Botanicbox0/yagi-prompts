import type { Viewer } from '@/lib/auth/identity';
import { isEditEligiblePlan, isSubscriptionPlan, normalizeSubscriptionPlanId, planAllowsVideo, SUBSCRIPTION_PLAN_IDS, SUBSCRIPTION_PLAN_VERSION } from './plans';
import { loadSubscription, planChangeTablePresent, subscriptionProvider, UUID } from './repo';
import type { Failure, PeriodRow, SubscriptionDeps, SubscriptionPlanId, SubscriptionRow } from './types';

export type DowngradeResult = { ok: true; subscriptionId: string } | Failure;

const fail = (code: string): Failure => ({ ok: false, code });
const clock = (deps: Pick<SubscriptionDeps, 'now'>) => deps.now?.() ?? new Date();
const consistent = (deps: Pick<SubscriptionDeps, 'environment' | 'gateway'>) => deps.environment === deps.gateway.kind;
const planRank = (planId: SubscriptionPlanId) => SUBSCRIPTION_PLAN_IDS.indexOf(planId);

/**
 * Schedules a card subscriber to move to a lower plan on the next billing date.
 * The current plan, price, and remaining credits stay active until the current period ends.
 */
export async function scheduleDowngrade(deps: SubscriptionDeps, viewer: Viewer, input: {
  subscriptionId: string; toPlanId: string; consentVersion: string; starterImageOnlyAck?: boolean; enrollmentOpen: boolean;
}): Promise<DowngradeResult> {
  if (!viewer.userId) return fail('sign_in_required');
  if (!consistent(deps)) return fail('unavailable');
  if (!UUID.test(input.subscriptionId) || !isSubscriptionPlan(input.toPlanId)) return fail('bad_request');
  const toPlanId: SubscriptionPlanId = input.toPlanId;
  const now = clock(deps);
  return deps.sql.transaction(async tx => {
    const s = await loadSubscription(tx, input.subscriptionId, true);
    if (!s || s.user_id !== viewer.userId || s.environment !== deps.environment) return fail('not_found');
    if (subscriptionProvider(s) !== 'toss') return fail('store_managed');
    if (!('scheduled_plan_id' in s)) return fail('unavailable');
    const from = normalizeSubscriptionPlanId(s.plan_id);
    if (s.status !== 'active' || !s.billing_key_ciphertext || s.plan_version !== SUBSCRIPTION_PLAN_VERSION
      || planRank(toPlanId) >= planRank(from)) return fail('not_downgradable');
    if (s.cancel_at_period_end) return fail('cancel_scheduled');
    const p = (await tx.query<PeriodRow>(
      `select * from creator_subscription_periods where subscription_id=$1 and period_index=$2 for update`,
      [s.id, s.current_period_index])).rows[0];
    if (!p || p.status !== 'paid' || new Date(p.starts_at) > now || new Date(p.ends_at) <= now) return fail('period_expired');
    const unsettledPeriods = await tx.query(
      `select id from creator_subscription_periods where subscription_id=$1 and id<>$2 and status in ('pending','charging','refund_pending')`,
      [s.id, p.id]);
    if (unsettledPeriods.rows.length) return fail('payment_pending');
    if (await planChangeTablePresent(tx)) {
      const openChanges = await tx.query(
        `select id from creator_subscription_plan_changes where subscription_id=$1 and status in ('pending','charging','refund_pending')`,
        [s.id]);
      if (openChanges.rows.length) return fail('payment_pending');
    }
    if (!deps.consentVersion || input.consentVersion !== deps.consentVersion) return fail('consent_required');
    if (!input.enrollmentOpen) return fail('not_open');
    const imageOnly = !planAllowsVideo(toPlanId);
    if (imageOnly && input.starterImageOnlyAck !== true) return fail('starter_ack_required');
    await tx.query(`update creator_subscriptions set scheduled_plan_id=$2,scheduled_plan_at=$3,
      scheduled_image_only_ack_at=$4,scheduled_image_only_ack_version=$5,updated_at=$3 where id=$1`,
      [s.id, toPlanId, now, imageOnly ? now : null, imageOnly ? deps.consentVersion : null]);
    return { ok: true, subscriptionId: s.id };
  });
}

/** Cancels a pending next-billing-date downgrade before renewal runs. */
export async function cancelScheduledDowngrade(deps: SubscriptionDeps, viewer: Viewer, id: string): Promise<DowngradeResult> {
  if (!viewer.userId) return fail('sign_in_required');
  if (!consistent(deps)) return fail('unavailable');
  if (!UUID.test(id)) return fail('not_found');
  const now = clock(deps);
  return deps.sql.transaction(async tx => {
    const s = await loadSubscription(tx, id, true);
    if (!s || s.user_id !== viewer.userId || s.environment !== deps.environment) return fail('not_found');
    if (subscriptionProvider(s) !== 'toss') return fail('store_managed');
    if (!('scheduled_plan_id' in s)) return fail('unavailable');
    if (s.status !== 'active') return fail('not_downgradable');
    await tx.query(`update creator_subscriptions set scheduled_plan_id=null,scheduled_plan_at=null,
      scheduled_image_only_ack_at=null,scheduled_image_only_ack_version=null,updated_at=$2 where id=$1`,
      [s.id, now]);
    return { ok: true, subscriptionId: s.id };
  });
}

/** Applies a scheduled downgrade at the start of a new billing period inside `ensurePeriod`'s lock. */
export async function applyScheduledPlanChangeIfDue(
  tx: Parameters<Parameters<SubscriptionDeps['sql']['transaction']>[0]>[0],
  s: SubscriptionRow,
  index: number,
  configuredEditLimit: number | null | undefined,
  now: Date,
  plans: Record<SubscriptionPlanId, { amountKrw: number; monthlyUnits: number }>,
): Promise<{ amountKrw: number; monthlyUnits: number }> {
  if (index <= s.current_period_index || !s.scheduled_plan_id || !isSubscriptionPlan(s.scheduled_plan_id)) {
    return { amountKrw: s.amount_krw, monthlyUnits: s.monthly_units };
  }
  const nextPlanId = normalizeSubscriptionPlanId(s.scheduled_plan_id);
  const nextPlan = plans[nextPlanId];
  const ackStarter = !planAllowsVideo(nextPlanId);
  const nextEditLimit = isEditEligiblePlan(nextPlanId)
    ? (s.premium_edit_limit ?? (configuredEditLimit != null && Number.isInteger(configuredEditLimit)
      && configuredEditLimit >= 30 && configuredEditLimit <= 1000 ? configuredEditLimit : null))
    : null;
  const nextAckAt = ackStarter ? (s.scheduled_image_only_ack_at ?? now) : s.image_only_ack_at ?? null;
  const nextAckVersion = ackStarter ? (s.scheduled_image_only_ack_version ?? s.consent_version) : s.image_only_ack_version ?? null;
  await tx.query(`update creator_subscriptions set plan_id=$2,amount_krw=$3,monthly_units=$4,premium_edit_limit=$5,
    image_only_ack_at=$6,image_only_ack_version=$7,
    scheduled_plan_id=null,scheduled_plan_at=null,scheduled_image_only_ack_at=null,scheduled_image_only_ack_version=null,
    updated_at=$8 where id=$1`,
    [s.id, nextPlanId, nextPlan.amountKrw, nextPlan.monthlyUnits, nextEditLimit, nextAckAt, nextAckVersion, now]);
  return { amountKrw: nextPlan.amountKrw, monthlyUnits: nextPlan.monthlyUnits };
}
