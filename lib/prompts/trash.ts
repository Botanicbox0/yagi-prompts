import type { SqlRunner } from '@/lib/db/sql-runner';
import { promptLengthRefusal } from '@/lib/prompts/prompt-length';
import { promptSoftDeleteSchemaReady } from '@/lib/prompts/repo';
import { toTemplateCast, type PromptStatus } from '@/lib/prompts/schemas';
import type { StorageDriver } from '@/lib/storage';
import {
  deleteUnreferencedPublicObject,
  extractPromptMediaKeys,
} from './purge-media';

/**
 * 30-day template trash grace window and scheduled permanent purge.
 *
 * Deleting a template in `/admin/prompts/[id]` transitions it to trash (`deleted_at = now()`,
 * `purge_after = now() + 30 days`, `status = 'archived'`, `featured = false`) so it vanishes from
 * all public, creator, MCP, and active admin surfaces immediately while allowing one-click restore
 * for 30 days. Once `purge_after` lapses, the scheduled pass either hard-deletes unreferenced rows
 * or irreversibly scrubs protected rows that carry `RESTRICT`/`NO ACTION` order/render/format
 * history (`billing_payments`, `render_jobs`, `platform_formats`, etc.) so financial/legal logs
 * stay intact without entering a retry failure loop.
 */

export const PROMPT_TRASH_GRACE_DAYS = 30;
const DAY_MS = 86_400_000;

export function daysUntilPurge(purgeAfterIso: string | null | undefined, now: Date = new Date()): number {
  if (!purgeAfterIso) return 0;
  const target = new Date(purgeAfterIso).getTime();
  if (!Number.isFinite(target)) return 0;
  return Math.max(0, Math.ceil((target - now.getTime()) / DAY_MS));
}

export type TrashPromptResult =
  | { ok: true; slug: string; authorHandle: string | null; purgeAfter: string }
  | { ok: false; code: 'unavailable' | 'notFound' | 'badTransition'; detail?: string };

export type RestorePromptResult =
  | {
      ok: true;
      slug: string;
      authorHandle: string | null;
      restoredStatus: PromptStatus;
    }
  | { ok: false; code: 'unavailable' | 'notFound' | 'badTransition'; detail?: string };

export interface PromptPurgePassReport {
  checked: number;
  hardDeleted: number;
  scrubbed: number;
  storageDeleted: number;
  failed: number;
}

interface LockRow {
  id: string;
  slug: string;
  audience: string;
  source: string;
  status: PromptStatus;
  author_handle: string | null;
  prompt_text: string;
  reject_reason: string | null;
  medium: string;
  engine: string | null;
  runtime_seconds: number | null;
  cast_kind: string | null;
  recipe: unknown;
  media: unknown;
  deleted_at: Date | string | null;
  purge_after: Date | string | null;
  deleted_from_status: PromptStatus | null;
  deleted_by: string | null;
  purged_at: Date | string | null;
}

const LOCK_ROW_SELECT = `
  select id, slug, audience, source::text as source, status::text as status, author_handle,
         prompt_text, reject_reason, medium::text as medium, engine, runtime_seconds,
         coalesce(to_jsonb(prompt_items.*)->>'cast_kind', 'solo') as cast_kind,
         to_jsonb(prompt_items.*)->'recipe' as recipe,
         media,
         deleted_at, purge_after, deleted_from_status, deleted_by, purged_at
    from prompt_items
   where id = $1
     for update`;

async function recipeTableReady(tx: SqlRunner): Promise<boolean> {
  const { rows } = await tx.query<{ ready: boolean }>(
    `select exists (
       select 1 from pg_attribute
        where attrelid = to_regclass('public.prompt_items')
          and attname = 'recipe'
          and not attisdropped
     ) as ready`,
  );
  return rows[0]?.ready === true;
}

async function writeTrashAudit(
  tx: SqlRunner,
  args: {
    actorId: string | null;
    entityId: string;
    action: 'prompt.delete' | 'prompt.restore' | 'prompt.purge';
    reason: string;
    details: Record<string, unknown>;
  },
): Promise<void> {
  try {
    const { rows } = await tx.query<{ t: string | null }>(
      "select to_regclass('public.platform_audit')::text as t",
    );
    if (!rows[0]?.t) return;
    await tx.query(
      'insert into platform_audit (actor_id, entity_id, action, reason, details) values ($1, $2, $3, $4, $5::jsonb)',
      [args.actorId, args.entityId, args.action, args.reason, JSON.stringify(args.details)],
    );
  } catch {
    // Non-blocking in minimal schemas lacking platform_audit.
  }
}

