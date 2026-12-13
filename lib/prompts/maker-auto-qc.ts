import type { SqlRunner } from '@/lib/db/sql-runner';
import { recipeSha256 } from '@/lib/creator-platform/format-revision';
import type { PartnerPhotoCheck } from '@/lib/renders/partner-rules';
import type { RenderStore } from '@/lib/renders/store';
import {
  enqueueAutoQcForPrompt,
  templateAutoQcEnabled,
  templateAutoQcSchemaReady,
  type QcAutoTriggerSource,
} from './auto-qc';
import { notifyMakerOfQcAutoClose } from './qc-close-notify';
import { markPromptQcNeedsHuman, markPromptQcPassed, qcStatusSchemaReady } from './qc-gate';
import { loadPromptById } from './repo';

export { notifyMakerOfQcAutoClose } from './qc-close-notify';

export const DEFAULT_MAKER_DAILY_QC_CAP = 10;
export const DEFAULT_DAILY_AUTO_QC_CAP = 60;

export function makerDailyAutoQcCap(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = Number(env.MAKER_AUTO_QC_DAILY_CAP);
  if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
    return DEFAULT_MAKER_DAILY_QC_CAP;
  }
  return Math.min(100, Math.max(1, raw));
}

export function dailyAutoQcCap(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = Number(env.TEMPLATE_AUTO_QC_DAILY_CAP);
  if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
    return DEFAULT_DAILY_AUTO_QC_CAP;
  }
  return Math.min(500, Math.max(1, raw));
}

export function canonicalRecipeHash(recipe: unknown): string | null {
  if (recipe === null || recipe === undefined) return null;
  return recipeSha256(recipe);
}

export type SchedulePostPublishQcReason =
  | 'auto_qc_disabled'
  | 'schema_not_ready'
  | 'prompt_not_found'
  | 'not_published'
  | 'unsupported_audience'
  | 'unsupported_cast'
  | 'already_reviewed_version'
  | 'already_reviewed_recipe'
  | 'already_queued'
  | 'maker_daily_cap'
  | 'daily_cost_cap'
  | 'missing_subject'
  | 'missing_partner_subject'
  | 'missing_staff_admin'
  | 'render_refused';

export type SchedulePostPublishQcOutcome =
  | {
      ok: true;
      deduplicated: boolean;
      autoJobId: string;
      renderId: string;
      subjectSlug: string;
      targetResolution: string;
    }
  | {
      ok: false;
      skipped: true;
      reason: SchedulePostPublishQcReason;
      detail?: string;
    };

/**
 * Best-effort post-publish async 720p QC enqueue with strict per-version recipe matching
 * and atomic advisory-locked cap + slot reservation. Never throws for expected gate/cap conditions.
 */
export async function schedulePostPublishAutoQc(
  deps: {
    sql: SqlRunner;
    store: RenderStore;
    partnerCheck?: PartnerPhotoCheck;
  },
  args: {
    promptId: string;
    authorId?: string | null;
    triggerSource?: QcAutoTriggerSource;
    env?: Record<string, string | undefined>;
    force?: boolean;
  },
): Promise<SchedulePostPublishQcOutcome> {
  const env = args.env ?? process.env;
  if (!templateAutoQcEnabled(env)) {
    return { ok: false, skipped: true, reason: 'auto_qc_disabled' };
  }
  if (!(await templateAutoQcSchemaReady(deps.sql))) {
    return { ok: false, skipped: true, reason: 'schema_not_ready' };
  }

  const prompt = await loadPromptById(deps.sql, args.promptId);
  if (!prompt || prompt.deletedAt || prompt.purgedAt) {
    return { ok: false, skipped: true, reason: 'prompt_not_found' };
  }
  if (prompt.status !== 'published') {
    return { ok: false, skipped: true, reason: 'not_published' };
  }
  if (prompt.audience === 'brand') {
    return { ok: false, skipped: true, reason: 'unsupported_audience' };
  }
  if (prompt.cast !== 'solo' && prompt.cast !== 'couple') {
    return { ok: false, skipped: true, reason: 'unsupported_cast' };
  }

  const versionNumber = prompt.versionNumber ?? 1;

  if (!args.force) {
    const { rows: versionJobs } = await deps.sql.query<{
      id: string;
      render_id: string | null;
      status: string;
      target_resolution: string;
      subject_slug: string | null;
    }>(
      `select j.id, j.render_id, j.status, j.target_resolution, s.slug as subject_slug
         from template_qc_auto_jobs j
         left join template_qc_subjects s on s.id = j.subject_id
        where j.prompt_id = $1
          and j.version_number = $2
        order by j.created_at desc
        limit 10`,
      [prompt.id, versionNumber],
    );

    const activeJob = versionJobs.find(
      (job) =>
        job.status === 'queued' ||
        job.status === 'rendering' ||
        job.status === 'awaiting_ai_review' ||
        job.status === 'ai_reviewing',
    );
    if (activeJob) {
      if (activeJob.render_id) {
        return {
          ok: true,
          deduplicated: true,
          autoJobId: activeJob.id,
          renderId: activeJob.render_id,
          subjectSlug: activeJob.subject_slug ?? '',
          targetResolution: activeJob.target_resolution,
        };
      }
      return { ok: false, skipped: true, reason: 'already_queued' };
    }

    const reviewedJob = versionJobs.find(
      (job) => job.status === 'passed' || job.status === 'needs_human',
    );
    if (reviewedJob) {
      if (reviewedJob.status === 'passed' && prompt.qcStatus === 'pending') {
        await markPromptQcPassed(deps.sql, prompt.id, versionNumber).catch(() => false);
      }
      return { ok: false, skipped: true, reason: 'already_reviewed_version' };
    }

    const { rows: recipeRows } = await deps.sql.query<{ recipe: unknown }>(
      `select to_jsonb(p.*)->'recipe' as recipe from prompt_items p where p.id = $1`,
      [prompt.id],
    );
    const currentHash = canonicalRecipeHash(recipeRows[0]?.recipe ?? null);
    if (currentHash) {
      const { rows: tableFlags } = await deps.sql.query<{ versions_ready: boolean }>(
        `select (to_regclass('public.prompt_item_versions') is not null) as versions_ready`,
      );

      if (tableFlags[0]?.versions_ready) {
        const { rows: passedVersions } = await deps.sql.query<{ recipe: unknown; spec_hash: string }>(
          `select v.recipe, v.spec_hash
             from prompt_item_versions v
             join template_qc_auto_jobs j
               on j.prompt_id = v.prompt_id
              and j.version_number = v.version_number
            where v.prompt_id = $1
              and j.status = 'passed'
            order by v.version_number desc
            limit 20`,
          [prompt.id],
        );
        if (
          passedVersions.some(
            (row) => row.spec_hash === currentHash || canonicalRecipeHash(row.recipe) === currentHash,
          )
        ) {
          if (prompt.qcStatus === 'pending') {
            await markPromptQcPassed(deps.sql, prompt.id, versionNumber).catch(() => false);
          }
          return { ok: false, skipped: true, reason: 'already_reviewed_recipe' };
        }
      }
    }
  }

  const outcome = await enqueueAutoQcForPrompt(deps, {
    promptId: prompt.id,
    triggerSource: args.triggerSource ?? 'maker_submit',
    autoPublishOnPass: false,
    env,
    dailyCaps: {
      globalCap: dailyAutoQcCap(env),
      makerCap: makerDailyAutoQcCap(env),
      ownerId: args.authorId ?? prompt.authorId,
    },
  });

  if (!outcome.ok) {
    return {
      ok: false,
      skipped: true,
      reason: outcome.reason,
      ...(outcome.detail ? { detail: outcome.detail } : {}),
    };
  }
  return outcome;
}

