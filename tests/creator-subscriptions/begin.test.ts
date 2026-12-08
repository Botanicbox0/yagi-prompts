import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Viewer } from '@/lib/auth/identity';
import { createBillingKeyCipher } from '@/lib/creator-subscriptions/crypto';
import { planChangeSchemaReady, storeSubscriptionSchemaReady, subscriptionProvider, subscriptionSchemaReady } from '@/lib/creator-subscriptions/repo';
import { beginSubscription, completeSubscription } from '@/lib/creator-subscriptions/service';
import type { SubscriptionDeps, SubscriptionGateway } from '@/lib/creator-subscriptions/types';

/**
 * Enrollment, step one. Two rules this file pins:
 *
 *   · Starter is image only and makes no video. A member enrolls in it only with their own confirmation
 *     of that, and the row keeps when and under which terms it was given.
 *   · A started enrollment that has not reached the card can be exchanged for another plan at once. The
 *     notice at the card step links to Creator; without this the link answered "subscription exists"
 *     until the first request expired, thirty minutes later.
 */

const userId = '11111111-1111-4111-8111-111111111111';
const viewer: Viewer = { userId, tier: 'free', email: null, locale: 'ko', isAdmin: false };
const consentVersion = 'test-approved-subscription-v1';
const BEFORE_0227 = ['0042_core_creator_subscriptions.sql', '0127_glue_creator_subscriptions.sql', '0043_core_premium_edits.sql', '0128_glue_premium_edits.sql', '0226_core_creator_subscriptions_4tier.sql'];
const WITH_0227 = [...BEFORE_0227, '0227_core_subscription_upgrade_store_iap.sql', '0228_glue_subscription_upgrade_store_iap.sql'];

async function database(files: readonly string[]): Promise<{ db: PGlite; sql: SqlRunner }> {
  const db = new PGlite();
  await db.exec(`create table profiles(id uuid primary key); insert into profiles values('${userId}');
    create table render_jobs(id uuid primary key, resolution text);
    create table billing_payments(id uuid primary key, resolution text);
    create role anon; create role authenticated; create role service_role bypassrls;`);
  for (const file of files) await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  const wrap = (target: { query: PGlite['query'] }): SqlRunner => ({
    query: async <T>(text: string, params?: unknown[]) => ({ rows: (await target.query<T>(text, params)).rows }),
    transaction: async fn => fn(wrap(target)),
  });
  return { db, sql: { ...wrap(db), transaction: fn => db.transaction(tx => fn(wrap(tx as unknown as PGlite))) } };
}

function gateway(): SubscriptionGateway {
  return {
    kind: 'test',
    issue: vi.fn(async ({ customerKey }) => ({ billingKey: 'private-billing-token', customerKey })),
    charge: vi.fn(async ({ orderId, amount }) => ({ orderId, paymentKey: `pay-${orderId}`, amount, balance: amount, currency: 'KRW', status: 'DONE' })),
    retrieveOrder: vi.fn(async () => null),
    revokeBillingKey: vi.fn(async () => {}),
    cancel: vi.fn(async () => { throw new Error('not used'); }),
  } as unknown as SubscriptionGateway;
}

