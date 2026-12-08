import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Viewer } from '@/lib/auth/identity';
import { TossError, type TossPayment } from '@/lib/billing/toss-gateway';
import { createBillingKeyCipher } from '@/lib/creator-subscriptions/crypto';
import { subscriptionFailure } from '@/lib/creator-subscriptions/http';
import { getSubscriptionSummary } from '@/lib/creator-subscriptions/repo';
import { beginSubscription, cancelSubscription, completeSubscription, processSubscriptionRenewals, refundUnusedSubscription } from '@/lib/creator-subscriptions/service';
import type { PlanChangeRow, SubscriptionDeps, SubscriptionGateway, SubscriptionPlanId } from '@/lib/creator-subscriptions/types';
import { scheduleDowngrade, cancelScheduledDowngrade } from '@/lib/creator-subscriptions/downgrade';
import { acceptUpgradePayment, beginUpgrade, chargeUpgrade, downgradeTargets, quoteUpgrade, refundPlanChange, upgradeTargets } from '@/lib/creator-subscriptions/upgrade';
import { reserveSubscriptionUsage } from '@/lib/creator-subscriptions/usage';

/**
 * A card subscriber moves to a higher plan with Cycle Reset, or schedules a lower plan for the next billing date:
 *   · Cycle Reset charge = new plan 100% - (current plan × min(remainingDays/totalDays, unusedCredits/monthlyUnits));
 *   · immediate fresh 1-month period with 100% of the target plan's monthly credits and anchor reset to upgrade day;
 *   · one order and one idempotency key per change, however often it is pressed or retried;
 *   · a failed upgrade never damages the plan the member has;
 *   · money that arrives too late to apply is returned, never kept and never applied;
 *   · "unused → refunded in full" refunds a Cycle-Reset period via its funding plan change;
 *   · scheduled downgrades apply on the next renewal (including clearing editing quota below Pro & Starter ack).
 */
const userId = '11111111-1111-4111-8111-111111111111';
const viewer: Viewer = { userId, tier: 'free', email: null, locale: 'ko', isAdmin: false };
const consentVersion = 'test-approved-subscription-v1';
const MIGRATIONS = ['0042_core_creator_subscriptions.sql', '0127_glue_creator_subscriptions.sql', '0043_core_premium_edits.sql', '0128_glue_premium_edits.sql',
  '0226_core_creator_subscriptions_4tier.sql', '0227_core_subscription_upgrade_store_iap.sql', '0228_glue_subscription_upgrade_store_iap.sql'];

