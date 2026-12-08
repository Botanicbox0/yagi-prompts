import { randomUUID } from 'node:crypto';
import type { Viewer } from '@/lib/auth/identity';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { TossError, type TossPayment } from '@/lib/billing/toss-gateway';
import { billingBoundary, downgradeTargets, isEditEligiblePlan, isSubscriptionPlan, normalizeSubscriptionPlanId, SUBSCRIPTION_PLAN_IDS, SUBSCRIPTION_PLANS, SUBSCRIPTION_PLAN_VERSION } from './plans';
export { downgradeTargets };
import { iso, loadSubscription, subscriptionProvider, UUID } from './repo';
import type { Failure, PeriodRow, PlanChangeRow, SubscriptionDeps, SubscriptionPlanId, SubscriptionRow } from './types';

/**
 * A card subscriber moves to a higher plan at once with Cycle Reset:
 * - Today's charge = 100% of the target monthly price minus the remaining daily value of the current plan
 *   (capped at the unused credit ratio of the current period so burned credits cannot be arbitraged).
 * - A fresh 1-month period starts immediately on the upgrade day with 100% of the target plan's credits,
 *   and the next recurring billing date resets to one month from the upgrade date at the full new price.
 *
 *   pending → charging → paid | failed | refund_pending → refunded
 *
 * Rules this file keeps:
 *   · Lock order is subscription → period → plan change, the same order usage and refunds take.
 *   · No payment network call runs inside a database transaction.
 *   · One order id (the row id) and one idempotency key per change (`sub-upgrade-<id>`); a retry never makes a
 *     second order. A refund has its own key (`sub-upgrade-refund-<id>`).
 *   · A failed upgrade never touches the subscription it was for: the member keeps the plan they paid for.
 *   · Money that arrives when the upgrade can no longer apply (period over, cancellation scheduled, plan
 *     already changed) is returned, never kept and never applied late.
 */

export type UpgradeResult = { ok: true; subscriptionId: string } | Failure;
export interface UpgradeQuote {
  fromPlanId: SubscriptionPlanId; toPlanId: SubscriptionPlanId;
  /** Charged now: target monthly price minus prorated remaining value of the current plan. */
  amountKrw: number;
  /** Remaining-value deduction applied against the target monthly price. */
  proratedCreditKrw: number;
  remainingDays: number;
  totalDays: number;
  /** Full monthly credits granted for the fresh reset period. */
  unitsDelta: number;
  periodEnd: string;
  newPeriodStart: string;
  newPeriodEnd: string;
  newMonthlyAmountKrw: number;
  nextBillingAt: string | null;
}

/** An upgrade is not started this close to the renewal: the two charges must not cross. */
export const UPGRADE_RENEWAL_GUARD_MS = 10 * 60_000;
export const UPGRADE_DAILY_LIMIT = 5;
/** A request that never reached the provider is closed after this long (maintenance). */
export const UPGRADE_UNSTARTED_MS = 10 * 60_000;

const fail = (code: string): Failure => ({ ok: false, code });
const clock = (deps: Pick<SubscriptionDeps, 'now'>) => deps.now?.() ?? new Date();
const consistent = (deps: SubscriptionDeps) => deps.environment === deps.gateway.kind;
const context = (s: SubscriptionRow) => `${s.environment}:${s.id}`;
// A recovery pass can run a 65-second lookup followed by a 65-second mutation.
const lease = (now: Date) => new Date(now.getTime() + 180_000);
const planRank = (planId: SubscriptionPlanId) => SUBSCRIPTION_PLAN_IDS.indexOf(planId);

/** The plans a member on `from` can move up to, lowest first. */
export function upgradeTargets(from: SubscriptionPlanId): SubscriptionPlanId[] {
  return SUBSCRIPTION_PLAN_IDS.filter(planId => planRank(planId) > planRank(from));
}

const DAY_MS = 86_400_000;

