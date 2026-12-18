import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { createFakeTossGateway, type FakeTossGateway } from '@/lib/billing/toss-fake';
import { TossError, type TossConfirm, type TossGateway, type TossPayment } from '@/lib/billing/toss-gateway';
import type { SqlRunner } from '@/lib/db/sql-runner';
import {
  confirmCreditPackOrder,
  createCreditPackOrder,
  loadOwnCreditPackOrder,
  reconcileFreestylePackPayments,
  reconcileFreestylePackWebhook,
  recordCreditPackConsent,
  settleCreditPackClaim,
} from '@/lib/freestyle/pack-payments';
import { viewerOf } from '@/tests/helpers/admin';
import { emptyPromptHarness, type PromptHarness } from '@/tests/helpers/prompts';

/**
 * A credit pack the provider approved is never left without its credits.
 *
 * Before: the payment key reached the database only inside the grant's transaction. A lost answer from the
 * provider, a failed grant, or an invocation that died in between left an order `pending` with no payment key —
 * the buyer charged, no pack, and nothing (webhook, retry, sweep) able to find the payment again.
 * Now the key is written to the order before the provider is asked, and the provider's own record settles it.
 */
const USER = viewerOf('free');
const T0 = new Date('2026-12-17T03:00:00.000Z');
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);

interface OrderState { status: string; payment_key: string | null; provider_status: string | null }

async function orderState(sql: SqlRunner, id: string): Promise<OrderState> {
  const { rows } = await sql.query<OrderState>(
    'select status, payment_key, provider_status from user_credit_pack_orders where id = $1',
    [id],
  );
  return rows[0]!;
}

async function packCount(sql: SqlRunner, orderId: string): Promise<number> {
  const { rows } = await sql.query<{ n: number }>(
    'select count(*)::int as n from user_credit_packs where order_id = $1',
    [orderId],
  );
  return rows[0]!.n;
}

async function placeOrder(sql: SqlRunner, gateway: TossGateway, at: Date = T0) {
  const res = await createCreditPackOrder({ sql, gateway, now: () => at }, USER, { units: 2, locale: 'ko' });
  if (!res.ok) throw new Error(`order failed: ${res.code}`);
  await recordCreditPackConsent(sql, USER, res.order.id, at);
  return { id: res.order.id, amount: res.order.amountKrw };
}

/** The provider cannot be read for the next `failures` lookups: its API is down, or the request timed out. */
function unreadable(gateway: TossGateway, failures: number): TossGateway {
  let left = failures;
  return {
    kind: gateway.kind,
    confirm: (input) => gateway.confirm(input),
    cancel: (input) => gateway.cancel(input),
    async retrieve(key) {
      if (left > 0) {
        left -= 1;
        throw new TossError('NETWORK_ERROR');
      }
      return gateway.retrieve(key);
    },
  };
}

/** The database refuses the first statement matching `pattern`, inside or outside a transaction. */
function failingOnce(sql: SqlRunner, pattern: RegExp): SqlRunner {
  let armed = true;
  const wrap = (inner: SqlRunner): SqlRunner => ({
    query: (text, params) => {
      if (armed && pattern.test(text)) {
        armed = false;
        return Promise.reject(new Error('connection lost'));
      }
      return inner.query(text, params);
    },
    transaction: (fn) => inner.transaction((tx) => fn(wrap(tx))),
  });
  return wrap(sql);
}

/**
 * A provider that behaves as Toss documents: an idempotency key replays its first answer whatever the body, a
 * refused approval leaves the payment `ABORTED`, and a request can be lost before it arrives.
 */