export async function trashPrompt(
  sql: SqlRunner,
  input: { id: string; actorId: string | null; now?: Date },
): Promise<TrashPromptResult> {
  if (!(await promptSoftDeleteSchemaReady(sql))) {
    return { ok: false, code: 'unavailable', detail: 'soft-delete migration (0232) missing' };
  }

  const now = input.now ?? new Date();
  const purgeAfterDate = new Date(now.getTime() + PROMPT_TRASH_GRACE_DAYS * DAY_MS);
  const nowIso = now.toISOString();
  const purgeAfterIso = purgeAfterDate.toISOString();

  return sql.transaction(async (tx) => {
    const row = (await tx.query<LockRow>(LOCK_ROW_SELECT, [input.id])).rows[0];
    if (!row || row.audience === 'brand' || row.purged_at !== null) {
      return { ok: false, code: 'notFound' as const };
    }
    if (row.deleted_at !== null) {
      return { ok: false, code: 'badTransition' as const, detail: `${row.slug}: already in trash` };
    }

    await tx.query(
      `update prompt_items
          set deleted_from_status = status::text,
              status = 'archived',
              featured = false,
              deleted_at = $2::timestamptz,
              purge_after = $3::timestamptz,
              deleted_by = $4::uuid
        where id = $1`,
      [row.id, nowIso, purgeAfterIso, input.actorId],
    );

    await writeTrashAudit(tx, {
      actorId: input.actorId,
      entityId: row.id,
      action: 'prompt.delete',
      reason: 'admin_trash_template_30d',
      details: {
        slug: row.slug,
        fromStatus: row.status,
        purgeAfter: purgeAfterIso,
      },
    });

    return {
      ok: true as const,
      slug: row.slug,
      authorHandle: row.author_handle,
      purgeAfter: purgeAfterIso,
    };
  });
}

export async function restorePrompt(
  sql: SqlRunner,
  input: { id: string; actorId: string | null; now?: Date },
): Promise<RestorePromptResult> {
  if (!(await promptSoftDeleteSchemaReady(sql))) {
    return { ok: false, code: 'unavailable', detail: 'soft-delete migration (0232) missing' };
  }

  const now = input.now ?? new Date();

  return sql.transaction(async (tx) => {
    const row = (await tx.query<LockRow>(LOCK_ROW_SELECT, [input.id])).rows[0];
    if (!row || row.audience === 'brand' || row.purged_at !== null || row.deleted_at === null) {
      return { ok: false, code: 'notFound' as const };
    }

    const purgeAtMs = row.purge_after ? new Date(row.purge_after).getTime() : 0;
    if (!Number.isFinite(purgeAtMs) || purgeAtMs <= now.getTime()) {
      return {
        ok: false,
        code: 'badTransition' as const,
        detail: `${row.slug}: 30-day recovery window expired`,
      };
    }

    let targetStatus: PromptStatus = row.deleted_from_status ?? 'archived';
    if (targetStatus === 'rejected' && !row.reject_reason?.trim()) {
      targetStatus = 'archived';
    }
    if (targetStatus === 'published') {
      const hasRecipe = await recipeTableReady(tx);
      const lengthErr = promptLengthRefusal('promptText', {
        promptText: row.prompt_text,
        recipe: row.recipe,
        recipeReady: hasRecipe && row.recipe !== null,
        medium: row.medium,
        engine: row.engine,
        runtimeSeconds: row.runtime_seconds,
        cast: toTemplateCast(row.cast_kind),
      });
      if (lengthErr !== null) {
        targetStatus = 'archived';
      }
    }

    await tx.query(
      `update prompt_items
          set status = $2,
              published_at = case when $2 = 'published' then coalesce(published_at, now()) else published_at end,
              deleted_at = null,
              purge_after = null,
              deleted_from_status = null,
              deleted_by = null
        where id = $1`,
      [row.id, targetStatus],
    );

    await writeTrashAudit(tx, {
      actorId: input.actorId,
      entityId: row.id,
      action: 'prompt.restore',
      reason: 'admin_restore_template',
      details: {
        slug: row.slug,
        restoredStatus: targetStatus,
        deletedFromStatus: row.deleted_from_status,
      },
    });

    return {
      ok: true as const,
      slug: row.slug,
      authorHandle: row.author_handle,
      restoredStatus: targetStatus,
    };
  });
}

