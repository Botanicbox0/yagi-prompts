import { randomBytes, randomUUID } from 'node:crypto';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { resolveRuntimeMode } from '@/lib/runtime-mode';
import { DISPLAY_NAME_MAX, HEADLINE_MAX, lineOf } from './fields';
import { isReservedMakerHandle, makerBioOf, makerHandleOf } from './profile';
import { suggestCompanyMakerHandle, type CompanyMakerOption } from './company-handle';

/**
 * Admin operations to create and rename internal company AI creative persona accounts
 * (`platform_creators.payout = 'company'`) without requiring staff to register separate Gmail
 * accounts in Supabase Auth.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CompanyMakerAdminError =
  | 'forbidden'
  | 'unavailable'
  | 'not_found'
  | 'invalid_name'
  | 'invalid_handle'
  | 'reserved_handle'
  | 'handle_taken'
  | 'invalid_headline'
  | 'invalid_bio'
  | 'auth_failed';

export interface CompanyMakerAuthAdmin {
  createStudioAuthUser(displayName: string | null): Promise<string>;
  deleteStudioAuthUser(userId: string): Promise<void>;
}

export interface CreateCompanyMakerInput {
  displayName: unknown;
  handle?: unknown;
  headline?: unknown;
  bio?: unknown;
  publicProfile?: unknown;
}

export type CreateCompanyMakerResult =
  | { ok: true; maker: CompanyMakerOption; affectedHandles: string[] }
  | { ok: false; error: CompanyMakerAdminError };

export interface UpdateCompanyMakerInput {
  userId: string;
  displayName?: unknown;
  handle?: unknown;
  headline?: unknown;
  bio?: unknown;
  publicProfile?: unknown;
}

export type UpdateCompanyMakerResult =
  | {
      ok: true;
      maker: CompanyMakerOption;
      previousHandle: string;
      syncedTemplateCount: number;
      affectedHandles: string[];
    }
  | { ok: false; error: CompanyMakerAdminError };

export function defaultCompanyMakerAuthAdmin(sql: SqlRunner): CompanyMakerAuthAdmin {
  if (resolveRuntimeMode(process.env) === 'local' || process.env.NODE_ENV === 'test') {
    return {
      async createStudioAuthUser() {
        const id = randomUUID();
        await sql.query('insert into auth.users (id) values ($1)', [id]);
        return id;
      },
      async deleteStudioAuthUser(userId) {
        await sql.query('delete from auth.users where id = $1', [userId]);
      },
    };
  }

  return {
    async createStudioAuthUser(displayName) {
      const { createServiceClient } = await import('@/lib/supabase/service-client');
      const syntheticEmail = `creative-${randomUUID().replace(/-/g, '').slice(0, 12)}@studio.twings.invalid`;
      const password = randomBytes(32).toString('hex');
      const { data, error } = await createServiceClient().auth.admin.createUser({
        email: syntheticEmail,
        password,
        email_confirm: false,
        user_metadata: {
          studio_company_maker: true,
          ...(displayName ? { display_name: displayName } : {}),
        },
      });
      if (error || !data.user?.id) {
        throw new Error(`auth admin createUser: ${error?.message ?? 'missing user id'}`);
      }
      return data.user.id;
    },
    async deleteStudioAuthUser(userId) {
      const { createServiceClient } = await import('@/lib/supabase/service-client');
      const { error } = await createServiceClient().auth.admin.deleteUser(userId);
      if (!error) return;
      if (error.status === 404 || /not found/i.test(error.message)) return;
      throw new Error(`auth admin deleteUser: ${error.status ?? 'error'}`);
    },
  };
}

async function isDatabaseAdmin(sql: SqlRunner, adminUserId: string): Promise<boolean> {
  if (!UUID_RE.test(adminUserId)) return false;
  const { rows } = await sql.query<{ is_admin: boolean }>(
    'select is_admin from profiles where id = $1::uuid limit 1',
    [adminUserId],
  );
  return rows[0]?.is_admin === true;
}

async function companyMakerSchemaReady(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(
    `select (
       select count(*) from pg_attribute
        where attrelid = to_regclass('public.platform_creators')
          and attname in ('handle', 'public_profile', 'bio', 'display_name', 'headline', 'payout', 'profile_updated_at')
          and not attisdropped
     ) = 7 as ready`,
  );
  return rows[0]?.ready === true;
}

async function writeCompanyMakerAccountAudit(
  tx: SqlRunner,
  args: {
    actorId: string;
    entityId: string;
    action: 'company_maker.create' | 'company_maker.update';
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
    // Best-effort audit in minimal test harnesses lacking platform_audit.
  }
}

function isPgUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';
}

/**
 * Provisions a new internal company AI creative persona account (`payout = 'company'`, `active = true`).
 * Pre-validates handle availability before touching Supabase Auth and cleans up the Auth user on DB failure.
 */
