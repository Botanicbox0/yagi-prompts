import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Viewer } from '@/lib/auth/identity';
import {
  billingErrorCode,
  logBilling,
  type TossWebhookHint,
} from '@/lib/billing/toss-service';
import { TossError, type TossGateway, type TossPayment } from '@/lib/billing/toss-gateway';
import {
  FREESTYLE_PACK_VALIDITY_DAYS,
  parseFreestyleCreditPackSelection,
} from './credit-packs';
import { freestyleBillingEnvironment, freestyleCreditTablesReady } from './credits';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAYMENT_KEY_RE = /^[A-Za-z0-9_-]{1,200}$/;
const ORDER_TTL_MS = 30 * 60 * 1000;
/**
 * `provider_status` of a pending order whose approval was sent and whose answer is not recorded yet. With
 * `payment_key` it is the durable claim: 0229 has no order state for it, so the order stays `pending`.
 */
const CONFIRMING = 'CONFIRMING';
/** A claim this old is the tick's to settle: well past the gateway's 15 s timeout and the grant after it. */
const CLAIM_SWEEP_AFTER_MS = 2 * 60 * 1000;
const CLAIM_SWEEP_BATCH = 20;
const CLAIM_SWEEP_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface CreditPackOrderRow {
  id: string;
  user_id: string;
  environment: 'test' | 'live';
  pack_id: string;
  amount_krw: number;
  credits: number;
  customer_key: string;
  locale: 'ko' | 'en';
  return_session_id: string | null;
  status: 'pending' | 'paid' | 'cancelled' | 'refunded' | 'failed';
  consent_at: Date | string | null;
  payment_key: string | null;
  provider_status: string | null;
  paid_at: Date | string | null;
  refunded_at: Date | string | null;
  expires_at: Date | string;
  created_at: Date | string;
}

export interface CreditPackDeps {
  sql: SqlRunner;
  gateway: TossGateway;
  now?: () => Date;
}

export async function createCreditPackOrder(
  deps: CreditPackDeps,
  viewer: Viewer,
  input: {
    packId?: string;
    units?: number;
    locale: 'ko' | 'en';
    returnSessionId?: string | null;
  },
): Promise<
  | {
      ok: true;
      order: {
        id: string;
        packId: string;
        amountKrw: number;
        credits: number;
        customerKey: string;
        locale: 'ko' | 'en';
      };
    }
  | { ok: false; code: 'sign_in_required' | 'invalid' | 'unavailable' | 'rate_limited' }
