import { createHash, randomUUID } from 'node:crypto';
import type { Viewer } from '@/lib/auth/identity';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { subscriptionQaAllowed } from '@/lib/creator-subscriptions/access';
import { SUBSCRIPTION_TERMS_VERSION } from '@/lib/creator-subscriptions/legal';
import { isEditEligiblePlan, normalizeSubscriptionPlanId, SUBSCRIPTION_PLAN_VERSION, SUBSCRIPTION_PLANS } from '@/lib/creator-subscriptions/plans';
import { subscriptionProvider, subscriptionTablesExist } from '@/lib/creator-subscriptions/repo';
import type { BillingEnvironment, PeriodRow, SubscriptionRow } from '@/lib/creator-subscriptions/types';
import {
  APPLE_NOTIFICATION_MAX_BYTES, assertSubscriptionTransaction, expectedAppleBundleId, verifyAppleJws,
  type AppleJwsOptions, type AppleSubscriptionTransaction,
} from './apple-jws';

/**
 * The App Store subscription ledger (spec §5.3–§5.5). A signed transaction, already verified, becomes a paid
 * period of a `provider = 'apple'` subscription; a signed server notification moves that subscription's state.
 *
 * Rules this file keeps:
 *   · One database transaction per purchase or notification. No network call is made anywhere in this file.
 *   · A purchase belongs to the TWINGS user it was made for (`appAccountToken`). Nothing is granted to anyone else.
 *   · `(store, transaction_id)` and `notification_uuid` are the idempotency keys: a second delivery changes nothing.
 *   · Production purchases write the `live` ledger, Sandbox purchases the `test` ledger, and never the other.
 *   · A subscriber who pays by card is never given a second, store-paid subscription beside it.
 *   · This path needs no card-payment configuration: only a database with the 0227 tables.
 */
export interface AppleLedgerDeps {
  sql: SqlRunner;
  now?: () => Date;
  env?: Record<string, string | undefined>;
  /** The server-approved editing quota a Pro/Ultra row records (`configuredPremiumEditLimit()`). */
  premiumEditLimit?: number | null;
  /** Tests only: the trust anchor of a generated certificate chain. Never set from a request. */
  jws?: Pick<AppleJwsOptions, 'rootFingerprint256'>;
}
export type AppleApplySource =
  | { kind: 'sync'; userId: string; locale?: string | null; starterImageOnlyAck?: boolean }
  /** `allowCreate: false` — a notification may move an existing chain but never opens a subscription. */
  | { kind: 'notification'; allowCreate: boolean };
export type AppleApplyOutcome =
  | { ok: true; result: 'applied' | 'duplicate' | 'superseded'; subscriptionId: string | null }
  | { ok: false; code: 'account_mismatch' | 'subscription_exists' | 'unknown_user' | 'sandbox_not_allowed' };

interface LedgerRow { status: string; subscription_id: string | null; user_id: string | null }
type AppleRow = SubscriptionRow & { canceled_at?: Date | string | null };

const clock = (deps: Pick<AppleLedgerDeps, 'now'>) => deps.now?.() ?? new Date();
const APPLE = `to_jsonb(s)->>'provider'='apple'`;
const SETTLED = ['applied', 'superseded', 'refunded', 'revoked'];
export const APPLE_CONSENT_PREFIX = 'apple-iap:';
/** A store subscription whose period ended this long ago, with no word from the store, is closed by maintenance. */
export const APPLE_CLOSE_AFTER_MS = 48 * 3600_000;

export const appleLedgerEnvironment = (environment: 'Production' | 'Sandbox'): BillingEnvironment => environment === 'Production' ? 'live' : 'test';

/** Monthly plans are sold in the app only with this switch on; a QA viewer can walk the flow before that. */
export function appleSubscriptionsEnabled(viewer: Viewer, env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(viewer.userId) && (env.APPLE_IAP_SUBSCRIPTIONS === 'on' || subscriptionQaAllowed(viewer, env));
}
/**
 * A Sandbox purchase costs nothing, so on the production deployment it is accepted only from a QA viewer
 * while the review switch is on (App Review buys in Sandbox against production). It always writes `test`.
 */
export function appleSandboxAccepted(viewer: Viewer, env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL_ENV !== 'production' || (env.APPLE_IAP_ALLOW_SANDBOX === 'on' && subscriptionQaAllowed(viewer, env));
}