describe('beginSubscription — the Starter acknowledgement and changing plan before the card', () => {
  let db: PGlite; let sql: SqlRunner; let deps: SubscriptionDeps; let now: Date;
  beforeAll(async () => { ({ db, sql } = await database(WITH_0227)); });
  afterAll(async () => { await db.close(); });
  beforeEach(async () => {
    await db.exec('truncate creator_subscription_plan_changes,store_subscription_transactions,creator_subscription_key_cleanup,creator_subscription_usage,creator_subscription_periods,creator_subscriptions');
    now = new Date('2028-01-31T00:30:00+09:00');
    deps = { sql, gateway: gateway(), cipher: createBillingKeyCipher(Buffer.alloc(32, 1).toString('base64')), environment: 'test', consentVersion, premiumEditLimit: 30, now: () => now };
  });
  const rows = async () => (await sql.query<{ id: string; plan_id: string; status: string; provider: string; image_only_ack_at: Date | null; image_only_ack_version: string | null }>(
    'select id,plan_id,status,provider,image_only_ack_at,image_only_ack_version from creator_subscriptions order by created_at,id')).rows;
  const open = async () => (await rows()).filter(row => !['ended', 'refunded'].includes(row.status));

  it('refuses Starter without the member’s own "no video" confirmation, and writes nothing', async () => {
    for (const starterImageOnlyAck of [undefined, false] as const) {
      expect(await beginSubscription(deps, viewer, { planId: 'starter', locale: 'ko', consentVersion, ...(starterImageOnlyAck === undefined ? {} : { starterImageOnlyAck }) }))
        .toEqual({ ok: false, code: 'starter_ack_required' });
    }
    // A truthy value that is not `true` is not a confirmation.
    expect(await beginSubscription(deps, viewer, { planId: 'starter', locale: 'ko', consentVersion, starterImageOnlyAck: 'yes' as unknown as boolean }))
      .toEqual({ ok: false, code: 'starter_ack_required' });
    expect(await rows()).toEqual([]);
    // The terms consent is still checked first: an acknowledgement does not stand in for it.
    expect(await beginSubscription(deps, viewer, { planId: 'starter', locale: 'ko', consentVersion: 'older', starterImageOnlyAck: true }))
      .toEqual({ ok: false, code: 'consent_required' });
  });

  it('records when and under which terms the Starter confirmation was given', async () => {
    const started = await beginSubscription(deps, viewer, { planId: 'starter', locale: 'ko', consentVersion, starterImageOnlyAck: true });
    expect(started).toMatchObject({ ok: true, planId: 'starter', amountKrw: 4900 });
    const [row] = await rows();
    expect(row).toMatchObject({ plan_id: 'starter', status: 'awaiting_auth', provider: 'toss', image_only_ack_version: consentVersion });
    expect(new Date(row!.image_only_ack_at!).toISOString()).toBe(now.toISOString());
    // The table itself refuses a card-paid Starter row without it, whatever the code does.
    await expect(sql.query('update creator_subscriptions set image_only_ack_at=null where id=$1', [row!.id])).rejects.toThrow(/creator_subscriptions_starter_ack/);
  });

  it('asks no such confirmation of a plan that makes video', async () => {
    for (const planId of ['creator', 'pro', 'ultra'] as const) {
      await db.exec('truncate creator_subscription_plan_changes,store_subscription_transactions,creator_subscription_key_cleanup,creator_subscription_usage,creator_subscription_periods,creator_subscriptions');
      expect(await beginSubscription(deps, viewer, { planId, locale: 'ko', consentVersion })).toMatchObject({ ok: true, planId });
      expect((await rows())[0]).toMatchObject({ plan_id: planId, image_only_ack_at: null, image_only_ack_version: null, provider: 'toss' });
    }
  });

  it('exchanges a Starter enrollment that has not reached the card for Creator at once: the old row ends, one new row opens', async () => {
    const starter = await beginSubscription(deps, viewer, { planId: 'starter', locale: 'ko', consentVersion, starterImageOnlyAck: true });
    expect(starter.ok).toBe(true); if (!starter.ok) return;
    // The same plan again is the same request (two tabs do not make two rows).
    expect(await beginSubscription(deps, viewer, { planId: 'starter', locale: 'ko', consentVersion, starterImageOnlyAck: true })).toMatchObject({ ok: true, subscriptionId: starter.subscriptionId });
    now = new Date(now.getTime() + 60_000);
    const creator = await beginSubscription(deps, viewer, { planId: 'creator', locale: 'ko', consentVersion });
    expect(creator).toMatchObject({ ok: true, planId: 'creator', amountKrw: 24900 });
    if (!creator.ok) return;
    expect(creator.subscriptionId).not.toBe(starter.subscriptionId);
    expect(creator.customerKey).not.toBe(starter.customerKey);
    expect((await rows()).map(row => [row.plan_id, row.status])).toEqual([['starter', 'ended'], ['creator', 'awaiting_auth']]);
    expect((await open()).map(row => row.id)).toEqual([creator.subscriptionId]);
    // The old request can no longer register a card; the new one goes on to its first payment.
    expect(await completeSubscription(deps, viewer, { subscriptionId: starter.subscriptionId, customerKey: starter.customerKey, authKey: 'authorized-test' })).toMatchObject({ ok: false });
    expect(deps.gateway.issue).not.toHaveBeenCalled();
    expect(await completeSubscription(deps, viewer, { subscriptionId: creator.subscriptionId, customerKey: creator.customerKey, authKey: 'authorized-test' })).toMatchObject({ ok: true });
    expect(deps.gateway.charge).toHaveBeenCalledTimes(1);
    expect((await open()).map(row => [row.plan_id, row.status])).toEqual([['creator', 'active']]);
  });

  it('also exchanges a request made under older terms, and back to Starter only with the confirmation', async () => {
    const first = await beginSubscription(deps, viewer, { planId: 'creator', locale: 'ko', consentVersion });
    expect(first.ok).toBe(true); if (!first.ok) return;
    const newer = { ...deps, consentVersion: 'test-approved-subscription-v2' };
    const again = await beginSubscription(newer, viewer, { planId: 'creator', locale: 'ko', consentVersion: 'test-approved-subscription-v2' });
    expect(again).toMatchObject({ ok: true, planId: 'creator' });
    if (!again.ok) return;
    expect(again.subscriptionId).not.toBe(first.subscriptionId);
    // Creator → Starter without the confirmation: refused, and the Creator request is left as it was.
    expect(await beginSubscription(newer, viewer, { planId: 'starter', locale: 'ko', consentVersion: 'test-approved-subscription-v2' })).toEqual({ ok: false, code: 'starter_ack_required' });
    expect((await open()).map(row => row.id)).toEqual([again.subscriptionId]);
    expect(await beginSubscription(newer, viewer, { planId: 'starter', locale: 'ko', consentVersion: 'test-approved-subscription-v2', starterImageOnlyAck: true })).toMatchObject({ ok: true, planId: 'starter' });
    // All three were made in the same instant, so they are compared as a set.
    expect((await rows()).map(row => `${row.plan_id}:${row.status}`).sort()).toEqual(['creator:ended', 'creator:ended', 'starter:awaiting_auth']);
  });

  it('never exchanges a row that is authorizing, holds a key, or is paid for: that stays the one open subscription', async () => {
    const starter = await beginSubscription(deps, viewer, { planId: 'starter', locale: 'ko', consentVersion, starterImageOnlyAck: true });
    expect(starter.ok).toBe(true); if (!starter.ok) return;
    const untouched = async () => expect((await open()).map(row => row.id)).toEqual([starter.subscriptionId]);

    // The card step is in flight.
    await sql.query(`update creator_subscriptions set status='authorizing',auth_lease_until=$2 where id=$1`, [starter.subscriptionId, new Date(now.getTime() + 180_000)]);
    expect(await beginSubscription(deps, viewer, { planId: 'creator', locale: 'ko', consentVersion })).toEqual({ ok: false, code: 'subscription_exists' });
    await untouched();
    // Still awaiting the card, but an authorization lease is running.
    await sql.query(`update creator_subscriptions set status='awaiting_auth' where id=$1`, [starter.subscriptionId]);
    expect(await beginSubscription(deps, viewer, { planId: 'creator', locale: 'ko', consentVersion })).toEqual({ ok: false, code: 'subscription_exists' });
    await untouched();
    // A billing key was issued for it.
    await sql.query(`update creator_subscriptions set auth_lease_until=null,billing_key_ciphertext='ciphertext' where id=$1`, [starter.subscriptionId]);
    expect(await beginSubscription(deps, viewer, { planId: 'creator', locale: 'ko', consentVersion })).toEqual({ ok: false, code: 'subscription_exists' });
    await untouched();
    // Paid and active.
    await sql.query(`update creator_subscriptions set status='active' where id=$1`, [starter.subscriptionId]);
    expect(await beginSubscription(deps, viewer, { planId: 'creator', locale: 'ko', consentVersion })).toEqual({ ok: false, code: 'subscription_exists' });
    await untouched();
    expect((await rows())).toHaveLength(1);
    // Once the lease has run out with no key, the request is exchangeable again.
    await sql.query(`update creator_subscriptions set status='awaiting_auth',billing_key_ciphertext=null,auth_lease_until=$2 where id=$1`, [starter.subscriptionId, new Date(now.getTime() - 1000)]);
    expect(await beginSubscription(deps, viewer, { planId: 'creator', locale: 'ko', consentVersion })).toMatchObject({ ok: true, planId: 'creator' });
  });

  it('keeps the ten-a-day limit, and a refused exchange leaves the request it came from open', async () => {
    let last = '';
    for (let n = 0; n < 10; n += 1) {
      const planId = n % 2 === 0 ? 'creator' as const : 'pro' as const;
      const started = await beginSubscription(deps, viewer, { planId, locale: 'ko', consentVersion });
      expect(started, String(n)).toMatchObject({ ok: true, planId });
      if (started.ok) last = started.subscriptionId;
    }
    expect(await rows()).toHaveLength(10);
    expect(await beginSubscription(deps, viewer, { planId: 'ultra', locale: 'ko', consentVersion })).toEqual({ ok: false, code: 'rate_limited' });
    expect(await rows()).toHaveLength(10);
    expect((await open()).map(row => row.id)).toEqual([last]);
  });

  it('reports the 0227 ledgers ready only when their tables are private, and reads a missing provider as card', async () => {
    expect(await subscriptionSchemaReady(sql)).toBe(true);
    expect(await planChangeSchemaReady(sql)).toBe(true);
    expect(await storeSubscriptionSchemaReady(sql)).toBe(true);
    await db.exec('grant select on creator_subscription_plan_changes to anon');
    expect(await planChangeSchemaReady(sql)).toBe(false);
    expect(await storeSubscriptionSchemaReady(sql)).toBe(true);
    await db.exec('revoke select on creator_subscription_plan_changes from anon; alter table store_server_notifications disable row level security');
    expect(await planChangeSchemaReady(sql)).toBe(true);
    expect(await storeSubscriptionSchemaReady(sql)).toBe(false);
    await db.exec('alter table store_server_notifications enable row level security');
    expect(await storeSubscriptionSchemaReady(sql)).toBe(true);
    // The first four tables' own check does not read the new ones.
    expect(await subscriptionSchemaReady(sql)).toBe(true);
    expect(subscriptionProvider({})).toBe('toss');
    expect(subscriptionProvider({ provider: null })).toBe('toss');
    expect(subscriptionProvider({ provider: 'apple' })).toBe('apple');
  });
});

