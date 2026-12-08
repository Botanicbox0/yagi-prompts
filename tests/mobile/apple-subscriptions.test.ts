import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Viewer } from '@/lib/auth/identity';
import { createBillingKeyCipher } from '@/lib/creator-subscriptions/crypto';
import { getSubscriptionSummary, storeSubscriptionSchemaReady } from '@/lib/creator-subscriptions/repo';
import { SUBSCRIPTION_PLANS } from '@/lib/creator-subscriptions/plans';
import { beginSubscription, processSubscriptionRenewals } from '@/lib/creator-subscriptions/service';
import type { SubscriptionDeps, SubscriptionGateway } from '@/lib/creator-subscriptions/types';
import { reserveSubscriptionUsage } from '@/lib/creator-subscriptions/usage';
import { assertSubscriptionTransaction } from '@/lib/mobile/iap/apple-jws';
import {
  appleBlockedReason, appleSandboxAccepted, appleSubscriptionsEnabled, applyAppleTransaction, closeExpiredAppleSubscriptions,
  processAppleNotification, resolveLedgerEnvironment, syncAppleTransactions, type AppleLedgerDeps,
} from '@/lib/mobile/iap/apple-subscriptions';
import { appleTransactionPayload, makeAppleTestChain, signAppleJws } from '@/tests/helpers/apple-chain';

/**
 * The App Store ledger on real Postgres (spec §5.3–§5.5). Every purchase and notification here is a real
 * signed payload over a generated certificate chain, verified by the production verifier. What this pins:
 *
 *   · a purchase becomes exactly one paid period, for the member it was bought for, once;
 *   · renewals, upgrades, refunds, expiry and renewal-status changes move the same subscription, in any
 *     arrival order, without granting credits twice;
 *   · a card subscriber is never given a second, store-paid plan beside the one they have;
 *   · Sandbox purchases cost nothing, so production takes them only from a QA viewer with the switch on;
 *   · card-side renewals never touch a store-paid row.
 */
const userId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
const viewer: Viewer = { userId, tier: 'free', email: null, locale: 'ko', isAdmin: false };
const DAY = 86400_000;
const T0 = Date.parse('2028-03-01T00:00:00Z');
const MIGRATIONS = ['0042_core_creator_subscriptions.sql', '0127_glue_creator_subscriptions.sql', '0043_core_premium_edits.sql', '0128_glue_premium_edits.sql',
  '0226_core_creator_subscriptions_4tier.sql', '0227_core_subscription_upgrade_store_iap.sql', '0228_glue_subscription_upgrade_store_iap.sql'];