/**
 * Which ledger this viewer's makes and screens read. Everyone reads `fallback` (the deployment's own), except
 * a QA viewer who holds an active store subscription in `test` and none in `live`: they read `test`, so a
 * reviewer who bought in Sandbox can make with it on the production deployment.
 */
export async function resolveLedgerEnvironment(viewer: Viewer, sql: SqlRunner, fallback: BillingEnvironment,
  env: Record<string, string | undefined> = process.env): Promise<BillingEnvironment> {
  if (!viewer.userId || fallback === 'test' || !subscriptionQaAllowed(viewer, env)) return fallback;
  try {
    const { rows } = await sql.query<{ environment: BillingEnvironment; provider: string }>(`select s.environment,
      coalesce(to_jsonb(s)->>'provider','toss') as provider from creator_subscriptions s
      where s.user_id=$1 and s.status in ('active','past_due')`, [viewer.userId]);
    if (rows.some(row => row.environment === 'live')) return 'live';
    return rows.some(row => row.environment === 'test' && row.provider === 'apple') ? 'test' : fallback;
  } catch { return fallback; }
}

/** Why the paywall offers no purchase to this member, if it does not. */
export async function appleBlockedReason(sql: SqlRunner, userId: string, environment: BillingEnvironment, now = new Date()): Promise<'toss_subscription_exists' | null> {
  const { rows } = await sql.query<SubscriptionRow>(`select * from creator_subscriptions where user_id=$1 and environment=$2
    and status not in ('ended','refunded')`, [userId, environment]);
  return rows.some(row => subscriptionProvider(row) === 'toss' && !abandonedCardEnrollment(row, now)) ? 'toss_subscription_exists' : null;
}
/** A card enrollment that never reached the card: no key, no authorization in flight (beginSubscription's own rule). */
function abandonedCardEnrollment(row: SubscriptionRow, now: Date): boolean {
  return row.status === 'awaiting_auth' && !row.billing_key_ciphertext && (!row.auth_lease_until || new Date(row.auth_lease_until) <= now);
}

async function ledgerRow(tx: SqlRunner, transactionId: string): Promise<LedgerRow | undefined> {
  return (await tx.query<LedgerRow>(`select status,subscription_id,user_id from store_subscription_transactions
    where store='apple' and transaction_id=$1 for update`, [transactionId])).rows[0];
}
async function record(tx: SqlRunner, t: AppleSubscriptionTransaction, now: Date, fields: {
  status: 'applied' | 'unapplied' | 'superseded' | 'refunded' | 'revoked'; reason?: string | null;
  userId?: string | null; subscriptionId?: string | null; periodId?: string | null;
}): Promise<void> {
  // Only what the ledger needs: the signed payload itself is never stored.
  await tx.query(`insert into store_subscription_transactions(store,environment,transaction_id,original_transaction_id,product_id,plan_id,
      user_id,subscription_id,period_id,purchase_at,expires_at,price_milli,currency,storefront,transaction_reason,status,unapplied_reason,signed_at,created_at,updated_at)
    values('apple',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$18)
    on conflict (store,transaction_id) do update set status=excluded.status,unapplied_reason=excluded.unapplied_reason,
      user_id=coalesce(excluded.user_id,store_subscription_transactions.user_id),
      subscription_id=coalesce(excluded.subscription_id,store_subscription_transactions.subscription_id),
      period_id=coalesce(excluded.period_id,store_subscription_transactions.period_id),
      signed_at=excluded.signed_at,updated_at=excluded.updated_at`,
    [appleLedgerEnvironment(t.environment), t.transactionId, t.originalTransactionId, t.productId, t.planId,
      fields.userId ?? null, fields.subscriptionId ?? null, fields.periodId ?? null, t.purchaseDate, t.expiresDate,
      t.priceMilli, t.currency, t.storefront, t.transactionReason, fields.status, fields.reason ?? null, t.signedDate, now]);
}
/** The TWINGS user a store chain was bought for, when this transaction does not say. */
async function chainUser(tx: SqlRunner, t: AppleSubscriptionTransaction): Promise<string | null> {
  const environment = appleLedgerEnvironment(t.environment);
  const earlier = await tx.query<{ user_id: string }>(`select user_id from store_subscription_transactions where store='apple' and environment=$1
    and original_transaction_id=$2 and user_id is not null order by purchase_at desc limit 1`, [environment, t.originalTransactionId]);
  if (earlier.rows[0]) return earlier.rows[0].user_id;
  const owner = await tx.query<{ user_id: string }>(`select s.user_id from creator_subscriptions s where ${APPLE} and s.environment=$1
    and s.store_original_transaction_id=$2 order by s.created_at desc limit 1`, [environment, t.originalTransactionId]);
  return owner.rows[0]?.user_id ?? null;
}
const editLimit = (deps: AppleLedgerDeps, planId: AppleSubscriptionTransaction['planId'], held: number | null): number | null => {
  if (!isEditEligiblePlan(planId)) return null;
  const configured = deps.premiumEditLimit != null && Number.isInteger(deps.premiumEditLimit) && deps.premiumEditLimit >= 30 && deps.premiumEditLimit <= 1000
    ? deps.premiumEditLimit : null;
  return configured != null && held != null ? Math.max(configured, held) : configured ?? held;
};