const BLOCKING_REF_CHECKS: ReadonlyArray<{ table: string; column: 'template_id' | 'id' }> = [
  { table: 'billing_payments', column: 'template_id' },
  { table: 'render_jobs', column: 'template_id' },
  { table: 'platform_formats', column: 'template_id' },
  { table: 'platform_format_revisions', column: 'template_id' },
  { table: 'platform_image_offers', column: 'template_id' },
  { table: 'brand_production_templates', column: 'id' },
  { table: 'campaign_productions', column: 'template_id' },
  { table: 'campaign_render_jobs', column: 'template_id' },
];

const SCRUB_OPTIONAL_CHILD_TABLES: ReadonlyArray<{ table: string; column: 'prompt_id' | 'template_id' }> = [
  { table: 'prompt_item_references', column: 'prompt_id' },
  { table: 'creator_post_templates', column: 'template_id' },
  { table: 'platform_ratings', column: 'template_id' },
  { table: 'platform_quality', column: 'template_id' },
];

async function findBlockingTables(tx: SqlRunner, promptId: string): Promise<string[]> {
  const blockers: string[] = [];
  for (const check of BLOCKING_REF_CHECKS) {
    const reg = (await tx.query<{ t: string | null }>(`select to_regclass($1)::text as t`, [`public.${check.table}`])).rows[0];
    if (!reg?.t) continue;
    const { rows } = await tx.query<{ hit: boolean }>(
      `select exists (select 1 from ${check.table} where ${check.column} = $1::uuid) as hit`,
      [promptId],
    );
    if (rows[0]?.hit) blockers.push(check.table);
  }
  return blockers;
}

async function cleanupUnreferencedMedia(
  sql: SqlRunner,
  storage: StorageDriver,
  rawMedia: unknown,
  deletePublicObject: (key: string) => Promise<boolean>,
): Promise<number> {
  const { stagingKeys, publishedKeys } = extractPromptMediaKeys(rawMedia);
  let deletedCount = 0;

  for (const key of stagingKeys) {
    const refCount = (
      await sql.query<{ n: number }>(
        'select count(*)::int as n from prompt_items where media is not null and media::text like $1',
        [`%${key}%`],
      )
    ).rows[0]?.n ?? 0;
    if (refCount === 0 && storage.releaseStaging) {
      try {
        await storage.releaseStaging(key);
        deletedCount += 1;
      } catch {
        // Best-effort cleanup; DB state already committed permanently.
      }
    }
  }

  const hasPublishAssets = Boolean(
    (await sql.query<{ t: string | null }>("select to_regclass('public.publish_assets')::text as t")).rows[0]?.t,
  );
  for (const key of publishedKeys) {
    const promptRefs = (
      await sql.query<{ n: number }>(
        'select count(*)::int as n from prompt_items where media is not null and media::text like $1',
        [`%${key}%`],
      )
    ).rows[0]?.n ?? 0;
    if (promptRefs > 0) continue;

    if (hasPublishAssets) {
      const assetRefs = (
        await sql.query<{ n: number }>(
          'select count(*)::int as n from publish_assets where target_key = $1',
          [key],
        )
      ).rows[0]?.n ?? 0;
      if (assetRefs > 0) continue;
    }

    try {
      if (await deletePublicObject(key)) deletedCount += 1;
    } catch {
      // Best-effort cleanup; DB row already purged.
    }
  }

  return deletedCount;
}

/**
 * Permanently purges trashed templates whose 30-day recovery window (`purge_after <= now`) has expired.
 * - Unreferenced templates are physically deleted (`DELETE FROM prompt_items`), freeing the slug and cascading child tables.
 * - Templates referenced by billing orders, render jobs, or platform formats are scrubbed to an irreversible tombstone
 *   (`purged_at = now()`, original `slug` released) so FK integrity and audit logs remain intact without retry loops.
 */