function scriptedToss() {
  const payments = new Map<string, TossPayment>();
  const answers = new Map<string, TossPayment | TossError>();
  const sent: TossConfirm[] = [];
  const state = { declineNext: false, dropNext: false };
  const gateway: TossGateway = {
    kind: 'fake',
    async confirm(input) {
      sent.push(input);
      if (state.dropNext) {
        state.dropNext = false;
        throw new TossError('NETWORK_ERROR');
      }
      const replay = answers.get(input.idempotencyKey);
      if (replay instanceof TossError) throw replay;
      if (replay) return { ...replay };
      const payment = payments.get(input.paymentKey);
      if (!payment || payment.orderId !== input.orderId || payment.amount !== input.amount) {
        const refusal = new TossError('HTTP_404', false, 'NOT_FOUND_PAYMENT');
        answers.set(input.idempotencyKey, refusal);
        throw refusal;
      }
      if (state.declineNext) {
        state.declineNext = false;
        payments.set(input.paymentKey, { ...payment, status: 'ABORTED' });
        const refusal = new TossError('HTTP_403', false, 'REJECT_CARD_COMPANY');
        answers.set(input.idempotencyKey, refusal);
        throw refusal;
      }
      const done = { ...payment, status: 'DONE' };
      payments.set(input.paymentKey, done);
      answers.set(input.idempotencyKey, done);
      return { ...done };
    },
    async retrieve(key) {
      const payment = payments.get(key);
      return payment ? { ...payment } : null;
    },
    async cancel() {
      throw new TossError('HTTP_400', false);
    },
  };
  return {
    gateway,
    sent,
    state,
    payments,
    /** The buyer authenticated a payment in the window; nothing is charged until it is approved. */
    authenticate(paymentKey: string, orderId: string, amount: number) {
      payments.set(paymentKey, { paymentKey, orderId, amount, currency: 'KRW', status: 'IN_PROGRESS', balance: amount });
    },
  };
}