async function applyInTransaction(tx: SqlRunner, deps: AppleLedgerDeps, t: AppleSubscriptionTransaction, source: AppleApplySource): Promise<AppleApplyOutcome> {
  const now = clock(deps);
  const environment = appleLedgerEnvironment(t.environment);
  // The app may only bring its own member's purchase. Nothing is recorded for anyone else's.
  if (source.kind === 'sync' && t.appAccountToken !== source.userId.toLowerCase()) return { ok: false, code: 'account_mismatch' };
  const seen = await ledgerRow(tx, t.transactionId);
  if (seen && SETTLED.includes(seen.status)) return { ok: true, result: 'duplicate', subscriptionId: seen.subscription_id };

  let userId = source.kind === 'sync' ? source.userId.toLowerCase() : t.appAccountToken ?? await chainUser(tx, t);
  // NO KEY UPDATE, as enrollment takes it: two deliveries of one purchase, or a purchase and a card enrollment, wait here.
  if (userId && !(await tx.query('select id from profiles where id=$1 for no key update', [userId])).rows.length) userId = null;
  if (!userId) {
    await record(tx, t, now, { status: 'unapplied', reason: 'unknown_user' });
    return { ok: false, code: 'unknown_user' };
  }
  const again = await ledgerRow(tx, t.transactionId);
  if (again && SETTLED.includes(again.status)) return { ok: true, result: 'duplicate', subscriptionId: again.subscription_id };

  let open = (await tx.query<AppleRow>(`select * from creator_subscriptions where user_id=$1 and environment=$2
    and status not in ('ended','refunded') for update`, [userId, environment])).rows[0];
  if (open && subscriptionProvider(open) === 'toss') {
    if (!abandonedCardEnrollment(open, now)) {
      await record(tx, t, now, { status: 'unapplied', reason: 'toss_subscription_exists', userId });
      return { ok: false, code: 'subscription_exists' };
    }
    // A card enrollment that never reached the card does not stand in the way of a purchase already paid for.
    await tx.query(`update creator_subscriptions set status='ended',auth_lease_until=null,updated_at=$2 where id=$1`, [open.id, now]);
    open = undefined;
  }
  if (open && open.store_original_transaction_id !== t.originalTransactionId) {
    const running = (await tx.query<PeriodRow>(`select * from creator_subscription_periods where subscription_id=$1 and period_index=$2`,
      [open.id, open.current_period_index])).rows[0];
    if (running && new Date(running.ends_at) > now && ['active', 'past_due'].includes(open.status)) {
      await record(tx, t, now, { status: 'unapplied', reason: 'other_store_subscription', userId });
      return { ok: false, code: 'subscription_exists' };
    }
    // The other chain's period is over (its expiry notice never came): it ends here and this one takes its place.
    await tx.query(`update creator_subscriptions set status='ended',updated_at=$2 where id=$1`, [open.id, now]);
    open = undefined;
  }
  // One store subscription belongs to one member: a chain another account holds is never moved by a purchase.
  const elsewhere = await tx.query(`select s.id from creator_subscriptions s where ${APPLE} and s.environment=$1 and s.store_original_transaction_id=$2
    and s.status not in ('ended','refunded') and s.user_id<>$3`, [environment, t.originalTransactionId, userId]);
  if (elsewhere.rows.length) {
    await record(tx, t, now, { status: 'unapplied', reason: 'chain_other_account', userId });
    return { ok: false, code: 'account_mismatch' };
  }

  if (t.expiresDate.getTime() <= now.getTime()) {
    await record(tx, t, now, { status: 'superseded', userId, subscriptionId: open?.id ?? null });
    return { ok: true, result: 'superseded', subscriptionId: open?.id ?? null };
  }
  // A transaction older than a period this chain already holds arrived late: it grants nothing.
  const later = await tx.query(`select p.id from creator_subscription_periods p join creator_subscriptions s on s.id=p.subscription_id
    where ${APPLE} and s.user_id=$1 and s.environment=$2 and s.store_original_transaction_id=$3 and p.starts_at >= $4 limit 1`,
    [userId, environment, t.originalTransactionId, t.purchaseDate]);
  if (later.rows.length) {
    await record(tx, t, now, { status: 'superseded', userId, subscriptionId: open?.id ?? null });
    return { ok: true, result: 'superseded', subscriptionId: open?.id ?? null };
  }

  const plan = SUBSCRIPTION_PLANS[t.planId];
  const acknowledged = t.planId === 'starter' && source.kind === 'sync' && source.starterImageOnlyAck === true;
  let subscriptionId: string;
  let periodIndex = 0;
  let units = plan.monthlyUnits;
  if (!open) {
    if (source.kind === 'notification' && !source.allowCreate) {
      await record(tx, t, now, { status: 'unapplied', reason: 'sandbox_not_allowed', userId });
      return { ok: false, code: 'sandbox_not_allowed' };
    }
    subscriptionId = randomUUID();
    const locale = source.kind === 'sync' && source.locale === 'en' ? 'en' : 'ko';
    await tx.query(`insert into creator_subscriptions(id,user_id,environment,plan_id,plan_version,amount_krw,monthly_units,premium_edit_limit,
        consent_version,consent_at,locale,customer_key,status,anchor_at,current_period_index,expires_at,created_at,updated_at,
        provider,store_original_transaction_id,store_product_id,store_auto_renew,image_only_ack_at,image_only_ack_version)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'active',$13,0,$14,$10,$10,'apple',$15,$16,true,$17,$18)`,
      [subscriptionId, userId, environment, t.planId, SUBSCRIPTION_PLAN_VERSION, plan.appStoreAmountKrw, plan.monthlyUnits, editLimit(deps, t.planId, null),
        `${APPLE_CONSENT_PREFIX}${SUBSCRIPTION_TERMS_VERSION}`, now, locale, randomUUID(), t.purchaseDate, t.expiresDate,
        t.originalTransactionId, t.productId, acknowledged ? now : null, acknowledged ? `${APPLE_CONSENT_PREFIX}${SUBSCRIPTION_TERMS_VERSION}` : null]);
  } else {
    subscriptionId = open.id;
    const current = (await tx.query<PeriodRow>(`select * from creator_subscription_periods where subscription_id=$1 and period_index=$2 for update`,
      [open.id, open.current_period_index])).rows[0];
    if (current && current.status === 'paid' && t.purchaseDate.getTime() < new Date(current.ends_at).getTime()) {
      // A plan changed mid-period (an upgrade takes effect at once): the period it replaces ends where the new
      // one starts, and the credits it already spent are not granted a second time. Carry forward any deduction
      // already applied to `current` from an earlier mid-period upgrade in the same overlapping chain so stepping
      // Starter -> Creator -> Pro -> Ultra in one cycle never grants more than the top plan's credits.
      await tx.query('update creator_subscription_periods set ends_at=$2 where id=$1', [current.id, t.purchaseDate]);
      const priorPlanUnits = SUBSCRIPTION_PLANS[normalizeSubscriptionPlanId(open.plan_id)].monthlyUnits;
      const priorDeducted = Math.max(0, priorPlanUnits - current.monthly_units);
      units = Math.max(1, plan.monthlyUnits - (priorDeducted + current.consumed_units + current.reserved_units));
    }
    periodIndex = ((await tx.query<{ last: number | null }>('select max(period_index) as last from creator_subscription_periods where subscription_id=$1',
      [open.id])).rows[0]?.last ?? -1) + 1;
  }
  const periodId = randomUUID();
  await tx.query(`insert into creator_subscription_periods(id,subscription_id,period_index,environment,starts_at,ends_at,amount_krw,monthly_units,
      status,paid_at,store_transaction_id) values($1,$2,$3,$4,$5,$6,$7,$8,'paid',$5,$9)`,
    [periodId, subscriptionId, periodIndex, environment, t.purchaseDate, t.expiresDate, plan.appStoreAmountKrw, units, t.transactionId]);
  if (open) {
    // A newer purchase than the last renewal-status word means the store is renewing this chain again.
    const renewing = !open.store_status_signed_at || new Date(open.store_status_signed_at).getTime() <= t.signedDate.getTime();
    await tx.query(`update creator_subscriptions set plan_id=$2,plan_version=$3,amount_krw=$4,monthly_units=$5,premium_edit_limit=$6,
        current_period_index=$7,store_product_id=$8,status='active',updated_at=$9,
        store_auto_renew=case when $10 then true else store_auto_renew end,
        cancel_at_period_end=case when $10 then false else cancel_at_period_end end,
        canceled_at=case when $10 then null else canceled_at end,
        image_only_ack_at=coalesce(image_only_ack_at,$11),image_only_ack_version=coalesce(image_only_ack_version,$12)
      where id=$1`,
      [open.id, t.planId, SUBSCRIPTION_PLAN_VERSION, plan.appStoreAmountKrw, plan.monthlyUnits, editLimit(deps, t.planId, open.premium_edit_limit),
        periodIndex, t.productId, now, renewing, acknowledged ? now : null, acknowledged ? `${APPLE_CONSENT_PREFIX}${SUBSCRIPTION_TERMS_VERSION}` : null]);
  }
  await record(tx, t, now, { status: 'applied', userId, subscriptionId, periodId });
  return { ok: true, result: 'applied', subscriptionId };
}