interface Evaluated {
  ok: true; from: 'starter' | 'creator' | 'pro'; to: 'creator' | 'pro' | 'ultra';
  amountKrw: number; proratedCreditKrw: number; remainingDays: number; totalDays: number;
  unitsDelta: number; newAmountKrw: number; newMonthlyUnits: number;
  newPeriodStartsAt: Date; newPeriodEndsAt: Date; period: PeriodRow;
}
/** Every refusal that depends only on the subscription, its current period and the clock. */
function evaluate(s: SubscriptionRow, p: PeriodRow | undefined, toPlanId: string, now: Date): Evaluated | Failure {
  if (subscriptionProvider(s) !== 'toss') return fail('store_managed');
  if (!isSubscriptionPlan(toPlanId)) return fail('not_upgradable');
  const from = normalizeSubscriptionPlanId(s.plan_id);
  const target = SUBSCRIPTION_PLANS[toPlanId];
  if (s.status !== 'active' || !s.billing_key_ciphertext || s.plan_version !== SUBSCRIPTION_PLAN_VERSION
    || planRank(toPlanId) <= planRank(from) || from === 'ultra' || toPlanId === 'starter') return fail('not_upgradable');
  if (s.cancel_at_period_end) return fail('cancel_scheduled');
  if (!p || p.status !== 'paid' || new Date(p.starts_at) > now || new Date(p.ends_at) <= now) return fail('period_expired');
  if (new Date(p.ends_at).getTime() - now.getTime() < UPGRADE_RENEWAL_GUARD_MS) return fail('renewal_imminent');
  const startMs = new Date(p.starts_at).getTime();
  const endMs = new Date(p.ends_at).getTime();
  const totalDays = Math.max(1, Math.round((endMs - startMs) / DAY_MS));
  const elapsedDays = Math.max(0, Math.min(totalDays, Math.floor((now.getTime() - startMs) / DAY_MS)));
  const remainingDays = Math.max(0, totalDays - elapsedDays);
  const dayRatio = remainingDays / totalDays;
  const usedUnits = Math.max(0, Number(p.consumed_units) + Number(p.reserved_units));
  const unusedUnits = Math.max(0, Number(p.monthly_units) - usedUnits);
  const creditRatio = p.monthly_units > 0 ? unusedUnits / p.monthly_units : 0;
  const effectiveRatio = Math.min(dayRatio, creditRatio);
  const proratedCreditKrw = Math.min(s.amount_krw, target.amountKrw - 100, Math.max(0, Math.round(s.amount_krw * effectiveRatio)));
  const amountKrw = target.amountKrw - proratedCreditKrw;
  const unitsDelta = target.monthlyUnits;
  if (amountKrw <= 0 || unitsDelta <= 0) return fail('not_upgradable');
  return {
    ok: true, from, to: toPlanId, amountKrw, proratedCreditKrw, remainingDays, totalDays, unitsDelta,
    newAmountKrw: target.amountKrw, newMonthlyUnits: target.monthlyUnits,
    newPeriodStartsAt: now, newPeriodEndsAt: billingBoundary(now, 1), period: p,
  };
}
/** Money in flight for this subscription: another period's order, or a plan change not yet settled. */
async function unsettled(sql: SqlRunner, subscriptionId: string, periodId: string): Promise<boolean> {
  const periods = await sql.query(`select id from creator_subscription_periods where subscription_id=$1 and id<>$2
    and status in ('pending','charging','refund_pending')`, [subscriptionId, periodId]);
  if (periods.rows.length) return true;
  const changes = await sql.query(`select id from creator_subscription_plan_changes where subscription_id=$1
    and status in ('pending','charging','refund_pending')`, [subscriptionId]);
  return changes.rows.length > 0;
}
const currentPeriod = async (sql: SqlRunner, s: SubscriptionRow, lock: boolean) =>
  (await sql.query<PeriodRow>(`select * from creator_subscription_periods where subscription_id=$1 and period_index=$2${lock ? ' for update' : ''}`,
    [s.id, s.current_period_index])).rows[0];

