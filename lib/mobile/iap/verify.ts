import type { SqlRunner } from '@/lib/db/sql-runner';
import { oncePerDatabase } from '@/lib/db/schema-ready';
import { constantTimeEqual } from '@/lib/renders/share';
import { getStoreIapPack } from './catalog';
import { assertConsumableTransaction, verifyAppleJws } from './apple-jws';

export type NativeIapOs = 'ios' | 'android';

export function toNativeIapOs(platform: 'ios-store' | 'android-store'): NativeIapOs {
  return platform === 'ios-store' ? 'ios' : 'android';
}

export interface VerifyReceiptInput {
  platform: NativeIapOs;
  productId: string;
  transactionId: string;
  purchaseToken?: string | null;
  signedPayload?: string | null;
  environment: 'sandbox' | 'production' | 'local';
  /** The signed-in member the purchase must have been made for (the store's `appAccountToken`). */
  userId?: string;
}

export type VerifyReceiptResult =
  | { ok: true; environment?: 'sandbox' | 'production' | 'local'; meta?: Record<string, unknown> }
  | { ok: false; code: 'invalid_receipt' | 'iap_verifier_unconfigured' };

export type StoreReceiptVerifier = (input: VerifyReceiptInput) => Promise<VerifyReceiptResult>;

/**
 * The default verifier, fail-closed:
 *   · iOS with a signed transaction: the App Store's own signature is verified (lib/mobile/iap/apple-jws.ts)
 *     and the payload must be THIS consumable, THIS transaction, bought for THIS member. On the production
 *     deployment only a Production transaction counts (a Sandbox purchase costs nothing).
 *   · `STORE_IAP_SANDBOX_SECRET`: a development stand-in for a receipt. It never works on the production
 *     deployment (`VERCEL_ENV`), whatever environment the request names.
 *   · Anything else (Android has no verifier yet): `iap_verifier_unconfigured`.
 */
export const defaultStoreReceiptVerifier: StoreReceiptVerifier = async (input) => {
  const production = process.env.VERCEL_ENV === 'production';
  if (input.platform === 'ios' && input.signedPayload) {
    const verified = verifyAppleJws(input.signedPayload);
    if (!verified.ok || !input.userId) return { ok: false, code: 'invalid_receipt' };
    const transaction = assertConsumableTransaction(verified.payload, {
      productId: input.productId, transactionId: input.transactionId, appAccountToken: input.userId,
    });
    if (!transaction || (production && transaction.environment !== 'Production')) return { ok: false, code: 'invalid_receipt' };
    return {
      ok: true,
      environment: transaction.environment === 'Production' ? 'production' : 'sandbox',
      meta: { mode: 'apple_jws', storefront: transaction.storefront, signedAt: transaction.signedDate.toISOString() },
    };
  }
  const sandboxSecret = process.env.STORE_IAP_SANDBOX_SECRET?.trim();
  const token = input.purchaseToken?.trim() ?? '';
  if (
    !production &&
    sandboxSecret &&
    sandboxSecret.length >= 16 &&
    input.environment !== 'production' &&
    token.length > 0 &&
    constantTimeEqual(token, sandboxSecret)
  ) {
    return {
      ok: true,
      environment: input.environment,
      meta: { mode: 'sandbox_secret' },
    };
  }
  return { ok: false, code: 'iap_verifier_unconfigured' };
};

export const storeIapTablesReady = oncePerDatabase(async (sql: SqlRunner): Promise<boolean> => {
  try {
    const { rows } = await sql.query<{ ready: boolean }>(
      "select to_regclass('public.store_iap_wallets') is not null and to_regclass('public.store_iap_transactions') is not null as ready",
    );
    return rows[0]?.ready === true;
  } catch {
    return false;
  }
});

export interface StoreWalletTransactionView {
  id: string;
  platform: NativeIapOs;
  productId: string;
  transactionId: string;
  kind: 'purchase' | 'spend' | 'refund' | 'restore';
  creditsDelta: number;
  status: 'pending' | 'verified' | 'refunded' | 'rejected';
  renderId: string | null;
  createdAt: string;
}