describe('a database that has not had 0227 yet', () => {
  let db: PGlite; let sql: SqlRunner; let deps: SubscriptionDeps;
  const now = new Date('2028-01-31T00:30:00+09:00');
  beforeAll(async () => {
    ({ db, sql } = await database(BEFORE_0227));
    deps = { sql, gateway: gateway(), cipher: createBillingKeyCipher(Buffer.alloc(32, 1).toString('base64')), environment: 'test', consentVersion, premiumEditLimit: 30, now: () => now };
  });
  afterAll(async () => { await db.close(); });

  it('keeps the new ledgers closed and enrolls the video plans exactly as before', async () => {
    expect(await subscriptionSchemaReady(sql)).toBe(true);
    expect(await planChangeSchemaReady(sql)).toBe(false);
    expect(await storeSubscriptionSchemaReady(sql)).toBe(false);
    const creator = await beginSubscription(deps, viewer, { planId: 'creator', locale: 'ko', consentVersion });
    expect(creator).toMatchObject({ ok: true, planId: 'creator' });
    // The plan exchange needs no new column either.
    const pro = await beginSubscription(deps, viewer, { planId: 'pro', locale: 'ko', consentVersion });
    expect(pro).toMatchObject({ ok: true, planId: 'pro' });
    expect((await sql.query<{ plan_id: string; status: string }>('select plan_id,status from creator_subscriptions order by plan_id')).rows)
      .toEqual([{ plan_id: 'creator', status: 'ended' }, { plan_id: 'pro', status: 'awaiting_auth' }]);
  });

  it('cannot enroll Starter without the acknowledgement columns: it fails closed, never without the record', async () => {
    await db.exec('truncate creator_subscription_key_cleanup,creator_subscription_usage,creator_subscription_periods,creator_subscriptions');
    expect(await beginSubscription(deps, viewer, { planId: 'starter', locale: 'ko', consentVersion })).toEqual({ ok: false, code: 'starter_ack_required' });
    // With the confirmation the insert names columns this database lacks: the statement fails (the route answers
    // `unavailable`) and no Starter row exists.
    await expect(beginSubscription(deps, viewer, { planId: 'starter', locale: 'ko', consentVersion, starterImageOnlyAck: true })).rejects.toThrow();
    expect((await sql.query('select id from creator_subscriptions')).rows).toEqual([]);
  });
});