/** What the confirmation screen shows. Reads only; the same rules are applied again, under locks, when the member confirms. */
export async function quoteUpgrade(deps: Pick<SubscriptionDeps, 'sql' | 'environment' | 'now'>, viewer: Viewer,
  input: { subscriptionId: string; toPlanId: string }): Promise<{ ok: true; quote: UpgradeQuote } | Failure> {
  if (!viewer.userId) return fail('sign_in_required');
  const s = await loadSubscription(deps.sql, input.subscriptionId);
  if (!s || s.user_id !== viewer.userId || s.environment !== deps.environment) return fail('not_found');
  const e = evaluate(s, await currentPeriod(deps.sql, s, false), input.toPlanId, clock(deps));
  if (!e.ok) return e;
  if (await unsettled(deps.sql, s.id, e.period.id)) return fail('payment_pending');
  const newPeriodEnd = iso(e.newPeriodEndsAt)!;
  return { ok: true, quote: { fromPlanId: e.from, toPlanId: e.to, amountKrw: e.amountKrw, proratedCreditKrw: e.proratedCreditKrw,
    remainingDays: e.remainingDays, totalDays: e.totalDays, unitsDelta: e.unitsDelta, periodEnd: iso(e.period.ends_at)!,
    newPeriodStart: iso(e.newPeriodStartsAt)!, newPeriodEnd, newMonthlyAmountKrw: e.newAmountKrw, nextBillingAt: newPeriodEnd } };
}

/**
 * Opens one plan change. The same `(subscription, requestId)` answers with the change it already opened, so a
 * double press or a retried request never opens (or charges) a second one. `enrollmentOpen` is the caller's
 * `mayEnrollSubscription` answer for the target plan: a plan closed to new members is closed to upgrades too.
 */
export async function beginUpgrade(deps: SubscriptionDeps, viewer: Viewer, input: {
  subscriptionId: string; toPlanId: string; requestId: string; consentVersion: string; expectedAmountKrw: number; enrollmentOpen: boolean;
}): Promise<{ ok: true; changeId: string; created: boolean } | Failure> {
  if (!viewer.userId) return fail('sign_in_required');
  if (!consistent(deps)) return fail('unavailable');
  if (!UUID.test(input.subscriptionId) || !UUID.test(input.requestId) || !isSubscriptionPlan(input.toPlanId)
    || !Number.isSafeInteger(input.expectedAmountKrw)) return fail('bad_request');
  const now = clock(deps);
  return deps.sql.transaction(async tx => {
    const s = await loadSubscription(tx, input.subscriptionId, true);
    if (!s || s.user_id !== viewer.userId || s.environment !== deps.environment) return fail('not_found');
    const p = await currentPeriod(tx, s, true);
    const same = (await tx.query<PlanChangeRow>(`select * from creator_subscription_plan_changes where subscription_id=$1 and request_id=$2 for update`,
      [s.id, input.requestId])).rows[0];
    if (same) return same.to_plan_id === input.toPlanId ? { ok: true as const, changeId: same.id, created: false } : fail('conflict');
    const e = evaluate(s, p, input.toPlanId, now);
    if (!e.ok) return e;
    if (await unsettled(tx, s.id, e.period.id)) return fail('payment_pending');
    if (input.expectedAmountKrw !== e.amountKrw) return fail('price_changed');
    if (!deps.consentVersion || input.consentVersion !== deps.consentVersion) return fail('consent_required');
    if (!input.enrollmentOpen) return fail('not_open');
    const recent = (await tx.query<{ n: number }>(`select count(*)::int n from creator_subscription_plan_changes c
      join creator_subscriptions s on s.id=c.subscription_id where s.user_id=$1 and c.created_at>$2`,
      [viewer.userId, new Date(now.getTime() - 86400_000)])).rows[0]?.n ?? 0;
    if (recent >= UPGRADE_DAILY_LIMIT) return fail('rate_limited');
    // The same rule enrollment uses; a limit the member already holds is never lowered by an upgrade.
    const configured = isEditEligiblePlan(e.to) && deps.premiumEditLimit != null && Number.isInteger(deps.premiumEditLimit)
      && deps.premiumEditLimit >= 30 && deps.premiumEditLimit <= 1000 ? deps.premiumEditLimit : null;
    const held = isEditEligiblePlan(e.to) && isEditEligiblePlan(s.plan_id) ? s.premium_edit_limit : null;
    const premiumEditLimit = configured != null && held != null ? Math.max(configured, held) : configured ?? held;
    const id = randomUUID();
    await tx.query(`insert into creator_subscription_plan_changes(id,subscription_id,period_id,environment,request_id,from_plan_id,to_plan_id,
      amount_krw,units_delta,new_amount_krw,new_monthly_units,prorated_credit_krw,remaining_days,total_days,new_period_starts_at,new_period_ends_at,
      plan_version,consent_version,consent_at,premium_edit_limit,created_at)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$19)`,
      [id, s.id, e.period.id, s.environment, input.requestId, e.from, e.to, e.amountKrw, e.unitsDelta, e.newAmountKrw, e.newMonthlyUnits,
        e.proratedCreditKrw, e.remainingDays, e.totalDays, e.newPeriodStartsAt, e.newPeriodEndsAt,
        SUBSCRIPTION_PLAN_VERSION, deps.consentVersion, now, premiumEditLimit]);
    return { ok: true as const, changeId: id, created: true };
  });
}