export async function listStoreWalletTransactions(
  sql: SqlRunner,
  userId: string,
  limit = 20,
): Promise<StoreWalletTransactionView[]> {
  if (!(await storeIapTablesReady(sql))) return [];
  try {
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    const { rows } = await sql.query<{
      id: string;
      platform: NativeIapOs;
      product_id: string;
      transaction_id: string;
      kind: StoreWalletTransactionView['kind'];
      credits_delta: number;
      status: StoreWalletTransactionView['status'];
      render_id: string | null;
      created_at: string | Date;
    }>(
      `select id, platform, product_id, transaction_id, kind, credits_delta, status, render_id, created_at
         from store_iap_transactions
        where user_id = $1
        order by created_at desc, id desc
        limit $2`,
      [userId, safeLimit],
    );
    return rows.map((row) => ({
      id: row.id,
      platform: row.platform,
      productId: row.product_id,
      transactionId: row.transaction_id,
      kind: row.kind,
      creditsDelta: Number(row.credits_delta),
      status: row.status,
      renderId: row.render_id,
      createdAt:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    }));
  } catch {
    return [];
  }
}

export async function didRefundStoreIapCredits(
  sql: SqlRunner,
  renderId: string,
): Promise<boolean> {
  if (!(await storeIapTablesReady(sql))) return false;
  try {
    const { rows } = await sql.query<{ ok: number }>(
      "select 1 as ok from store_iap_transactions where render_id = $1 and kind = 'refund' limit 1",
      [renderId],
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

/**
 * Restores pre-deducted Store IAP wallet credits when a render permanently fails.
 *
 * Idempotent by `UNIQUE (platform, transaction_id)` on `refund:<renderId>`: safe to call inline
 * inside the failure transaction (zero "ghost debit" delay) and again from crash/stale recovery.
 */
export async function refundStoreIapRender(
  sql: SqlRunner,
  renderId: string,
  now: Date = new Date(),
): Promise<{ refunded: boolean; creditsRestored: number }> {
  if (!(await storeIapTablesReady(sql))) return { refunded: false, creditsRestored: 0 };
  return sql.transaction(async (tx) => {
    const spend = (
      await tx.query<{
        id: string;
        user_id: string;
        platform: NativeIapOs;
        product_id: string;
        transaction_id: string;
        credits_delta: number;
        environment: 'sandbox' | 'production' | 'local';
      }>(
        `select id, user_id, platform, product_id, transaction_id, credits_delta, environment
           from store_iap_transactions
          where render_id = $1 and kind = 'spend' and credits_delta < 0
          limit 1
          for update`,
        [renderId],
      )
    ).rows[0];
    if (!spend) return { refunded: false, creditsRestored: 0 };

    const credits = Math.abs(Number(spend.credits_delta));
    if (!Number.isSafeInteger(credits) || credits <= 0) {
      return { refunded: false, creditsRestored: 0 };
    }

    const refundTxId = `refund:${renderId}`;
    const inserted = await tx.query<{ id: string }>(
      `insert into store_iap_transactions
         (user_id, platform, product_id, transaction_id, kind, credits_delta, status, environment, render_id, receipt_meta, verified_at)
       values ($1, $2, $3, $4, 'refund', $5, 'refunded', $6, $7, $8::jsonb, $9::timestamptz)
       on conflict (platform, transaction_id) do nothing
       returning id`,
      [
        spend.user_id,
        spend.platform,
        spend.product_id,
        refundTxId,
        credits,
        spend.environment,
        renderId,
        JSON.stringify({ spendTransactionId: spend.transaction_id, reason: 'render_failed' }),
        now.toISOString(),
      ],
    );
    if (inserted.rows.length === 0) {
      return { refunded: false, creditsRestored: 0 };
    }

    await tx.query(
      `update store_iap_wallets
          set credits_balance = credits_balance + $2,
              lifetime_spent = greatest(lifetime_spent - $2, 0)
        where user_id = $1`,
      [spend.user_id, credits],
    );
    return { refunded: true, creditsRestored: credits };
  });
}

/** Handles Store IAP renders failed by stale-lease recovery or a worker crash after terminal write. */
export async function reconcileFailedStoreIapRenders(
  sql: SqlRunner,
  now: Date = new Date(),
): Promise<number> {
  if (!(await storeIapTablesReady(sql))) return 0;
  const { rows } = await sql.query<{ render_id: string }>(
    `select s.render_id
       from store_iap_transactions s
       join render_jobs j on j.id = s.render_id
      where s.kind = 'spend'
        and s.credits_delta < 0
        and j.status = 'failed'
        and not exists (
          select 1 from store_iap_transactions r
           where r.platform = s.platform
             and r.transaction_id = 'refund:' || s.render_id::text
        )
      order by j.finished_at asc nulls last
      limit 50`,
  );
  let refunded = 0;
  for (const row of rows) {
    const res = await refundStoreIapRender(sql, row.render_id, now);
    if (res.refunded) refunded += 1;
  }
  return refunded;
}

export async function getStoreWalletBalance(sql: SqlRunner, userId: string): Promise<number> {
  try {
    const { rows } = await sql.query<{ credits_balance: number }>(
      'select credits_balance from store_iap_wallets where user_id = $1',
      [userId],
    );
    return Number(rows[0]?.credits_balance ?? 0);
  } catch {
    return 0;
  }
}

export type VerifyAndCreditOutcome =
  | {
      ok: true;
      idempotent: boolean;
      platform: NativeIapOs;
      productId: string;
      transactionId: string;
      creditsAdded: number;
      balance: number;
    }
  | {
      ok: false;
      code:
        | 'unknown_product'
        | 'bad_transaction'
        | 'invalid_receipt'
        | 'iap_verifier_unconfigured'
        | 'transaction_conflict';
    };

export async function verifyAndCreditStorePurchase(
  sql: SqlRunner,
  input: {
    userId: string;
    storePlatform: 'ios-store' | 'android-store';
    productId: string;
    transactionId: string;
    purchaseToken?: string | null;
    signedPayload?: string | null;
    environment?: 'sandbox' | 'production' | 'local';
  },
  deps?: { verifier?: StoreReceiptVerifier },
): Promise<VerifyAndCreditOutcome> {
  const pack = getStoreIapPack(input.productId);
  if (!pack) return { ok: false, code: 'unknown_product' };

  const transactionId = input.transactionId.trim();
  if (!transactionId || transactionId.length > 160 || /\s/.test(transactionId)) {
    return { ok: false, code: 'bad_transaction' };
  }

  const platform = toNativeIapOs(input.storePlatform);
  const environment = input.environment ?? 'production';
  const verifier = deps?.verifier ?? defaultStoreReceiptVerifier;
  const verdict = await verifier({
    platform,
    productId: pack.productId,
    transactionId,
    purchaseToken: input.purchaseToken,
    signedPayload: input.signedPayload,
    environment,
    userId: input.userId,
  });
  if (!verdict.ok) return verdict;

  return sql.transaction(async (tx) => {
    const existing = await tx.query<{
      user_id: string;
      product_id: string;
      status: string;
    }>(
      'select user_id, product_id, status from store_iap_transactions where platform = $1 and transaction_id = $2 for update',
      [platform, transactionId],
    );

    if (existing.rows[0]) {
      const row = existing.rows[0];
      if (row.user_id !== input.userId || row.product_id !== pack.productId) {
        return { ok: false as const, code: 'transaction_conflict' as const };
      }
      const wallet = await tx.query<{ credits_balance: number }>(
        'select credits_balance from store_iap_wallets where user_id = $1',
        [input.userId],
      );
      return {
        ok: true as const,
        idempotent: true,
        platform,
        productId: pack.productId,
        transactionId,
        creditsAdded: 0,
        balance: Number(wallet.rows[0]?.credits_balance ?? 0),
      };
    }

    const walletRows = await tx.query<{ credits_balance: number }>(
      `insert into store_iap_wallets (user_id, credits_balance, lifetime_purchased)
       values ($1, $2, $2)
       on conflict (user_id) do update
         set credits_balance = store_iap_wallets.credits_balance + $2,
             lifetime_purchased = store_iap_wallets.lifetime_purchased + $2
       returning credits_balance`,
      [input.userId, pack.credits],
    );

    await tx.query(
      `insert into store_iap_transactions
         (user_id, platform, product_id, transaction_id, purchase_token, kind, credits_delta, status, environment, receipt_meta, verified_at)
       values ($1, $2, $3, $4, $5, 'purchase', $6, 'verified', $7, $8::jsonb, now())`,
      [
        input.userId,
        platform,
        pack.productId,
        transactionId,
        input.purchaseToken ?? null,
        pack.credits,
        verdict.environment ?? environment,
        JSON.stringify(verdict.meta ?? {}),
      ],
    );

    return {
      ok: true as const,
      idempotent: false,
      platform,
      productId: pack.productId,
      transactionId,
      creditsAdded: pack.credits,
      balance: Number(walletRows.rows[0]?.credits_balance ?? pack.credits),
    };
  });
}