/** One verified purchase → one paid period (or nothing, if it was seen before or arrived too late). */
export async function applyAppleTransaction(deps: AppleLedgerDeps, transaction: AppleSubscriptionTransaction, source: AppleApplySource): Promise<AppleApplyOutcome> {
  return deps.sql.transaction(tx => applyInTransaction(tx, deps, transaction, source));
}

export type AppleSyncResult =
  | { ok: true; environment: BillingEnvironment; applied: Array<{ transactionId: string; result: 'applied' | 'duplicate' | 'superseded' }> }
  | { ok: false; code: 'bad_request' | 'invalid_receipt' | 'account_mismatch' | 'subscription_exists' | 'sign_in_required' };

/**
 * What the app sends after a purchase, a restore, or coming back to the foreground: up to ten signed
 * transactions. Every one is verified and checked before the first is applied, so a batch with one bad
 * member changes nothing. The app finishes a transaction with the store only after this answers `ok`.
 */
export async function syncAppleTransactions(deps: AppleLedgerDeps, viewer: Viewer,
  input: { signedTransactions: unknown; starterImageOnlyAck?: boolean }): Promise<AppleSyncResult> {
  if (!viewer.userId) return { ok: false, code: 'sign_in_required' };
  const env = deps.env ?? process.env;
  const signed = input.signedTransactions;
  if (!Array.isArray(signed) || signed.length < 1 || signed.length > 10 || signed.some(entry => typeof entry !== 'string')) return { ok: false, code: 'bad_request' };
  const now = clock(deps);
  const transactions = new Map<string, AppleSubscriptionTransaction>();
  for (const compact of signed as string[]) {
    const verified = verifyAppleJws(compact, { now, ...deps.jws });
    if (!verified.ok) return { ok: false, code: 'invalid_receipt' };
    const transaction = assertSubscriptionTransaction(verified.payload, { bundleId: expectedAppleBundleId(env) });
    if (!transaction) return { ok: false, code: 'invalid_receipt' };
    if (transaction.environment === 'Sandbox' && !appleSandboxAccepted(viewer, env)) return { ok: false, code: 'invalid_receipt' };
    transactions.set(transaction.transactionId, transaction);
  }
  const ordered = [...transactions.values()].sort((a, b) => a.purchaseDate.getTime() - b.purchaseDate.getTime());
  if (ordered.some(transaction => transaction.appAccountToken !== viewer.userId!.toLowerCase())) return { ok: false, code: 'account_mismatch' };
  const applied: Array<{ transactionId: string; result: 'applied' | 'duplicate' | 'superseded' }> = [];
  for (const transaction of ordered) {
    const outcome = await applyAppleTransaction(deps, transaction, { kind: 'sync', userId: viewer.userId, locale: viewer.locale,
      ...(input.starterImageOnlyAck === true ? { starterImageOnlyAck: true } : {}) });
    if (!outcome.ok) return { ok: false, code: outcome.code === 'unknown_user' ? 'sign_in_required' : outcome.code === 'sandbox_not_allowed' ? 'invalid_receipt' : outcome.code };
    applied.push({ transactionId: transaction.transactionId, result: outcome.result });
  }
  return { ok: true, environment: appleLedgerEnvironment(ordered[ordered.length - 1]!.environment), applied };
}

