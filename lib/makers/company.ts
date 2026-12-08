import type { SqlRunner } from '@/lib/db/sql-runner';
import {
  normalizeCompanyMakerHandle,
  type CompanyMakerOption,
} from './company-handle';

export type { CompanyMakerOption } from './company-handle';

/**
 * Company-payout maker profiles (`platform_creators.payout = 'company'`, migration 0073).
 *
 * Assigning a company maker to a `source = 'yagi'` template displays the template under that
 * maker's public `/@handle` profile (0060 `maker_template_handle` trigger) while keeping 100%
 * of order revenue with the company (`settle` sets `creator_due = 0` for `payout = 'company'`).
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface CompanyMakerRow {
  user_id: string;
  handle: string;
  public_profile: boolean;
  display_name: string | null;
  headline: string | null;
  bio: string | null;
}

function toOption(row: CompanyMakerRow): CompanyMakerOption {
  return {
    userId: row.user_id,
    handle: row.handle,
    displayName: row.display_name ?? null,
    headline: row.headline ?? null,
    bio: row.bio ?? null,
    publicProfile: row.public_profile === true,
  };
}

async function creatorsTableReady(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ t: string | null }>(
    "select to_regclass('public.platform_creators')::text as t",
  );
  return Boolean(rows[0]?.t);
}

/** Active makers with `payout = 'company'` and an assigned handle, ordered by handle. */
export async function listCompanyMakers(sql: SqlRunner): Promise<CompanyMakerOption[]> {
  if (!(await creatorsTableReady(sql))) return [];
  const { rows } = await sql.query<CompanyMakerRow>(
    `select c.user_id,
            c.handle,
            coalesce((to_jsonb(c.*)->>'public_profile')::boolean, false) as public_profile,
            coalesce(nullif(btrim(to_jsonb(c.*)->>'display_name'), ''), p.display_name) as display_name,
            nullif(btrim(to_jsonb(c.*)->>'headline'), '') as headline,
            nullif(btrim(to_jsonb(c.*)->>'bio'), '') as bio
       from platform_creators c
       left join profiles p on p.id = c.user_id
      where c.active = true
        and to_jsonb(c.*)->>'payout' = 'company'
        and c.handle is not null
      order by c.handle asc`,
  );
  return rows.map(toOption);
}

/**
 * Resolves a single active `payout = 'company'` maker by `userId` and/or `handle`.
 * Returns `null` when missing, inactive, or belongs to an external creator.
 */
export async function resolveCompanyMaker(
  sql: SqlRunner,
  lookup: { userId?: string | null; handle?: string | null },
): Promise<CompanyMakerOption | null> {
  const rawUserId = lookup.userId?.trim() || null;
  const userId = rawUserId && UUID_RE.test(rawUserId) ? rawUserId : null;
  if (rawUserId && !userId) return null;

  const rawHandle = lookup.handle?.trim() || null;
  const handle = rawHandle ? normalizeCompanyMakerHandle(rawHandle) : null;
  if (rawHandle && !handle) return null;

  if (!userId && !handle) return null;
  if (!(await creatorsTableReady(sql))) return null;

  const clauses = [
    'c.active = true',
    "to_jsonb(c.*)->>'payout' = 'company'",
  ];
  const params: unknown[] = [];
  if (userId) {
    params.push(userId);
    clauses.push(`c.user_id = $${params.length}::uuid`);
  }
  if (handle) {
    params.push(handle);
    clauses.push(`lower(c.handle) = $${params.length}`);
  }

  const { rows } = await sql.query<CompanyMakerRow>(
    `select c.user_id,
            coalesce(c.handle, '') as handle,
            coalesce((to_jsonb(c.*)->>'public_profile')::boolean, false) as public_profile,
            coalesce(nullif(btrim(to_jsonb(c.*)->>'display_name'), ''), p.display_name) as display_name,
            nullif(btrim(to_jsonb(c.*)->>'headline'), '') as headline,
            nullif(btrim(to_jsonb(c.*)->>'bio'), '') as bio
       from platform_creators c
       left join profiles p on p.id = c.user_id
      where ${clauses.join(' and ')}
      limit 1`,
    params,
  );
  const row = rows[0];
  if (!row || !row.handle) return null;
  return toOption(row);
}

/**
 * True when `templateId` is linked to a row in `platform_formats` (where 0059's trigger locks
 * `author_id` and enforces `text_visibility = 'hidden'`).
 */
export async function hasLinkedPlatformFormat(sql: SqlRunner, templateId: string): Promise<boolean> {
  if (!UUID_RE.test(templateId)) return false;
  const { rows: ready } = await sql.query<{ t: string | null }>(
    "select to_regclass('public.platform_formats')::text as t",
  );
  if (!ready[0]?.t) return false;
  const { rows } = await sql.query<{ linked: boolean }>(
    'select exists (select 1 from platform_formats where template_id = $1) as linked',
    [templateId],
  );
  return rows[0]?.linked === true;
}