/**
 * Recovers published public `solo`/`couple` templates left in `qc_status = 'pending'` without
 * starving behind unsupported casts or per-maker daily caps.
 */
export async function recoverPendingAutoQcPrompts(
  deps: {
    sql: SqlRunner;
    store: RenderStore;
    partnerCheck?: PartnerPhotoCheck;
  },
  options?: {
    limit?: number;
    env?: Record<string, string | undefined>;
  },
): Promise<{ scanned: number; enqueued: number; skipped: number }> {
  const env = options?.env ?? process.env;
  if (
    !templateAutoQcEnabled(env) ||
    !(await qcStatusSchemaReady(deps.sql)) ||
    !(await templateAutoQcSchemaReady(deps.sql))
  ) {
    return { scanned: 0, enqueued: 0, skipped: 0 };
  }

  const limit = Math.max(1, Math.min(20, Math.floor(options?.limit ?? 3)));
  const candidateLimit = Math.min(30, limit * 5);
  const { rows } = await deps.sql.query<{
    id: string;
    author_id: string | null;
    version_number: number | null;
  }>(
    `select p.id,
            p.author_id,
            coalesce((to_jsonb(p.*)->>'version_number')::int, 1) as version_number
       from prompt_items p
      where p.status = 'published'
        and p.audience = 'public'
        and p.qc_status = 'pending'
        and coalesce(to_jsonb(p.*)->>'cast_kind', 'solo') in ('solo', 'couple')
        and coalesce(to_jsonb(p.*)->>'deleted_at', '') = ''
        and coalesce(to_jsonb(p.*)->>'purged_at', '') = ''
        and not exists (
          select 1
            from template_qc_auto_jobs j
           where j.prompt_id = p.id
             and j.version_number = coalesce((to_jsonb(p.*)->>'version_number')::int, 1)
             and j.status in ('queued', 'rendering', 'awaiting_ai_review', 'ai_reviewing', 'passed', 'needs_human')
        )
      order by p.updated_at asc
      limit $1`,
    [candidateLimit],
  );

  let scanned = 0;
  let enqueued = 0;
  let skipped = 0;
  const cappedMakers = new Set<string>();

  for (const row of rows) {
    if (enqueued >= limit) break;
    scanned += 1;

    if (row.author_id && cappedMakers.has(row.author_id)) {
      skipped += 1;
      continue;
    }

    const res = await schedulePostPublishAutoQc(deps, {
      promptId: row.id,
      authorId: row.author_id,
      triggerSource: 'maker_submit',
      env,
    }).catch(() => ({ ok: false as const, skipped: true as const, reason: 'render_refused' as const }));

    if (res.ok) {
      if (!res.deduplicated) enqueued += 1;
      else skipped += 1;
    } else {
      skipped += 1;
      if (res.reason === 'maker_daily_cap' && row.author_id) {
        cappedMakers.add(row.author_id);
        continue;
      }
      if (res.reason === 'unsupported_cast') {
        await markPromptQcNeedsHuman(deps.sql, row.id, Number(row.version_number) || 1).catch(() => false);
        continue;
      }
      if (
        res.reason === 'daily_cost_cap' ||
        res.reason === 'missing_subject' ||
        res.reason === 'missing_staff_admin'
      ) {
        break;
      }
    }
  }

  return { scanned, enqueued, skipped };
}
