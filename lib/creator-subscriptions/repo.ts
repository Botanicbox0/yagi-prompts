import type { SqlRunner } from '@/lib/db/sql-runner';
import { normalizeSubscriptionPlanId, planAllowsVideo } from './plans';
import type { BillingEnvironment, SubscriptionProvider, SubscriptionRow, PeriodRow, SubscriptionSummary } from './types';

export const SUBSCRIPTION_SCHEMA_VERSION = '0042-0127-v1';
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const iso = (value: string | Date | null) => value === null ? null : new Date(value).toISOString();
export async function loadSubscription(sql: SqlRunner, id: string, lock = false): Promise<SubscriptionRow | null> {
  if (!UUID.test(id)) return null;
  return (await sql.query<SubscriptionRow>(`select * from creator_subscriptions where id=$1${lock ? ' for update' : ''}`, [id])).rows[0] ?? null;
}
/** Postgres resolves names while parsing, so a statement cannot guard itself, and pg-pool discards
 * the connection of any statement that fails. Ask the catalog first: it answers instead of failing.
 */
export async function subscriptionTablesExist(sql: SqlRunner, ...tables: string[]): Promise<boolean> {
  const { rows } = await sql.query<{ present: boolean }>(`select bool_and(to_regclass('public.'||needed.name) is not null) as present
    from unnest($1::text[]) needed(name)`, [tables]);
  return rows[0]?.present === true;
}
/** SQLSTATE class 42: Postgres read the statement and this schema cannot serve it (missing column,
 * missing role, no privilege). A pool timeout or dropped connection says nothing about the schema.
 */
export function isSubscriptionSchemaError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code.startsWith('42');
}
/** Small read-only probe: core columns + enabled RLS + browser privilege revocation. */
export async function subscriptionSchemaReady(sql: SqlRunner): Promise<boolean> {
  try {
    if (!await subscriptionTablesExist(sql, 'creator_subscriptions', 'creator_subscription_periods', 'creator_subscription_usage', 'creator_subscription_key_cleanup')) return false;
    await sql.query(`select s.billing_key_ciphertext,s.premium_edit_limit,p.reserved_units,u.render_ref from creator_subscriptions s
      left join creator_subscription_periods p on p.subscription_id=s.id
      left join creator_subscription_usage u on u.period_id=p.id where false`);
    await sql.query('select encrypted_key from creator_subscription_key_cleanup where false');
    const { rows } = await sql.query<{ ready: boolean }>(`select count(*)=4 and bool_and(c.relrowsecurity and c.relforcerowsecurity)
      and bool_and(not has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE')
        and not has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE')
        and not has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE')
        and not has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE')
        and not exists(select 1 from pg_policy policy where policy.polrelid=c.oid)
        and has_table_privilege('service_role',c.oid,'SELECT')
        and has_table_privilege('service_role',c.oid,'INSERT')
        and has_table_privilege('service_role',c.oid,'UPDATE')) as ready
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname in ('creator_subscriptions','creator_subscription_periods','creator_subscription_usage','creator_subscription_key_cleanup')`);
    return rows[0]?.ready === true;
  } catch (err) {
    if (isSubscriptionSchemaError(err)) return false;
    throw err;
  }
}
const PRIVATE_TABLE_POSTURE = `bool_and(c.relrowsecurity and c.relforcerowsecurity)
      and bool_and(not has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE')
        and not has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE')
        and not has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE')
        and not has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE')
        and not exists(select 1 from pg_policy policy where policy.polrelid=c.oid)
        and has_table_privilege('service_role',c.oid,'SELECT')
        and has_table_privilege('service_role',c.oid,'INSERT')
        and has_table_privilege('service_role',c.oid,'UPDATE'))`;
/** Asks the catalog, so a database before a migration answers `false` instead of failing a statement. */
export async function subscriptionColumnsExist(sql: SqlRunner, table: string, ...columns: string[]): Promise<boolean> {
  const { rows } = await sql.query<{ n: number }>(`select count(*)::int as n from information_schema.columns
    where table_schema='public' and table_name=$1 and column_name=any($2::text[])`, [table, columns]);
  return rows[0]?.n === columns.length;
}
async function privateTablesReady(sql: SqlRunner, tables: string[]): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(`select count(*)=$2::int and ${PRIVATE_TABLE_POSTURE} as ready
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname=any($1::text[])`, [tables, tables.length]);
  return rows[0]?.ready === true;
}
/**
 * 0227/0228 — the paid plan upgrade's ledger. Separate from `subscriptionSchemaReady` (whose four-table
 * check is untouched), so a deployment ahead of the migration keeps the upgrade closed (`unavailable`)
 * and everything else as it was.
 */