export async function createCompanyMaker(
  sql: SqlRunner,
  adminUserId: string,
  input: CreateCompanyMakerInput,
  deps?: { authAdmin?: CompanyMakerAuthAdmin },
): Promise<CreateCompanyMakerResult> {
  if (!(await isDatabaseAdmin(sql, adminUserId))) return { ok: false, error: 'forbidden' };
  if (!(await companyMakerSchemaReady(sql))) return { ok: false, error: 'unavailable' };

  const displayName = lineOf(input.displayName, DISPLAY_NAME_MAX);
  if (displayName === false || displayName === null) {
    return { ok: false, error: 'invalid_name' };
  }

  let handle: string | null = null;
  if (typeof input.handle === 'string') {
    if (input.handle.trim() === '') {
      handle = suggestCompanyMakerHandle(displayName) || null;
    } else {
      handle = makerHandleOf(input.handle);
    }
  } else if (input.handle === undefined || input.handle === null) {
    handle = suggestCompanyMakerHandle(displayName) || null;
  } else {
    return { ok: false, error: 'invalid_handle' };
  }
  if (!handle) return { ok: false, error: 'invalid_handle' };
  if (isReservedMakerHandle(handle)) return { ok: false, error: 'reserved_handle' };

  const headline = lineOf(input.headline, HEADLINE_MAX);
  if (headline === false) return { ok: false, error: 'invalid_headline' };

  const bio = makerBioOf(input.bio);
  if (!bio.ok) return { ok: false, error: 'invalid_bio' };

  const publicProfile = input.publicProfile !== false;

  const { rows: taken } = await sql.query<{ user_id: string }>(
    'select user_id from platform_creators where lower(handle) = $1 limit 1',
    [handle],
  );
  if (taken.length > 0) return { ok: false, error: 'handle_taken' };

  const authAdmin = deps?.authAdmin ?? defaultCompanyMakerAuthAdmin(sql);
  let userId: string;
  try {
    userId = await authAdmin.createStudioAuthUser(displayName);
  } catch {
    return { ok: false, error: 'auth_failed' };
  }

  try {
    await sql.transaction(async (tx) => {
      await tx.query(
        `insert into profiles (id, email, display_name, locale, plan, is_admin)
         values ($1, null, $2, 'ko', 'free', false)
         on conflict (id) do update set display_name = coalesce(profiles.display_name, excluded.display_name)`,
        [userId, displayName],
      );
      await tx.query(
        `insert into platform_creators (
           user_id, active, approved_by, contract_version,
           payout, handle, display_name, headline, bio, public_profile, profile_updated_at
         ) values ($1, true, $2, 'company-v1', 'company', $3, $4, $5, $6, $7, now())`,
        [userId, adminUserId, handle, displayName, headline, bio.bio, publicProfile],
      );
      await writeCompanyMakerAccountAudit(tx, {
        actorId: adminUserId,
        entityId: userId,
        action: 'company_maker.create',
        reason: 'admin_create_company_maker',
        details: { handle, displayName, headline, publicProfile },
      });
    });
  } catch (err) {
    await authAdmin.deleteStudioAuthUser(userId).catch(() => {});
    if (isPgUniqueViolation(err)) return { ok: false, error: 'handle_taken' };
    throw err;
  }

  return {
    ok: true,
    maker: {
      userId,
      handle,
      displayName,
      headline,
      bio: bio.bio,
      publicProfile,
    },
    affectedHandles: [handle],
  };
}

interface ExistingCompanyMakerRow {
  user_id: string;
  handle: string | null;
  public_profile: boolean;
  creator_display_name: string | null;
  headline: string | null;
  bio: string | null;
  profile_display_name: string | null;
  profile_email: string | null;
}

/**
 * Updates an active `payout = 'company'` account's `displayName`, `@handle`, `headline`, `bio`,
 * and/or `publicProfile`. Postgres `maker_profile_sync` automatically propagates handle and
 * public visibility changes to every attributed `source = 'yagi'` template.
 */