describe('credit pack payments: an approval is never left without its credits', () => {
  let h: PromptHarness;

  beforeEach(async () => {
    h = await emptyPromptHarness();
  });

  afterEach(async () => {
    await h.close();
  });

  it('grants the pack when the provider approved and its answer was lost', async () => {
    const fake = createFakeTossGateway();
    const order = await placeOrder(h.sql, fake);
    fake.authorize(order.id, order.amount);
    fake.loseConfirmResponse = true;

    const result = await confirmCreditPackOrder({ sql: h.sql, gateway: fake, now: () => T0 }, USER, {
      orderId: order.id,
      paymentKey: fake.keyFor(order.id),
      amount: order.amount,
    });

    // Was: `provider_rejected`, the order still `pending` with no payment key, the card charged.
    expect(result).toMatchObject({ ok: true, orderId: order.id, alreadyPaid: false });
    expect(await orderState(h.sql, order.id)).toMatchObject({ status: 'paid', payment_key: fake.keyFor(order.id) });
    expect(await packCount(h.sql, order.id)).toBe(1);
    expect(fake.confirmCalls).toBe(1);
  });

  describe('when the provider cannot be read after a lost answer, the order keeps the payment key', () => {
    let fake: FakeTossGateway;
    let order: { id: string; amount: number };

    beforeEach(async () => {
      fake = createFakeTossGateway();
      order = await placeOrder(h.sql, fake);
      fake.authorize(order.id, order.amount);
      fake.loseConfirmResponse = true;
      const result = await confirmCreditPackOrder({ sql: h.sql, gateway: unreadable(fake, 1), now: () => T0 }, USER, {
        orderId: order.id,
        paymentKey: fake.keyFor(order.id),
        amount: order.amount,
      });
      // Not "rejected": the outcome is unknown, and the claim is what makes it recoverable.
      expect(result).toEqual({ ok: false, code: 'unavailable' });
      expect(await orderState(h.sql, order.id)).toEqual({
        status: 'pending',
        payment_key: fake.keyFor(order.id),
        provider_status: 'CONFIRMING',
      });
      expect(await packCount(h.sql, order.id)).toBe(0);
    });

    const recoveries: Array<[string, () => Promise<void>]> = [
      [
        'the webhook',
        async () => {
          const hook = await reconcileFreestylePackWebhook(
            { sql: h.sql, gateway: fake, now: () => T0 },
            { orderId: order.id, status: 'DONE' },
          );
          expect(hook).toEqual({ matched: true, status: 'paid' });
        },
      ],
      [
        "the order's own page",
        async () => {
          const row = await loadOwnCreditPackOrder(h.sql, USER, order.id);
          expect(await settleCreditPackClaim({ sql: h.sql, gateway: fake, now: () => T0 }, row!)).toBe('paid');
        },
      ],
      [
        'the buyer confirming again',
        async () => {
          const again = await confirmCreditPackOrder({ sql: h.sql, gateway: fake, now: () => T0 }, USER, {
            orderId: order.id,
            paymentKey: fake.keyFor(order.id),
            amount: order.amount,
          });
          expect(again).toMatchObject({ ok: true, alreadyPaid: false });
        },
      ],
      [
        'the tick',
        async () => {
          // A claim younger than two minutes may still be answering: it is left alone.
          expect(await reconcileFreestylePackPayments({ sql: h.sql, gateway: fake, now: () => minutes(1) }))
            .toEqual({ checked: 0, paid: 0, released: 0 });
          expect(await reconcileFreestylePackPayments({ sql: h.sql, gateway: fake, now: () => minutes(3) }))
            .toEqual({ checked: 1, paid: 1, released: 0 });
        },
      ],
    ];

    it.each(recoveries)('%s finishes it: paid once, one pack, one charge', async (_name, recover) => {
      await recover();
      expect(await orderState(h.sql, order.id)).toMatchObject({ status: 'paid', payment_key: fake.keyFor(order.id) });
      expect(await packCount(h.sql, order.id)).toBe(1);
      expect(fake.confirmCalls).toBe(1);

      // Every path after the first changes nothing.
      await reconcileFreestylePackWebhook({ sql: h.sql, gateway: fake, now: () => T0 }, { orderId: order.id });
      expect(await reconcileFreestylePackPayments({ sql: h.sql, gateway: fake, now: () => minutes(10) }))
        .toEqual({ checked: 0, paid: 0, released: 0 });
      expect(await packCount(h.sql, order.id)).toBe(1);
    });
  });

  it('finishes a grant whose transaction failed after the approval', async () => {
    const fake = createFakeTossGateway();
    const order = await placeOrder(h.sql, fake);
    fake.authorize(order.id, order.amount);

    const result = await confirmCreditPackOrder(
      { sql: failingOnce(h.sql, /insert into user_credit_packs/), gateway: fake, now: () => T0 },
      USER,
      { orderId: order.id, paymentKey: fake.keyFor(order.id), amount: order.amount },
    );

    // The card is charged and the grant rolled back: the claim is all that remembers the payment.
    expect(result).toEqual({ ok: false, code: 'unavailable' });
    expect(await orderState(h.sql, order.id)).toMatchObject({ status: 'pending', payment_key: fake.keyFor(order.id) });
    expect(await packCount(h.sql, order.id)).toBe(0);

    expect(await reconcileFreestylePackPayments({ sql: h.sql, gateway: fake, now: () => minutes(3) }))
      .toEqual({ checked: 1, paid: 1, released: 0 });
    expect(await orderState(h.sql, order.id)).toMatchObject({ status: 'paid' });
    expect(await packCount(h.sql, order.id)).toBe(1);
    expect(fake.confirmCalls).toBe(1);
  });

  it('lets a second card pay an order whose first card was refused', async () => {
    const toss = scriptedToss();
    const order = await placeOrder(h.sql, toss.gateway);
    const deps = { sql: h.sql, gateway: toss.gateway, now: () => T0 };

    toss.authenticate('card_a', order.id, order.amount);
    toss.state.declineNext = true;
    const refused = await confirmCreditPackOrder(deps, USER, { orderId: order.id, paymentKey: 'card_a', amount: order.amount });
    expect(refused).toEqual({ ok: false, code: 'provider_rejected' });
    // The refused payment will never be money: the order lets go of it and stays payable.
    expect(await orderState(h.sql, order.id)).toEqual({ status: 'pending', payment_key: null, provider_status: 'ABORTED' });

    toss.authenticate('card_b', order.id, order.amount);
    const paid = await confirmCreditPackOrder(deps, USER, { orderId: order.id, paymentKey: 'card_b', amount: order.amount });
    // With one idempotency key per ORDER the provider replayed card A's refusal here, for every later card.
    expect(paid).toMatchObject({ ok: true, alreadyPaid: false });
    expect(await orderState(h.sql, order.id)).toMatchObject({ status: 'paid', payment_key: 'card_b' });
    expect(await packCount(h.sql, order.id)).toBe(1);

    const keys = toss.sent.map((call) => call.idempotencyKey);
    expect(new Set(keys).size).toBe(2);
    expect(keys[0]).toContain('card_a');
    expect(keys[1]).toContain('card_b');
  });

  it('completes the payment the buyer already authenticated when they come back with another', async () => {
    const toss = scriptedToss();
    const order = await placeOrder(h.sql, toss.gateway);
    const deps = { sql: h.sql, gateway: toss.gateway, now: () => T0 };

    // The first approval request never arrived: authenticated, not charged, outcome unknown to us.
    toss.authenticate('first', order.id, order.amount);
    toss.state.dropNext = true;
    expect(await confirmCreditPackOrder(deps, USER, { orderId: order.id, paymentKey: 'first', amount: order.amount }))
      .toEqual({ ok: false, code: 'unavailable' });
    expect(await orderState(h.sql, order.id)).toMatchObject({ status: 'pending', payment_key: 'first' });

    // They pay again in the same window. The order finishes the payment it already claimed; the second
    // one is never sent for approval, so there is one charge.
    toss.authenticate('second', order.id, order.amount);
    const result = await confirmCreditPackOrder(deps, USER, { orderId: order.id, paymentKey: 'second', amount: order.amount });
    expect(result).toMatchObject({ ok: true, alreadyPaid: false });
    expect(await orderState(h.sql, order.id)).toMatchObject({ status: 'paid', payment_key: 'first' });
    expect(toss.sent.map((call) => call.paymentKey)).toEqual(['first', 'first']);
    expect(toss.payments.get('second')!.status).toBe('IN_PROGRESS');
    expect(await packCount(h.sql, order.id)).toBe(1);
  });

  it('settles an order past its window by what the provider holds instead of expiring it', async () => {
    const fake = createFakeTossGateway();
    const order = await placeOrder(h.sql, fake);
    fake.authorize(order.id, order.amount);
    fake.loseConfirmResponse = true;
    const input = { orderId: order.id, paymentKey: fake.keyFor(order.id), amount: order.amount };
    expect(await confirmCreditPackOrder({ sql: h.sql, gateway: unreadable(fake, 1), now: () => T0 }, USER, input))
      .toEqual({ ok: false, code: 'unavailable' });

    // 31 minutes later the order's window is over. Was: `failed` / `EXPIRED` with the money captured.
    const late = await confirmCreditPackOrder({ sql: h.sql, gateway: fake, now: () => minutes(31) }, USER, input);
    expect(late).toMatchObject({ ok: true, alreadyPaid: false });
    expect(await orderState(h.sql, order.id)).toMatchObject({ status: 'paid' });
    expect(await packCount(h.sql, order.id)).toBe(1);
  });

  it('never sends an approval on its own: the tick and a late confirm only record or release', async () => {
    const toss = scriptedToss();
    const order = await placeOrder(h.sql, toss.gateway);
    toss.authenticate('first', order.id, order.amount);
    toss.state.dropNext = true;
    await confirmCreditPackOrder({ sql: h.sql, gateway: toss.gateway, now: () => T0 }, USER, {
      orderId: order.id,
      paymentKey: 'first',
      amount: order.amount,
    });
    expect(toss.sent).toHaveLength(1);

    // Authenticated and never approved: the tick reads, and leaves it.
    expect(await reconcileFreestylePackPayments({ sql: h.sql, gateway: toss.gateway, now: () => minutes(3) }))
      .toEqual({ checked: 1, paid: 0, released: 0 });
    expect(await orderState(h.sql, order.id)).toMatchObject({ status: 'pending', payment_key: 'first' });

    // Past the order's window the buyer's own retry does not complete it either.
    toss.authenticate('second', order.id, order.amount);
    expect(
      await confirmCreditPackOrder({ sql: h.sql, gateway: toss.gateway, now: () => minutes(31) }, USER, {
        orderId: order.id,
        paymentKey: 'second',
        amount: order.amount,
      }),
    ).toEqual({ ok: false, code: 'unavailable' });
    expect(toss.sent).toHaveLength(1);

    // The provider gives up on the payment: the claim is released, and only then does the order expire.
    toss.payments.set('first', { ...toss.payments.get('first')!, status: 'EXPIRED' });
    expect(await reconcileFreestylePackPayments({ sql: h.sql, gateway: toss.gateway, now: () => minutes(35) }))
      .toEqual({ checked: 1, paid: 0, released: 1 });
    expect(await orderState(h.sql, order.id)).toEqual({ status: 'pending', payment_key: null, provider_status: 'EXPIRED' });
    expect(
      await confirmCreditPackOrder({ sql: h.sql, gateway: toss.gateway, now: () => minutes(36) }, USER, {
        orderId: order.id,
        paymentKey: 'second',
        amount: order.amount,
      }),
    ).toEqual({ ok: false, code: 'expired' });
    expect(await orderState(h.sql, order.id)).toMatchObject({ status: 'failed', provider_status: 'EXPIRED' });
    expect(toss.sent).toHaveLength(1);
    expect(await packCount(h.sql, order.id)).toBe(0);
  });

  it('refuses a payment key that is already another order\'s, without failing the request', async () => {
    const fake = createFakeTossGateway();
    const first = await placeOrder(h.sql, fake);
    fake.authorize(first.id, first.amount);
    const deps = { sql: h.sql, gateway: fake, now: () => T0 };
    expect(await confirmCreditPackOrder(deps, USER, { orderId: first.id, paymentKey: fake.keyFor(first.id), amount: first.amount }))
      .toMatchObject({ ok: true });

    const second = await placeOrder(h.sql, fake);
    const result = await confirmCreditPackOrder(deps, USER, {
      orderId: second.id,
      paymentKey: fake.keyFor(first.id),
      amount: second.amount,
    });
    expect(result).toEqual({ ok: false, code: 'invalid' });
    expect(await orderState(h.sql, second.id)).toMatchObject({ status: 'pending', payment_key: null });
    expect(await packCount(h.sql, second.id)).toBe(0);
  });

  it('leaves a refunded order refunded: a late look grants nothing', async () => {
    const fake = createFakeTossGateway();
    const order = await placeOrder(h.sql, fake);
    fake.authorize(order.id, order.amount);
    const deps = { sql: h.sql, gateway: fake, now: () => T0 };
    await confirmCreditPackOrder(deps, USER, { orderId: order.id, paymentKey: fake.keyFor(order.id), amount: order.amount });
    await fake.cancel({ paymentKey: fake.keyFor(order.id), reason: 'console', idempotencyKey: 'cancel-1' });
    expect(await reconcileFreestylePackWebhook(deps, { orderId: order.id })).toEqual({ matched: true, status: 'refunded' });

    const row = await loadOwnCreditPackOrder(h.sql, USER, order.id);
    expect(await settleCreditPackClaim(deps, row!)).toBe('unsettled');
    expect(await reconcileFreestylePackPayments({ sql: h.sql, gateway: fake, now: () => minutes(10) }))
      .toEqual({ checked: 0, paid: 0, released: 0 });
    expect(await orderState(h.sql, order.id)).toMatchObject({ status: 'refunded' });
  });

  it('never touches or wipes a live order claim when hit from a test/fake gateway', async () => {
    const fake = createFakeTossGateway();
    const order = await placeOrder(h.sql, fake);
    // Simulate a live production order with a durable claim waiting for settlement in a shared DB.
    await h.sql.query(
      "update user_credit_pack_orders set environment = 'live', payment_key = 'live_pk_123', provider_status = 'CONFIRMING' where id = $1",
      [order.id],
    );
    const row = await loadOwnCreditPackOrder(h.sql, USER, order.id);
    expect(row?.environment).toBe('live');

    // Reading via a test/fake gateway (e.g. a Preview deployment) must not query test Toss or wipe payment_key.
    const retrieveSpy = vi.spyOn(fake, 'retrieve');
    expect(await settleCreditPackClaim({ sql: h.sql, gateway: fake, now: () => T0 }, row!)).toBe('unsettled');
    expect(retrieveSpy).not.toHaveBeenCalled();
    expect(await orderState(h.sql, order.id)).toEqual({
      status: 'pending',
      payment_key: 'live_pk_123',
      provider_status: 'CONFIRMING',
    });

    // Confirming a live order against a test/fake gateway must refuse with `unavailable` and preserve the claim.
    fake.authorize(order.id, order.amount);
    const confirmed = await confirmCreditPackOrder(
      { sql: h.sql, gateway: fake, now: () => T0 },
      USER,
      { orderId: order.id, paymentKey: 'live_pk_123', amount: order.amount },
    );
    expect(confirmed).toEqual({ ok: false, code: 'unavailable' });
    expect(await orderState(h.sql, order.id)).toEqual({
      status: 'pending',
      payment_key: 'live_pk_123',
      provider_status: 'CONFIRMING',
    });
    expect(await packCount(h.sql, order.id)).toBe(0);
  });
});