/** What a change that is no longer in flight means to the member who asked for it. */
function settled(c: PlanChangeRow): UpgradeResult | null {
  if (c.status === 'paid') return { ok: true, subscriptionId: c.subscription_id };
  if (c.status === 'refund_pending') return fail('refund_pending');
  if (c.status === 'refunded') return fail('upgrade_refunded');
  if (c.status === 'failed') {
    if (c.failure_code === 'charge_exhausted_review' || c.failure_code === 'provider_review_required') return fail('payment_review_required');
    if (c.failure_code === 'provider_declined' || c.failure_code === 'provider_rejected') return fail('payment_failed');
    return fail('already_processed');
  }
  return null;
}
async function lockChange(tx: SqlRunner, found: Pick<PlanChangeRow, 'id' | 'subscription_id' | 'period_id'>) {
  const s = await loadSubscription(tx, found.subscription_id, true);
  const p = (await tx.query<PeriodRow>('select * from creator_subscription_periods where id=$1 for update', [found.period_id])).rows[0];
  const c = (await tx.query<PlanChangeRow>('select * from creator_subscription_plan_changes where id=$1 for update', [found.id])).rows[0];
  return { s, p, c };
}
function matches(payment: TossPayment, c: PlanChangeRow): boolean {
  return payment.orderId === c.id && payment.amount === c.amount_krw && payment.currency === 'KRW'
    && (!c.payment_key || payment.paymentKey === c.payment_key);
}
/** The upgrade can still be applied: the subscription, its period and its plan are what the member agreed to change. */
function applicable(s: SubscriptionRow, p: PeriodRow, c: PlanChangeRow, now: Date): boolean {
  return subscriptionProvider(s) === 'toss' && s.status === 'active' && !s.cancel_at_period_end && p.status === 'paid'
    && now < new Date(p.ends_at) && s.current_period_index === p.period_index && normalizeSubscriptionPlanId(s.plan_id) === c.from_plan_id;
}

/**
 * The provider's answer for a change's order. Applies the plan only when everything the member agreed to still
 * holds; a completed payment that can no longer apply is queued for refund. The subscription is never moved to
 * `past_due` from here: a declined upgrade leaves the plan they have, paid and working.
 */