describe('App Store subscriptions on the ledger', () => {
  let db: PGlite; let sql: SqlRunner; let deps: AppleLedgerDeps; let now: Date;
  const chain = makeAppleTestChain();
  let serial = 0;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create table profiles(id uuid primary key); insert into profiles values('${userId}'),('${otherId}');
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
  const RESET = 'truncate store_server_notifications,creator_subscription_plan_changes,store_subscription_transactions,creator_subscription_key_cleanup,creator_subscription_usage,creator_subscription_periods,creator_subscriptions';
  beforeEach(async () => {
    await db.exec(RESET);
    now = new Date(T0 + 10 * 60_000);
    deps = { sql, now: () => now, env: {}, premiumEditLimit: 30, jws: { rootFingerprint256: chain.rootFingerprint256 } };
  });

  /** A purchase as the store signs it: the member's id inside, a signing date just after the purchase. */
  const purchase = (overrides: Record<string, unknown> = {}) => {
    const purchaseDate = (overrides.purchaseDate as number | undefined) ?? T0;
    return appleTransactionPayload({ appAccountToken: userId, purchaseDate, expiresDate: purchaseDate + 31 * DAY, signedDate: purchaseDate + 1000, ...overrides });
  };
  const signed = (overrides: Record<string, unknown> = {}) => signAppleJws(chain, purchase(overrides));
  const sync = (jws: string[], who: Viewer = viewer, extra: { starterImageOnlyAck?: boolean } = {}, on: AppleLedgerDeps = deps) =>
    syncAppleTransactions(on, who, { signedTransactions: jws, ...extra });
  function notice(type: string, options: {
    subtype?: string; transaction?: Record<string, unknown>; renewal?: Record<string, unknown>; uuid?: string; signedDate?: number;
    environment?: 'Production' | 'Sandbox'; bundleId?: string; appAppleId?: number; nestedChain?: ReturnType<typeof makeAppleTestChain>;
  } = {}) {
    const environment = options.environment ?? 'Production';
    const data: Record<string, unknown> = { bundleId: options.bundleId ?? 'app.twings.client', environment };
    if (options.appAppleId !== undefined) data.appAppleId = options.appAppleId;
    if (options.transaction) data.signedTransactionInfo = signAppleJws(options.nestedChain ?? chain, options.transaction);
    if (options.renewal) data.signedRenewalInfo = signAppleJws(chain, options.renewal);
    return signAppleJws(chain, { notificationType: type, ...(options.subtype ? { subtype: options.subtype } : {}),
      // Zero-padded so the rows read back in the order they were sent.
      notificationUUID: options.uuid ?? `notice-${String(serial += 1).padStart(5, '0')}`, version: '2.0', signedDate: options.signedDate ?? now.getTime() - 1000, data });
  }
  const renewalInfo = (autoRenewStatus: 0 | 1, signedDate: number, originalTransactionId = '2000000000000001') =>
    ({ originalTransactionId, autoRenewProductId: 'app.twings.sub.creator.monthly', autoRenewStatus, environment: 'Production', signedDate });
  const subs = async () => (await sql.query<Record<string, unknown>>(`select id,user_id,environment,provider,plan_id,status,amount_krw,monthly_units,premium_edit_limit,current_period_index,
    cancel_at_period_end,next_billing_at,billing_key_ciphertext,store_original_transaction_id,store_product_id,store_auto_renew,consent_version,image_only_ack_at
    from creator_subscriptions order by created_at,id`)).rows;
  const periods = async () => (await sql.query<{ id: string; period_index: number; status: string; starts_at: Date; ends_at: Date; amount_krw: number; monthly_units: number; reserved_units: number; store_transaction_id: string | null }>(
    'select id,period_index,status,starts_at,ends_at,amount_krw,monthly_units,reserved_units,store_transaction_id from creator_subscription_periods order by period_index')).rows;
  const ledger = async () => (await sql.query<{ transaction_id: string; status: string; unapplied_reason: string | null; user_id: string | null; environment: string; plan_id: string }>(
    'select transaction_id,status,unapplied_reason,user_id,environment,plan_id from store_subscription_transactions order by purchase_at,transaction_id')).rows;
  const notices = async () => (await sql.query<{ notification_uuid: string; notification_type: string; status: string; attempts: number; failure_code: string | null }>(
    'select notification_uuid,notification_type,status,attempts,failure_code from store_server_notifications order by received_at,notification_uuid')).rows;
  const summary = (who = userId, environment: 'live' | 'test' = 'live') => getSubscriptionSummary(sql, who, { environment, now });
  const iso = (ms: number) => new Date(ms).toISOString();

  it('turns a first purchase into a store-paid subscription and its first period', async () => {
    expect(await storeSubscriptionSchemaReady(sql)).toBe(true);
    const result = await sync([signed()]);
    expect(result).toEqual({ ok: true, environment: 'live', applied: [{ transactionId: '2000000000000001', result: 'applied' }] });
    const [row] = await subs();
    expect(row).toMatchObject({
      user_id: userId, environment: 'live', provider: 'apple', plan_id: 'creator', status: 'active', amount_krw: 29000, monthly_units: 2180,
      current_period_index: 0, cancel_at_period_end: false, next_billing_at: null, billing_key_ciphertext: null,
      store_original_transaction_id: '2000000000000001', store_product_id: 'app.twings.sub.creator.monthly', store_auto_renew: true,
    });
    expect(String(row!.consent_version)).toMatch(/^apple-iap:/);
    const [period] = await periods();
    expect(period).toMatchObject({ period_index: 0, status: 'paid', amount_krw: 29000, monthly_units: 2180, store_transaction_id: '2000000000000001' });
    expect([new Date(period!.starts_at).toISOString(), new Date(period!.ends_at).toISOString()]).toEqual([iso(T0), iso(T0 + 31 * DAY)]);
    expect(await ledger()).toEqual([{ transaction_id: '2000000000000001', status: 'applied', unapplied_reason: null, user_id: userId, environment: 'live', plan_id: 'creator' }]);
    // The same ledger every make reads: credits, video, and the date the store renews on.
    expect(await summary()).toMatchObject({ provider: 'apple', planId: 'creator', hasAccess: true, allowsVideo: true, monthlyCredits: 2180, remainingCredits: 2180, nextBillingAt: iso(T0 + 31 * DAY) });
    expect(await reserveSubscriptionUsage(sql, { userId, renderRef: randomUUID(), units: 400, environment: 'live', now, requiresVideo: true })).toMatchObject({ ok: true, remainingUnits: 1780 });
    // Only the fields the ledger needs are kept: no signed payload in any column.
    const stored = JSON.stringify((await sql.query('select * from store_subscription_transactions')).rows);
    expect(stored).not.toContain(chain.x5c[0]);
  });

  it('answers `duplicate` for a purchase it has seen and grants nothing twice', async () => {
    const jws = signed();
    expect((await sync([jws])).ok).toBe(true);
    expect(await sync([jws])).toMatchObject({ ok: true, applied: [{ transactionId: '2000000000000001', result: 'duplicate' }] });
    // The same transaction re-signed later by the store (a restore) is still the same transaction.
    expect(await sync([signed({ signedDate: now.getTime() - 5 })])).toMatchObject({ ok: true, applied: [{ result: 'duplicate' }] });
    // …and so is the batch that carries it twice.
    expect(await sync([jws, jws])).toMatchObject({ ok: true, applied: [{ result: 'duplicate' }] });
    expect(await subs()).toHaveLength(1);
    expect(await periods()).toHaveLength(1);
    expect(await ledger()).toHaveLength(1);
  });

  it('adds one period per renewal, in purchase order whatever order they arrive in', async () => {
    expect((await sync([signed()])).ok).toBe(true);
    now = new Date(T0 + 62 * DAY + 60_000);
    const second = signed({ transactionId: '2000000000000002', purchaseDate: T0 + 31 * DAY });
    const third = signed({ transactionId: '2000000000000003', purchaseDate: T0 + 62 * DAY });
    // Sent newest first: applied oldest first. The second has already ended by now, so it grants no period.
    expect(await sync([third, second])).toMatchObject({ ok: true, applied: [{ transactionId: '2000000000000002', result: 'superseded' }, { transactionId: '2000000000000003', result: 'applied' }] });
    expect((await periods()).map(period => [period.period_index, period.status, period.store_transaction_id, period.monthly_units]))
      .toEqual([[0, 'paid', '2000000000000001', 2180], [1, 'paid', '2000000000000003', 2180]]);
    expect((await subs())[0]).toMatchObject({ current_period_index: 1, status: 'active', plan_id: 'creator' });
    expect(await summary()).toMatchObject({ hasAccess: true, periodStart: iso(T0 + 62 * DAY), periodEnd: iso(T0 + 93 * DAY), remainingCredits: 2180 });
  });

  it('starts a new period on a mid-period upgrade, minus the credits the replaced period already used', async () => {
    expect((await sync([signed()])).ok).toBe(true);
    expect(await reserveSubscriptionUsage(sql, { userId, renderRef: randomUUID(), units: 500, environment: 'live', now })).toMatchObject({ ok: true });
    now = new Date(T0 + 10 * DAY);
    const upgrade = signed({ transactionId: '2000000000000002', productId: 'app.twings.sub.pro.monthly', purchaseDate: T0 + 9 * DAY, transactionReason: 'PURCHASE' });
    expect(await sync([upgrade])).toMatchObject({ ok: true, applied: [{ transactionId: '2000000000000002', result: 'applied' }] });
    const [replaced, current] = await periods();
    // The replaced period ends where the new one starts, and keeps what was reserved on it.
    expect(new Date(replaced!.ends_at).toISOString()).toBe(iso(T0 + 9 * DAY));
    expect(replaced).toMatchObject({ period_index: 0, status: 'paid', monthly_units: 2180, reserved_units: 500 });
    // A month never holds more than the new plan's credits: 4,300 − 500 already used.
    expect(current).toMatchObject({ period_index: 1, status: 'paid', amount_krw: 57000, monthly_units: 3800, store_transaction_id: '2000000000000002' });
    expect((await subs())[0]).toMatchObject({ plan_id: 'pro', amount_krw: 57000, monthly_units: 4300, current_period_index: 1, premium_edit_limit: 30, store_product_id: 'app.twings.sub.pro.monthly' });
    expect(await summary()).toMatchObject({ planId: 'pro', monthlyCredits: 3800, remainingCredits: 3800, hasAccess: true });
  });

  it('never grants more than the top plan across a four-tier mid-period upgrade ladder, even when credits are spent at each step', async () => {
    expect((await sync([signed({ productId: 'app.twings.sub.starter.monthly' })], viewer, { starterImageOnlyAck: true })).ok).toBe(true);
    expect(await reserveSubscriptionUsage(sql, { userId, renderRef: randomUUID(), units: 430, environment: 'live', now })).toMatchObject({ ok: true, remainingUnits: 0 });
    now = new Date(T0 + DAY);
    expect((await sync([signed({ transactionId: '2000000000000002', productId: 'app.twings.sub.creator.monthly', purchaseDate: T0 + DAY })])).ok).toBe(true);
    expect(await reserveSubscriptionUsage(sql, { userId, renderRef: randomUUID(), units: 1750, environment: 'live', now })).toMatchObject({ ok: true, remainingUnits: 0 });
    now = new Date(T0 + 2 * DAY);
    expect((await sync([signed({ transactionId: '2000000000000003', productId: 'app.twings.sub.pro.monthly', purchaseDate: T0 + 2 * DAY })])).ok).toBe(true);
    expect(await reserveSubscriptionUsage(sql, { userId, renderRef: randomUUID(), units: 2120, environment: 'live', now })).toMatchObject({ ok: true, remainingUnits: 0 });
    now = new Date(T0 + 3 * DAY);
    expect((await sync([signed({ transactionId: '2000000000000004', productId: 'app.twings.sub.ultra.monthly', purchaseDate: T0 + 3 * DAY })])).ok).toBe(true);
    const ladderUnits = (await periods()).map(period => period.monthly_units);
    expect(ladderUnits).toEqual([430, 1750, 2120, 4400]);
    expect(ladderUnits.reduce((sum, n) => sum + n, 0)).toBe(SUBSCRIPTION_PLANS.ultra.monthlyUnits);
    expect(await summary()).toMatchObject({ planId: 'ultra', monthlyCredits: 4400, remainingCredits: 4400, hasAccess: true });

    // Even skipping usage in the intermediate tier carries the earlier deduction forward: 430 + 3,870 = 4,300 (Pro).
    await db.exec(RESET);
    now = new Date(T0 + 10 * 60_000);
    expect((await sync([signed({ productId: 'app.twings.sub.starter.monthly' })], viewer, { starterImageOnlyAck: true })).ok).toBe(true);
    expect(await reserveSubscriptionUsage(sql, { userId, renderRef: randomUUID(), units: 430, environment: 'live', now })).toMatchObject({ ok: true, remainingUnits: 0 });
    now = new Date(T0 + DAY);
    expect((await sync([signed({ transactionId: '2000000000000012', productId: 'app.twings.sub.creator.monthly', purchaseDate: T0 + DAY })])).ok).toBe(true);
    now = new Date(T0 + 2 * DAY);
    expect((await sync([signed({ transactionId: '2000000000000013', productId: 'app.twings.sub.pro.monthly', purchaseDate: T0 + 2 * DAY })])).ok).toBe(true);
    const skipUnits = (await periods()).map(period => period.monthly_units);
    expect(skipUnits).toEqual([430, 1750, 3870]);
    expect(skipUnits[0]! + skipUnits[2]!).toBe(SUBSCRIPTION_PLANS.pro.monthlyUnits);
  });

  it('gives nothing extra to someone who spends a plan’s credits and then buys up', async () => {
    expect((await sync([signed({ productId: 'app.twings.sub.starter.monthly' })], viewer, { starterImageOnlyAck: true })).ok).toBe(true);
    expect((await subs())[0]).toMatchObject({ plan_id: 'starter', amount_krw: 5700, monthly_units: 430 });
    expect((await subs())[0]!.image_only_ack_at).not.toBeNull();
    expect(await reserveSubscriptionUsage(sql, { userId, renderRef: randomUUID(), units: 430, environment: 'live', now })).toMatchObject({ ok: true, remainingUnits: 0 });
    now = new Date(T0 + 2 * DAY);
    expect((await sync([signed({ transactionId: '2000000000000002', productId: 'app.twings.sub.creator.monthly', purchaseDate: T0 + DAY })])).ok).toBe(true);
    // 2,180 − 430: the month still totals one Creator month, not Starter plus Creator.
    expect((await periods())[1]).toMatchObject({ monthly_units: 1750 });
    expect((await subs())[0]).toMatchObject({ plan_id: 'creator', premium_edit_limit: null });
  });

  it('marks an old transaction that arrives after a newer one `superseded`', async () => {
    // The upgrade's transaction reaches us first; the purchase it replaced arrives a day later.
    now = new Date(T0 + 10 * DAY);
    expect((await sync([signed({ transactionId: '2000000000000002', productId: 'app.twings.sub.pro.monthly', purchaseDate: T0 + 9 * DAY })])).ok).toBe(true);
    now = new Date(T0 + 11 * DAY);
    expect(await sync([signed()])).toMatchObject({ ok: true, applied: [{ transactionId: '2000000000000001', result: 'superseded' }] });
    expect(await periods()).toHaveLength(1);
    expect((await subs())[0]).toMatchObject({ plan_id: 'pro', current_period_index: 0 });
    expect((await ledger()).map(row => [row.transaction_id, row.status])).toEqual([['2000000000000001', 'superseded'], ['2000000000000002', 'applied']]);
    // A purchase that is simply over by the time it arrives opens nothing either.
    await db.exec(RESET);
    now = new Date(T0 + 40 * DAY);
    expect(await sync([signed()])).toMatchObject({ ok: true, applied: [{ result: 'superseded' }] });
    expect(await subs()).toEqual([]);
  });

  it('refuses a purchase made for another member, and records nothing about it', async () => {
    const forOther = signed({ appAccountToken: otherId });
    expect(await sync([forOther])).toEqual({ ok: false, code: 'account_mismatch' });
    // One foreign transaction in a batch stops the whole batch before anything is applied.
    expect(await sync([signed(), forOther])).toEqual({ ok: false, code: 'account_mismatch' });
    expect(await subs()).toEqual([]);
    expect(await ledger()).toEqual([]);
    // The member it was bought for can bring it.
    expect(await sync([forOther], { ...viewer, userId: otherId })).toMatchObject({ ok: true, applied: [{ result: 'applied' }] });
    expect((await subs())[0]).toMatchObject({ user_id: otherId });
    // …and nobody else can then attach that store subscription to their account with a later purchase in it.
    now = new Date(T0 + 5 * DAY);
    expect(await sync([signed({ transactionId: '2000000000000002', productId: 'app.twings.sub.pro.monthly', purchaseDate: T0 + 4 * DAY })])).toEqual({ ok: false, code: 'account_mismatch' });
    expect((await subs()).map(row => [row.user_id, row.plan_id])).toEqual([[otherId, 'creator']]);
    expect((await ledger()).find(row => row.transaction_id === '2000000000000002')).toMatchObject({ status: 'unapplied', unapplied_reason: 'chain_other_account' });
  });

  it('refuses bad input before touching the ledger', async () => {
    for (const signedTransactions of [undefined, 'jws', [], [1], Array.from({ length: 11 }, () => signed())]) {
      expect(await syncAppleTransactions(deps, viewer, { signedTransactions }), JSON.stringify(signedTransactions)?.slice(0, 20)).toEqual({ ok: false, code: 'bad_request' });
    }
    expect(await sync([signed()], { ...viewer, userId: null })).toEqual({ ok: false, code: 'sign_in_required' });
    const stranger = makeAppleTestChain();
    for (const bad of [
      'not.a.jws',
      signAppleJws(stranger, purchase()),                                   // signed, but not under the pinned root
      signed({ bundleId: 'com.someone.else' }),
      signed({ type: 'Consumable' }),
      signed({ productId: 'app.twings.sub.creator.yearly' }),
      signed({ revocationDate: T0 + 1000 }),
      signed({ appAccountToken: undefined }),
      signed({ inAppOwnershipType: 'FAMILY_SHARED' }),
      signed({ signedDate: now.getTime() + 10 * 60_000 }),
    ]) expect(await sync([bad])).toEqual({ ok: false, code: 'invalid_receipt' });
    // One bad member spoils the batch: the good one beside it is not applied.
    expect(await sync([signed(), 'not.a.jws'])).toEqual({ ok: false, code: 'invalid_receipt' });
    expect(await subs()).toEqual([]);
    expect(await ledger()).toEqual([]);
  });

  it('never opens a store-paid plan beside a card subscription: the purchase is kept unapplied and answered 409', async () => {
    const cardId = randomUUID();
    await sql.query(`insert into creator_subscriptions(id,user_id,environment,plan_id,plan_version,amount_krw,monthly_units,consent_version,consent_at,locale,customer_key,
      billing_key_ciphertext,status,anchor_at,current_period_index,next_billing_at,expires_at) values($1,$2,'live','creator','v',24900,2180,'c',$3,'ko',$4,'ciphertext','active',$3,0,$5,$5)`,
      [cardId, userId, now, randomUUID(), new Date(T0 + 30 * DAY)]);
    expect(await appleBlockedReason(sql, userId, 'live', now)).toBe('toss_subscription_exists');
    expect(await sync([signed()])).toEqual({ ok: false, code: 'subscription_exists' });
    expect((await subs()).map(row => [row.id, row.provider, row.status])).toEqual([[cardId, 'toss', 'active']]);
    expect(await periods()).toEqual([]);
    // On record for whoever has to sort it out with the member; the app does not finish it with the store.
    expect(await ledger()).toEqual([{ transaction_id: '2000000000000001', status: 'unapplied', unapplied_reason: 'toss_subscription_exists', user_id: userId, environment: 'live', plan_id: 'creator' }]);
    // Once the card subscription is over, the same purchase applies.
    await sql.query(`update creator_subscriptions set status='ended',billing_key_ciphertext=null where id=$1`, [cardId]);
    expect(await appleBlockedReason(sql, userId, 'live', now)).toBeNull();
    expect(await sync([signed()])).toMatchObject({ ok: true, applied: [{ result: 'applied' }] });
    expect((await ledger())[0]).toMatchObject({ status: 'applied', unapplied_reason: null });
  });

  it('lets a paid purchase replace a card enrollment that never reached the card', async () => {
    const card: SubscriptionDeps = { sql, environment: 'live', consentVersion: 'terms', cipher: createBillingKeyCipher(Buffer.alloc(32, 1).toString('base64')),
      gateway: { kind: 'live' } as SubscriptionGateway, now: () => now };
    const started = await beginSubscription(card, viewer, { planId: 'creator', locale: 'ko', consentVersion: 'terms' });
    expect(started.ok).toBe(true);
    expect(await appleBlockedReason(sql, userId, 'live', now)).toBeNull();
    expect(await sync([signed()])).toMatchObject({ ok: true, applied: [{ result: 'applied' }] });
    expect(Object.fromEntries((await subs()).map(row => [row.provider, row.status]))).toEqual({ toss: 'ended', apple: 'active' });
    // And from then on the card checkout is refused for this member: the store manages their plan.
    expect(await beginSubscription(card, viewer, { planId: 'pro', locale: 'ko', consentVersion: 'terms' })).toEqual({ ok: false, code: 'store_managed' });
  });

  it('replaces a lapsed chain with a new one, and refuses a second chain while the first is running', async () => {
    expect((await sync([signed()])).ok).toBe(true);
    now = new Date(T0 + 5 * DAY);
    const elsewhere = signed({ transactionId: '3000000000000001', originalTransactionId: '3000000000000001', purchaseDate: T0 + 4 * DAY });
    expect(await sync([elsewhere])).toEqual({ ok: false, code: 'subscription_exists' });
    expect((await ledger()).find(row => row.transaction_id === '3000000000000001')).toMatchObject({ status: 'unapplied', unapplied_reason: 'other_store_subscription' });
    // The first chain's period ran out and its expiry notice never came.
    now = new Date(T0 + 33 * DAY);
    const fresh = signed({ transactionId: '3000000000000002', originalTransactionId: '3000000000000001', purchaseDate: T0 + 32 * DAY });
    expect(await sync([fresh])).toMatchObject({ ok: true, applied: [{ result: 'applied' }] });
    expect((await subs()).map(row => [row.store_original_transaction_id, row.status])).toEqual([['2000000000000001', 'ended'], ['3000000000000001', 'active']]);
  });

  it('applies the store’s own notifications: renewal, failed renewal, and expiry', async () => {
    expect((await sync([signed()])).ok).toBe(true);
    now = new Date(T0 + 31 * DAY + 60_000);
    // The renewal failed: marked, with access to the end of the period that was paid for (already over here).
    expect(await processAppleNotification(deps, notice('DID_FAIL_TO_RENEW', { transaction: purchase() }))).toEqual({ status: 200, result: 'processed' });
    expect((await subs())[0]).toMatchObject({ status: 'past_due' });
    // It went through on a retry.
    const renewed = purchase({ transactionId: '2000000000000002', purchaseDate: T0 + 31 * DAY + 30_000, appAccountToken: undefined });
    expect(await processAppleNotification(deps, notice('DID_RENEW', { subtype: 'BILLING_RECOVERY', transaction: renewed }))).toEqual({ status: 200, result: 'processed' });
    expect((await subs())[0]).toMatchObject({ status: 'active', current_period_index: 1 });
    expect((await periods()).map(period => period.store_transaction_id)).toEqual(['2000000000000001', '2000000000000002']);
    // The member was found through the chain: this transaction carried no account token.
    expect((await ledger())[1]).toMatchObject({ transaction_id: '2000000000000002', status: 'applied', user_id: userId });
    // An expiry notice about the OLD transaction arrives late: the chain already holds a newer period.
    expect(await processAppleNotification(deps, notice('EXPIRED', { subtype: 'BILLING_RETRY', transaction: purchase() }))).toEqual({ status: 200, result: 'ignored' });
    expect((await subs())[0]).toMatchObject({ status: 'active' });
    // The current one expires.
    now = new Date(T0 + 63 * DAY);
    expect(await processAppleNotification(deps, notice('EXPIRED', { subtype: 'VOLUNTARY', transaction: renewed }))).toEqual({ status: 200, result: 'processed' });
    expect((await subs())[0]).toMatchObject({ status: 'ended' });
    expect(await summary()).toMatchObject({ hasAccess: false, status: 'ended', nextBillingAt: null });
    expect((await notices()).map(row => [row.notification_type, row.status, row.attempts])).toEqual([
      ['DID_FAIL_TO_RENEW', 'processed', 1], ['DID_RENEW', 'processed', 1], ['EXPIRED', 'ignored', 1], ['EXPIRED', 'processed', 1],
    ]);
  });

  it('opens the subscription from a SUBSCRIBED notification when the app never reported the purchase', async () => {
    expect(await processAppleNotification(deps, notice('SUBSCRIBED', { subtype: 'INITIAL_BUY', transaction: purchase() }))).toEqual({ status: 200, result: 'processed' });
    expect((await subs())[0]).toMatchObject({ user_id: userId, provider: 'apple', status: 'active', plan_id: 'creator' });
    // The app's own report of the same purchase is then a duplicate.
    expect(await sync([signed()])).toMatchObject({ ok: true, applied: [{ result: 'duplicate' }] });
    expect(await periods()).toHaveLength(1);
  });

  it('keeps a purchase that names no member unapplied until the app brings it', async () => {
    const anonymous = purchase({ appAccountToken: undefined });
    expect(await processAppleNotification(deps, notice('SUBSCRIBED', { transaction: anonymous }))).toEqual({ status: 200, result: 'processed' });
    expect(await subs()).toEqual([]);
    expect(await ledger()).toEqual([{ transaction_id: '2000000000000001', status: 'unapplied', unapplied_reason: 'unknown_user', user_id: null, environment: 'live', plan_id: 'creator' }]);
    expect((await notices())[0]).toMatchObject({ status: 'processed', failure_code: 'unknown_user' });
    // A member id that is not one of ours is no member either.
    expect(await processAppleNotification(deps, notice('SUBSCRIBED', { transaction: purchase({ transactionId: '4000000000000001', originalTransactionId: '4000000000000001', appAccountToken: '99999999-9999-4999-8999-999999999999' }) })))
      .toEqual({ status: 200, result: 'processed' });
    expect(await subs()).toEqual([]);
    expect(await sync([signed()])).toMatchObject({ ok: true, applied: [{ result: 'applied' }] });
    expect((await ledger()).find(row => row.transaction_id === '2000000000000001')).toMatchObject({ status: 'applied', user_id: userId });
  });

  it('refunds: the period and, when it is the current one, the subscription — and the purchase can never be applied again', async () => {
    const jws = signed();
    expect((await sync([jws])).ok).toBe(true);
    const refunded = purchase({ revocationDate: T0 + DAY, revocationReason: 0 });
    now = new Date(T0 + DAY + 60_000);
    expect(await processAppleNotification(deps, notice('REFUND', { transaction: refunded }))).toEqual({ status: 200, result: 'processed' });
    expect((await periods())[0]).toMatchObject({ status: 'refunded' });
    expect((await subs())[0]).toMatchObject({ status: 'refunded' });
    expect(await ledger()).toEqual([expect.objectContaining({ transaction_id: '2000000000000001', status: 'refunded' })]);
    expect(await summary()).toMatchObject({ hasAccess: false, status: 'refunded', remainingCredits: 0 });
    expect(await reserveSubscriptionUsage(sql, { userId, renderRef: randomUUID(), units: 10, environment: 'live', now })).toEqual({ ok: false, code: 'subscription_required' });
    // The original, unrevoked signature of the same purchase is replayed: nothing.
    expect(await sync([jws])).toMatchObject({ ok: true, applied: [{ result: 'duplicate' }] });
    expect(await subs()).toHaveLength(1);
    expect(await periods()).toHaveLength(1);

    // A refund of an EARLIER period leaves the subscription running on its current one.
    await db.exec(RESET);
    now = new Date(T0 + 10 * 60_000);
    expect((await sync([signed()])).ok).toBe(true);
    now = new Date(T0 + 31 * DAY + 60_000);
    expect((await sync([signed({ transactionId: '2000000000000002', purchaseDate: T0 + 31 * DAY })])).ok).toBe(true);
    expect(await processAppleNotification(deps, notice('REFUND', { transaction: refunded }))).toEqual({ status: 200, result: 'processed' });
    expect((await periods()).map(period => period.status)).toEqual(['refunded', 'paid']);
    expect((await subs())[0]).toMatchObject({ status: 'active', current_period_index: 1 });

    // A refund of a purchase we never applied is recorded, so the purchase arriving later grants nothing.
    await db.exec(RESET);
    now = new Date(T0 + DAY + 60_000);
    expect(await processAppleNotification(deps, notice('REFUND', { transaction: refunded }))).toEqual({ status: 200, result: 'processed' });
    expect(await sync([jws])).toMatchObject({ ok: true, applied: [{ result: 'duplicate' }] });
    expect(await subs()).toEqual([]);
  });

  it('takes the latest word on auto-renewal, however the notifications are ordered', async () => {
    expect((await sync([signed()])).ok).toBe(true);
    now = new Date(T0 + 5 * DAY);
    const at = (days: number) => T0 + days * DAY;
    // Turned off on day 3 — this notice arrives first.
    expect(await processAppleNotification(deps, notice('DID_CHANGE_RENEWAL_STATUS', { subtype: 'AUTO_RENEW_DISABLED', signedDate: at(3), renewal: renewalInfo(0, at(3)) })))
      .toEqual({ status: 200, result: 'processed' });
    expect((await subs())[0]).toMatchObject({ store_auto_renew: false, cancel_at_period_end: true, status: 'active' });
    expect(await summary()).toMatchObject({ cancelAtPeriodEnd: true, nextBillingAt: null, hasAccess: true });
    // The "turned on" from day 2 arrives late: it is older than what we know, so it changes nothing.
    expect(await processAppleNotification(deps, notice('DID_CHANGE_RENEWAL_STATUS', { subtype: 'AUTO_RENEW_ENABLED', signedDate: at(2), renewal: renewalInfo(1, at(2)) })))
      .toEqual({ status: 200, result: 'ignored' });
    expect((await subs())[0]).toMatchObject({ store_auto_renew: false, cancel_at_period_end: true });
    // Turned on again on day 4.
    expect(await processAppleNotification(deps, notice('DID_CHANGE_RENEWAL_STATUS', { subtype: 'AUTO_RENEW_ENABLED', signedDate: at(4), renewal: renewalInfo(1, at(4)) })))
      .toEqual({ status: 200, result: 'processed' });
    expect((await subs())[0]).toMatchObject({ store_auto_renew: true, cancel_at_period_end: false });
    expect(await summary()).toMatchObject({ cancelAtPeriodEnd: false, nextBillingAt: iso(T0 + 31 * DAY) });
    expect((await notices()).map(row => [row.status, row.failure_code])).toEqual([['processed', null], ['ignored', 'stale'], ['processed', null]]);
    // The store's row keeps the shape the table demands of it throughout.
    expect((await subs())[0]).toMatchObject({ next_billing_at: null, billing_key_ciphertext: null });
  });

  it('processes one notification once, however many times it is delivered', async () => {
    expect((await sync([signed()])).ok).toBe(true);
    now = new Date(T0 + 31 * DAY + 60_000);
    const renewal = notice('DID_RENEW', { uuid: 'same-notification', transaction: purchase({ transactionId: '2000000000000002', purchaseDate: T0 + 31 * DAY }) });
    expect(await processAppleNotification(deps, renewal)).toEqual({ status: 200, result: 'processed' });
    expect(await processAppleNotification(deps, renewal)).toEqual({ status: 200, result: 'duplicate' });
    expect(await processAppleNotification(deps, renewal)).toEqual({ status: 200, result: 'duplicate' });
    expect(await periods()).toHaveLength(2);
    expect(await notices()).toEqual([{ notification_uuid: 'same-notification', notification_type: 'DID_RENEW', status: 'processed', attempts: 1, failure_code: 'applied' }]);
    // A different notification about the same transaction is idempotent by the transaction instead.
    expect(await processAppleNotification(deps, notice('DID_RENEW', { transaction: purchase({ transactionId: '2000000000000002', purchaseDate: T0 + 31 * DAY }) })))
      .toEqual({ status: 200, result: 'processed' });
    expect(await periods()).toHaveLength(2);
    expect((await notices()).find(row => row.notification_uuid !== 'same-notification')).toMatchObject({ status: 'processed', attempts: 1, failure_code: 'duplicate' });
  });

  it('keeps notifications it has nothing to do for on record only', async () => {
    expect((await sync([signed()])).ok).toBe(true);
    for (const [type, options] of [
      ['TEST', {}],
      ['PRICE_INCREASE', { transaction: purchase() }],
      ['REFUND_REVERSED', { transaction: purchase() }],
      ['CONSUMPTION_REQUEST', { transaction: purchase() }],
      ['RENEWAL_EXTENDED', { transaction: purchase() }],
      ['SOMETHING_NEW', { transaction: purchase() }],
      // A downgrade takes effect at the next renewal, and that renewal's own transaction carries it.
      ['DID_CHANGE_RENEWAL_PREF', { subtype: 'DOWNGRADE', transaction: purchase() }],
      // Signed by Apple for this app, but about a credit pack, not a plan.
      ['REFUND', { transaction: purchase({ type: 'Consumable', productId: 'twings.credits.1000', transactionId: '5000000000000001', expiresDate: undefined }) }],
    ] as const) {
      expect(await processAppleNotification(deps, notice(type, options)), type).toEqual({ status: 200, result: 'ignored' });
    }
    expect((await subs())[0]).toMatchObject({ status: 'active', plan_id: 'creator', current_period_index: 0 });
    expect((await periods())[0]).toMatchObject({ status: 'paid' });
    expect((await notices()).every(row => row.status === 'ignored')).toBe(true);
    // An upgrade preference change, by contrast, carries a transaction that is applied.
    now = new Date(T0 + 3 * DAY);
    expect(await processAppleNotification(deps, notice('DID_CHANGE_RENEWAL_PREF', { subtype: 'UPGRADE', transaction: purchase({ transactionId: '2000000000000002', productId: 'app.twings.sub.ultra.monthly', purchaseDate: T0 + 2 * DAY }) })))
      .toEqual({ status: 200, result: 'processed' });
    expect((await subs())[0]).toMatchObject({ plan_id: 'ultra', current_period_index: 1 });
  });

  it('answers 400 to anything Apple did not sign for this app, and records nothing', async () => {
    const stranger = makeAppleTestChain();
    for (const [label, payload] of [
      ['not a JWS', 'not.a.jws'],
      ['another chain', signAppleJws(stranger, { notificationType: 'TEST', notificationUUID: 'x', signedDate: now.getTime() - 1000 })],
      ['another app', notice('DID_RENEW', { bundleId: 'com.someone.else', transaction: purchase() })],
      ['an unknown environment', signAppleJws(chain, { notificationType: 'TEST', notificationUUID: 'y', signedDate: now.getTime() - 1000, data: { bundleId: 'app.twings.client', environment: 'Xcode' } })],
      ['no notification id', signAppleJws(chain, { notificationType: 'TEST', signedDate: now.getTime() - 1000, data: { bundleId: 'app.twings.client', environment: 'Production' } })],
      ['a transaction signed by another chain', notice('DID_RENEW', { transaction: purchase(), nestedChain: stranger })],
      ['a transaction for another app', notice('DID_RENEW', { transaction: purchase({ bundleId: 'com.someone.else' }) })],
      ['a Sandbox transaction inside a Production notice', notice('DID_RENEW', { transaction: purchase({ environment: 'Sandbox' }) })],
      ['renewal info about another chain', notice('DID_CHANGE_RENEWAL_STATUS', { transaction: purchase(), renewal: renewalInfo(0, now.getTime() - 1000, '7000000000000001') })],
      ['an envelope signed in the future', notice('TEST', { signedDate: now.getTime() + 10 * 60_000 })],
    ] as const) {
      expect(await processAppleNotification(deps, payload), label).toEqual({ status: 400, code: 'invalid_receipt' });
    }
    for (const notAString of [undefined, null, 5, { signedPayload: 'x' }]) expect(await processAppleNotification(deps, notAString)).toEqual({ status: 400, code: 'invalid_receipt' });
    expect(await notices()).toEqual([]);
    expect(await subs()).toEqual([]);
    // With the app's numeric id configured, a Production notice must carry it. Sandbox notices do not have one.
    const strict = { ...deps, env: { APPLE_APP_ID: '6740000000' } };
    expect(await processAppleNotification(strict, notice('TEST', { appAppleId: 1 }))).toEqual({ status: 400, code: 'invalid_receipt' });
    expect(await processAppleNotification(strict, notice('TEST', {}))).toEqual({ status: 400, code: 'invalid_receipt' });
    expect(await processAppleNotification(strict, notice('TEST', { appAppleId: 6740000000 }))).toEqual({ status: 200, result: 'ignored' });
    expect(await processAppleNotification(strict, notice('TEST', { environment: 'Sandbox' }))).toEqual({ status: 200, result: 'ignored' });
  });

  it('lets a database failure surface (the store retries), leaving a failed attempt on record and nothing half-applied', async () => {
    const failing: AppleLedgerDeps = { ...deps, sql: { ...sql, transaction: async () => { throw new Error('connection reset'); } } };
    const renewal = notice('SUBSCRIBED', { uuid: 'will-retry', transaction: purchase() });
    await expect(processAppleNotification(failing, renewal)).rejects.toThrow('connection reset');
    expect(await notices()).toEqual([{ notification_uuid: 'will-retry', notification_type: 'SUBSCRIBED', status: 'failed', attempts: 1, failure_code: 'processing_failed' }]);
    expect(await subs()).toEqual([]);
    // The redelivery is processed, not mistaken for a duplicate.
    expect(await processAppleNotification(deps, renewal)).toEqual({ status: 200, result: 'processed' });
    expect((await notices())[0]).toMatchObject({ status: 'processed', attempts: 2 });
    expect(await subs()).toHaveLength(1);
  });

  describe('Sandbox purchases on the production deployment', () => {
    const production = { VERCEL_ENV: 'production' };
    const reviewer: Viewer = { ...viewer, review: true };
    const reviewOn = { ...production, APPLE_IAP_ALLOW_SANDBOX: 'on', CREATOR_SUBSCRIPTION_QA: 'on' };
    const sandbox = (overrides: Record<string, unknown> = {}) => signed({ environment: 'Sandbox', ...overrides });

    it('are refused without the switch AND a QA viewer, and write the `test` ledger when both are there', async () => {
      // Free money for anyone with a test account: refused.
      expect(await sync([sandbox()], viewer, {}, { ...deps, env: production })).toEqual({ ok: false, code: 'invalid_receipt' });
      // The switch alone is not enough…
      expect(await sync([sandbox()], viewer, {}, { ...deps, env: reviewOn })).toEqual({ ok: false, code: 'invalid_receipt' });
      // …and neither is a QA viewer while the switch is off.
      expect(await sync([sandbox()], reviewer, {}, { ...deps, env: { ...production, CREATOR_SUBSCRIPTION_QA: 'on' } })).toEqual({ ok: false, code: 'invalid_receipt' });
      expect(await subs()).toEqual([]);
      expect(await ledger()).toEqual([]);
      // App Review: a QA viewer, with the switch on, buying in Sandbox against production.
      expect(await sync([sandbox()], reviewer, {}, { ...deps, env: reviewOn })).toEqual({ ok: true, environment: 'test', applied: [{ transactionId: '2000000000000001', result: 'applied' }] });
      expect((await subs())[0]).toMatchObject({ environment: 'test', provider: 'apple', status: 'active' });
      expect((await ledger())[0]).toMatchObject({ environment: 'test', status: 'applied' });
      // It is no plan in the live ledger…
      expect(await summary(userId, 'live')).toBeNull();
      expect(await summary(userId, 'test')).toMatchObject({ hasAccess: true, provider: 'apple' });
      // …and only that QA viewer's makes are routed to it.
      expect(await resolveLedgerEnvironment(reviewer, sql, 'live', reviewOn)).toBe('test');
      expect(await resolveLedgerEnvironment(viewer, sql, 'live', reviewOn)).toBe('live');
      expect(await resolveLedgerEnvironment(reviewer, sql, 'live', production)).toBe('live');
      expect(await resolveLedgerEnvironment({ ...reviewer, userId: null }, sql, 'live', reviewOn)).toBe('live');
      // A real (Production) purchase is accepted from anyone, and once a QA viewer holds a live plan they read that one.
      await sql.query(`update creator_subscriptions set status='ended'`);
      expect(await resolveLedgerEnvironment(reviewer, sql, 'live', reviewOn)).toBe('live');
      expect(await sync([signed({ transactionId: '2000000000000009', originalTransactionId: '2000000000000009' })], viewer, {}, { ...deps, env: production })).toMatchObject({ ok: true, environment: 'live' });
      expect(await resolveLedgerEnvironment(reviewer, sql, 'live', reviewOn)).toBe('live');
    });

    it('outside production a Sandbox purchase is ordinary test data', async () => {
      expect(appleSandboxAccepted(viewer, {})).toBe(true);
      expect(appleSandboxAccepted(viewer, { VERCEL_ENV: 'preview' })).toBe(true);
      expect(appleSandboxAccepted(viewer, production)).toBe(false);
      expect(appleSandboxAccepted(reviewer, reviewOn)).toBe(true);
      expect(await sync([sandbox()])).toMatchObject({ ok: true, environment: 'test' });
      expect((await subs())[0]).toMatchObject({ environment: 'test' });
    });

    it('never lets a Sandbox notification open a subscription on production, and ignores them all with the switch off', async () => {
      const off: AppleLedgerDeps = { ...deps, env: production };
      const on: AppleLedgerDeps = { ...deps, env: reviewOn };
      const bought = purchase({ environment: 'Sandbox' });
      expect(await processAppleNotification(off, notice('SUBSCRIBED', { environment: 'Sandbox', transaction: bought }))).toEqual({ status: 200, result: 'ignored' });
      expect((await notices())[0]).toMatchObject({ status: 'ignored', failure_code: 'sandbox_not_allowed' });
      // Switch on: still no subscription from a notification alone — only a QA viewer's own purchase opens one.
      expect(await processAppleNotification(on, notice('SUBSCRIBED', { environment: 'Sandbox', transaction: bought }))).toEqual({ status: 200, result: 'processed' });
      expect(await subs()).toEqual([]);
      expect((await ledger())[0]).toMatchObject({ status: 'unapplied', unapplied_reason: 'sandbox_not_allowed', environment: 'test' });
      // After the reviewer's purchase, the chain's renewals arrive by notification and are applied.
      expect((await sync([signAppleJws(chain, bought)], reviewer, {}, on)).ok).toBe(true);
      now = new Date(T0 + 31 * DAY + 60_000);
      expect(await processAppleNotification(on, notice('DID_RENEW', { environment: 'Sandbox', transaction: purchase({ environment: 'Sandbox', transactionId: '2000000000000002', purchaseDate: T0 + 31 * DAY }) })))
        .toEqual({ status: 200, result: 'processed' });
      expect((await subs())[0]).toMatchObject({ environment: 'test', current_period_index: 1 });
    });

    it('never lets a Sandbox REFUND notification touch a live period with the same transaction id', async () => {
      const on: AppleLedgerDeps = { ...deps, env: reviewOn };
      expect((await sync([signed()], viewer, {}, { ...deps, env: production })).ok).toBe(true);
      const sandboxRefund = purchase({ environment: 'Sandbox', revocationDate: T0 + DAY, revocationReason: 0 });
      now = new Date(T0 + DAY + 60_000);
      expect(await processAppleNotification(on, notice('REFUND', { environment: 'Sandbox', transaction: sandboxRefund })))
        .toEqual({ status: 200, result: 'processed' });
      expect((await periods())[0]).toMatchObject({ status: 'paid' });
      expect((await subs())[0]).toMatchObject({ environment: 'live', status: 'active' });
      expect(await summary(userId, 'live')).toMatchObject({ hasAccess: true, status: 'active' });
    });

    it('sells in the app only with the switch on, or to a QA viewer walking the flow', () => {
      expect(appleSubscriptionsEnabled(viewer, {})).toBe(false);
      expect(appleSubscriptionsEnabled(viewer, { APPLE_IAP_SUBSCRIPTIONS: 'on' })).toBe(true);
      expect(appleSubscriptionsEnabled(reviewer, { CREATOR_SUBSCRIPTION_QA: 'on' })).toBe(true);
      expect(appleSubscriptionsEnabled(reviewer, {})).toBe(false);
      expect(appleSubscriptionsEnabled({ ...viewer, userId: null }, { APPLE_IAP_SUBSCRIPTIONS: 'on' })).toBe(false);
    });
  });

  it('is never charged, renewed or refunded by the card-side renewal tick', async () => {
    expect((await sync([signed()])).ok).toBe(true);
    const gateway = { kind: 'live', issue: vi.fn(), charge: vi.fn(), retrieveOrder: vi.fn(), cancel: vi.fn(), revokeBillingKey: vi.fn() };
    const card: SubscriptionDeps = { sql, environment: 'live', consentVersion: 'terms', cipher: createBillingKeyCipher(Buffer.alloc(32, 1).toString('base64')),
      gateway: gateway as unknown as SubscriptionGateway, now: () => now };
    // Long after the store period ended, and even with rows a card-side pass would normally pick up.
    now = new Date(T0 + 40 * DAY);
    expect(await processSubscriptionRenewals(card, { limit: 10, now })).toEqual({ processed: 0, pending: 0, hasMore: false, remaining: 0 });
    await sql.query(`update creator_subscription_periods set status='refund_pending',payment_key='not-a-card-payment'`);
    expect(await processSubscriptionRenewals(card, { limit: 10, now })).toEqual({ processed: 0, pending: 0, hasMore: false, remaining: 0 });
    await sql.query(`update creator_subscription_periods set status='pending',payment_key=null`);
    expect(await processSubscriptionRenewals(card, { limit: 10, now })).toEqual({ processed: 0, pending: 0, hasMore: false, remaining: 0 });
    for (const call of Object.values(gateway)) if (typeof call === 'function') expect(call).not.toHaveBeenCalled();
    expect((await subs())[0]).toMatchObject({ provider: 'apple', status: 'active', next_billing_at: null });
    expect((await periods())[0]).toMatchObject({ status: 'pending' });
  });

  it('closes a store subscription 48 hours after its period ended with no word from the store, and nothing sooner', async () => {
    expect((await sync([signed()])).ok).toBe(true);
    const cardId = randomUUID();
    await sql.query(`insert into creator_subscriptions(id,user_id,environment,plan_id,plan_version,amount_krw,monthly_units,consent_version,consent_at,locale,customer_key,
      billing_key_ciphertext,status,anchor_at,current_period_index,next_billing_at,expires_at) values($1,$2,'live','creator','v',24900,2180,'c',$3,'ko',$4,'ciphertext','past_due',$3,0,null,$3)`,
      [cardId, otherId, new Date(T0), randomUUID()]);
    await sql.query(`insert into creator_subscription_periods(id,subscription_id,period_index,environment,starts_at,ends_at,amount_krw,monthly_units,status)
      values($1,$2,0,'live',$3,$4,24900,2180,'paid')`, [randomUUID(), cardId, new Date(T0), new Date(T0 + DAY)]);
    const end = T0 + 31 * DAY;
    const byProvider = async () => Object.fromEntries((await subs()).map(row => [row.provider, row.status]));
    expect(await closeExpiredAppleSubscriptions(sql, new Date(end + 47 * 3600_000))).toBe(0);
    expect(await byProvider()).toEqual({ apple: 'active', toss: 'past_due' });
    expect(await closeExpiredAppleSubscriptions(sql, new Date(end + 49 * 3600_000))).toBe(1);
    // The card subscription beside it, long past its own period, is the card side's to settle.
    expect(await byProvider()).toEqual({ apple: 'ended', toss: 'past_due' });
    expect(await closeExpiredAppleSubscriptions(sql, new Date(end + 60 * 3600_000))).toBe(0);
  });

  it('applies one already-verified transaction through the exported entry point', async () => {
    const transaction = assertSubscriptionTransaction(purchase())!;
    expect(await applyAppleTransaction(deps, transaction, { kind: 'sync', userId })).toMatchObject({ ok: true, result: 'applied' });
    expect(await applyAppleTransaction(deps, transaction, { kind: 'notification', allowCreate: true })).toMatchObject({ ok: true, result: 'duplicate' });
    expect(await applyAppleTransaction(deps, transaction, { kind: 'sync', userId: otherId })).toEqual({ ok: false, code: 'account_mismatch' });
  });
});
