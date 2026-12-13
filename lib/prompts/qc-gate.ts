import type { SqlRunner } from '@/lib/db/sql-runner';
import type { QcVerdict } from './qc-types';

/**
 * Automated async 720p QC gate state machine & safety circuit breaker (`0243`/`0244`).
 *
 * Single source of truth shared between Admin QC operations and Personal TWINGS immediate-publish +
 * async QC closing flows:
 *  - Narrowly scopes auto-closing to high-confidence AI fails (`>= 0.85`) OR repeated template-blamed
 *    render failures (`attempts >= 2` on `bad_output`, `invalid_prompt`, `recipe_invalid`,
 *    `missing_template_asset`), sending transient provider/account/moderation errors to `needs_human`.
 *  - Prevents stale-version close races via conditional `WHERE status = 'published' AND version_number = $2`.
 *  - Trips an hourly circuit breaker (`DEFAULT_AUTO_CLOSE_MAX_PER_HOUR = 3`) so platform outages
 *    never mass-archive live templates.
 *  - Preserves original `published_at` and writes `platform_audit` entries on every close / reopen.
 */

export const PROMPT_QC_STATUSES = ['pending', 'passed', 'needs_human', 'closed'] as const;
export type PromptQcStatus = (typeof PROMPT_QC_STATUSES)[number];

export const AUTO_CLOSE_CONFIDENCE_THRESHOLD = 0.85;
export const DEFAULT_AUTO_CLOSE_MAX_PER_HOUR = 3;

export const TEMPLATE_BLAMED_RENDER_ERROR_CODES: ReadonlySet<string> = new Set([
  'invalid_prompt',
  'recipe_invalid',
  'missing_template_asset',
]);

export type AutoCloseDecision =
  | { close: true; reasonCode: 'ai_high_confidence_fail' | 'repeated_template_error' }
  | { close: false; routeTo: 'passed' | 'needs_human' };

export function isPromptQcStatus(value: unknown): value is PromptQcStatus {
  return typeof value === 'string' && (PROMPT_QC_STATUSES as readonly string[]).includes(value);
}

export function autoCloseMaxPerHour(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = Number(env.TEMPLATE_AUTO_QC_MAX_CLOSES_PER_HOUR);
  if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
    return DEFAULT_AUTO_CLOSE_MAX_PER_HOUR;
  }
  return Math.min(20, Math.max(1, raw));
}

export function shouldAutoClosePublishedTemplate(input: {
  verdict: QcVerdict | null;
  confidence: number | null;
  renderErrorCode: string | null;
  attempts: number;
}): AutoCloseDecision {
  if (
    input.verdict === 'fail' &&
    input.confidence !== null &&
    Number.isFinite(input.confidence) &&
    input.confidence >= AUTO_CLOSE_CONFIDENCE_THRESHOLD
  ) {
    return { close: true, reasonCode: 'ai_high_confidence_fail' };
  }

  if (
    input.renderErrorCode !== null &&
    TEMPLATE_BLAMED_RENDER_ERROR_CODES.has(input.renderErrorCode) &&
    input.attempts >= 2
  ) {
    return { close: true, reasonCode: 'repeated_template_error' };
  }

  if (
    input.verdict === 'pass' &&
    input.confidence !== null &&
    Number.isFinite(input.confidence) &&
    input.confidence >= AUTO_CLOSE_CONFIDENCE_THRESHOLD
  ) {
    return { close: false, routeTo: 'passed' };
  }

  return { close: false, routeTo: 'needs_human' };
}

function normalizeAuditReason(raw: string, fallback: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  const base = cleaned.length >= 3 ? cleaned : fallback;
  return base.slice(0, 2000);
}

function normalizeClosedReason(raw: string, fallback: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  return (cleaned || fallback).slice(0, 1000);
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : value;
}

export async function qcStatusSchemaReady(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(
    `select exists (
       select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'prompt_items'
          and column_name = 'qc_status'
     ) as ready`,
  );
  return rows[0]?.ready === true;
}

