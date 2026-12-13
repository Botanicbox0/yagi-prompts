import type { SqlRunner } from "@/lib/db/sql-runner";
import type { RenderStatus } from "@/lib/renders/repo";
import { tossKeyKind } from "@/lib/flags";

/**
 * The render board and the payment check (docs/ADMIN.md §7.1–7.2). READ-ONLY: every statement is a
 * select. Retrying a render or re-sending its email changes the render's life and can cross the
 * Toss refund of the same order, so neither exists here until the founder and the Director open
 * them (docs/ADMIN.md §8).
 *
 * What the board never reads: e-mail, photos, result and input storage keys, share tokens. A person
 * appears as the first eight characters of the account id.
 */

export const RENDER_STATUSES: readonly RenderStatus[] = ["failed", "held", "queued", "running", "succeeded"];
export const RENDER_MEDIA = ["video", "image"] as const;
export type RenderMediumFilter = (typeof RENDER_MEDIA)[number];
export const RENDER_ERROR_GROUPS = ["face", "provider", "timeout", "other"] as const;
export type RenderErrorGroup = (typeof RENDER_ERROR_GROUPS)[number];
export const RENDER_PAGE_SIZE = 50;

export const PAYMENT_STATUS_FILTERS = [
  "all",
  "manual",
  "paid",
  "refund_pending",
  "refunded",
  "failed",
  "pending",
] as const;
export type PaymentStatusFilter = (typeof PAYMENT_STATUS_FILTERS)[number];
export const PAYMENT_PAGE_SIZE = 50;

/** Who the render was for, read from the table that holds its reason to exist. */
export type RenderKind = "payment" | "brand" | "campaign" | "reward" | "other";

/** Tables a render can belong to, newest feature last. Each is checked before it is joined. */
const KIND_TABLES: ReadonlyArray<{ kind: Exclude<RenderKind, "other">; table: string }> = [
  { kind: "payment", table: "billing_payments" },
  { kind: "brand", table: "brand_production_reservations" },
  { kind: "campaign", table: "campaign_render_jobs" },
  { kind: "reward", table: "platform_redemptions" },
];

export interface RenderBoardFilter {
  status: RenderStatus | null;
  medium: RenderMediumFilter | null;
  errorGroup: RenderErrorGroup | null;
  /** Template slug fragment, or the start of a render id. */
  query: string;
  page: number;
}