> {
  if (!viewer.userId) return { ok: false, code: 'sign_in_required' };
  const pack = parseFreestyleCreditPackSelection({ packId: input.packId, units: input.units });
  if (!pack) return { ok: false, code: 'invalid' };
  if (!(await freestyleCreditTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const environment = freestyleBillingEnvironment(deps.gateway.kind);
  const now = deps.now?.() ?? new Date();
  const expiresAt = new Date(now.getTime() + ORDER_TTL_MS);
  const returnSessionId =
    input.returnSessionId && UUID_RE.test(input.returnSessionId) ? input.returnSessionId : null;

  return deps.sql.transaction(async (tx) => {
    const profileCheck = await tx.query('select id from profiles where id = $1 for update', [viewer.userId]);
    if (!profileCheck.rows.length) return { ok: false as const, code: 'sign_in_required' as const };

    const recent = (
      await tx.query<{ n: number }>(
        'select count(*)::int as n from user_credit_pack_orders where user_id = $1 and created_at > $2',
        [viewer.userId, new Date(now.getTime() - 24 * 3600_000)],
      )
    ).rows[0]?.n ?? 0;
    if (recent >= 20) return { ok: false as const, code: 'rate_limited' as const };

    const id = randomUUID();
    const customerKey = randomUUID();
    await tx.query(
      `insert into user_credit_pack_orders(
         id, user_id, environment, pack_id, amount_krw, credits,
         customer_key, locale, return_session_id, status, expires_at, created_at, updated_at
       ) values($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', $10, $11, $11)`,
      [
        id,
        viewer.userId,
        environment,
        pack.id,
        pack.amountKrw,
        pack.credits,
        customerKey,
        input.locale,
        returnSessionId,
        expiresAt,
        now,
      ],
    );

    return {
      ok: true as const,
      order: {
        id,
        packId: pack.id,
        amountKrw: pack.amountKrw,
        credits: pack.credits,
        customerKey,
        locale: input.locale,
      },
    };
  });
}

export async function loadOwnCreditPackOrder(
  sql: SqlRunner,
  viewer: Viewer,
  orderId: string,
): Promise<CreditPackOrderRow | null> {
  if (!viewer.userId || !UUID_RE.test(orderId)) return null;
  if (!(await freestyleCreditTablesReady(sql))) return null;
  const { rows } = await sql.query<CreditPackOrderRow>(
    'select * from user_credit_pack_orders where id = $1 and user_id = $2',
    [orderId, viewer.userId],
  );
  return rows[0] ?? null;
}

export async function recordCreditPackConsent(
  sql: SqlRunner,
  viewer: Viewer,
  orderId: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (!viewer.userId || !UUID_RE.test(orderId)) return false;
  const { rows } = await sql.query<{ id: string }>(
    `update user_credit_pack_orders
        set consent_at = coalesce(consent_at, $3),
            updated_at = $3
      where id = $1 and user_id = $2 and status = 'pending'
      returning id`,
    [orderId, viewer.userId, now],
  );
  return rows.length > 0;
}

/**
 * One key per payment, not per order. Toss tells requests apart by idempotency key, API key, address and method —
 * never by body — so with a per-order key a second card on the same order was answered with the first card's
 * refusal. A retry of the same payment still replays its first answer.
 */
function confirmIdempotencyKey(orderId: string, paymentKey: string): string {
  return `fpack-confirm-${orderId}-${paymentKey}`;
}

/**
 * The approval may or may not have happened: a timeout, a lost connection, a 5xx — or the provider saying the
 * first request with this key is still being processed. Anything else is the provider's answer.
 */
function outcomeUnknown(err: unknown): boolean {
  if (!(err instanceof TossError)) return true;
  return err.retryable || err.providerCode === 'IDEMPOTENT_REQUEST_PROCESSING';
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === '23505';
}

function sameOrder(payment: TossPayment, order: Pick<CreditPackOrderRow, 'id'>): boolean {
  return payment.orderId === order.id && payment.currency === 'KRW';
}

function approvedInFull(payment: TossPayment, order: Pick<CreditPackOrderRow, 'id' | 'amount_krw'>): boolean {
  return (
    sameOrder(payment, order) &&
    payment.status === 'DONE' &&
    payment.amount === order.amount_krw &&
    payment.balance === order.amount_krw
  );
}

/**
 * The order becomes `paid` and its pack exists, in one transaction. A second call changes nothing
 * (`already_paid`); an order that ended in a refund or a cancellation is not granted on top of (`closed`).
 */
async function grantPack(
  deps: CreditPackDeps,
  orderId: string,
  payment: TossPayment,
): Promise<'granted' | 'already_paid' | 'closed'> {
  const paidAt = deps.now?.() ?? new Date();
  const packExpiresAt = new Date(paidAt.getTime() + FREESTYLE_PACK_VALIDITY_DAYS * 86_400_000);
  return deps.sql.transaction(async (tx) => {
    const locked = (
      await tx.query<CreditPackOrderRow>(
        'select * from user_credit_pack_orders where id = $1 for update',
        [orderId],
      )
    ).rows[0];
    if (!locked) return 'closed' as const;
    if (locked.status === 'paid') return 'already_paid' as const;
    if (locked.status !== 'pending' && locked.status !== 'failed') return 'closed' as const;

    await tx.query(
      `update user_credit_pack_orders
          set status = 'paid',
              payment_key = $2,
              provider_status = $3,
              paid_at = $4,
              updated_at = $4
        where id = $1`,
      [locked.id, payment.paymentKey, payment.status, paidAt],
    );

    await tx.query(
      `insert into user_credit_packs(
         id, order_id, user_id, environment, credits_total, credits_reserved, credits_consumed,
         status, expires_at, created_at, updated_at
       ) values($1, $2, $3, $4, $5, 0, 0, 'active', $6, $7, $7)
       on conflict(order_id) do nothing`,
      [
        randomUUID(),
        locked.id,
        locked.user_id,
        locked.environment,
        locked.credits,
        packExpiresAt,
        paidAt,
      ],
    );
    return 'granted' as const;
  });
}

/**
 * Settles the payment a pending order claimed, by the provider's own record of it:
 *
 * - `paid`: approved in full — the order is paid and the pack granted (idempotent);
 * - `released`: it will never be money (a key the provider does not know or holds for another order, `ABORTED`,
 *   `EXPIRED`, cancelled in full) — the claim is dropped and the order can be paid again;
 * - `open`: anything else, or the provider could not be read — the claim stays for the next look.
 *
 * `complete` is the buyer asking again: a payment they authenticated and that was never approved is approved now,
 * with its own idempotency key. `refused` is right after the provider refused this payment's approval for good:
 * one still waiting is released as well. In plain `read` nothing is ever sent for approval — the order page, the
 * webhook and the tick only record money that has already moved.
 */
async function settleClaim(
  deps: CreditPackDeps,
  order: CreditPackOrderRow,
  mode: 'read' | 'complete' | 'refused' = 'read',
): Promise<'paid' | 'released' | 'open'> {
  const paymentKey = order.payment_key;
  if (!paymentKey) return 'open';
  if (order.environment !== freestyleBillingEnvironment(deps.gateway.kind)) return 'open';
  let refused = mode === 'refused';
  let payment: TossPayment | null;
  try {
    payment = await deps.gateway.retrieve(paymentKey);
    if (mode === 'complete' && payment && sameOrder(payment, order) && payment.status === 'IN_PROGRESS') {
      try {
        payment = await deps.gateway.confirm({
          paymentKey,
          orderId: order.id,
          amount: order.amount_krw,
          idempotencyKey: confirmIdempotencyKey(order.id, paymentKey),
        });
      } catch (err) {
        if (outcomeUnknown(err)) return 'open';
        refused = true;
        payment = await deps.gateway.retrieve(paymentKey);
      }
    }
  } catch {
    return 'open';
  }

  if (payment && approvedInFull(payment, order)) {
    let grant: Awaited<ReturnType<typeof grantPack>>;
    try {
      grant = await grantPack(deps, order.id, payment);
    } catch (err) {
      // The claim is untouched, so the next look grants it.
      logBilling('error', 'freestyle_pack_grant_deferred', { order: order.id, code: billingErrorCode(err) });
      return 'open';
    }
    if (grant === 'closed') return 'open';
    if (grant === 'granted') {
      logBilling('info', 'freestyle_pack_paid', { order: order.id, credits: order.credits, recovered: true });
    }
    return 'paid';
  }

  const waiting = payment !== null && (payment.status === 'IN_PROGRESS' || payment.status === 'READY');
  const dead =
    payment === null ||
    !sameOrder(payment, order) ||
    payment.status === 'ABORTED' ||
    payment.status === 'EXPIRED' ||
    (payment.status === 'CANCELED' && payment.balance === 0) ||
    (refused && waiting);
  if (!dead) {
    // Money that moved but not all of it (a partial cancellation before the grant): an operator decides.
    if (payment && sameOrder(payment, order) && ['DONE', 'PARTIAL_CANCELED', 'CANCELED'].includes(payment.status)) {
      logBilling('warn', 'freestyle_pack_partial_balance', { order: order.id, balance: payment.balance });
    }
    return 'open';
  }
  // Guarded on the key it read: a claim written since then is another payment's and is not touched.
  await deps.sql.query(
    `update user_credit_pack_orders
        set payment_key = null, provider_status = $3, updated_at = $4
      where id = $1 and status = 'pending' and payment_key = $2`,
    [
      order.id,
      paymentKey,
      payment === null
        ? 'UNKNOWN_PAYMENT'
        : !sameOrder(payment, order)
          ? 'PROVIDER_MISMATCH'
          : refused && waiting
            ? 'DECLINED'
            : payment.status,
      deps.now?.() ?? new Date(),
    ],
  );
  return 'released';
}

/**
 * For the order's own page: an order whose approval was sent but never recorded (the answer was lost, or the
 * grant failed after it) is settled by the provider's record on the way in. Never sends an approval.
 */
export async function settleCreditPackClaim(
  deps: CreditPackDeps,
  order: CreditPackOrderRow,
): Promise<'paid' | 'unsettled'> {
  if (order.status === 'paid') return 'paid';
  if (order.status !== 'pending' || !order.payment_key) return 'unsettled';
  return (await settleClaim(deps, order)) === 'paid' ? 'paid' : 'unsettled';
}

/**
 * Approves a credit pack payment and grants the pack.
 *
 * The payment key is written to the order BEFORE the provider is asked (the claim). Whatever happens after that
 * — the answer is lost, this invocation dies, the grant's transaction fails — the database still knows which
 * payment to look up, and `settleClaim` finishes it from the next confirm, the order page, the webhook or the
 * tick. Before the claim existed, a payment the provider had approved could be left with no credits and no way
 * to find it.
 */
export async function confirmCreditPackOrder(
  deps: CreditPackDeps,
  viewer: Viewer,
  input: { orderId: string; paymentKey: string; amount: number },
): Promise<
  | { ok: true; orderId: string; credits: number; packId: string; returnSessionId: string | null; alreadyPaid: boolean }
  | { ok: false; code: 'sign_in_required' | 'not_found' | 'invalid' | 'consent_required' | 'expired' | 'amount_mismatch' | 'provider_rejected' | 'unavailable' }
> {
  if (!viewer.userId) return { ok: false, code: 'sign_in_required' };
  if (!UUID_RE.test(input.orderId) || !PAYMENT_KEY_RE.test(input.paymentKey) || !Number.isInteger(input.amount)) {
    return { ok: false, code: 'invalid' };
  }
  if (!(await freestyleCreditTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const paid = (order: CreditPackOrderRow, alreadyPaid: boolean) => ({
    ok: true as const,
    orderId: order.id,
    credits: order.credits,
    packId: order.pack_id,
    returnSessionId: order.return_session_id,
    alreadyPaid,
  });

  // At most two looks at the order: the second only after an earlier payment's claim turned out dead.
  for (let look = 0; look < 2; look += 1) {
    const now = deps.now?.() ?? new Date();
    let initial;
    try {
      initial = await deps.sql.transaction(async (tx) => {
        const order = (
          await tx.query<CreditPackOrderRow>(
            'select * from user_credit_pack_orders where id = $1 and user_id = $2 for update',
            [input.orderId, viewer.userId],
          )
        ).rows[0];
        if (!order) return { gate: 'not_found' as const };
        if (order.environment !== freestyleBillingEnvironment(deps.gateway.kind)) {
          return { gate: 'unavailable' as const };
        }
        if (order.status === 'paid') {
          return { gate: 'already_paid' as const, order };
        }
        if (order.status !== 'pending') return { gate: 'invalid' as const };
        if (order.amount_krw !== input.amount) return { gate: 'amount_mismatch' as const };
        if (!order.consent_at) return { gate: 'consent_required' as const };
        // An approval was already sent for this order. What the provider holds is settled before anything else:
        // before the order can expire, and before another payment key can take its place.
        if (order.payment_key) return { gate: 'claimed' as const, order, expired: new Date(order.expires_at) <= now };
        if (new Date(order.expires_at) <= now) {
          await tx.query(
            "update user_credit_pack_orders set status = 'failed', provider_status = 'EXPIRED', updated_at = $2 where id = $1",
            [order.id, now],
          );
          return { gate: 'expired' as const };
        }
        await tx.query(
          'update user_credit_pack_orders set payment_key = $2, provider_status = $3, updated_at = $4 where id = $1',
          [order.id, input.paymentKey, CONFIRMING, now],
        );
        return { gate: 'ready' as const, order: { ...order, payment_key: input.paymentKey } };
      });
    } catch (err) {
      // `payment_key` is unique: this key is already another order's.
      if (isUniqueViolation(err)) return { ok: false, code: 'invalid' };
      throw err;
    }

    if (initial.gate === 'already_paid') return paid(initial.order, true);
    if (initial.gate === 'claimed') {
      // Past its window the order takes no new approval, as before: only money that already moved is recorded.
      const outcome = await settleClaim(deps, initial.order, initial.expired ? 'read' : 'complete');
      if (outcome === 'paid') return paid(initial.order, false);
      if (outcome === 'open') return { ok: false, code: 'unavailable' };
      // Released. The same key again is the same dead payment; a new key gets its own look at the order.
      if (initial.order.payment_key === input.paymentKey) return { ok: false, code: 'provider_rejected' };
      continue;
    }
    if (initial.gate !== 'ready') {
      return { ok: false, code: initial.gate };
    }

    const order = initial.order;
    let payment: TossPayment;
    try {
      payment = await deps.gateway.confirm({
        paymentKey: input.paymentKey,
        orderId: order.id,
        amount: order.amount_krw,
        idempotencyKey: confirmIdempotencyKey(order.id, input.paymentKey),
      });
    } catch (err) {
      const unknown = outcomeUnknown(err);
      logBilling('warn', 'freestyle_pack_confirm_failed', {
        order: order.id,
        code: billingErrorCode(err),
      });
      // Lost or refused, the approval may still exist at the provider (the answer never arrived, or an earlier
      // request already won): its own record decides, and an unread record leaves the claim for later.
      const outcome = await settleClaim(deps, order, unknown ? 'read' : 'refused');
      if (outcome === 'paid') return paid(order, false);
      return { ok: false, code: unknown && outcome === 'open' ? 'unavailable' : 'provider_rejected' };
    }

    // Answered, but not an approval in full (a deposit still awaited, say): the claim stays and is settled
    // when the provider's record changes.
    if (!approvedInFull(payment, order)) return { ok: false, code: 'provider_rejected' };

    let grant: Awaited<ReturnType<typeof grantPack>>;
    try {
      grant = await grantPack(deps, order.id, payment);
    } catch (err) {
      // Approved and not recorded. The claim keeps the payment key: the order page, the webhook and the tick
      // finish the grant, so the money is never left without its credits.
      logBilling('error', 'freestyle_pack_grant_deferred', { order: order.id, code: billingErrorCode(err) });
      return { ok: false, code: 'unavailable' };
    }
    if (grant === 'closed') return { ok: false, code: 'invalid' };
    if (grant === 'granted') {
      logBilling('info', 'freestyle_pack_paid', { order: order.id, credits: order.credits });
    }
    return paid(order, grant === 'already_paid');
  }
  return { ok: false, code: 'unavailable' };
}

/**
 * The tick's half of the claim (app/api/renders/tick): pending orders whose approval was sent more than two
 * minutes ago and never recorded. Each is settled by the provider's record — paid and granted, released, or
 * left for the next pass — with no page load and no webhook needed. Bumping `updated_at` is the lease: two
 * overlapping ticks do not read the same order, and an order the provider cannot answer for waits a pass.
 */
export async function reconcileFreestylePackPayments(
  deps: CreditPackDeps,
  options: { limit?: number } = {},
): Promise<{ checked: number; paid: number; released: number }> {
  const report = { checked: 0, paid: 0, released: 0 };
  if (!(await freestyleCreditTablesReady(deps.sql))) return report;
  const environment = freestyleBillingEnvironment(deps.gateway.kind);
  const now = deps.now?.() ?? new Date();
  const { rows } = await deps.sql.query<CreditPackOrderRow>(
    `update user_credit_pack_orders
        set updated_at = $2
      where id in (
        select id from user_credit_pack_orders
         where environment = $1 and status = 'pending' and payment_key is not null and updated_at <= $3
           and created_at > $5
         order by updated_at
         limit $4
         for update skip locked
      )
      returning *`,
    [
      environment,
      now,
      new Date(now.getTime() - CLAIM_SWEEP_AFTER_MS),
      options.limit ?? CLAIM_SWEEP_BATCH,
      // A claim the provider still cannot settle after a week (a partial balance, say) is an operator's: it has
      // been logged on every pass, and the tick stops asking.
      new Date(now.getTime() - CLAIM_SWEEP_MAX_AGE_MS),
    ],
  );
  for (const order of rows) {
    report.checked += 1;
    try {
      const outcome = await settleClaim(deps, order);
      if (outcome === 'paid') report.paid += 1;
      else if (outcome === 'released') report.released += 1;
    } catch (err) {
      logBilling('error', 'freestyle_pack_reconcile_failed', { order: order.id, code: billingErrorCode(err) });
    }
  }
  return report;
}

/**
 * Reconciles Toss merchant-console cancellations / webhooks for Freestyle top-up credit packs.
 */
export async function reconcileFreestylePackWebhook(
  deps: CreditPackDeps,
  hint: TossWebhookHint,
): Promise<{ matched: false } | { matched: true; status: string }> {
  if (!(await freestyleCreditTablesReady(deps.sql))) return { matched: false };
  const environment = freestyleBillingEnvironment(deps.gateway.kind);

  let order: CreditPackOrderRow | undefined;
  if (hint.orderId && UUID_RE.test(hint.orderId)) {
    order = (
      await deps.sql.query<CreditPackOrderRow>(
        'select * from user_credit_pack_orders where environment = $1 and id = $2',
        [environment, hint.orderId],
      )
    ).rows[0];
  }
  if (!order && hint.paymentKey && PAYMENT_KEY_RE.test(hint.paymentKey)) {
    order = (
      await deps.sql.query<CreditPackOrderRow>(
        'select * from user_credit_pack_orders where environment = $1 and payment_key = $2',
        [environment, hint.paymentKey],
      )
    ).rows[0];
  }
  if (!order) return { matched: false };
  if (!order.payment_key) return { matched: true, status: order.status };

  // Still pending with a payment key: the approval was sent and never recorded. The order's OWN key is read at
  // the provider (never the hint's) and the order settled by what it holds.
  if (order.status === 'pending') {
    const outcome = await settleClaim(deps, order);
    return { matched: true, status: outcome === 'paid' ? 'paid' : order.status };
  }

  const payment = await deps.gateway.retrieve(order.payment_key);
  if (!payment || payment.orderId !== order.id || payment.currency !== 'KRW') {
    return { matched: true, status: order.status };
  }

  const now = deps.now?.() ?? new Date();
  if (payment.status === 'PARTIAL_CANCELED' || (payment.status === 'CANCELED' && payment.balance > 0 && payment.balance < order.amount_krw)) {
    logBilling('warn', 'freestyle_pack_partial_balance', {
      order: order.id,
      balance: payment.balance,
    });
    return { matched: true, status: order.status };
  }

  if (payment.status === 'CANCELED' && payment.balance === 0) {
    await deps.sql.transaction(async (tx) => {
      const lockedOrder = (
        await tx.query<CreditPackOrderRow>(
          'select * from user_credit_pack_orders where id = $1 for update',
          [order!.id],
        )
      ).rows[0];
      if (!lockedOrder || lockedOrder.status === 'refunded') return;

      await tx.query(
        `update user_credit_pack_orders
            set status = 'refunded',
                provider_status = $2,
                refunded_at = coalesce(refunded_at, $3),
                updated_at = $3
          where id = $1`,
        [lockedOrder.id, payment.status, now],
      );

      await tx.query(
        `update user_credit_packs
            set credits_total = greatest(credits_consumed + credits_reserved, 1),
                status = 'refunded',
                updated_at = $2
          where order_id = $1`,
        [lockedOrder.id, now],
      );
    });
    return { matched: true, status: 'refunded' };
  }

  return { matched: true, status: order.status };
}