export async function markPromptQcPending(sql: SqlRunner, promptId: string): Promise<boolean> {
  if (!(await qcStatusSchemaReady(sql))) return false;
  const { rows } = await sql.query<{ id: string }>(
    `update prompt_items
        set qc_status = 'pending',
            updated_at = now()
      where id = $1
        and qc_status <> 'closed'
        and status <> 'archived'
      returning id`,
    [promptId],
  );
  return rows.length > 0;
}

export async function markPromptQcPassed(
  sql: SqlRunner,
  promptId: string,
  versionNumber: number,
): Promise<boolean> {
  if (!(await qcStatusSchemaReady(sql))) return false;
  const { rows } = await sql.query<{ id: string }>(
    `update prompt_items
        set qc_status = 'passed',
            qc_closed_at = null,
            qc_closed_reason = null,
            qc_closed_auto_job_id = null,
            updated_at = now()
      where id = $1
        and coalesce((to_jsonb(prompt_items.*)->>'version_number')::int, 1) = $2
        and qc_status <> 'closed'
      returning id`,
    [promptId, versionNumber],
  );
  return rows.length > 0;
}

export async function markPromptQcNeedsHuman(
  sql: SqlRunner,
  promptId: string,
  versionNumber: number,
): Promise<boolean> {
  if (!(await qcStatusSchemaReady(sql))) return false;
  const { rows } = await sql.query<{ id: string }>(
    `update prompt_items
        set qc_status = 'needs_human',
            updated_at = now()
      where id = $1
        and coalesce((to_jsonb(prompt_items.*)->>'version_number')::int, 1) = $2
        and qc_status <> 'closed'
      returning id`,
    [promptId, versionNumber],
  );
  return rows.length > 0;
}

export async function countRecentAutoCloses(
  sql: SqlRunner,
  windowMinutes = 60,
): Promise<number> {
  const clampedMins = Math.max(1, Math.min(24 * 60, Math.floor(windowMinutes)));
  const { rows: auditCheck } = await sql.query<{ present: boolean }>(
    `select to_regclass('public.platform_audit') is not null as present`,
  );
  if (auditCheck[0]?.present === true) {
    const { rows } = await sql.query<{ n: number }>(
      `select count(*)::int as n
         from platform_audit
        where action = 'prompt.qcAutoClose'
          and created_at >= now() - ($1::int * interval '1 minute')`,
      [clampedMins],
    );
    return rows[0]?.n ?? 0;
  }
  if (!(await qcStatusSchemaReady(sql))) return 0;
  const { rows } = await sql.query<{ n: number }>(
    `select count(*)::int as n
       from prompt_items
      where qc_closed_at is not null
        and qc_closed_at >= now() - ($1::int * interval '1 minute')`,
    [clampedMins],
  );
  return rows[0]?.n ?? 0;
}

export async function hasPassedQcForVersion(
  sql: SqlRunner,
  promptId: string,
  versionNumber: number,
): Promise<boolean> {
  const { rows: tableRows } = await sql.query<{
    has_reviews: boolean;
    has_auto: boolean;
  }>(
    `select (to_regclass('public.template_qc_reviews') is not null) as has_reviews,
            (to_regclass('public.template_qc_auto_jobs') is not null) as has_auto`,
  );
  const flags = tableRows[0];
  if (!flags) return false;

  if (flags.has_reviews) {
    const { rows } = await sql.query<{ passed: boolean }>(
      `select exists (
         select 1
           from template_qc_reviews rev
           join render_jobs r on r.id = rev.render_id
          where r.template_id = $1
            and r.is_internal_test = true
            and coalesce(r.template_version, 1) = $2
            and rev.verdict = 'pass'
       ) as passed`,
      [promptId, versionNumber],
    );
    if (rows[0]?.passed === true) return true;
  }

  if (flags.has_auto) {
    const { rows } = await sql.query<{ passed: boolean }>(
      `select exists (
         select 1
           from template_qc_auto_jobs j
          where j.prompt_id = $1
            and j.version_number = $2
            and j.status = 'passed'
       ) as passed`,
      [promptId, versionNumber],
    );
    if (rows[0]?.passed === true) return true;
  }

  return false;
}