export type AppleNotificationOutcome =
  | { status: 200; result: 'processed' | 'duplicate' | 'ignored' }
  | { status: 400; code: 'invalid_receipt' };
type Handled = { status: 'processed' | 'ignored'; note?: string };

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const token = (value: unknown, max: number): string | null => typeof value === 'string' && value.length > 0 && value.length <= max && !/\s/.test(value) ? value : null;

async function chainSubscription(tx: SqlRunner, environment: BillingEnvironment, originalTransactionId: string): Promise<AppleRow | undefined> {
  return (await tx.query<AppleRow>(`select s.* from creator_subscriptions s where ${APPLE} and s.environment=$1 and s.store_original_transaction_id=$2
    and s.status not in ('ended','refunded') for update`, [environment, originalTransactionId])).rows[0];
}
const currentPeriod = async (tx: SqlRunner, s: SubscriptionRow) =>
  (await tx.query<PeriodRow & { store_transaction_id: string | null }>(`select * from creator_subscription_periods where subscription_id=$1 and period_index=$2 for update`,
    [s.id, s.current_period_index])).rows[0];

async function handle(tx: SqlRunner, deps: AppleLedgerDeps, n: {
  type: string; subtype: string | null; environment: BillingEnvironment; signedAt: Date; allowCreate: boolean;
  transaction: AppleSubscriptionTransaction | null; originalTransactionId: string | null; autoRenew: boolean | null;
}): Promise<Handled> {
  const now = clock(deps);
  const t = n.transaction;
  const apply = async (): Promise<Handled> => {
    if (!t || t.revocationDate) return { status: 'ignored', note: 'no_transaction' };
    const outcome = await applyInTransaction(tx, deps, t, { kind: 'notification', allowCreate: n.allowCreate });
    return outcome.ok ? { status: 'processed', note: outcome.result } : { status: 'processed', note: outcome.code };
  };
  switch (n.type) {
    case 'SUBSCRIBED': case 'DID_RENEW': case 'OFFER_REDEEMED':
      return apply();
    case 'DID_CHANGE_RENEWAL_PREF':
      // A downgrade takes effect at the next renewal, and that renewal's own transaction carries it.
      return n.subtype === 'UPGRADE' ? apply() : { status: 'ignored', note: 'next_renewal' };
    case 'DID_CHANGE_RENEWAL_STATUS': {
      if (!n.originalTransactionId || n.autoRenew === null) return { status: 'ignored', note: 'no_status' };
      const s = await chainSubscription(tx, n.environment, n.originalTransactionId);
      if (!s) return { status: 'ignored', note: 'no_subscription' };
      // Notifications can arrive out of order: only a word newer than the last one recorded changes the switch.
      if (s.store_status_signed_at && new Date(s.store_status_signed_at).getTime() >= n.signedAt.getTime()) return { status: 'ignored', note: 'stale' };
      await tx.query(`update creator_subscriptions set store_auto_renew=$2,cancel_at_period_end=$3,
        canceled_at=case when $3 then coalesce(canceled_at,$4) else null end,store_status_signed_at=$5,updated_at=$4 where id=$1`,
        [s.id, n.autoRenew, !n.autoRenew, now, n.signedAt]);
      return { status: 'processed' };
    }
    case 'DID_FAIL_TO_RENEW': case 'EXPIRED': case 'GRACE_PERIOD_EXPIRED': case 'REVOKE': {
      if (!n.originalTransactionId) return { status: 'ignored', note: 'no_transaction' };
      const s = await chainSubscription(tx, n.environment, n.originalTransactionId);
      if (!s) return { status: 'ignored', note: 'no_subscription' };
      const p = await currentPeriod(tx, s);
      // The notice is about the transaction it names. If the chain already holds a newer period, it is old news.
      if (t ? p?.store_transaction_id !== t.transactionId : !p || new Date(p.ends_at).getTime() > now.getTime()) return { status: 'ignored', note: 'stale' };
      if (n.type === 'DID_FAIL_TO_RENEW') {
        // Access runs to the end of the paid period either way; this only marks the renewal as failing.
        await tx.query(`update creator_subscriptions set status='past_due',updated_at=$2 where id=$1 and status='active'`, [s.id, now]);
        return { status: 'processed' };
      }
      await tx.query(`update creator_subscriptions set status='ended',updated_at=$2 where id=$1`, [s.id, now]);
      if (t && n.type === 'REVOKE') await record(tx, t, now, { status: 'revoked', userId: s.user_id, subscriptionId: s.id, periodId: p?.id ?? null });
      return { status: 'processed' };
    }
    case 'REFUND': {
      if (!t) return { status: 'ignored', note: 'no_transaction' };
      const paid = (await tx.query<{ id: string; subscription_id: string }>('select id,subscription_id from creator_subscription_periods where store_transaction_id=$1 and environment=$2',
        [t.transactionId, n.environment])).rows[0];
      if (!paid) {
        // Never applied here. Recorded as refunded so a later delivery of the purchase grants nothing.
        await record(tx, t, now, { status: 'refunded', userId: t.appAccountToken ?? await chainUser(tx, t) });
        return { status: 'processed', note: 'not_applied' };
      }
      const s = (await tx.query<AppleRow>('select * from creator_subscriptions where id=$1 for update', [paid.subscription_id])).rows[0];
      const p = (await tx.query<PeriodRow>('select * from creator_subscription_periods where id=$1 for update', [paid.id])).rows[0];
      if (!s || !p) return { status: 'ignored', note: 'no_subscription' };
      await tx.query(`update creator_subscription_periods set status='refunded',refunded_at=coalesce(refunded_at,$2) where id=$1`, [p.id, now]);
      if (s.current_period_index === p.period_index && !['ended', 'refunded'].includes(s.status))
        await tx.query(`update creator_subscriptions set status='refunded',updated_at=$2 where id=$1`, [s.id, now]);
      await record(tx, t, now, { status: 'refunded', userId: s.user_id, subscriptionId: s.id, periodId: p.id });
      return { status: 'processed' };
    }
    default:
      // REFUND_REVERSED, CONSUMPTION_REQUEST, PRICE_INCREASE, RENEWAL_EXTENDED, TEST and anything new: kept on record only.
      return { status: 'ignored', note: 'recorded_only' };
  }
}