describe('plan upgrade by a card subscriber, on real Postgres', () => {
  let db: PGlite; let sql: SqlRunner; let deps: SubscriptionDeps; let now: Date;
  let payments: Map<string, TossPayment>; let gateway: SubscriptionGateway;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create table profiles(id uuid primary key); insert into profiles values('${userId}');
      create table render_jobs(id uuid primary key, resolution text);
      create table billing_payments(id uuid primary key, resolution text);
      create role anon; create role authenticated; create role service_role bypassrls;`);
    for (const file of MIGRATIONS) await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
    const wrap = (target: { query: PGlite['query'] }): SqlRunner => ({
      query: async <T>(text: string, params?: unknown[]) => ({ rows: (await target.query<T>(text, params)).rows }),
      transaction: async fn => fn(wrap(target)),
    });
    sql = { ...wrap(db), transaction: fn => db.transaction(tx => fn(wrap(tx as unknown as PGlite))) };
  });
  afterAll(async () => { await db.close(); });
  const RESET = 'truncate creator_subscription_plan_changes,store_subscription_transactions,creator_subscription_key_cleanup,creator_subscription_usage,creator_subscription_periods,creator_subscriptions';
  beforeEach(async () => {
    await db.exec(RESET);
    now = new Date('2028-01-31T00:30:00+09:00');
    payments = new Map();
    gateway = {
      kind: 'test',
      issue: vi.fn(async ({ customerKey }) => ({ billingKey: 'private-billing-token', customerKey })),
      charge: vi.fn(async ({ orderId, amount }) => {
        const payment = payments.get(orderId) ?? { orderId, paymentKey: randomUUID(), amount, balance: amount, currency: 'KRW', status: 'DONE' };
        payments.set(orderId, payment); return payment;
      }),
      retrieveOrder: vi.fn(async id => payments.get(id) ?? null),
      revokeBillingKey: vi.fn(async () => {}),
      cancel: vi.fn(async ({ paymentKey }) => {
        const payment = [...payments.values()].find(candidate => candidate.paymentKey === paymentKey)!;
        const canceled = { ...payment, balance: 0, status: 'CANCELED' }; payments.set(payment.orderId, canceled); return canceled;
      }),
    };
    deps = { sql, gateway, cipher: createBillingKeyCipher(Buffer.alloc(32, 1).toString('base64')), environment: 'test', consentVersion, premiumEditLimit: 30, now: () => now };
  });

  async function activate(planId: SubscriptionPlanId = 'starter') {
    const begun = await beginSubscription(deps, viewer, { planId, locale: 'ko', consentVersion, starterImageOnlyAck: planId === 'starter' });
    if (!begun.ok) throw new Error(begun.code);
    expect((await completeSubscription(deps, viewer, { subscriptionId: begun.subscriptionId, customerKey: begun.customerKey, authKey: 'authorized-test' })).ok).toBe(true);
    return begun.subscriptionId;
  }
  const amountOf = async (subscriptionId: string, toPlanId: string) => {
    const quoted = await quoteUpgrade(deps, viewer, { subscriptionId, toPlanId });
    return quoted.ok ? quoted.quote.amountKrw : 0;
  };
  async function begin(subscriptionId: string, toPlanId: SubscriptionPlanId, overrides: Partial<Parameters<typeof beginUpgrade>[2]> = {}) {
    return beginUpgrade(deps, viewer, { subscriptionId, toPlanId, requestId: randomUUID(), consentVersion,
      expectedAmountKrw: await amountOf(subscriptionId, toPlanId), enrollmentOpen: true, ...overrides });
  }
  /** Begin and send, as the route does. */
  async function upgrade(subscriptionId: string, toPlanId: SubscriptionPlanId, overrides: Partial<Parameters<typeof beginUpgrade>[2]> = {}) {
    const begun = await begin(subscriptionId, toPlanId, overrides);
    if (!begun.ok) return { ...begun, changeId: '' };
    return { ...(await chargeUpgrade(deps, begun.changeId)), changeId: begun.changeId };
  }
  const subscription = async () => (await sql.query<{ id: string; plan_id: string; status: string; amount_krw: number; monthly_units: number; premium_edit_limit: number | null; cancel_at_period_end: boolean; next_billing_at: Date | null; anchor_at: Date | null; anchor_period_index: number; current_period_index: number; scheduled_plan_id: string | null; consent_version: string }>(
    'select id,plan_id,status,amount_krw,monthly_units,premium_edit_limit,cancel_at_period_end,next_billing_at,anchor_at,anchor_period_index,current_period_index,scheduled_plan_id,consent_version from creator_subscriptions order by created_at desc limit 1')).rows[0]!;
  const periods = async () => (await sql.query<{ id: string; period_index: number; status: string; amount_krw: number; monthly_units: number; starts_at: Date; ends_at: Date; plan_change_id: string | null }>(
    'select id,period_index,status,amount_krw,monthly_units,starts_at,ends_at,plan_change_id from creator_subscription_periods order by period_index')).rows;
  const changes = async () => (await sql.query<PlanChangeRow>('select * from creator_subscription_plan_changes order by created_at,id')).rows;
  const change = async (id: string) => (await sql.query<PlanChangeRow>('select * from creator_subscription_plan_changes where id=$1', [id])).rows[0]!;
  const upgradeCharges = () => vi.mocked(gateway.charge).mock.calls.map(([input]) => input).filter(input => input.idempotencyKey.startsWith('sub-upgrade-'));
  const later = (ms: number) => { now = new Date(now.getTime() + ms); };
  const LEASE = 181_000;

  it('applies Cycle Reset across all six paths: deducts full unused Day-0 plan value, starts a fresh 1-month period with full target credits, and resets next_billing_at', async () => {
    const expected: Array<[SubscriptionPlanId, SubscriptionPlanId, number, number, number, number]> = [
      ['starter', 'creator', 20_000, 4_900, 2180, 24_900],
      ['starter', 'pro', 44_100, 4_900, 4300, 49_000],
      ['starter', 'ultra', 94_100, 4_900, 8700, 99_000],
      ['creator', 'pro', 24_100, 24_900, 4300, 49_000],
      ['creator', 'ultra', 74_100, 24_900, 8700, 99_000],
      ['pro', 'ultra', 50_000, 49_000, 8700, 99_000],
    ];
    expect(upgradeTargets('starter')).toEqual(['creator', 'pro', 'ultra']);
    expect(upgradeTargets('pro')).toEqual(['ultra']);
    expect(upgradeTargets('ultra')).toEqual([]);
    for (const [from, to, amountKrw, proratedCreditKrw, targetCredits, targetMonthlyKrw] of expected) {
      await db.exec(RESET);
      const id = await activate(from);
      const before = (await periods())[0]!;
      later(60_000);
      const quoted = await quoteUpgrade(deps, viewer, { subscriptionId: id, toPlanId: to });
      expect(quoted, `${from}→${to}`).toMatchObject({
        ok: true,
        quote: {
          fromPlanId: from,
          toPlanId: to,
          amountKrw,
          proratedCreditKrw,
          unitsDelta: targetCredits,
          periodEnd: new Date(before.ends_at).toISOString(),
          newMonthlyAmountKrw: targetMonthlyKrw,
        },
      });
      if (!quoted.ok) continue;
      // The quote reads; nothing is opened or charged by it.
      expect(await changes()).toEqual([]);
      const result = await upgrade(id, to);
      expect(result, `${from}→${to}`).toMatchObject({ ok: true, subscriptionId: id });
      const [order] = upgradeCharges().slice(-1);
      expect(order).toMatchObject({ orderId: result.changeId, amount: amountKrw, idempotencyKey: `sub-upgrade-${result.changeId}` });
      const after = await subscription();
      expect(after).toMatchObject({
        plan_id: to,
        status: 'active',
        amount_krw: targetMonthlyKrw,
        monthly_units: targetCredits,
        cancel_at_period_end: false,
        anchor_period_index: 1,
        current_period_index: 1,
      });
      expect(new Date(after.next_billing_at!).toISOString()).toBe(quoted.quote.newPeriodEnd);
      const allPeriods = await periods();
      expect(allPeriods).toHaveLength(2);
      expect(allPeriods[0]).toEqual(before);
      expect(allPeriods[1]).toMatchObject({
        period_index: 1,
        status: 'paid',
        amount_krw: amountKrw,
        monthly_units: targetCredits,
        plan_change_id: result.changeId,
      });
      expect(await change(result.changeId)).toMatchObject({
        status: 'paid',
        from_plan_id: from,
        to_plan_id: to,
        amount_krw: amountKrw,
        prorated_credit_krw: proratedCreditKrw,
        units_delta: targetCredits,
        attempts: 1,
        failure_code: null,
      });
      expect(await getSubscriptionSummary(sql, userId, { environment: 'test', now })).toMatchObject({
        planId: to,
        monthlyCredits: targetCredits,
        remainingCredits: targetCredits,
        hasAccess: true,
        allowsVideo: true,
        provider: 'toss',
      });
    }
  });

  it('prorates by remaining days mid-cycle and caps the deduction by unused credits to prevent Day-1 arbitrage', async () => {
    // Mid-cycle (15 days elapsed out of 30 in a 30-day cycle -> April 1 to May 1 = 30 days)
    now = new Date('2028-04-01T00:00:00+09:00');
    const id = await activate('creator');
    now = new Date('2028-04-16T00:00:00+09:00'); // 15 days left of 30
    const midQuote = await quoteUpgrade(deps, viewer, { subscriptionId: id, toPlanId: 'pro' });
    expect(midQuote.ok).toBe(true);
    if (!midQuote.ok) return;
    expect(midQuote.quote.remainingDays).toBe(15);
    expect(midQuote.quote.totalDays).toBe(30);
    expect(midQuote.quote.proratedCreditKrw).toBe(12_450); // Math.round(24900 * 15 / 30)
    expect(midQuote.quote.amountKrw).toBe(49_000 - 12_450);
    expect(midQuote.quote.unitsDelta).toBe(4_300);
    expect(midQuote.quote.nextBillingAt).toBe(new Date('2028-05-16T00:00:00+09:00').toISOString());

    const up = await upgrade(id, 'pro');
    expect(up.ok).toBe(true);
    // Renewal after Cycle Reset occurs 1 month after upgrade (2028-05-16), NOT old cycle end (2028-05-01).
    now = new Date('2028-05-02T00:00:00+09:00');
    await processSubscriptionRenewals(deps, { limit: 5, now });
    expect(await periods()).toHaveLength(2);
    now = new Date('2028-05-16T00:01:00+09:00');
    await processSubscriptionRenewals(deps, { limit: 5, now });
    expect((await periods()).map(period => [period.period_index, period.status, period.amount_krw, period.monthly_units])).toEqual([
      [0, 'paid', 24_900, 2_180],
      [1, 'paid', 36_550, 4_300],
      [2, 'paid', 49_000, 4_300],
    ]);

    // Case B: Day-0, 90% credits already spent -> credit ratio (0.10) caps day ratio (1.00)
    await db.exec(RESET);
    now = new Date('2028-04-01T00:00:00+09:00');
    const idUsed = await activate('creator');
    expect(await reserveSubscriptionUsage(sql, { userId, renderRef: randomUUID(), units: 1962, environment: 'test', now })).toMatchObject({ ok: true });
    const cappedQuote = await quoteUpgrade(deps, viewer, { subscriptionId: idUsed, toPlanId: 'pro' });
    expect(cappedQuote.ok).toBe(true);
    if (!cappedQuote.ok) return;
    // Unused = 2180 - 1962 = 218 (10%); 24,900 * 0.1 = 2,490 KRW credit.
    expect(cappedQuote.quote.proratedCreditKrw).toBe(2_490);
    expect(cappedQuote.quote.amountKrw).toBe(49_000 - 2_490);
  });

  it('lets a Starter member make video the moment the upgrade is paid, and renews on the reset schedule at the new full price', async () => {
    const id = await activate('starter');
    const video = { userId, renderRef: randomUUID(), units: 600, environment: 'test' as const, now, requiresVideo: true };
    expect(await reserveSubscriptionUsage(sql, video)).toEqual({ ok: false, code: 'video_plan_required' });
    expect((await upgrade(id, 'creator')).ok).toBe(true);
    // 600 credits is more than Starter ever held (430): full new cycle's 2,180 credits are active at once.
    expect(await reserveSubscriptionUsage(sql, video)).toMatchObject({ ok: true, remainingUnits: 2180 - 600 });
    now = new Date('2028-02-29T00:31:00+09:00');
    await processSubscriptionRenewals(deps, { limit: 5, now });
    expect((await periods()).map(period => [period.period_index, period.status, period.amount_krw, period.monthly_units]))
      .toEqual([[0, 'paid', 4900, 430], [1, 'paid', 20000, 2180], [2, 'paid', 24900, 2180]]);
  });

  it('records the editing quota a Pro or Ultra upgrade comes with, and never lowers one already held', async () => {
    const id = await activate('creator');
    expect((await subscription()).premium_edit_limit).toBeNull();
    expect((await upgrade(id, 'pro')).ok).toBe(true);
    expect(await subscription()).toMatchObject({ plan_id: 'pro', premium_edit_limit: 30, consent_version: consentVersion });
    await sql.query('update creator_subscriptions set premium_edit_limit=50 where id=$1', [id]);
    deps.premiumEditLimit = null;
    later(60_000);
    expect((await upgrade(id, 'ultra')).ok).toBe(true);
    expect(await subscription()).toMatchObject({ plan_id: 'ultra', premium_edit_limit: 50 });
  });

  it('treats the same request id as the same upgrade: one change, one charge', async () => {
    const id = await activate('starter');
    const requestId = randomUUID();
    const first = await upgrade(id, 'creator', { requestId });
    expect(first.ok).toBe(true);
    // Pressed again, retried by the browser, or answered late: the same request finds the change it opened.
    const again = await beginUpgrade(deps, viewer, { subscriptionId: id, toPlanId: 'creator', requestId, consentVersion, expectedAmountKrw: 20_000, enrollmentOpen: true });
    expect(again).toEqual({ ok: true, changeId: first.changeId, created: false });
    expect(await chargeUpgrade(deps, first.changeId)).toEqual({ ok: true, subscriptionId: id });
    expect(await changes()).toHaveLength(1);
    expect(upgradeCharges()).toHaveLength(1);
    expect(await subscription()).toMatchObject({ plan_id: 'creator', monthly_units: 2180 });
    // The same id for another plan is not the same request.
    expect(await beginUpgrade(deps, viewer, { subscriptionId: id, toPlanId: 'pro', requestId, consentVersion, expectedAmountKrw: 24_100, enrollmentOpen: true })).toEqual({ ok: false, code: 'conflict' });
  });

  it('opens only one change at a time: a second request waits, and the table refuses a second open row', async () => {
    const id = await activate('starter');
    const first = await begin(id, 'creator');
    expect(first).toMatchObject({ ok: true, created: true });
    expect(await begin(id, 'pro', { expectedAmountKrw: 44_100 })).toEqual({ ok: false, code: 'payment_pending' });
    expect(await quoteUpgrade(deps, viewer, { subscriptionId: id, toPlanId: 'pro' })).toEqual({ ok: false, code: 'payment_pending' });
    const period = (await periods())[0]!;
    await expect(sql.query(`insert into creator_subscription_plan_changes(id,subscription_id,period_id,environment,request_id,from_plan_id,to_plan_id,
      amount_krw,units_delta,new_amount_krw,new_monthly_units,plan_version,consent_version,consent_at)
      values($1,$2,$3,'test',$4,'starter','pro',44100,3870,49000,4300,'v','c',$5)`, [randomUUID(), id, period.id, randomUUID(), now]))
      .rejects.toThrow(/creator_subscription_plan_changes_one_open/);
    expect(await changes()).toHaveLength(1);
  });

  it('leaves the subscription active and unchanged when the card is declined', async () => {
    const id = await activate('starter');
    vi.mocked(gateway.charge).mockImplementationOnce(async ({ orderId, amount }) => {
      const declined = { orderId, paymentKey: randomUUID(), amount, balance: 0, currency: 'KRW', status: 'ABORTED' };
      payments.set(orderId, declined); return declined;
    });
    const result = await upgrade(id, 'creator');
    expect(result).toMatchObject({ ok: false, code: 'payment_failed' });
    expect(await change(result.changeId)).toMatchObject({ status: 'failed', failure_code: 'provider_declined', payment_key: null });
    // Not past_due, not cancelled, same plan, same credits, same next payment.
    expect(await subscription()).toMatchObject({ plan_id: 'starter', status: 'active', amount_krw: 4900, monthly_units: 430, cancel_at_period_end: false });
    expect((await periods())[0]).toMatchObject({ status: 'paid', monthly_units: 430 });
    expect(await getSubscriptionSummary(sql, userId, { environment: 'test', now })).toMatchObject({ hasAccess: true, planId: 'starter' });
    // Nothing is in flight, so they can try again with another card request.
    later(60_000);
    expect((await upgrade(id, 'creator')).ok).toBe(true);
    expect(await subscription()).toMatchObject({ plan_id: 'creator' });
  });

  it('holds an order whose amount or currency does not match for review, without touching the subscription', async () => {
    const id = await activate('starter');
    vi.mocked(gateway.charge).mockImplementationOnce(async ({ orderId }) => {
      const wrong = { orderId, paymentKey: randomUUID(), amount: 2_000, balance: 2_000, currency: 'KRW', status: 'DONE' };
      payments.set(orderId, wrong); return wrong;
    });
    const result = await upgrade(id, 'creator');
    expect(result).toMatchObject({ ok: false, code: 'payment_review_required' });
    expect(await change(result.changeId)).toMatchObject({ status: 'failed', failure_code: 'provider_review_required' });
    expect(await subscription()).toMatchObject({ plan_id: 'starter', status: 'active', cancel_at_period_end: false });
  });

  it('retries a transport failure with the same order id and the same idempotency key, and charges once', async () => {
    const id = await activate('starter');
    vi.mocked(gateway.charge).mockRejectedValueOnce(new TossError('NETWORK_ERROR'));
    const first = await upgrade(id, 'creator');
    expect(first).toMatchObject({ ok: false, code: 'payment_pending' });
    expect(await change(first.changeId)).toMatchObject({ status: 'charging', attempts: 1, failure_code: null });
    expect(await subscription()).toMatchObject({ plan_id: 'starter', status: 'active' });
    // While the first attempt's lease runs, nothing else may send the order.
    expect(await chargeUpgrade(deps, first.changeId)).toEqual({ ok: false, code: 'payment_pending' });
    expect(upgradeCharges()).toHaveLength(1);
    later(LEASE);
    expect(await chargeUpgrade(deps, first.changeId)).toEqual({ ok: true, subscriptionId: id });
    // The recovery looked the order up before sending it again.
    expect(gateway.retrieveOrder).toHaveBeenCalledWith(first.changeId);
    const sent = upgradeCharges();
    expect(sent).toHaveLength(2);
    expect(new Set(sent.map(order => order.orderId))).toEqual(new Set([first.changeId]));
    expect(new Set(sent.map(order => order.idempotencyKey))).toEqual(new Set([`sub-upgrade-${first.changeId}`]));
    expect(await change(first.changeId)).toMatchObject({ status: 'paid', attempts: 2 });
    expect(await subscription()).toMatchObject({ plan_id: 'creator', monthly_units: 2180 });
    expect((await periods())[1]).toMatchObject({ period_index: 1, amount_krw: 20000, monthly_units: 2180, plan_change_id: first.changeId });
  });

  it('finds a charge that went through behind a lost answer, and applies it without sending it again', async () => {
    const id = await activate('starter');
    vi.mocked(gateway.charge).mockImplementationOnce(async ({ orderId, amount }) => {
      payments.set(orderId, { orderId, paymentKey: randomUUID(), amount, balance: amount, currency: 'KRW', status: 'DONE' });
      throw new TossError('NETWORK_ERROR');
    });
    const first = await upgrade(id, 'creator');
    expect(first).toMatchObject({ ok: false, code: 'payment_pending' });
    later(LEASE);
    await processSubscriptionRenewals(deps, { limit: 5, now });
    expect(await change(first.changeId)).toMatchObject({ status: 'paid' });
    expect(upgradeCharges()).toHaveLength(1);
    expect(await subscription()).toMatchObject({ plan_id: 'creator' });
  });

  it('closes a definite rejection only after a lookup shows the order absent, then stops after three attempts', async () => {
    const id = await activate('starter');
    vi.mocked(gateway.charge).mockRejectedValueOnce(new TossError('HTTP_400'));
    const rejected = await upgrade(id, 'creator');
    expect(rejected).toMatchObject({ ok: false, code: 'payment_pending' });
    expect(await change(rejected.changeId)).toMatchObject({ status: 'charging', failure_code: 'provider_rejected' });
    later(LEASE);
    expect(await chargeUpgrade(deps, rejected.changeId)).toEqual({ ok: false, code: 'payment_failed' });
    expect(await change(rejected.changeId)).toMatchObject({ status: 'failed', failure_code: 'provider_rejected' });
    expect(upgradeCharges()).toHaveLength(1);
    expect(await subscription()).toMatchObject({ plan_id: 'starter', status: 'active' });

    // Three ambiguous attempts on a new request: the fourth pass sends nothing and asks for review.
    vi.mocked(gateway.charge).mockRejectedValue(new TossError('NETWORK_ERROR'));
    const stuck = await upgrade(id, 'creator');
    for (let attempt = 0; attempt < 2; attempt += 1) { later(LEASE); expect(await chargeUpgrade(deps, stuck.changeId)).toEqual({ ok: false, code: 'payment_pending' }); }
    expect(await change(stuck.changeId)).toMatchObject({ status: 'charging', attempts: 3 });
    later(LEASE);
    expect(await chargeUpgrade(deps, stuck.changeId)).toEqual({ ok: false, code: 'payment_review_required' });
    expect(await change(stuck.changeId)).toMatchObject({ status: 'failed', failure_code: 'charge_exhausted_review', attempts: 3 });
    expect(upgradeCharges().filter(order => order.orderId === stuck.changeId)).toHaveLength(3);
    expect(await subscription()).toMatchObject({ plan_id: 'starter', status: 'active', cancel_at_period_end: false });
    // The delayed original answer still arrives one day: it is taken, and the money goes back.
    const paymentKey = randomUUID();
    const done = { orderId: stuck.changeId, paymentKey, amount: 20_000, balance: 20_000, currency: 'KRW', status: 'DONE' };
    payments.set(stuck.changeId, done);
    expect(await acceptUpgradePayment(deps, done, await change(stuck.changeId))).toEqual({ ok: false, code: 'refund_pending' });
    expect(await change(stuck.changeId)).toMatchObject({ status: 'refund_pending', payment_key: paymentKey });
    expect(await refundPlanChange(deps, stuck.changeId)).toEqual({ ok: true, subscriptionId: id });
    expect(await change(stuck.changeId)).toMatchObject({ status: 'refunded' });
    expect(payments.get(stuck.changeId)).toMatchObject({ status: 'CANCELED', balance: 0 });
    expect(await subscription()).toMatchObject({ plan_id: 'starter', monthly_units: 430 });
  });

  it('returns a payment that completes after the period ended, and never changes the plan with it', async () => {
    const id = await activate('starter');
    vi.mocked(gateway.charge).mockImplementationOnce(async ({ orderId, amount }) => {
      payments.set(orderId, { orderId, paymentKey: randomUUID(), amount, balance: amount, currency: 'KRW', status: 'DONE' });
      throw new TossError('NETWORK_ERROR');
    });
    const first = await upgrade(id, 'creator');
    expect(first).toMatchObject({ ok: false, code: 'payment_pending' });
    // Nobody looked again until the period was over.
    now = new Date('2028-02-29T00:31:00+09:00');
    expect(await chargeUpgrade(deps, first.changeId)).toEqual({ ok: false, code: 'refund_pending' });
    expect(await change(first.changeId)).toMatchObject({ status: 'refund_pending' });
    expect(await subscription()).toMatchObject({ plan_id: 'starter', amount_krw: 4900, monthly_units: 430 });
    expect((await periods())[0]).toMatchObject({ monthly_units: 430 });
    // Maintenance returns it, and the Starter plan renews as it would have.
    await processSubscriptionRenewals(deps, { limit: 5, now });
    expect(await change(first.changeId)).toMatchObject({ status: 'refunded' });
    expect(payments.get(first.changeId)).toMatchObject({ status: 'CANCELED', balance: 0 });
    expect(vi.mocked(gateway.cancel).mock.calls.map(([input]) => input.idempotencyKey)).toEqual([`sub-upgrade-refund-${first.changeId}`]);
    expect(await subscription()).toMatchObject({ plan_id: 'starter', status: 'active', amount_krw: 4900 });
    expect((await periods()).map(period => [period.period_index, period.status, period.amount_krw, period.monthly_units])).toEqual([[0, 'paid', 4900, 430], [1, 'paid', 4900, 430]]);
  });

  it('returns the money when the renewal is stopped while the upgrade is being charged', async () => {
    const id = await activate('starter');
    vi.mocked(gateway.charge).mockImplementationOnce(async ({ orderId, amount }) => {
      // The member stops the renewal in another tab while the card is being charged.
      expect(await cancelSubscription(deps, viewer, id)).toEqual({ ok: true, subscriptionId: id });
      const done = { orderId, paymentKey: randomUUID(), amount, balance: amount, currency: 'KRW', status: 'DONE' };
      payments.set(orderId, done); return done;
    });
    const result = await upgrade(id, 'creator');
    expect(result).toMatchObject({ ok: false, code: 'refund_pending' });
    // The cancellation left the charging change alone; its answer found the cancellation and queued the refund.
    expect(await change(result.changeId)).toMatchObject({ status: 'refund_pending' });
    expect(await subscription()).toMatchObject({ plan_id: 'starter', status: 'active', cancel_at_period_end: true, monthly_units: 430 });
    await processSubscriptionRenewals(deps, { limit: 5, now });
    expect(await change(result.changeId)).toMatchObject({ status: 'refunded' });
    expect(payments.get(result.changeId)).toMatchObject({ status: 'CANCELED', balance: 0 });
    // The period they paid for stays theirs until it ends.
    expect(await getSubscriptionSummary(sql, userId, { environment: 'test', now })).toMatchObject({ hasAccess: true, planId: 'starter', cancelAtPeriodEnd: true });
  });

  it('closes an upgrade that was never sent when the renewal is stopped or when nobody came back for it', async () => {
    const id = await activate('starter');
    const waiting = await begin(id, 'creator');
    expect(waiting.ok).toBe(true); if (!waiting.ok) return;
    await cancelSubscription(deps, viewer, id);
    expect(await change(waiting.changeId)).toMatchObject({ status: 'failed', failure_code: 'canceled_before_charge' });
    expect(await chargeUpgrade(deps, waiting.changeId)).toEqual({ ok: false, code: 'already_processed' });
    expect(upgradeCharges()).toHaveLength(0);

    await db.exec(RESET);
    const other = await activate('starter');
    const abandoned = await begin(other, 'creator');
    expect(abandoned.ok).toBe(true); if (!abandoned.ok) return;
    // Nine minutes on it is still the member's request; after ten it is not charged without them.
    later(11 * 60_000);
    const report = await processSubscriptionRenewals(deps, { limit: 5, now });
    expect(await change(abandoned.changeId)).toMatchObject({ status: 'failed', failure_code: 'not_started' });
    expect(upgradeCharges()).toHaveLength(0);
    expect(report).toMatchObject({ hasMore: false, remaining: 0 });
    expect(await subscription()).toMatchObject({ plan_id: 'starter', status: 'active' });
  });

  it('does not open the next period at the old price while an upgrade payment is unsettled', async () => {
    const id = await activate('starter');
    vi.mocked(gateway.charge).mockRejectedValueOnce(new TossError('NETWORK_ERROR'));
    const first = await upgrade(id, 'creator');
    expect(first).toMatchObject({ ok: false, code: 'payment_pending' });
    // The renewal comes due, and the provider cannot say what happened to the upgrade order.
    now = new Date('2028-02-29T00:31:00+09:00');
    vi.mocked(gateway.retrieveOrder).mockRejectedValue(new TossError('LOOKUP_UNCERTAIN'));
    const blocked = await processSubscriptionRenewals(deps, { limit: 5, now });
    expect(await change(first.changeId)).toMatchObject({ status: 'charging' });
    expect(await periods()).toHaveLength(1);
    expect(vi.mocked(gateway.charge).mock.calls.filter(([input]) => input.idempotencyKey.startsWith('sub-charge-'))).toHaveLength(1);
    // The change is leased and the subscription waits for it: nothing a new pass could start right now.
    expect(blocked).toMatchObject({ pending: 1, hasMore: false, remaining: 0 });
    // Once the order is known to be absent, the upgrade is closed and the plan renews as it was.
    vi.mocked(gateway.retrieveOrder).mockImplementation(async orderId => payments.get(orderId) ?? null);
    later(LEASE);
    await processSubscriptionRenewals(deps, { limit: 5, now });
    expect(await change(first.changeId)).toMatchObject({ status: 'failed', failure_code: 'charge_exhausted_review' });
    expect((await periods()).map(period => [period.period_index, period.status, period.amount_krw])).toEqual([[0, 'paid', 4900], [1, 'paid', 4900]]);
    expect(await subscription()).toMatchObject({ plan_id: 'starter', status: 'active' });
  });

  it('refunds an unused Cycle-Reset period in full via its plan_change_id, and one stuck refund holds completion', async () => {
    const id = await activate('starter');
    const upgraded = await upgrade(id, 'creator');
    expect(upgraded.ok).toBe(true);
    const resetPeriod = (await periods())[1]!;
    expect(resetPeriod).toMatchObject({ period_index: 1, amount_krw: 20_000, plan_change_id: upgraded.changeId });
    vi.mocked(gateway.cancel).mockRejectedValueOnce(new TossError('NETWORK_ERROR'));
    expect(await refundUnusedSubscription(deps, viewer, id)).toEqual({ ok: false, code: 'refund_pending' });
    expect(await change(upgraded.changeId)).toMatchObject({ status: 'refund_pending' });
    expect(await subscription()).toMatchObject({ status: 'refund_pending', cancel_at_period_end: true });
    expect((await periods())[1]).toMatchObject({ status: 'refund_pending' });
    later(LEASE);
    await processSubscriptionRenewals(deps, { limit: 5, now });
    expect(await change(upgraded.changeId)).toMatchObject({ status: 'refunded' });
    expect((await periods())[1]).toMatchObject({ status: 'refunded' });
    expect(await subscription()).toMatchObject({ status: 'refunded' });
    expect(payments.get(upgraded.changeId)).toMatchObject({ status: 'CANCELED', balance: 0 });
    // Previous cycle (Period 0) is separate and not touched.
    expect((await periods())[0]).toMatchObject({ status: 'paid', amount_krw: 4900 });
    expect(vi.mocked(gateway.cancel).mock.calls.map(([input]) => input.idempotencyKey))
      .toEqual([`sub-upgrade-refund-${upgraded.changeId}`, `sub-upgrade-refund-${upgraded.changeId}`]);
    expect(await getSubscriptionSummary(sql, userId, { environment: 'test', now })).toMatchObject({ hasAccess: false, status: 'refunded' });
  });

  it('refunds an unused chained Cycle-Reset period (Starter -> Creator -> Pro) cleanly for the latest period', async () => {
    const id = await activate('starter');
    const toCreator = await upgrade(id, 'creator');
    later(60_000);
    const toPro = await upgrade(id, 'pro');
    expect(toCreator.ok && toPro.ok).toBe(true);
    const period2 = (await periods())[2]!;
    expect(period2).toMatchObject({ period_index: 2, amount_krw: 24_100, monthly_units: 4300, plan_change_id: toPro.changeId });
    later(60_000);
    expect(await refundUnusedSubscription(deps, viewer, id)).toEqual({ ok: true, subscriptionId: id });
    expect(await change(toPro.changeId)).toMatchObject({ status: 'refunded' });
    expect(payments.get(toPro.changeId)).toMatchObject({ status: 'CANCELED', balance: 0 });
    expect((await periods())[2]).toMatchObject({ status: 'refunded' });
    expect(await subscription()).toMatchObject({ status: 'refunded' });
  });

  it('will not refund a period while an upgrade payment for it is still in flight', async () => {
    const id = await activate('starter');
    vi.mocked(gateway.charge).mockRejectedValueOnce(new TossError('NETWORK_ERROR'));
    const first = await upgrade(id, 'creator');
    expect(first).toMatchObject({ ok: false, code: 'payment_pending' });
    expect(await refundUnusedSubscription(deps, viewer, id)).toEqual({ ok: false, code: 'payment_pending' });
    expect(await subscription()).toMatchObject({ status: 'active' });
    expect((await periods())[0]).toMatchObject({ status: 'paid' });
    expect(gateway.cancel).not.toHaveBeenCalled();
  });

  it('refuses an upgrade in the ten minutes before the renewal', async () => {
    const id = await activate('starter');
    const end = new Date((await periods())[0]!.ends_at).getTime();
    now = new Date(end - 11 * 60_000);
    expect(await quoteUpgrade(deps, viewer, { subscriptionId: id, toPlanId: 'creator' })).toMatchObject({ ok: true });
    now = new Date(end - 9 * 60_000);
    expect(await quoteUpgrade(deps, viewer, { subscriptionId: id, toPlanId: 'creator' })).toEqual({ ok: false, code: 'renewal_imminent' });
    expect(await begin(id, 'creator', { expectedAmountKrw: 20_000 })).toEqual({ ok: false, code: 'renewal_imminent' });
    now = new Date(end + 1000);
    expect(await quoteUpgrade(deps, viewer, { subscriptionId: id, toPlanId: 'creator' })).toEqual({ ok: false, code: 'period_expired' });
    expect(await changes()).toEqual([]);
  });

  it('refuses a changed price, old terms, a closed plan, a stopped renewal, and every move that is not up', async () => {
    const id = await activate('creator');
    expect(await begin(id, 'pro', { expectedAmountKrw: 24_000 })).toEqual({ ok: false, code: 'price_changed' });
    expect(await begin(id, 'pro', { consentVersion: 'older-terms' })).toEqual({ ok: false, code: 'consent_required' });
    expect(await begin(id, 'pro', { enrollmentOpen: false })).toEqual({ ok: false, code: 'not_open' });
    for (const to of ['starter', 'creator'] as const) expect(await begin(id, to, { expectedAmountKrw: 1 }), to).toEqual({ ok: false, code: 'not_upgradable' });
    expect(await quoteUpgrade(deps, viewer, { subscriptionId: id, toPlanId: 'premium' })).toEqual({ ok: false, code: 'not_upgradable' });
    expect(await beginUpgrade(deps, viewer, { subscriptionId: id, toPlanId: 'pro', requestId: 'not-a-uuid', consentVersion, expectedAmountKrw: 24_100, enrollmentOpen: true })).toEqual({ ok: false, code: 'bad_request' });
    // Someone else's subscription does not exist as far as they can tell.
    const stranger: Viewer = { ...viewer, userId: '22222222-2222-4222-8222-222222222222' };
    expect(await quoteUpgrade(deps, stranger, { subscriptionId: id, toPlanId: 'pro' })).toEqual({ ok: false, code: 'not_found' });
    expect(await beginUpgrade(deps, stranger, { subscriptionId: id, toPlanId: 'pro', requestId: randomUUID(), consentVersion, expectedAmountKrw: 24_100, enrollmentOpen: true })).toEqual({ ok: false, code: 'not_found' });
    expect(await quoteUpgrade(deps, { ...viewer, userId: null }, { subscriptionId: id, toPlanId: 'pro' })).toEqual({ ok: false, code: 'sign_in_required' });
    // A contract under an older plan table is not upgraded by today's prices.
    await sql.query(`update creator_subscriptions set plan_version='creator-older' where id=$1`, [id]);
    expect(await quoteUpgrade(deps, viewer, { subscriptionId: id, toPlanId: 'pro' })).toEqual({ ok: false, code: 'not_upgradable' });
    expect(await changes()).toEqual([]);
    expect(upgradeCharges()).toHaveLength(0);

    await db.exec(RESET);
    const stopped = await activate('creator');
    await cancelSubscription(deps, viewer, stopped);
    expect(await quoteUpgrade(deps, viewer, { subscriptionId: stopped, toPlanId: 'pro' })).toEqual({ ok: false, code: 'cancel_scheduled' });
    expect(await begin(stopped, 'pro', { expectedAmountKrw: 24_100 })).toEqual({ ok: false, code: 'cancel_scheduled' });
    // Ultra has nowhere to go.
    await db.exec(RESET);
    const top = await activate('ultra');
    expect(await quoteUpgrade(deps, viewer, { subscriptionId: top, toPlanId: 'ultra' })).toEqual({ ok: false, code: 'not_upgradable' });
  });

  it('allows five upgrade requests a day and refuses the sixth', async () => {
    const id = await activate('starter');
    for (let n = 0; n < 5; n += 1) {
      vi.mocked(gateway.charge).mockImplementationOnce(async ({ orderId, amount }) => {
        const declined = { orderId, paymentKey: randomUUID(), amount, balance: 0, currency: 'KRW', status: 'ABORTED' };
        payments.set(orderId, declined); return declined;
      });
      expect(await upgrade(id, 'creator'), String(n)).toMatchObject({ ok: false, code: 'payment_failed' });
      later(1000);
    }
    expect(await begin(id, 'creator')).toEqual({ ok: false, code: 'rate_limited' });
    expect(await changes()).toHaveLength(5);
    later(86_400_000);
    // A day later the period is still running (a month long) and the limit has passed.
    expect((await upgrade(id, 'creator')).ok).toBe(true);
  });

  it('answers `store_managed` for a subscription the App Store sells: upgrade, cancel, refund, card registration and a second enrollment', async () => {
    const id = await activate('starter');
    // The same row as the store ledger would hold it: no card key, no card renewal date, a store chain.
    await sql.query(`update creator_subscriptions set provider='apple',store_original_transaction_id='2000000000000001',store_product_id='app.twings.sub.starter.monthly',
      billing_key_ciphertext=null,next_billing_at=null where id=$1`, [id]);
    const row = (await sql.query<{ customer_key: string }>('select customer_key from creator_subscriptions where id=$1', [id])).rows[0]!;
    expect(await quoteUpgrade(deps, viewer, { subscriptionId: id, toPlanId: 'creator' })).toEqual({ ok: false, code: 'store_managed' });
    expect(await beginUpgrade(deps, viewer, { subscriptionId: id, toPlanId: 'creator', requestId: randomUUID(), consentVersion, expectedAmountKrw: 20_000, enrollmentOpen: true })).toEqual({ ok: false, code: 'store_managed' });
    expect(await cancelSubscription(deps, viewer, id)).toEqual({ ok: false, code: 'store_managed' });
    expect(await refundUnusedSubscription(deps, viewer, id)).toEqual({ ok: false, code: 'store_managed' });
    expect(await completeSubscription(deps, viewer, { subscriptionId: id, customerKey: row.customer_key, authKey: 'authorized-test' })).toEqual({ ok: false, code: 'store_managed' });
    expect(await beginSubscription(deps, viewer, { planId: 'creator', locale: 'ko', consentVersion })).toEqual({ ok: false, code: 'store_managed' });
    expect(await subscription()).toMatchObject({ plan_id: 'starter', status: 'active', cancel_at_period_end: false });
    expect(await changes()).toEqual([]);
    expect(gateway.cancel).not.toHaveBeenCalled();
    expect(await getSubscriptionSummary(sql, userId, { environment: 'test', now })).toMatchObject({ provider: 'apple', hasAccess: true });
  });

  it('schedules a downgrade for the next billing date, requires Starter ack, transitions cleanly on renewal, and allows cancellation before renewal', async () => {
    expect(downgradeTargets('ultra')).toEqual(['starter', 'creator', 'pro']);
    expect(downgradeTargets('pro')).toEqual(['starter', 'creator']);
    expect(downgradeTargets('starter')).toEqual([]);

    const id = await activate('pro');
    expect(await subscription()).toMatchObject({ plan_id: 'pro', premium_edit_limit: 30, scheduled_plan_id: null });
    // Cannot downgrade to Starter without explicit image-only acknowledgement.
    expect(await scheduleDowngrade(deps, viewer, { subscriptionId: id, toPlanId: 'starter', consentVersion, starterImageOnlyAck: false, enrollmentOpen: true }))
      .toEqual({ ok: false, code: 'starter_ack_required' });
    // Invalid directions & closed enrollment rejected cleanly.
    expect(await scheduleDowngrade(deps, viewer, { subscriptionId: id, toPlanId: 'ultra', consentVersion, enrollmentOpen: true }))
      .toEqual({ ok: false, code: 'not_downgradable' });
    expect(await scheduleDowngrade(deps, viewer, { subscriptionId: id, toPlanId: 'creator', consentVersion, enrollmentOpen: false }))
      .toEqual({ ok: false, code: 'not_open' });

    // Schedule Pro -> Starter cleanly with Starter ack.
    expect(await scheduleDowngrade(deps, viewer, { subscriptionId: id, toPlanId: 'starter', consentVersion, starterImageOnlyAck: true, enrollmentOpen: true }))
      .toEqual({ ok: true, subscriptionId: id });
    expect(await getSubscriptionSummary(sql, userId, { environment: 'test', now })).toMatchObject({
      planId: 'pro',
      monthlyCredits: 4300,
      scheduledPlanId: 'starter',
      allowsVideo: true,
    });

    // Can cancel the scheduled downgrade before renewal.
    expect(await cancelScheduledDowngrade(deps, viewer, id)).toEqual({ ok: true, subscriptionId: id });
    expect(await subscription()).toMatchObject({ scheduled_plan_id: null });

    // Re-schedule Pro -> Creator and let renewal run (also checks premium_edit_limit clears below Pro!).
    expect(await scheduleDowngrade(deps, viewer, { subscriptionId: id, toPlanId: 'creator', consentVersion, enrollmentOpen: true }))
      .toEqual({ ok: true, subscriptionId: id });
    now = new Date('2028-02-29T00:31:00+09:00');
    await processSubscriptionRenewals(deps, { limit: 5, now });
    expect(await subscription()).toMatchObject({
      plan_id: 'creator',
      amount_krw: 24_900,
      monthly_units: 2_180,
      premium_edit_limit: null,
      scheduled_plan_id: null,
      current_period_index: 1,
    });
    expect((await periods()).map(period => [period.period_index, period.status, period.amount_krw, period.monthly_units])).toEqual([
      [0, 'paid', 49_000, 4_300],
      [1, 'paid', 24_900, 2_180],
    ]);

    // An immediate upgrade supersedes and clears any scheduled downgrade.
    expect(await scheduleDowngrade(deps, viewer, { subscriptionId: id, toPlanId: 'starter', consentVersion, starterImageOnlyAck: true, enrollmentOpen: true }))
      .toEqual({ ok: true, subscriptionId: id });
    expect((await upgrade(id, 'pro')).ok).toBe(true);
    expect(await subscription()).toMatchObject({ plan_id: 'pro', scheduled_plan_id: null });

    // Cancelling renewal clears scheduled downgrade too.
    expect(await scheduleDowngrade(deps, viewer, { subscriptionId: id, toPlanId: 'creator', consentVersion, enrollmentOpen: true }))
      .toEqual({ ok: true, subscriptionId: id });
    expect(await cancelSubscription(deps, viewer, id)).toEqual({ ok: true, subscriptionId: id });
    expect(await subscription()).toMatchObject({ cancel_at_period_end: true, scheduled_plan_id: null });
  });

  it('maps every refusal to the status the upgrade API promises', async () => {
    const status = (code: string) => subscriptionFailure(code).status;
    for (const code of ['not_upgradable', 'not_downgradable', 'cancel_scheduled', 'renewal_imminent', 'price_changed', 'store_managed', 'upgrade_refunded', 'conflict', 'already_processed']) expect(status(code), code).toBe(409);
    for (const code of ['not_open', 'store_checkout_unavailable', 'forbidden']) expect(status(code), code).toBe(403);
    for (const code of ['payment_pending', 'refund_pending']) expect(status(code), code).toBe(202);
    expect(status('rate_limited')).toBe(429);
    expect(status('unavailable')).toBe(503);
    expect(status('not_found')).toBe(404);
    const refused = subscriptionFailure('store_checkout_unavailable');
    expect(refused.headers.get('cache-control')).toBe('private, no-store');
    expect(refused.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(await refused.json()).toEqual({ ok: false, code: 'store_checkout_unavailable' });
  });
});