async function writePlatformAuditIfPresent(
  sql: SqlRunner,
  entry: {
    actorId: string | null;
    entityId: string;
    action: string;
    reason: string;
    details: Record<string, unknown>;
  },
): Promise<void> {
  const { rows } = await sql.query<{ present: boolean }>(
    `select to_regclass('public.platform_audit') is not null as present`,
  );
  if (rows[0]?.present !== true) return;
  await sql.query(
    `insert into platform_audit (actor_id, entity_id, action, reason, details)
     values ($1, $2, $3, $4, $5::jsonb)`,
    [entry.actorId, entry.entityId, entry.action, entry.reason, JSON.stringify(entry.details)],
  );
}

export async function tryAutoClosePublishedPrompt(
  deps: {
    sql: SqlRunner;
    revalidatePrompts?: () => void;
    env?: Record<string, string | undefined>;
  },
  args: {
    promptId: string;
    versionNumber: number;
    autoJobId: string | null;
    reason: string;
    reasonCode: string;
    confidence?: number | null;
    aiModel?: string | null;
  },
): Promise<
  | { closed: true; slug: string }
  | {
      closed: false;
      reason:
        | 'not_available_yet'
        | 'circuit_breaker_open'
        | 'human_reopened_version'
        | 'version_or_status_mismatch';
      recentCount?: number;
    }
> {
  if (!(await qcStatusSchemaReady(deps.sql))) {
    return { closed: false, reason: 'not_available_yet' };
  }

  const maxPerHour = autoCloseMaxPerHour(deps.env);
  const closedReason = normalizeClosedReason(args.reason, '자동 720p QC 불합격');
  const auditReason = normalizeAuditReason(closedReason, 'auto_qc_closed');

  const outcome = await deps.sql.transaction(async (tx) => {
    await tx.query('select pg_advisory_xact_lock(7200243)');

    const { rows: auditCheck } = await tx.query<{ present: boolean }>(
      `select to_regclass('public.platform_audit') is not null as present`,
    );
    if (auditCheck[0]?.present === true) {
      const { rows: reopenRows } = await tx.query<{ reopened: boolean }>(
        `select exists (
           select 1
             from platform_audit
            where entity_id = $1
              and action = 'prompt.qcReopen'
              and (details->>'versionNumber') = $2
         ) as reopened`,
        [args.promptId, String(args.versionNumber)],
      );
      if (reopenRows[0]?.reopened === true) {
        return { closed: false as const, reason: 'human_reopened_version' as const };
      }
    }

    const recentCount = await countRecentAutoCloses(tx, 60);
    if (recentCount >= maxPerHour) {
      await markPromptQcNeedsHuman(tx, args.promptId, args.versionNumber);
      await writePlatformAuditIfPresent(tx, {
        actorId: null,
        entityId: args.promptId,
        action: 'prompt.qcAutoCloseBlocked',
        reason: 'hourly_circuit_breaker_open',
        details: {
          versionNumber: args.versionNumber,
          autoJobId: args.autoJobId,
          reasonCode: args.reasonCode,
          recentCount,
          maxPerHour,
        },
      });
      return {
        closed: false as const,
        reason: 'circuit_breaker_open' as const,
        recentCount,
      };
    }

    const { rows } = await tx.query<{ id: string; slug: string }>(
      `update prompt_items
          set status = 'archived',
              qc_status = 'closed',
              qc_closed_at = now(),
              qc_closed_reason = $3,
              qc_closed_auto_job_id = $4,
              updated_at = now()
        where id = $1
          and status = 'published'
          and coalesce((to_jsonb(prompt_items.*)->>'version_number')::int, 1) = $2
          and (to_jsonb(prompt_items.*)->>'deleted_at') is null
          and (to_jsonb(prompt_items.*)->>'purged_at') is null
        returning id, slug`,
      [args.promptId, args.versionNumber, closedReason, args.autoJobId],
    );
    const updated = rows[0];
    if (!updated) {
      return {
        closed: false as const,
        reason: 'version_or_status_mismatch' as const,
      };
    }

    await writePlatformAuditIfPresent(tx, {
      actorId: null,
      entityId: args.promptId,
      action: 'prompt.qcAutoClose',
      reason: auditReason,
      details: {
        slug: updated.slug,
        versionNumber: args.versionNumber,
        autoJobId: args.autoJobId,
        reasonCode: args.reasonCode,
        confidence: args.confidence ?? null,
        aiModel: args.aiModel ?? null,
      },
    });
    return { closed: true as const, slug: updated.slug };
  });

  if (!outcome.closed) {
    return outcome;
  }

  deps.revalidatePrompts?.();
  return outcome;
}