export interface RenderBoardRow {
  id: string;
  userId: string;
  userDisplayName: string | null;
  templateId: string;
  templateSlug: string;
  templateTitle: string | null;
  templateTitleKo: string | null;
  medium: string;
  engine: string;
  aspect: string;
  resolution: string | null;
  status: RenderStatus;
  attempts: number;
  errorCode: string | null;
  errorMessage: string | null;
  costUsd: number | null;
  notifyStatus: string;
  paymentId: string | null;
  paymentAmountKrw: number | null;
  paymentStatus: string | null;
  paymentFailure: string | null;
  feedbackStatus: string | null;
  kind: RenderKind;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface PaymentLedgerFilter {
  environment: PaymentEnvironmentBucket;
  defaultEnvironment: PaymentEnvironmentBucket;
  status: PaymentStatusFilter;
  query: string;
  page: number;
}

export interface PaymentLedgerRow {
  id: string;
  userId: string | null;
  userDisplayName: string | null;
  environment: PaymentEnvironment;
  orderName: string;
  templateSlug: string | null;
  amountKrw: number;
  status: string;
  failureCode: string | null;
  isManual: boolean;
  hasPaymentKey: boolean;
  refundAttempts: number | null;
  fulfilAttempts: number | null;
  renderId: string | null;
  renderStatus: string | null;
  renderCostUsd: number | null;
  createdAt: string;
  approvedAt: string | null;
  refundedAt: string | null;
  updatedAt: string;
}

export interface PaymentLedgerSummary {
  paidCount: number;
  paidAmountKrw: number;
  recent7dPaidCount: number;
  recent7dPaidAmountKrw: number;
  refundedCount: number;
  refundedAmountKrw: number;
  manualCount: number;
}

export interface PaymentLedger {
  rows: PaymentLedgerRow[];
  total: number;
  byStatus: Record<PaymentStatusFilter, number>;
  byEnvironment: Record<PaymentEnvironmentBucket, number>;
  summary: PaymentLedgerSummary;
}

export interface RenderBoardSummary {
  recent: number;
  failed: number;
  costUsd: number;
  recentPaidKrw: number;
  held: number;
  queued: number;
  running: number;
}

export interface RecheckCandidateRow {
  id: string;
  environment: PaymentEnvironment;
  orderName: string;
  templateSlug: string | null;
  amountKrw: number;
  status: string;
  failureCode: string | null;
  isManual: boolean;
  renderStatus: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RenderBoard {
  rows: RenderBoardRow[];
  /** Rows matching the filter, across every page. */
  total: number;
  /** Every render by status, for the filter pills. */
  byStatus: Record<RenderStatus, number>;
  summary: RenderBoardSummary;
}

export type PaymentEnvironment = "live" | "test" | "fake";
export type PaymentEnvironmentBucket = "live" | "test";

export interface RenderPayment {
  id: string;
  environment: PaymentEnvironment;
  status: string;
  failureCode: string | null;
  amountKrw: number;
  approvedAt: string | null;
  refundedAt: string | null;
  refundAttempts: number | null;
  fulfilAttempts: number | null;
}

export interface RenderDetail extends RenderBoardRow {
  provider: string | null;
  providerTaskId: string | null;
  costSource: string | null;
  resultBytes: number | null;
  notifyChannel: string;
  notifyAttempts: number;
  notifiedAt: string | null;
  claimedAt: string | null;
  finishingAt: string | null;
  updatedAt: string;
  payment: RenderPayment | null;
  feedbackReason: string | null;
  feedbackAt: string | null;
}

export interface ManualPayment {
  id: string;
  userId: string | null;
  environment: PaymentEnvironment;
  orderName: string;
  templateSlug: string | null;
  amountKrw: number;
  status: string;
  failureCode: "refund_manual" | "partial_balance" | "fulfil_manual";
  refundAttempts: number | null;
  fulfilAttempts: number | null;
  renderId: string | null;
  renderStatus: string | null;
  createdAt: string;
  approvedAt: string | null;
  updatedAt: string;
}

function iso(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

async function presentTables(sql: SqlRunner, names: readonly string[]): Promise<Set<string>> {
  const { rows } = await sql.query<{ name: string }>(
    "select name from unnest($1::text[]) as name where to_regclass('public.' || name) is not null",
    [names],
  );
  return new Set(rows.map((row) => row.name));
}

/** `case … end` naming the table a render belongs to, built from the tables that exist. */
async function kindExpression(sql: SqlRunner): Promise<string> {
  const present = await presentTables(sql, KIND_TABLES.map((entry) => entry.table));
  const arms = KIND_TABLES.filter((entry) => present.has(entry.table)).map(
    (entry) => `when exists (select 1 from ${entry.table} k where k.render_id = j.id) then '${entry.kind}'`,
  );
  return arms.length === 0 ? "'other'" : `case ${arms.join(" ")} else 'other' end`;
}

const ROW_COLUMNS = `
  j.id, j.user_id, nullif(btrim(pr.display_name), '') as user_display_name,
  j.template_id, j.template_slug, j.medium, j.engine, j.aspect, j.resolution, j.status,
  j.attempts, j.error_code, j.error_message, j.cost_usd, j.notify_status, j.created_at, j.started_at,
  j.finished_at, pi.title as template_title, pi.title_ko as template_title_ko,
  p.id as payment_id, p.amount_krw as payment_amount_krw,
  p.status as payment_status, p.failure_code as payment_failure, fb.status as feedback_status`;

const ROW_JOINS = `
  from render_jobs j
  left join profiles pr on pr.id = j.user_id
  left join prompt_items pi on pi.id = j.template_id
  left join billing_payments p on p.render_id = j.id
  left join render_feedback fb on fb.render_id = j.id`;

type RawRow = Record<string, unknown>;

function safeDisplayName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("@")) return null;
  return trimmed;
}

function toRow(raw: RawRow): RenderBoardRow {
  return {
    id: String(raw.id),
    userId: String(raw.user_id),
    userDisplayName: safeDisplayName(raw.user_display_name),
    templateId: String(raw.template_id),
    templateSlug: String(raw.template_slug),
    templateTitle: (raw.template_title as string | null) ?? null,
    templateTitleKo: (raw.template_title_ko as string | null) ?? null,
    medium: String(raw.medium),
    engine: String(raw.engine),
    aspect: String(raw.aspect),
    resolution: (raw.resolution as string | null) ?? null,
    status: raw.status as RenderStatus,
    attempts: Number(raw.attempts ?? 0),
    errorCode: (raw.error_code as string | null) ?? null,
    errorMessage: (raw.error_message as string | null) ?? null,
    costUsd: num(raw.cost_usd),
    notifyStatus: String(raw.notify_status),
    paymentId: (raw.payment_id as string | null) ?? null,
    paymentAmountKrw: num(raw.payment_amount_krw),
    paymentStatus: (raw.payment_status as string | null) ?? null,
    paymentFailure: (raw.payment_failure as string | null) ?? null,
    feedbackStatus: (raw.feedback_status as string | null) ?? null,
    kind: (raw.kind as RenderKind | null) ?? "other",
    createdAt: iso(raw.created_at) ?? "",
    startedAt: iso(raw.started_at),
    finishedAt: iso(raw.finished_at),
  };
}

const FACE_ERROR_SQL =
  "lower(coalesce(j.error_code, '')) in ('face_check_failed', 'face_rejected', 'liveness_required', 'no_face_detected')";
const TIMEOUT_ERROR_SQL =
  "(lower(coalesce(j.error_code, '')) like '%timeout%' or lower(coalesce(j.error_code, '')) in ('stalled', 'timed_out'))";
const PROVIDER_ERROR_SQL =
  "lower(coalesce(j.error_code, '')) in ('engine_error', 'provider_error', 'provider_moderation', 'moderation_blocked', 'safety_rejected', 'policy_violation', 'content_policy_violation')";

/** The list filter: status, medium, error group, and a slug fragment, user name, or the start of an id. */
function where(filter: RenderBoardFilter): { clause: string; params: unknown[] } {
  const params: unknown[] = [];
  const parts: string[] = [];
  if (filter.status) {
    params.push(filter.status);
    parts.push(`j.status = $${params.length}`);
  }
  if (filter.medium) {
    params.push(filter.medium);
    parts.push(`j.medium = $${params.length}`);
  }
  if (filter.errorGroup === "face") {
    parts.push(`(j.status = 'failed' and ${FACE_ERROR_SQL})`);
  } else if (filter.errorGroup === "timeout") {
    parts.push(`(j.status = 'failed' and ${TIMEOUT_ERROR_SQL})`);
  } else if (filter.errorGroup === "provider") {
    parts.push(`(j.status = 'failed' and ${PROVIDER_ERROR_SQL})`);
  } else if (filter.errorGroup === "other") {
    parts.push(`(j.status = 'failed' and not (${FACE_ERROR_SQL} or ${TIMEOUT_ERROR_SQL} or ${PROVIDER_ERROR_SQL}))`);
  }
  const query = filter.query.trim().toLowerCase();
  if (query !== "") {
    const escaped = query.replace(/[\\%_]/g, (c) => `\\${c}`);
    params.push(`%${escaped}%`);
    params.push(`${escaped}%`);
    parts.push(
      `(lower(j.template_slug) like $${params.length - 1} escape '\\' or j.id::text like $${params.length} escape '\\' or j.user_id::text like $${params.length} escape '\\' or (position('@' in coalesce(pr.display_name, '')) = 0 and lower(coalesce(pr.display_name, '')) like $${params.length - 1} escape '\\'))`,
    );
  }
  return { clause: parts.length ? `where ${parts.join(" and ")}` : "", params };
}

export async function loadRenderBoard(sql: SqlRunner, filter: RenderBoardFilter, now: Date = new Date()): Promise<RenderBoard> {
  const kind = await kindExpression(sql);
  const { clause, params } = where(filter);
  const page = Math.max(1, Math.floor(filter.page));
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [list, total, statuses, summary, paidSummary] = await Promise.all([
    sql.query<RawRow>(
      `select ${ROW_COLUMNS}, ${kind} as kind ${ROW_JOINS} ${clause}
        order by j.created_at desc, j.id desc
        limit $${params.length + 1}::int offset $${params.length + 2}::int`,
      [...params, RENDER_PAGE_SIZE, (page - 1) * RENDER_PAGE_SIZE],
    ),
    sql.query<{ n: number | string }>(
      `select count(*)::int as n from render_jobs j left join profiles pr on pr.id = j.user_id ${clause}`,
      params,
    ),
    sql.query<{ status: RenderStatus; n: number | string }>(
      "select status, count(*)::int as n from render_jobs group by status",
    ),
    sql.query<Record<string, number | string | null>>(
      `select
         count(*) filter (where created_at >= $1::timestamptz)::int as recent,
         count(*) filter (where status = 'failed' and created_at >= $1::timestamptz)::int as failed,
         coalesce(sum(cost_usd) filter (where created_at >= $1::timestamptz), 0)::float8 as cost,
         count(*) filter (where status = 'held')::int as held,
         count(*) filter (where status = 'queued')::int as queued,
         count(*) filter (where status = 'running')::int as running
       from render_jobs`,
      [weekAgo],
    ),
    sql.query<{ recent_paid_krw: number | string | null }>(
      `select coalesce(sum(p.amount_krw), 0)::bigint as recent_paid_krw
         from billing_payments p
         join render_jobs j on j.id = p.render_id
        where p.payment_type = 'NORMAL'
          and p.status = 'paid'
          and j.created_at >= $1::timestamptz`,
      [weekAgo],
    ),
  ]);

  const byStatus = Object.fromEntries(RENDER_STATUSES.map((status) => [status, 0])) as Record<RenderStatus, number>;
  for (const row of statuses.rows) byStatus[row.status] = Number(row.n);
  const s = summary.rows[0] ?? {};
  return {
    rows: list.rows.map(toRow),
    total: Number(total.rows[0]?.n ?? 0),
    byStatus,
    summary: {
      recent: Number(s.recent ?? 0),
      failed: Number(s.failed ?? 0),
      costUsd: num(s.cost) ?? 0,
      recentPaidKrw: Number(paidSummary.rows[0]?.recent_paid_krw ?? 0),
      held: Number(s.held ?? 0),
      queued: Number(s.queued ?? 0),
      running: Number(s.running ?? 0),
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadRenderDetail(sql: SqlRunner, id: string): Promise<RenderDetail | null> {
  if (!UUID.test(id)) return null;
  const kind = await kindExpression(sql);
  // Columns added after 0017 are read through `to_jsonb`, so an older schema reads them as absent.
  const { rows } = await sql.query<RawRow>(
    `select ${ROW_COLUMNS}, ${kind} as kind,
            j.provider, j.provider_task_id, j.result_bytes, j.notify_channel, j.notify_attempts, j.notified_at,
            j.claimed_at, j.updated_at,
            to_jsonb(j) ->> 'finishing_at' as finishing_at,
            to_jsonb(j) ->> 'cost_source' as cost_source,
            p.environment as payment_environment, p.amount_krw as payment_amount, p.approved_at as payment_approved_at,
            p.refunded_at as payment_refunded_at,
            to_jsonb(p) ->> 'refund_attempts' as payment_refund_attempts,
            to_jsonb(p) ->> 'fulfil_attempts' as payment_fulfil_attempts,
            fb.reason as feedback_reason, fb.created_at as feedback_at
       ${ROW_JOINS}
      where j.id = $1`,
    [id],
  );
  const raw = rows[0];
  if (!raw) return null;
  return {
    ...toRow(raw),
    provider: (raw.provider as string | null) ?? null,
    providerTaskId: (raw.provider_task_id as string | null) ?? null,
    costSource: (raw.cost_source as string | null) ?? null,
    resultBytes: num(raw.result_bytes),
    notifyChannel: String(raw.notify_channel ?? ""),
    notifyAttempts: Number(raw.notify_attempts ?? 0),
    notifiedAt: iso(raw.notified_at),
    claimedAt: iso(raw.claimed_at),
    finishingAt: iso(raw.finishing_at),
    updatedAt: iso(raw.updated_at) ?? "",
    payment:
      raw.payment_id === null || raw.payment_id === undefined
        ? null
        : {
            id: String(raw.payment_id),
            environment: (raw.payment_environment as PaymentEnvironment | null) ?? "test",
            status: String(raw.payment_status),
            failureCode: (raw.payment_failure as string | null) ?? null,
            amountKrw: Number(raw.payment_amount ?? 0),
            approvedAt: iso(raw.payment_approved_at),
            refundedAt: iso(raw.payment_refunded_at),
            refundAttempts: num(raw.payment_refund_attempts),
            fulfilAttempts: num(raw.payment_fulfil_attempts),
          },
    feedbackReason: (raw.feedback_reason as string | null) ?? null,
    feedbackAt: iso(raw.feedback_at),
  };
}

/** Failed renders created in the last seven days — the home queue's second line. */
export async function countRecentRenderFailures(sql: SqlRunner, now: Date = new Date()): Promise<number> {
  const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { rows } = await sql.query<{ n: number | string }>(
    "select count(*)::int as n from render_jobs where status = 'failed' and created_at >= $1::timestamptz",
    [since],
  );
  return Number(rows[0]?.n ?? 0);
}

const MANUAL_PAYMENT_WHERE = `p.payment_type = 'NORMAL' and (
  (p.status = 'refund_pending' and p.failure_code in ('refund_manual', 'partial_balance')) or
  (p.status = 'paid' and p.failure_code = 'fulfil_manual'))`;

/**
 * Which environment the deployment belongs to (`live` vs `test` — where `test` groups test keys and
 * local fake orders together). Reads the active Toss widget keys first, falling back to `VERCEL_ENV`.
 */
export function defaultPaymentEnvironment(
  env: Record<string, string | undefined> = process.env,
): PaymentEnvironmentBucket {
  const keys = tossKeyKind(env);
  if (keys === "live") return "live";
  if (keys === "test") return "test";
  return env.VERCEL_ENV === "production" ? "live" : "test";
}

export function paymentChecksFilter(
  params: Record<string, string | string[] | undefined>,
  env: Record<string, string | undefined> = process.env,
): { environment: PaymentEnvironmentBucket; defaultEnvironment: PaymentEnvironmentBucket } {
  const defaultEnvironment = defaultPaymentEnvironment(env);
  const raw = params.env;
  const value = typeof raw === "string" ? raw : undefined;
  return {
    environment: value === "live" || value === "test" ? value : defaultEnvironment,
    defaultEnvironment,
  };
}

function environmentSqlFilter(bucket?: PaymentEnvironmentBucket): string {
  if (bucket === "live") return "and p.environment = 'live'";
  if (bucket === "test") return "and p.environment in ('test', 'fake')";
  return "";
}

export async function countManualPayments(
  sql: SqlRunner,
  environment: PaymentEnvironmentBucket = defaultPaymentEnvironment(),
): Promise<number> {
  const { rows } = await sql.query<{ n: number | string }>(
    `select count(*)::int as n from billing_payments p
      where ${MANUAL_PAYMENT_WHERE} ${environmentSqlFilter(environment)}`,
  );
  return Number(rows[0]?.n ?? 0);
}

export async function countManualPaymentsByEnvironment(
  sql: SqlRunner,
): Promise<Record<PaymentEnvironmentBucket, number>> {
  const { rows } = await sql.query<{ live: number | string; test: number | string }>(
    `select
       count(*) filter (where p.environment = 'live')::int as live,
       count(*) filter (where p.environment in ('test', 'fake'))::int as test
      from billing_payments p
     where ${MANUAL_PAYMENT_WHERE}`,
  );
  return {
    live: Number(rows[0]?.live ?? 0),
    test: Number(rows[0]?.test ?? 0),
  };
}

/**
 * Toss single payments an operator holds now (docs/PLATFORM-2.0.md §2.2-4): a refund or a fulfilment
 * that stopped retrying after its cap, or a partial-cancel balance. Scoped to an environment bucket
 * when supplied so live and test/fake rows stay separated.
 */
export async function loadManualPayments(
  sql: SqlRunner,
  environment?: PaymentEnvironmentBucket,
): Promise<ManualPayment[]> {
  const { rows } = await sql.query<RawRow>(
    `select p.id, p.user_id, p.environment, p.order_name, p.template_slug, p.amount_krw, p.status, p.failure_code,
            to_jsonb(p) ->> 'refund_attempts' as refund_attempts,
            to_jsonb(p) ->> 'fulfil_attempts' as fulfil_attempts,
            p.render_id, j.status as render_status, p.created_at, p.approved_at, p.updated_at
       from billing_payments p
       left join render_jobs j on j.id = p.render_id
      where ${MANUAL_PAYMENT_WHERE} ${environmentSqlFilter(environment)}
      order by p.updated_at asc, p.id asc
      limit 200`,
  );
  return rows.map((raw) => ({
    id: String(raw.id),
    userId: (raw.user_id as string | null) ?? null,
    environment: (raw.environment as PaymentEnvironment | null) ?? "test",
    orderName: String(raw.order_name),
    templateSlug: (raw.template_slug as string | null) ?? null,
    amountKrw: Number(raw.amount_krw ?? 0),
    status: String(raw.status),
    failureCode: raw.failure_code as ManualPayment["failureCode"],
    refundAttempts: num(raw.refund_attempts),
    fulfilAttempts: num(raw.fulfil_attempts),
    renderId: (raw.render_id as string | null) ?? null,
    renderStatus: (raw.render_status as string | null) ?? null,
    createdAt: iso(raw.created_at) ?? "",
    approvedAt: iso(raw.approved_at),
    updatedAt: iso(raw.updated_at) ?? "",
  }));
}

export function paymentLedgerFilter(
  params: Record<string, string | string[] | undefined>,
  env: Record<string, string | undefined> = process.env,
): PaymentLedgerFilter {
  const defaultEnvironment = defaultPaymentEnvironment(env);
  const one = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value : undefined;
  };
  const rawEnv = one("env");
  const rawStatus = one("status");
  const parsedPage = Number.parseInt(one("page") ?? "1", 10);
  return {
    environment: rawEnv === "live" || rawEnv === "test" ? rawEnv : defaultEnvironment,
    defaultEnvironment,
    status:
      rawStatus && (PAYMENT_STATUS_FILTERS as readonly string[]).includes(rawStatus)
        ? (rawStatus as PaymentStatusFilter)
        : "all",
    query: (one("q") ?? "").trim().slice(0, 80),
    page: Number.isFinite(parsedPage) && parsedPage > 0 ? Math.min(parsedPage, 10_000) : 1,
  };
}

export function paymentLedgerHref(
  filter: PaymentLedgerFilter,
  patch: Partial<Pick<PaymentLedgerFilter, "environment" | "status" | "query" | "page">> = {},
): string {
  const resetPage =
    "environment" in patch || "status" in patch || "query" in patch;
  const next: PaymentLedgerFilter = {
    ...filter,
    ...patch,
    page: "page" in patch ? (patch.page ?? 1) : resetPage ? 1 : filter.page,
  };
  const search = new URLSearchParams();
  if (next.environment !== next.defaultEnvironment) {
    search.set("env", next.environment);
  }
  if (next.status !== "all") {
    search.set("status", next.status);
  }
  if (next.query.trim()) {
    search.set("q", next.query.trim());
  }
  if (next.page > 1) {
    search.set("page", String(next.page));
  }
  const qs = search.toString();
  return qs ? `/admin/payments?${qs}` : "/admin/payments";
}

function ledgerWhere(filter: PaymentLedgerFilter): { clause: string; params: unknown[] } {
  const parts: string[] = [
    "p.payment_type = 'NORMAL'",
    filter.environment === "live"
      ? "p.environment = 'live'"
      : "p.environment in ('test', 'fake')",
  ];
  const params: unknown[] = [];

  if (filter.status === "manual") {
    parts.push(`(${MANUAL_PAYMENT_WHERE})`);
  } else if (filter.status === "pending") {
    parts.push("p.status in ('pending', 'confirming')");
  } else if (filter.status !== "all") {
    params.push(filter.status);
    parts.push(`p.status = $${params.length}`);
  }

  const query = filter.query.trim().toLowerCase();
  if (query !== "") {
    const escaped = query.replace(/[\\%_]/g, (c) => `\\${c}`);
    params.push(`%${escaped}%`);
    params.push(`${escaped}%`);
    const subIdx = params.length - 1;
    const prefixIdx = params.length;
    parts.push(
      `(lower(p.order_name) like $${subIdx} escape '\\' or lower(coalesce(p.template_slug, '')) like $${subIdx} escape '\\' or lower(p.id::text) like $${prefixIdx} escape '\\' or lower(coalesce(p.render_id::text, '')) like $${prefixIdx} escape '\\' or lower(coalesce(p.user_id::text, '')) like $${prefixIdx} escape '\\' or (position('@' in coalesce(pr.display_name, '')) = 0 and lower(coalesce(pr.display_name, '')) like $${subIdx} escape '\\'))`,
    );
  }

  return { clause: `where ${parts.join(" and ")}`, params };
}

function isManualRow(status: string, failureCode: string | null): boolean {
  if (status === "refund_pending" && (failureCode === "refund_manual" || failureCode === "partial_balance")) {
    return true;
  }
  return status === "paid" && failureCode === "fulfil_manual";
}

/**
 * Full single-payment ledger (`billing_payments`, `payment_type = 'NORMAL'`). Never selects or
 * returns raw emails, `payment_key` values, or selfie/input storage keys.
 */
export async function loadPaymentLedger(
  sql: SqlRunner,
  filter: PaymentLedgerFilter,
  now: Date = new Date(),
): Promise<PaymentLedger> {
  const { clause, params } = ledgerWhere(filter);
  const page = Math.max(1, Math.floor(filter.page));
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const envCond =
    filter.environment === "live"
      ? "p.environment = 'live'"
      : "p.environment in ('test', 'fake')";
  const orderClause =
    filter.status === "manual"
      ? "order by p.updated_at asc, p.id asc"
      : "order by p.created_at desc, p.id desc";

  const [listRes, totalRes, statsRes, envRes] = await Promise.all([
    sql.query<RawRow>(
      `select p.id, p.user_id, nullif(btrim(pr.display_name), '') as user_display_name,
              p.environment, p.order_name, p.template_slug, p.amount_krw, p.status, p.failure_code,
              (p.payment_key is not null) as has_payment_key,
              to_jsonb(p) ->> 'refund_attempts' as refund_attempts,
              to_jsonb(p) ->> 'fulfil_attempts' as fulfil_attempts,
              p.render_id, j.status as render_status, j.cost_usd as render_cost_usd,
              p.created_at, p.approved_at, p.refunded_at, p.updated_at
         from billing_payments p
         left join profiles pr on pr.id = p.user_id
         left join render_jobs j on j.id = p.render_id
        ${clause}
        ${orderClause}
        limit $${params.length + 1}::int offset $${params.length + 2}::int`,
      [...params, PAYMENT_PAGE_SIZE, (page - 1) * PAYMENT_PAGE_SIZE],
    ),
    sql.query<{ n: number | string }>(
      `select count(*)::int as n
         from billing_payments p
         left join profiles pr on pr.id = p.user_id
        ${clause}`,
      params,
    ),
    sql.query<Record<string, number | string | null>>(
      `select
         count(*)::int as all_count,
         count(*) filter (where ${MANUAL_PAYMENT_WHERE})::int as manual_count,
         count(*) filter (where p.status = 'paid')::int as paid_count,
         coalesce(sum(p.amount_krw) filter (where p.status = 'paid'), 0)::bigint as paid_krw,
         count(*) filter (where p.status = 'paid' and coalesce(p.approved_at, p.created_at) >= $1::timestamptz)::int as recent_paid_count,
         coalesce(sum(p.amount_krw) filter (where p.status = 'paid' and coalesce(p.approved_at, p.created_at) >= $1::timestamptz), 0)::bigint as recent_paid_krw,
         count(*) filter (where p.status = 'refund_pending')::int as refund_pending_count,
         count(*) filter (where p.status = 'refunded')::int as refunded_count,
         coalesce(sum(p.amount_krw) filter (where p.status = 'refunded'), 0)::bigint as refunded_krw,
         count(*) filter (where p.status = 'failed')::int as failed_count,
         count(*) filter (where p.status in ('pending', 'confirming'))::int as pending_count
       from billing_payments p
       where p.payment_type = 'NORMAL' and ${envCond}`,
      [weekAgo],
    ),
    sql.query<{ live: number | string; test: number | string }>(
      `select
         count(*) filter (where p.environment = 'live')::int as live,
         count(*) filter (where p.environment in ('test', 'fake'))::int as test
       from billing_payments p
       where p.payment_type = 'NORMAL'`,
    ),
  ]);

  const s: Partial<Record<string, number | string | null>> = statsRes.rows[0] ?? {};
  const e: Partial<{ live: number | string; test: number | string }> = envRes.rows[0] ?? {};
  const byStatus: Record<PaymentStatusFilter, number> = {
    all: Number(s.all_count ?? 0),
    manual: Number(s.manual_count ?? 0),
    paid: Number(s.paid_count ?? 0),
    refund_pending: Number(s.refund_pending_count ?? 0),
    refunded: Number(s.refunded_count ?? 0),
    failed: Number(s.failed_count ?? 0),
    pending: Number(s.pending_count ?? 0),
  };

  return {
    rows: listRes.rows.map((raw) => {
      const status = String(raw.status);
      const failureCode = (raw.failure_code as string | null) ?? null;
      return {
        id: String(raw.id),
        userId: (raw.user_id as string | null) ?? null,
        userDisplayName: safeDisplayName(raw.user_display_name),
        environment: (raw.environment as PaymentEnvironment | null) ?? "test",
        orderName: String(raw.order_name),
        templateSlug: (raw.template_slug as string | null) ?? null,
        amountKrw: Number(raw.amount_krw ?? 0),
        status,
        failureCode,
        isManual: isManualRow(status, failureCode),
        hasPaymentKey: raw.has_payment_key === true,
        refundAttempts: num(raw.refund_attempts),
        fulfilAttempts: num(raw.fulfil_attempts),
        renderId: (raw.render_id as string | null) ?? null,
        renderStatus: (raw.render_status as string | null) ?? null,
        renderCostUsd: num(raw.render_cost_usd),
        createdAt: iso(raw.created_at) ?? "",
        approvedAt: iso(raw.approved_at),
        refundedAt: iso(raw.refunded_at),
        updatedAt: iso(raw.updated_at) ?? "",
      };
    }),
    total: Number(totalRes.rows[0]?.n ?? 0),
    byStatus,
    byEnvironment: {
      live: Number(e.live ?? 0),
      test: Number(e.test ?? 0),
    },
    summary: {
      paidCount: Number(s.paid_count ?? 0),
      paidAmountKrw: Number(s.paid_krw ?? 0),
      recent7dPaidCount: Number(s.recent_paid_count ?? 0),
      recent7dPaidAmountKrw: Number(s.recent_paid_krw ?? 0),
      refundedCount: Number(s.refunded_count ?? 0),
      refundedAmountKrw: Number(s.refunded_krw ?? 0),
      manualCount: Number(s.manual_count ?? 0),
    },
  };
}

/**
 * Recent re-checkable orders in the deployment's active gateway environment, prioritizing
 * manual/unresolved/failed-render rows before recently settled paid orders. Never selects
 * `payment_key`, e-mail addresses, or media storage keys.
 */
export async function loadRecentRecheckCandidates(
  sql: SqlRunner,
  gatewayKind: PaymentEnvironment,
  limit = 6,
): Promise<RecheckCandidateRow[]> {
  const safeLimit = Math.max(1, Math.min(20, Math.floor(limit)));
  const { rows } = await sql.query<RawRow>(
    `select p.id, p.environment, p.order_name, p.template_slug, p.amount_krw,
            p.status, p.failure_code, j.status as render_status,
            p.created_at, p.updated_at
       from billing_payments p
       left join render_jobs j on j.id = p.render_id
      where p.payment_type = 'NORMAL'
        and p.environment = $1
        and (p.payment_key is not null or (${MANUAL_PAYMENT_WHERE}))
        and (
          (${MANUAL_PAYMENT_WHERE})
          or p.status in ('refund_pending', 'confirming', 'pending', 'failed')
          or p.failure_code is not null
          or (p.status = 'paid' and j.status = 'failed')
          or p.status = 'paid'
        )
      order by
        case
          when (${MANUAL_PAYMENT_WHERE}) then 0
          when p.status in ('refund_pending', 'confirming') or (p.status = 'paid' and j.status = 'failed') then 1
          when p.status in ('pending', 'failed') or p.failure_code is not null then 2
          else 3
        end asc,
        p.updated_at desc,
        p.created_at desc
      limit $2::int`,
    [gatewayKind, safeLimit],
  );
  return rows.map((raw) => {
    const status = String(raw.status);
    const failureCode = (raw.failure_code as string | null) ?? null;
    return {
      id: String(raw.id),
      environment: (raw.environment as PaymentEnvironment | null) ?? "test",
      orderName: String(raw.order_name),
      templateSlug: (raw.template_slug as string | null) ?? null,
      amountKrw: Number(raw.amount_krw ?? 0),
      status,
      failureCode,
      isManual: isManualRow(status, failureCode),
      renderStatus: (raw.render_status as string | null) ?? null,
      createdAt: iso(raw.created_at) ?? "",
      updatedAt: iso(raw.updated_at) ?? "",
    };
  });
}

/** The board's address for a filter; changing anything but the page goes back to page one. */
export function renderBoardHref(filter: RenderBoardFilter, change: Partial<RenderBoardFilter> = {}): string {
  const next = { ...filter, page: 1, ...change };
  if (change.status !== undefined && change.status !== "failed" && change.errorGroup === undefined) {
    next.errorGroup = null;
  }
  const search = new URLSearchParams();
  if (next.status) search.set("status", next.status);
  if (next.medium) search.set("medium", next.medium);
  if (next.errorGroup) search.set("error", next.errorGroup);
  if (next.query.trim()) search.set("q", next.query.trim());
  if (next.page > 1) search.set("page", String(next.page));
  const query = search.toString();
  return query ? `/admin/renders?${query}` : "/admin/renders";
}

/** Status pill tone (docs/ADMIN.md §3): failed in ink, held aside, moving outlined, done quiet. */
export function renderTone(status: RenderStatus): "fail" | "hold" | "progress" | "done" {
  if (status === "failed") return "fail";
  if (status === "held") return "hold";
  if (status === "succeeded") return "done";
  return "progress";
}

const MANUAL = new Set(["refund_manual", "partial_balance", "fulfil_manual"]);

/**
 * Error codes that must never be retried automatically or by an operator (docs/ADMIN.md §8 & §10-4,
 * AGENTS.md §4: face check, liveness, moderation, and safety rejections are final).
 */
export const NON_RETRYABLE_RENDER_ERRORS = new Set([
  "face_check_failed",
  "face_rejected",
  "liveness_required",
  "moderation_blocked",
  "safety_rejected",
  "policy_violation",
  "content_policy_violation",
  "provider_moderation",
]);

/**
 * Whether an operator may re-queue a failed render (docs/ADMIN.md §8, founder decision 2026-11-04):
 * - Only `failed` renders with transient provider errors (`provider_timeout`, `engine_error`, `stalled`, 5xx, etc.).
 * - Never face/liveness/moderation rejections.
 * - If a payment is linked, its status must be `paid` (never `refund_pending` or `refunded`).
 */
export function canRetryRender(input: {
  status: RenderStatus;
  errorCode: string | null;
  paymentStatus: string | null;
}): boolean {
  if (input.status !== "failed") return false;
  if (input.errorCode && NON_RETRYABLE_RENDER_ERRORS.has(input.errorCode.trim().toLowerCase())) {
    return false;
  }
  if (input.paymentStatus !== null && input.paymentStatus !== "paid") {
    return false;
  }
  return true;
}

/** Whether an operator may re-send the completion notice for a finished render. */
export function canResendRenderNotice(input: { status: RenderStatus }): boolean {
  return input.status === "succeeded";
}

/** A payment an operator must handle reads as "to do"; settled ones are quiet. */
export function paymentTone(status: string, failureCode: string | null): "action" | "fail" | "progress" | "done" {
  if (failureCode !== null && MANUAL.has(failureCode)) return "action";
  if (status === "failed") return "fail";
  if (status === "paid" || status === "refunded") return "done";
  return "progress";
}

/** Parse the board's query string, refusing anything that is not a known value. */
export function renderBoardFilter(params: Record<string, string | string[] | undefined>): RenderBoardFilter {
  const one = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value : undefined;
  };
  const status = one("status");
  const medium = one("medium");
  const error = one("error");
  const page = Number.parseInt(one("page") ?? "1", 10);
  return {
    status: status && (RENDER_STATUSES as readonly string[]).includes(status) ? (status as RenderStatus) : null,
    medium: medium && (RENDER_MEDIA as readonly string[]).includes(medium) ? (medium as RenderMediumFilter) : null,
    errorGroup: error && (RENDER_ERROR_GROUPS as readonly string[]).includes(error) ? (error as RenderErrorGroup) : null,
    query: (one("q") ?? "").slice(0, 80),
    page: Number.isFinite(page) && page > 0 ? Math.min(page, 10_000) : 1,
  };
}
