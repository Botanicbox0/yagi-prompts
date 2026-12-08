import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Viewer } from '@/lib/auth/identity';
import {
  billingErrorCode,
  logBilling,
  type TossWebhookHint,
} from '@/lib/billing/toss-service';
import type { TossGateway } from '@/lib/billing/toss-gateway';
import {
  FREESTYLE_PACK_VALIDITY_DAYS,
  parseFreestyleCreditPackSelection,
} from './credit-packs';
import { freestyleBillingEnvironment, freestyleCreditTablesReady } from './credits';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAYMENT_KEY_RE = /^[A-Za-z0-9_-]{1,200}$/;
const ORDER_TTL_MS = 30 * 60 * 1000;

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

  const now = deps.now?.() ?? new Date();
  const initial = await deps.sql.transaction(async (tx) => {
    const order = (
      await tx.query<CreditPackOrderRow>(
        'select * from user_credit_pack_orders where id = $1 and user_id = $2 for update',
        [input.orderId, viewer.userId],
      )
    ).rows[0];
    if (!order) return { gate: 'not_found' as const };
    if (order.status === 'paid') {
      return { gate: 'already_paid' as const, order };
    }
    if (order.status !== 'pending') return { gate: 'invalid' as const };
    if (order.amount_krw !== input.amount) return { gate: 'amount_mismatch' as const };
    if (!order.consent_at) return { gate: 'consent_required' as const };
    if (new Date(order.expires_at) <= now) {
      await tx.query(
        "update user_credit_pack_orders set status = 'failed', provider_status = 'EXPIRED', updated_at = $2 where id = $1",
        [order.id, now],
      );
      return { gate: 'expired' as const };
    }
    return { gate: 'ready' as const, order };
  });

  if (initial.gate === 'already_paid') {
    return {
      ok: true,
      orderId: initial.order.id,
      credits: initial.order.credits,
      packId: initial.order.pack_id,
      returnSessionId: initial.order.return_session_id,
      alreadyPaid: true,
    };
  }
  if (initial.gate !== 'ready') {
    return { ok: false, code: initial.gate };
  }

  let payment;
  try {
    payment = await deps.gateway.confirm({
      paymentKey: input.paymentKey,
      orderId: initial.order.id,
      amount: initial.order.amount_krw,
      idempotencyKey: `fpack-confirm-${initial.order.id}`,
    });
  } catch (err) {
    logBilling('warn', 'freestyle_pack_confirm_failed', {
      order: initial.order.id,
      code: billingErrorCode(err),
    });
    return { ok: false, code: 'provider_rejected' };
  }

  if (
    payment.orderId !== initial.order.id ||
    payment.amount !== initial.order.amount_krw ||
    payment.currency !== 'KRW' ||
    payment.status !== 'DONE'
  ) {
    return { ok: false, code: 'provider_rejected' };
  }

  const paidAt = deps.now?.() ?? new Date();
  const packExpiresAt = new Date(paidAt.getTime() + FREESTYLE_PACK_VALIDITY_DAYS * 86_400_000);

  await deps.sql.transaction(async (tx) => {
    const locked = (
      await tx.query<CreditPackOrderRow>(
        'select * from user_credit_pack_orders where id = $1 for update',
        [initial.order.id],
      )
    ).rows[0];
    if (!locked || locked.status === 'paid') return;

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
  });

  logBilling('info', 'freestyle_pack_paid', {
    order: initial.order.id,
    credits: initial.order.credits,
  });

  return {
    ok: true,
    orderId: initial.order.id,
    credits: initial.order.credits,
    packId: initial.order.pack_id,
    returnSessionId: initial.order.return_session_id,
    alreadyPaid: false,
  };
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