export async function acceptUpgradePayment(deps: SubscriptionDeps, payment: TossPayment,
  change: Pick<PlanChangeRow, 'id' | 'subscription_id' | 'period_id'>): Promise<UpgradeResult> {
  const now = clock(deps);
  return deps.sql.transaction(async (tx): Promise<UpgradeResult> => {
    const { s, p, c } = await lockChange(tx, change);
    if (!s || !p || !c || s.environment !== deps.environment || c.environment !== deps.environment) return fail('unavailable');
    // A not-found lookup cannot rule out a delayed original request: its real answer stays authoritative even
    // after automatic retries stopped. Any other settled state keeps what it already decided.
    const late = c.status === 'failed' && c.failure_code === 'charge_exhausted_review';
    if (c.status !== 'charging' && !late) return settled(c) ?? fail('payment_pending');
    if (!matches(payment, c) || (payment.status === 'DONE' && payment.balance !== c.amount_krw)) {
      await tx.query(`update creator_subscription_plan_changes set status='failed',failure_code='provider_review_required',lease_until=null where id=$1`, [c.id]);
      return fail('payment_review_required');
    }
    if (payment.status !== 'DONE') {
      if (!['ABORTED', 'EXPIRED', 'CANCELED'].includes(payment.status)) return fail('payment_pending');
      await tx.query(`update creator_subscription_plan_changes set status='failed',failure_code='provider_declined',lease_until=null where id=$1`, [c.id]);
      return fail('payment_failed');
    }
    if (late || !applicable(s, p, c, now)) {
      // Paid, but not for anything we can still deliver: give it back (maintenance cancels the order).
      await tx.query(`update creator_subscription_plan_changes set status='refund_pending',payment_key=$2,paid_at=$3,lease_until=null where id=$1`,
        [c.id, payment.paymentKey, now]);
      return fail('refund_pending');
    }
    const nextStart = now;
    const nextEnd = billingBoundary(now, 1);
    const nextPeriodIndex = s.current_period_index + 1;
    await tx.query(`update creator_subscription_plan_changes set status='paid',payment_key=$2,paid_at=$3,lease_until=null,failure_code=null,
      new_period_starts_at=$4,new_period_ends_at=$5 where id=$1`,
      [c.id, payment.paymentKey, now, nextStart, nextEnd]);
    await tx.query(`insert into creator_subscription_periods(id,subscription_id,period_index,environment,starts_at,ends_at,amount_krw,monthly_units,status,paid_at,plan_change_id)
      values($1,$2,$3,$4,$5,$6,$7,$8,'paid',$9,$10)`,
      [randomUUID(), s.id, nextPeriodIndex, s.environment, nextStart, nextEnd, c.amount_krw, c.new_monthly_units, now, c.id]);
    await tx.query(`update creator_subscriptions set plan_id=$2,amount_krw=$3,monthly_units=$4,plan_version=$5,premium_edit_limit=$6,
      consent_version=$7,anchor_at=$8,anchor_period_index=$9,current_period_index=$9,next_billing_at=$10,
      scheduled_plan_id=null,scheduled_plan_at=null,scheduled_image_only_ack_at=null,scheduled_image_only_ack_version=null,
      updated_at=$8 where id=$1`,
      [s.id, c.to_plan_id, c.new_amount_krw, c.new_monthly_units, c.plan_version, c.premium_edit_limit, c.consent_version, now, nextPeriodIndex, nextEnd]);
    return { ok: true, subscriptionId: s.id };
  });
}

/**
 * The order is not at the provider (a point-in-time observation, not a cancellation of a possibly delayed
 * request). `null` = the same order may be sent again; anything else ends this pass.
 */
async function reviewAbsentUpgrade(deps: SubscriptionDeps, change: PlanChangeRow, claimedAt: Date): Promise<UpgradeResult | null> {
  return deps.sql.transaction(async (tx): Promise<UpgradeResult | null> => {
    const { s, p, c } = await lockChange(tx, change);
    if (!s || !p || !c || s.environment !== deps.environment || c.environment !== deps.environment) return fail('unavailable');
    const done = settled(c);
    if (done) return done;
    if (c.status !== 'charging' || !c.lease_until || new Date(c.lease_until).getTime() !== lease(claimedAt).getTime()) return fail('payment_pending');
    const now = clock(deps);
    if (c.failure_code === 'provider_rejected') {
      await tx.query(`update creator_subscription_plan_changes set status='failed',lease_until=null where id=$1`, [c.id]);
      return fail('payment_failed');
    }
    if (s.billing_key_ciphertext && applicable(s, p, c, now) && c.attempts < 3 && c.charge_started_at
      && now.getTime() - new Date(c.charge_started_at).getTime() <= 86400_000) return null;
    await tx.query(`update creator_subscription_plan_changes set status='failed',failure_code='charge_exhausted_review',lease_until=null where id=$1`, [c.id]);
    return fail('payment_review_required');
  });
}