export async function planChangeSchemaReady(sql: SqlRunner): Promise<boolean> {
  try {
    if (!await subscriptionTablesExist(sql, 'creator_subscriptions', 'creator_subscription_periods', 'creator_subscription_plan_changes')) return false;
    if (!await subscriptionColumnsExist(sql, 'creator_subscriptions', 'provider', 'image_only_ack_at', 'image_only_ack_version', 'anchor_period_index', 'scheduled_plan_id', 'scheduled_plan_at', 'scheduled_image_only_ack_at', 'scheduled_image_only_ack_version')) return false;
    if (!await subscriptionColumnsExist(sql, 'creator_subscription_periods', 'plan_change_id')) return false;
    if (!await subscriptionColumnsExist(sql, 'creator_subscription_plan_changes', 'request_id', 'units_delta', 'new_monthly_units', 'lease_until', 'payment_key', 'prorated_credit_krw', 'remaining_days', 'total_days', 'new_period_starts_at', 'new_period_ends_at')) return false;
    return await privateTablesReady(sql, ['creator_subscription_plan_changes']);
  } catch (err) {
    if (isSubscriptionSchemaError(err)) return false;
    throw err;
  }
}
/** 0227/0228 — the App Store subscription ledger: the provider columns and the two store tables, server only. */
export async function storeSubscriptionSchemaReady(sql: SqlRunner): Promise<boolean> {
  try {
    if (!await subscriptionTablesExist(sql, 'creator_subscriptions', 'creator_subscription_periods', 'store_subscription_transactions', 'store_server_notifications')) return false;
    if (!await subscriptionColumnsExist(sql, 'creator_subscriptions', 'provider', 'store_original_transaction_id', 'store_product_id', 'store_auto_renew', 'store_status_signed_at')) return false;
    if (!await subscriptionColumnsExist(sql, 'creator_subscription_periods', 'store_transaction_id')) return false;
    return await privateTablesReady(sql, ['store_subscription_transactions', 'store_server_notifications']);
  } catch (err) {
    if (isSubscriptionSchemaError(err)) return false;
    throw err;
  }
}
/** A row read before 0227 has no `provider`: it was paid by card. */
export function subscriptionProvider(s: Pick<SubscriptionRow, 'provider'>): SubscriptionProvider {
  return s.provider ?? 'toss';
}
export async function getSubscriptionSummary(sql: SqlRunner, userId: string,
  options: { environment?: BillingEnvironment; now?: Date; subscriptionId?: string } = {}): Promise<SubscriptionSummary | null> {
  if (!UUID.test(userId) || (options.subscriptionId !== undefined && !UUID.test(options.subscriptionId))) return null;
  // Rejects, not null: /account and /api/renders/access treat a failed read differently from no subscription.
  if (!await subscriptionTablesExist(sql, 'creator_subscriptions')) throw new Error('subscription_tables_missing');
  const { rows } = await sql.query<SubscriptionRow>(`select * from creator_subscriptions where user_id=$1 and environment=$2
    and ($3::uuid is null or id=$3)
    order by case when status not in ('ended','refunded') then 0 else 1 end, created_at desc limit 1`, [userId, options.environment ?? 'live',options.subscriptionId ?? null]);
  const s = rows[0];
  if (!s) return null;
  const p = (await sql.query<PeriodRow>('select * from creator_subscription_periods where subscription_id=$1 and period_index=$2', [s.id, s.current_period_index])).rows[0];
  const now = options.now ?? new Date();
  const hasAccess = ['active','past_due'].includes(s.status) && p?.status === 'paid' && new Date(p.starts_at) <= now && new Date(p.ends_at) > now;
  const monthlyCredits = p ? p.monthly_units : s.monthly_units;
  const usedCredits = p ? p.reserved_units + p.consumed_units : 0;
  const used = monthlyCredits > 0 ? usedCredits / monthlyCredits * 100 : 0;
  const provider = subscriptionProvider(s);
  // The App Store renews at the end of the period it sold; a card row keeps its own next payment date.
  const nextBillingAt = provider === 'apple'
    ? (s.store_auto_renew && ['active','past_due'].includes(s.status) ? iso(p?.ends_at ?? null) : null)
    : iso(s.next_billing_at);
  return {
    id: s.id,
    planId: normalizeSubscriptionPlanId(s.plan_id),
    status: s.status,
    environment: s.environment,
    cancelAtPeriodEnd: s.cancel_at_period_end,
    periodStart: iso(p?.starts_at ?? null),
    periodEnd: iso(p?.ends_at ?? null),
    nextBillingAt: s.cancel_at_period_end ? null : nextBillingAt,
    remainingPercent: hasAccess ? Math.max(0, 100 - used) : 0,
    usedPercent: used,
    hasAccess: !!hasAccess,
    monthlyCredits,
    remainingCredits: hasAccess ? Math.max(0, monthlyCredits - usedCredits) : 0,
    usedCredits,
    allowsVideo: planAllowsVideo(s.plan_id),
    scheduledPlanId: s.scheduled_plan_id ? normalizeSubscriptionPlanId(s.scheduled_plan_id) : null,
    scheduledPlanAt: iso(s.scheduled_plan_at ?? null),
    provider,
  };
}
/** Whether the plan-change ledger exists at all (0227). Code that only reads it asks this first, so a
 * database before the migration answers "no upgrades" instead of failing a statement. */
export async function planChangeTablePresent(sql: SqlRunner): Promise<boolean> {
  return subscriptionTablesExist(sql, 'creator_subscription_plan_changes');
}
/** SQL: "this row is paid by card". Reads through `to_jsonb`, so it also parses before 0227 added the column. */
export const TOSS_ROW = (alias: string) => `coalesce(to_jsonb(${alias})->>'provider','toss')='toss'`;

/** Display estimate against this member's stored contract, never today's pricing-model capacity. */
export async function getSubscriptionUsePercent(sql: SqlRunner, userId: string, environment: BillingEnvironment, units: number): Promise<number | null> {
  if (!UUID.test(userId) || !Number.isSafeInteger(units) || units <= 0) return null;
  const { rows } = await sql.query<{ monthly_units: number }>(`select p.monthly_units from creator_subscriptions s
    join creator_subscription_periods p on p.subscription_id=s.id and p.period_index=s.current_period_index
    where s.user_id=$1 and s.environment=$2 and s.status in ('active','past_due') and p.status='paid'
    order by s.created_at desc limit 1`, [userId, environment]);
  const capacity = Number(rows[0]?.monthly_units);
  return Number.isSafeInteger(capacity) && capacity > 0 ? units / capacity * 100 : null;
}