export async function reopenQcClosedPrompt(
  deps: {
    sql: SqlRunner;
    revalidatePrompts?: () => void;
  },
  args: {
    promptId: string;
    actorId: string | null;
    reason: string;
  },
): Promise<
  | { ok: true; slug: string; publishedAt: string | null }
  | { ok: false; code: 'not_available_yet' | 'notFound' | 'not_closed' }
> {
  if (!(await qcStatusSchemaReady(deps.sql))) {
    return { ok: false, code: 'not_available_yet' };
  }

  const auditReason = normalizeAuditReason(args.reason, '어드민 QC 검수 후 라이브 원복');

  const outcome = await deps.sql.transaction(async (tx) => {
    const { rows: currentRows } = await tx.query<{
      id: string;
      status: string;
      qc_status: string;
      version_number: number;
      deleted_at: Date | string | null;
      purged_at: Date | string | null;
    }>(
      `select id, status, qc_status,
              coalesce((to_jsonb(prompt_items.*)->>'version_number')::int, 1) as version_number,
              to_jsonb(prompt_items.*)->>'deleted_at' as deleted_at,
              to_jsonb(prompt_items.*)->>'purged_at' as purged_at
         from prompt_items
        where id = $1
        for update`,
      [args.promptId],
    );
    const current = currentRows[0];
    if (!current || current.deleted_at || current.purged_at) {
      return { ok: false as const, code: 'notFound' as const };
    }
    if (current.status !== 'archived' || current.qc_status !== 'closed') {
      return { ok: false as const, code: 'not_closed' as const };
    }
    const currentVersion = Number(current.version_number) || 1;

    const { rows: reopened } = await tx.query<{
      id: string;
      slug: string;
      published_at: Date | string | null;
    }>(
      `update prompt_items
          set status = 'published',
              qc_status = 'passed',
              qc_closed_at = null,
              qc_closed_reason = null,
              qc_closed_auto_job_id = null,
              published_at = coalesce(published_at, now()),
              updated_at = now()
        where id = $1
          and status = 'archived'
          and qc_status = 'closed'
        returning id, slug, published_at`,
      [args.promptId],
    );
    const row = reopened[0];
    if (!row) {
      return { ok: false as const, code: 'not_closed' as const };
    }

    const { rows: autoTbl } = await tx.query<{ present: boolean }>(
      `select to_regclass('public.template_qc_auto_jobs') is not null as present`,
    );
    if (autoTbl[0]?.present === true) {
      await tx.query(
        `update template_qc_auto_jobs
            set status = 'cancelled',
                error_message = 'reopened_by_admin',
                lease_token = null,
                lease_expires_at = null,
                updated_at = now()
          where prompt_id = $1
            and version_number = $2
            and status in ('queued', 'rendering', 'awaiting_ai_review', 'ai_reviewing')`,
        [args.promptId, currentVersion],
      );
    }

    await writePlatformAuditIfPresent(tx, {
      actorId: args.actorId,
      entityId: args.promptId,
      action: 'prompt.qcReopen',
      reason: auditReason,
      details: {
        slug: row.slug,
        versionNumber: currentVersion,
        previousStatus: 'archived',
        previousQcStatus: 'closed',
      },
    });

    return { ok: true as const, slug: row.slug, publishedAt: iso(row.published_at) };
  });

  if (!outcome.ok) return outcome;
  deps.revalidatePrompts?.();
  return outcome;
}
