import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { createFakeTossGateway } from '@/lib/billing/toss-fake';
import type { FakeTossGateway } from '@/lib/billing/toss-fake';
import {
  getFreestyleCreditBalance,
  reserveFreestyleCredits,
  settleFreestyleCredits,
  subscriptionPlanAllowsVideo,
} from '@/lib/freestyle/credits';
import {
  confirmCreditPackOrder,
  createCreditPackOrder,
  reconcileFreestylePackWebhook,
  recordCreditPackConsent,
} from '@/lib/freestyle/pack-payments';
import { viewerOf } from '@/tests/helpers/admin';
import { emptyPromptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const USER = viewerOf('free');

async function seedSubscriptionPeriod(
  h: PromptHarness,
  input: { planId: string; monthlyUnits: number; reserved?: number; consumed?: number; now: Date },
) {
  const subId = randomUUID();
  const periodId = randomUUID();
  const startsAt = new Date(input.now.getTime() - 86_400_000);
  const endsAt = new Date(input.now.getTime() + 29 * 86_400_000);
  await h.sql.query(
    `insert into creator_subscriptions(
       id, user_id, environment, plan_id, plan_version, amount_krw, monthly_units,
       consent_version, consent_at, image_only_ack_at, image_only_ack_version,
       locale, customer_key, status, current_period_index,
       expires_at, created_at, updated_at
     ) values($1, $2, 'test', $3, 'v1', 29000, $4, 'v1', $5, $8, $9, 'ko', $6, 'active', 0, $7, $5, $5)`,
    [
      subId,
      USER.userId,
      input.planId,
      input.monthlyUnits,
      input.now,
      `cust-${subId}`,
      endsAt,
      input.planId === 'starter' ? input.now : null,
      input.planId === 'starter' ? 'v4' : null,
    ],
  );
  await h.sql.query(
    `insert into creator_subscription_periods(
       id, subscription_id, period_index, environment, starts_at, ends_at,
       amount_krw, monthly_units, reserved_units, consumed_units, status, paid_at
     ) values($1, $2, 0, 'test', $3, $4, 29000, $5, $6, $7, 'paid', $3)`,
    [
      periodId,
      subId,
      startsAt,
      endsAt,
      input.monthlyUnits,
      input.reserved ?? 0,
      input.consumed ?? 0,
    ],
  );
  return { subId, periodId };
}

async function seedCreditPack(
  h: PromptHarness,
  gateway: FakeTossGateway,
  packId: string,
  now: Date,
  expiresAt?: Date,
) {
  const orderRes = await createCreditPackOrder(
    { sql: h.sql, gateway, now: () => now },
    USER,
    { packId, locale: 'ko' },
  );
  if (!orderRes.ok) throw new Error(`order failed: ${orderRes.code}`);
  await recordCreditPackConsent(h.sql, USER, orderRes.order.id, now);
  gateway.authorize(orderRes.order.id, orderRes.order.amountKrw);
  const confirm = await confirmCreditPackOrder(
    { sql: h.sql, gateway, now: () => now },
    USER,
    { orderId: orderRes.order.id, paymentKey: gateway.keyFor(orderRes.order.id), amount: orderRes.order.amountKrw },
  );
  if (!confirm.ok) throw new Error(`confirm failed: ${confirm.code}`);
  if (expiresAt) {
    await h.sql.query('update user_credit_packs set expires_at = $2 where order_id = $1', [
      orderRes.order.id,
      expiresAt,
    ]);
  }
  return orderRes.order.id;
}

describe('Freestyle credit ledger & Toss top-up packs', () => {
  let h: PromptHarness;
  const now = new Date('2026-12-08T10:00:00.000Z');

  beforeEach(async () => {
    h = await emptyPromptHarness();
  });

  afterEach(async () => {
    await h.close();
  });

  it('deducts subscription monthly credits FIRST, then FIFO top-up packs, and supports split + release/consume', async () => {
    const gateway = createFakeTossGateway();
    await seedSubscriptionPeriod(h, { planId: 'creator', monthlyUnits: 30, now });

    // Create 2 packs with different expiry dates to test FIFO deduction
    const laterOrder = await seedCreditPack(
      h,
      gateway,
      'pack_1k',
      now,
      new Date('2027-06-01T00:00:00.000Z'),
    );
    const earlierOrder = await seedCreditPack(
      h,
      gateway,
      'pack_3k',
      new Date(now.getTime() + 1000),
      new Date('2027-02-01T00:00:00.000Z'),
    );

    const before = await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', now);
    expect(before.subscriptionAvailable).toBe(30);
    expect(before.packAvailable).toBe(1_000 + 3_000);
    expect(before.packs[0]!.creditsRemaining).toBe(3_000); // Earlier expiry comes first

    // Spend 100 credits: should take ALL 30 from subscription + 70 from earlier-expiring pack
    const runRef = randomUUID();
    const res = await reserveFreestyleCredits(h.sql, {
      runRef,
      userId: USER.userId!,
      environment: 'test',
      credits: 100,
      medium: 'video',
      reason: 'split_test',
      now,
    });
    expect(res).toEqual({
      ok: true,
      bypassed: false,
      alreadyReserved: false,
      totalCredits: 100,
      subscriptionCredits: 30,
      packCredits: 70,
    });

    // Release restores both subscription & pack pools cleanly
    await settleFreestyleCredits(h.sql, runRef, 'released', now);
    const afterRelease = await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', now);
    expect(afterRelease.subscriptionAvailable).toBe(30);
    expect(afterRelease.packAvailable).toBe(1_000 + 3_000);

    // Reserve again & consume permanently
    const runRef2 = randomUUID();
    const res2 = await reserveFreestyleCredits(h.sql, {
      runRef: runRef2,
      userId: USER.userId!,
      environment: 'test',
      credits: 100,
      medium: 'video',
      reason: 'consume_test',
      now,
    });
    expect(res2.ok).toBe(true);
    await settleFreestyleCredits(h.sql, runRef2, 'consumed', now);

    const afterConsume = await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', now);
    expect(afterConsume.subscriptionAvailable).toBe(0);
    expect(afterConsume.packAvailable).toBe(3_000 - 70 + 1_000);

    // Confirm earlier pack was the one debited, untouched later pack still 1,000
    const packsRows = await h.sql.query<{ order_id: string; credits_consumed: number }>(
      'select order_id, credits_consumed from user_credit_packs where user_id = $1',
      [USER.userId],
    );
    const earlierRow = packsRows.rows.find((p) => p.order_id === earlierOrder);
    const laterRow = packsRows.rows.find((p) => p.order_id === laterOrder);
    expect(earlierRow?.credits_consumed).toBe(70);
    expect(laterRow?.credits_consumed).toBe(0);
  });

  it('spends the pack that expires first even when it is not the first one locked', async () => {
    const gateway = createFakeTossGateway();
    const laterOrder = await seedCreditPack(h, gateway, 'pack_1k', now, new Date('2027-06-01T00:00:00.000Z'));
    const earlierOrder = await seedCreditPack(
      h,
      gateway,
      'pack_1k',
      new Date(now.getTime() + 1000),
      new Date('2027-02-01T00:00:00.000Z'),
    );
    // Packs are locked in id order (the order a settlement locks them in); make that the reverse of
    // the order they must be spent in.
    await h.sql.query("update user_credit_packs set id = '00000000-0000-4000-8000-000000000001' where order_id = $1", [laterOrder]);
    await h.sql.query("update user_credit_packs set id = 'ffffffff-ffff-4fff-bfff-ffffffffffff' where order_id = $1", [earlierOrder]);

    // 1,200 credits: all 1,000 of the pack that expires first, then 200 of the later one.
    const runRef = randomUUID();
    const res = await reserveFreestyleCredits(h.sql, {
      runRef,
      userId: USER.userId!,
      environment: 'test',
      credits: 1_200,
      medium: 'image',
      reason: 'fifo_lock_order',
      now,
    });
    expect(res.ok).toBe(true);
    const reserved = async () =>
      Object.fromEntries(
        (
          await h.sql.query<{ order_id: string; credits_reserved: number; credits_consumed: number }>(
            'select order_id, credits_reserved, credits_consumed from user_credit_packs where user_id = $1',
            [USER.userId],
          )
        ).rows.map((row) => [row.order_id, [row.credits_reserved, row.credits_consumed]]),
      );
    expect(await reserved()).toEqual({ [earlierOrder]: [1_000, 0], [laterOrder]: [200, 0] });

    await settleFreestyleCredits(h.sql, runRef, 'consumed', now);
    expect(await reserved()).toEqual({ [earlierOrder]: [0, 1_000], [laterOrder]: [0, 200] });
  });

  it('skips Starter monthly credits for video generation while allowing them for images', async () => {
    expect(subscriptionPlanAllowsVideo('starter')).toBe(false);
    expect(subscriptionPlanAllowsVideo('creator')).toBe(true);

    await seedSubscriptionPeriod(h, { planId: 'starter', monthlyUnits: 500, now });

    const bal = await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', now);
    expect(bal.subscriptionPlanId).toBe('starter');
    expect(bal.subscriptionAllowsVideo).toBe(false);
    expect(bal.totalAvailableForImage).toBe(500);
    expect(bal.totalAvailableForVideo).toBe(0);

    // Video request fails with 0 pack balance even though 500 image credits exist in Starter
    const vidRef = randomUUID();
    const vidFail = await reserveFreestyleCredits(h.sql, {
      runRef: vidRef,
      userId: USER.userId!,
      environment: 'test',
      credits: 40,
      medium: 'video',
      reason: 'starter_video_blocked',
      now,
    });
    expect(vidFail).toEqual({
      ok: false,
      code: 'insufficient_credits',
      needed: 40,
      available: 0,
    });

    // Image request draws cleanly from Starter monthly credits
    const imgRef = randomUUID();
    const imgOk = await reserveFreestyleCredits(h.sql, {
      runRef: imgRef,
      userId: USER.userId!,
      environment: 'test',
      credits: 20,
      medium: 'image',
      reason: 'starter_image_ok',
      now,
    });
    expect(imgOk.ok).toBe(true);
    if (imgOk.ok) {
      expect(imgOk.subscriptionCredits).toBe(20);
      expect(imgOk.packCredits).toBe(0);
    }
  });

  it('enforces Toss pack confirm idempotency and protects consumed credits on merchant cancel webhook', async () => {
    const gateway = createFakeTossGateway();
    const orderRes = await createCreditPackOrder(
      { sql: h.sql, gateway, now: () => now },
      USER,
      { units: 2, locale: 'ko' },
    );
    expect(orderRes.ok).toBe(true);
    if (!orderRes.ok) return;

    // Without consent, confirm fails
    gateway.authorize(orderRes.order.id, orderRes.order.amountKrw);
    const payKey = gateway.keyFor(orderRes.order.id);
    const noConsent = await confirmCreditPackOrder(
      { sql: h.sql, gateway, now: () => now },
      USER,
      { orderId: orderRes.order.id, paymentKey: payKey, amount: orderRes.order.amountKrw },
    );
    expect(noConsent).toEqual({ ok: false, code: 'consent_required' });

    // Record consent and confirm twice -> idempotent, only ONE pack created
    await recordCreditPackConsent(h.sql, USER, orderRes.order.id, now);
    const first = await confirmCreditPackOrder(
      { sql: h.sql, gateway, now: () => now },
      USER,
      { orderId: orderRes.order.id, paymentKey: payKey, amount: orderRes.order.amountKrw },
    );
    const second = await confirmCreditPackOrder(
      { sql: h.sql, gateway, now: () => now },
      USER,
      { orderId: orderRes.order.id, paymentKey: payKey, amount: orderRes.order.amountKrw },
    );
    expect(first.ok && !first.alreadyPaid).toBe(true);
    expect(second.ok && second.alreadyPaid).toBe(true);

    const packsCount = (
      await h.sql.query<{ n: number }>('select count(*)::int as n from user_credit_packs where order_id = $1', [
        orderRes.order.id,
      ])
    ).rows[0]!.n;
    expect(packsCount).toBe(1);

    // Spend 100 credits from the pack, then simulate merchant console CANCELED webhook
    const spendRef = randomUUID();
    await reserveFreestyleCredits(h.sql, {
      runRef: spendRef,
      userId: USER.userId!,
      environment: 'test',
      credits: 100,
      medium: 'image',
      reason: 'spend_before_cancel',
      now,
    });
    await settleFreestyleCredits(h.sql, spendRef, 'consumed', now);

    await gateway.cancel({ paymentKey: payKey, reason: 'merchant console cancel', idempotencyKey: 'c1' });
    const hook = await reconcileFreestylePackWebhook(
      { sql: h.sql, gateway, now: () => now },
      { orderId: orderRes.order.id, paymentKey: payKey, status: 'CANCELED' },
    );
    expect(hook).toEqual({ matched: true, status: 'refunded' });

    const balAfter = await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', now);
    expect(balAfter.packAvailable).toBe(0);
  });

  it('prices custom 1,000-credit unit orders server-side (1..100) and rejects mismatched or out-of-range selections', async () => {
    const gateway = createFakeTossGateway();
    const valid = await createCreditPackOrder(
      { sql: h.sql, gateway, now: () => now },
      USER,
      { units: 7, locale: 'en' },
    );
    expect(valid).toMatchObject({
      ok: true,
      order: {
        packId: 'pack_7k',
        amountKrw: 80_500,
        credits: 7_000,
        locale: 'en',
      },
    });

    const mismatch = await createCreditPackOrder(
      { sql: h.sql, gateway, now: () => now },
      USER,
      { units: 2, packId: 'pack_3k', locale: 'ko' },
    );
    expect(mismatch).toEqual({ ok: false, code: 'invalid' });

    const outOfRange = await createCreditPackOrder(
      { sql: h.sql, gateway, now: () => now },
      USER,
      { units: 101, locale: 'ko' },
    );
    expect(outOfRange).toEqual({ ok: false, code: 'invalid' });
  });
});