export async function updateCompanyMaker(
  sql: SqlRunner,
  adminUserId: string,
  input: UpdateCompanyMakerInput,
): Promise<UpdateCompanyMakerResult> {
  if (!(await isDatabaseAdmin(sql, adminUserId))) return { ok: false, error: 'forbidden' };
  if (!(await companyMakerSchemaReady(sql))) return { ok: false, error: 'unavailable' };

  const userId = input.userId.trim();
  if (!UUID_RE.test(userId)) return { ok: false, error: 'not_found' };

  const { rows } = await sql.query<ExistingCompanyMakerRow>(
    `select c.user_id,
            c.handle,
            coalesce((to_jsonb(c.*)->>'public_profile')::boolean, false) as public_profile,
            nullif(btrim(to_jsonb(c.*)->>'display_name'), '') as creator_display_name,
            nullif(btrim(to_jsonb(c.*)->>'headline'), '') as headline,
            nullif(btrim(to_jsonb(c.*)->>'bio'), '') as bio,
            p.display_name as profile_display_name,
            p.email as profile_email
       from platform_creators c
       left join profiles p on p.id = c.user_id
      where c.user_id = $1::uuid
        and c.active = true
        and to_jsonb(c.*)->>'payout' = 'company'
      limit 1`,
    [userId],
  );
  const existing = rows[0];
  if (!existing || !existing.handle) return { ok: false, error: 'not_found' };

  const previousHandle = existing.handle;

  let nextHandle = existing.handle;
  if ('handle' in input && input.handle !== undefined) {
    const parsed = makerHandleOf(input.handle);
    if (!parsed) return { ok: false, error: 'invalid_handle' };
    if (parsed !== existing.handle) {
      if (isReservedMakerHandle(parsed)) return { ok: false, error: 'reserved_handle' };
      const { rows: conflicts } = await sql.query<{ user_id: string }>(
        'select user_id from platform_creators where lower(handle) = $1 and user_id <> $2::uuid limit 1',
        [parsed, userId],
      );
      if (conflicts.length > 0) return { ok: false, error: 'handle_taken' };
    }
    nextHandle = parsed;
  }

  let nextDisplayName: string | null =
    existing.creator_display_name ?? existing.profile_display_name ?? null;
  if ('displayName' in input && input.displayName !== undefined) {
    const parsedName = lineOf(input.displayName, DISPLAY_NAME_MAX);
    if (parsedName === false || parsedName === null) {
      return { ok: false, error: 'invalid_name' };
    }
    nextDisplayName = parsedName;
  }

  let nextHeadline: string | null = existing.headline;
  if ('headline' in input && input.headline !== undefined) {
    const parsedHeadline = lineOf(input.headline, HEADLINE_MAX);
    if (parsedHeadline === false) return { ok: false, error: 'invalid_headline' };
    nextHeadline = parsedHeadline;
  }

  let nextBio: string | null = existing.bio;
  if ('bio' in input && input.bio !== undefined) {
    const parsedBio = makerBioOf(input.bio);
    if (!parsedBio.ok) return { ok: false, error: 'invalid_bio' };
    nextBio = parsedBio.bio;
  }

  const nextPublicProfile =
    typeof input.publicProfile === 'boolean' ? input.publicProfile : existing.public_profile;

  let syncedTemplateCount = 0;
  try {
    await sql.transaction(async (tx) => {
      await tx.query(
        `update platform_creators
            set handle = $2,
                display_name = $3,
                headline = $4,
                bio = $5,
                public_profile = $6,
                profile_updated_at = now()
          where user_id = $1::uuid
            and active = true
            and payout = 'company'`,
        [userId, nextHandle, nextDisplayName, nextHeadline, nextBio, nextPublicProfile],
      );

      // Sync profiles.display_name only for synthetic studio persona rows (email IS NULL),
      // leaving real staff accounts' personal profiles untouched.
      if (existing.profile_email === null && nextDisplayName !== null) {
        await tx.query(
          'update profiles set display_name = $2, updated_at = now() where id = $1::uuid and email is null',
          [userId, nextDisplayName],
        );
      }

      const { rows: countRows } = await tx.query<{ n: number }>(
        "select count(*)::int as n from prompt_items where author_id = $1::uuid and source::text = 'yagi' and audience = 'public'",
        [userId],
      );
      syncedTemplateCount = countRows[0]?.n ?? 0;

      await writeCompanyMakerAccountAudit(tx, {
        actorId: adminUserId,
        entityId: userId,
        action: 'company_maker.update',
        reason: 'admin_update_company_maker',
        details: {
          from: {
            handle: existing.handle,
            displayName: existing.creator_display_name,
            headline: existing.headline,
            publicProfile: existing.public_profile,
          },
          to: {
            handle: nextHandle,
            displayName: nextDisplayName,
            headline: nextHeadline,
            publicProfile: nextPublicProfile,
          },
          syncedTemplateCount,
        },
      });
    });
  } catch (err) {
    if (isPgUniqueViolation(err)) return { ok: false, error: 'handle_taken' };
    throw err;
  }

  const affectedHandles = Array.from(new Set([previousHandle, nextHandle].filter(Boolean)));
  return {
    ok: true,
    maker: {
      userId,
      handle: nextHandle,
      displayName: nextDisplayName,
      headline: nextHeadline,
      bio: nextBio,
      publicProfile: nextPublicProfile,
    },
    previousHandle,
    syncedTemplateCount,
    affectedHandles,
  };
}