/**
 * App Store Server Notifications V2. The signed envelope is the only authentication: there is no session and
 * no origin to check. The envelope and each signed part inside it are verified separately before anything is
 * read. Answers: 200 = taken (processed, seen before, or kept on record only), 400 = not Apple's or not ours.
 * A database failure throws, so the route answers 500 and the store sends the notification again.
 */
export async function processAppleNotification(deps: AppleLedgerDeps, signedPayload: unknown): Promise<AppleNotificationOutcome> {
  const invalid: AppleNotificationOutcome = { status: 400, code: 'invalid_receipt' };
  const env = deps.env ?? process.env;
  const now = clock(deps);
  const outer = verifyAppleJws(signedPayload, { now, maxBytes: APPLE_NOTIFICATION_MAX_BYTES, ...deps.jws });
  if (!outer.ok || typeof signedPayload !== 'string') return invalid;
  const uuid = token(outer.payload.notificationUUID, 100);
  const type = token(outer.payload.notificationType, 60);
  const subtype = outer.payload.subtype === undefined || outer.payload.subtype === null ? null : token(outer.payload.subtype, 60);
  const data = outer.payload.data;
  if (!uuid || !type || (outer.payload.subtype != null && !subtype)) return invalid;
  // A notice with no `data` (a summary, an external-purchase token) is not about a subscription of ours.
  const bundleId = expectedAppleBundleId(env);
  let storeEnvironment: 'Production' | 'Sandbox' | null = null;
  let transaction: AppleSubscriptionTransaction | null = null;
  let renewalOriginal: string | null = null;
  let autoRenew: boolean | null = subtype === 'AUTO_RENEW_ENABLED' ? true : subtype === 'AUTO_RENEW_DISABLED' ? false : null;
  let foreign = false;
  if (isRecord(data)) {
    if (data.bundleId !== bundleId || (data.environment !== 'Production' && data.environment !== 'Sandbox')) return invalid;
    storeEnvironment = data.environment;
    // The numeric app id is present for apps downloaded from the store; Sandbox notices do not carry it.
    const appId = env.APPLE_APP_ID?.trim();
    if (appId && storeEnvironment === 'Production' && String(data.appAppleId ?? '') !== appId) return invalid;
    if (data.signedTransactionInfo !== undefined) {
      const inner = verifyAppleJws(data.signedTransactionInfo, { now, ...deps.jws });
      if (!inner.ok) return invalid;
      if (inner.payload.bundleId !== bundleId || inner.payload.environment !== storeEnvironment) return invalid;
      transaction = assertSubscriptionTransaction(inner.payload, { bundleId, allowRevoked: true, requireAccountToken: false });
      // Signed by Apple for this app, but not one of the monthly plans (a credit pack, a shared purchase): on record only.
      if (!transaction) foreign = true;
    }
    if (data.signedRenewalInfo !== undefined) {
      const inner = verifyAppleJws(data.signedRenewalInfo, { now, ...deps.jws });
      if (!inner.ok) return invalid;
      if (inner.payload.environment !== undefined && inner.payload.environment !== storeEnvironment) return invalid;
      renewalOriginal = token(inner.payload.originalTransactionId, 160);
      if (inner.payload.autoRenewStatus === 1 || inner.payload.autoRenewStatus === 0) autoRenew = inner.payload.autoRenewStatus === 1;
    }
  }
  const originalTransactionId = transaction?.originalTransactionId ?? renewalOriginal;
  if (transaction && renewalOriginal && transaction.originalTransactionId !== renewalOriginal) return invalid;
  // On the production deployment a Sandbox notice is taken only while the review switch is on, and even then
  // it never opens a subscription: it moves a chain a QA viewer's own purchase opened.
  const production = env.VERCEL_ENV === 'production';
  const sandboxRefused = storeEnvironment === 'Sandbox' && production && env.APPLE_IAP_ALLOW_SANDBOX !== 'on';
  const allowCreate = storeEnvironment === 'Production' || !production;
  const digest = createHash('sha256').update(signedPayload).digest('hex');
  try {
    return await deps.sql.transaction(async (tx): Promise<AppleNotificationOutcome> => {
      await tx.query(`insert into store_server_notifications(notification_uuid,store,notification_type,subtype,environment,original_transaction_id,
          transaction_id,signed_at,payload_sha256,received_at)
        values($1,'apple',$2,$3,$4,$5,$6,$7,$8,$9) on conflict (notification_uuid) do nothing`,
        [uuid, type, subtype, storeEnvironment, originalTransactionId, transaction?.transactionId ?? null, outer.signedAt, digest, now]);
      const seen = (await tx.query<{ status: string }>('select status from store_server_notifications where notification_uuid=$1 for update', [uuid])).rows[0];
      if (!seen || seen.status === 'processed' || seen.status === 'ignored') return { status: 200, result: 'duplicate' };
      const handled: Handled = !storeEnvironment || foreign ? { status: 'ignored', note: 'recorded_only' }
        : sandboxRefused ? { status: 'ignored', note: 'sandbox_not_allowed' }
          : await handle(tx, deps, { type, subtype, environment: appleLedgerEnvironment(storeEnvironment), signedAt: outer.signedAt, allowCreate,
            transaction, originalTransactionId, autoRenew });
      await tx.query(`update store_server_notifications set status=$2,attempts=attempts+1,failure_code=$3,processed_at=$4 where notification_uuid=$1`,
        [uuid, handled.status, handled.note ?? null, now]);
      return { status: 200, result: handled.status };
    });
  } catch (error) {
    // The transaction rolled back, so nothing about this delivery is on record yet. Note the failed attempt
    // (best effort) and let the caller answer 500: the store delivers it again.
    try {
      await deps.sql.query(`insert into store_server_notifications(notification_uuid,store,notification_type,subtype,environment,original_transaction_id,
          transaction_id,signed_at,payload_sha256,received_at,status,attempts,failure_code)
        values($1,'apple',$2,$3,$4,$5,$6,$7,$8,$9,'failed',1,'processing_failed')
        on conflict (notification_uuid) do update set status='failed',attempts=store_server_notifications.attempts+1,failure_code='processing_failed'
        where store_server_notifications.status not in ('processed','ignored')`,
        [uuid, type, subtype, storeEnvironment, originalTransactionId, transaction?.transactionId ?? null, outer.signedAt, digest, now]);
    } catch { /* The delivery will come again either way. */ }
    throw error;
  }
}

/**
 * Maintenance, no network call: a store subscription whose paid period ended 48 hours ago and that is still
 * marked in use lost its expiry notice somewhere. Access already stopped with the period; this only closes the row.
 */
export async function closeExpiredAppleSubscriptions(sql: SqlRunner, now = new Date()): Promise<number> {
  if (!await subscriptionTablesExist(sql, 'creator_subscriptions', 'creator_subscription_periods')) return 0;
  const { rows } = await sql.query<{ id: string }>(`update creator_subscriptions s set status='ended',updated_at=$1
    where ${APPLE} and s.status in ('active','past_due')
      and exists(select 1 from creator_subscription_periods p where p.subscription_id=s.id and p.period_index=s.current_period_index and p.ends_at < $2)
    returning s.id`, [now, new Date(now.getTime() - APPLE_CLOSE_AFTER_MS)]);
  return rows.length;
}