export async function runPromptPurgePass(deps: {
  sql: SqlRunner;
  storage: StorageDriver;
  deletePublicObject?: (key: string) => Promise<boolean>;
  now?: Date;
  limit?: number;
  onRevalidate?: (authorHandles: string[]) => void;
}): Promise<PromptPurgePassReport> {
  const report: PromptPurgePassReport = {
    checked: 0,
    hardDeleted: 0,
    scrubbed: 0,
    storageDeleted: 0,
    failed: 0,
  };
  if (!(await promptSoftDeleteSchemaReady(deps.sql))) return report;

  const now = deps.now ?? new Date();
  const nowIso = now.toISOString();
  const limit = Math.max(1, Math.min(deps.limit ?? 20, 100));
  const deletePublic = deps.deletePublicObject ?? deleteUnreferencedPublicObject;

  const dueRows = (
    await deps.sql.query<{ id: string }>(
      `select id from prompt_items
        where audience = 'public'
          and deleted_at is not null
          and purged_at is null
          and purge_after <= $1::timestamptz
        order by purge_after asc
        limit $2`,
      [nowIso, limit],
    )
  ).rows;

  const touchedHandles = new Set<string>();

  for (const item of dueRows) {
    report.checked += 1;
    try {
      const outcome = await deps.sql.transaction(async (tx) => {
        const row = (
          await tx.query<LockRow>(
            `select id, slug, audience, source::text as source, status::text as status, author_handle,
                    prompt_text, reject_reason, medium::text as medium, engine, runtime_seconds,
                    coalesce(to_jsonb(prompt_items.*)->>'cast_kind', 'solo') as cast_kind,
                    to_jsonb(prompt_items.*)->'recipe' as recipe,
                    media,
                    deleted_at, purge_after, deleted_from_status, deleted_by, purged_at
               from prompt_items
              where id = $1
                and audience = 'public'
                and deleted_at is not null
                and purged_at is null
                and purge_after <= $2::timestamptz
                for update skip locked`,
            [item.id, nowIso],
          )
        ).rows[0];
        if (!row) return null;

        const blockers = await findBlockingTables(tx, row.id);
        if (blockers.length === 0) {
          await writeTrashAudit(tx, {
            actorId: row.deleted_by,
            entityId: row.id,
            action: 'prompt.purge',
            reason: 'scheduled_30d_template_purge',
            details: {
              slug: row.slug,
              mode: 'hard_delete',
              deletedAt: row.deleted_at,
              purgeAfter: row.purge_after,
            },
          });
          await tx.query('delete from prompt_items where id = $1', [row.id]);
          return {
            mode: 'hard_delete' as const,
            media: row.media,
            authorHandle: row.author_handle,
          };
        }

        const tombstoneSlug = `purged-${row.id.slice(0, 8)}-${Math.floor(now.getTime() / 1000)}`;
        for (const child of SCRUB_OPTIONAL_CHILD_TABLES) {
          const reg = (await tx.query<{ t: string | null }>(`select to_regclass($1)::text as t`, [`public.${child.table}`])).rows[0];
          if (!reg?.t) continue;
          await tx.query(`delete from ${child.table} where ${child.column} = $1::uuid`, [row.id]);
        }

        // Preserve `recipe`, `disclosure`, `text_visibility`, `source`, and `author_id` so the
        // `platform_private_format()` trigger on linked accepted formats never blocks the scrub.
        await tx.query(
          `update prompt_items
              set slug = $2,
                  status = 'archived',
                  featured = false,
                  catalog_listed = false,
                  prompt_text = '[purged]',
                  media = null,
                  keyframes = null,
                  post_process_spec = null,
                  process_md = null,
                  process_md_ko = null,
                  source_url = null,
                  purged_at = $3::timestamptz
            where id = $1`,
          [row.id, tombstoneSlug, nowIso],
        );

        await writeTrashAudit(tx, {
          actorId: row.deleted_by,
          entityId: row.id,
          action: 'prompt.purge',
          reason: 'scheduled_30d_template_purge',
          details: {
            slug: row.slug,
            tombstoneSlug,
            mode: 'scrub_tombstone',
            blockers,
            deletedAt: row.deleted_at,
            purgeAfter: row.purge_after,
          },
        });

        return {
          mode: 'scrub_tombstone' as const,
          media: row.media,
          authorHandle: row.author_handle,
        };
      });

      if (!outcome) continue;
      if (outcome.mode === 'hard_delete') report.hardDeleted += 1;
      else report.scrubbed += 1;
      if (outcome.authorHandle) touchedHandles.add(outcome.authorHandle);

      report.storageDeleted += await cleanupUnreferencedMedia(
        deps.sql,
        deps.storage,
        outcome.media,
        deletePublic,
      );
    } catch {
      report.failed += 1;
    }
  }

  if (report.hardDeleted > 0 || report.scrubbed > 0) {
    deps.onRevalidate?.([...touchedHandles]);
  }

  return report;
}