/** Sends (or recovers) the one order of a plan change. Safe to call again for the same change at any time. */
export async function chargeUpgrade(deps: SubscriptionDeps, id: string): Promise<UpgradeResult> {
  if (!consistent(deps)) return fail('unavailable');
  if (!UUID.test(id)) return fail('not_found');
  const now = clock(deps);
  const found = (await deps.sql.query<PlanChangeRow>('select * from creator_subscription_plan_changes where id=$1', [id])).rows[0];
  if (!found) return fail('not_found');
  const claimed = await deps.sql.transaction(async (tx): Promise<{ s: SubscriptionRow; c: PlanChangeRow } | UpgradeResult> => {
    const { s, p, c } = await lockChange(tx, found);
    if (!s || !p || !c || s.environment !== deps.environment || c.environment !== deps.environment) return fail('unavailable');
    const done = settled(c);
    if (done) return done;
    if (c.lease_until && new Date(c.lease_until) > now) return fail('payment_pending');
    if (c.status === 'pending' && (!s.billing_key_ciphertext || !applicable(s, p, c, now))) {
      // Nothing was sent: there is no order to look for and nothing to return.
      await tx.query(`update creator_subscription_plan_changes set status='failed',failure_code='not_started',lease_until=null where id=$1`, [c.id]);
      return fail('already_processed');
    }
    await tx.query(`update creator_subscription_plan_changes set status='charging',lease_until=$2,charge_started_at=coalesce(charge_started_at,$3) where id=$1`,
      [c.id, lease(now), now]);
    return { s, c };
  });
  if ('ok' in claimed) return claimed;
  const { s, c } = claimed;
  try {
    if (c.status === 'charging') {
      const known = await deps.gateway.retrieveOrder(c.id);
      if (known) return await acceptUpgradePayment(deps, known, c);
      // A verified absent order may retry only its SAME order and key, within a bounded window.
      const decision = await reviewAbsentUpgrade(deps, c, now);
      if (decision) return decision;
    }
    if (!s.billing_key_ciphertext) return fail('payment_pending');
    await deps.sql.query('update creator_subscription_plan_changes set attempts=attempts+1 where id=$1', [c.id]);
    const payment = await deps.gateway.charge({ billingKey: deps.cipher.decrypt(s.billing_key_ciphertext, context(s)), customerKey: s.customer_key,
      orderId: c.id, orderName: `${SUBSCRIPTION_PLANS[c.to_plan_id].name} upgrade`, amount: c.amount_krw, idempotencyKey: `sub-upgrade-${c.id}` });
    return await acceptUpgradePayment(deps, payment, c);
  } catch (error) {
    // A definite rejection is still confirmed by a lookup on the next pass before the change is closed.
    // 409/429 and transport failures stay ambiguous and keep the same order identity.
    if (error instanceof TossError && ['HTTP_400', 'HTTP_401', 'HTTP_403'].includes(error.code))
      await deps.sql.query(`update creator_subscription_plan_changes set failure_code='provider_rejected' where id=$1 and status='charging'`, [c.id]);
    return fail('payment_pending');
  }
}

/** Returns the money of one `refund_pending` change. `refunded` only once the provider shows the order canceled in full. */
export async function refundPlanChange(deps: SubscriptionDeps, id: string): Promise<UpgradeResult> {
  if (!consistent(deps)) return fail('unavailable');
  const now = clock(deps);
  const { rows } = await deps.sql.query<PlanChangeRow>(`update creator_subscription_plan_changes set lease_until=$3
    where id=$1 and environment=$2 and status='refund_pending' and (lease_until is null or lease_until <= $4) returning *`,
    [id, deps.environment, lease(now), now]);
  const c = rows[0];
  if (!c || !c.payment_key) return fail('refund_pending');
  try {
    let payment = await deps.gateway.retrieveOrder(c.id);
    if (!payment || !matches(payment, c)) return fail('refund_pending');
    if (payment.status !== 'CANCELED' || payment.balance !== 0) {
      if (payment.status !== 'DONE' || payment.balance !== c.amount_krw) return fail('refund_pending');
      payment = await deps.gateway.cancel({ paymentKey: c.payment_key, reason: 'TWINGS plan upgrade returned', idempotencyKey: `sub-upgrade-refund-${c.id}` });
    }
    if (!matches(payment, c) || payment.status !== 'CANCELED' || payment.balance !== 0) return fail('refund_pending');
    await deps.sql.query(`update creator_subscription_plan_changes set status='refunded',refunded_at=$2,lease_until=null where id=$1 and status='refund_pending'`,
      [c.id, clock(deps)]);
    return { ok: true, subscriptionId: c.subscription_id };
  } catch { return fail('refund_pending'); }
}
