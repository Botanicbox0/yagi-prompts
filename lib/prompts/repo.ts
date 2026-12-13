import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Visibility } from '@/lib/content/visibility';
import { toTemplateCast, type PromptSource, type PromptStatus, type TemplateCast, type TemplateMedium } from './schemas';
import { templateLookOpen } from '@/lib/flags';
import { isTemplateLook, toTemplateAudience, type TemplateAudience, type TemplateLook } from '@/lib/template-look/look';
import { PostProcessSpecSchema, type PostProcessSpec } from '@/lib/renders/post-process-contract';
import { isPromptQcStatus, type PromptQcStatus } from './qc-gate';
import { parseTemplateTextInputs, type TemplateTextInputSpec } from './text-inputs';

/**
 * PLAN §13 — every `prompt_items` query, in one driver-agnostic module.
 *
 * Same seam as `lib/content/catalog.ts` and `lib/admin/repo.ts`: the acceptance tests drive these
 * against real PGlite, the app drives them against Supabase Postgres through `pg`, and neither
 * needs a session — the CALLER supplies the viewer and the shaping happens above.
 *
 * One ordering rule, spelled once and reused by both rails (§13.2 "featured-first, then newest"):
 * `featured desc, published_at desc, created_at desc`. Ties break deterministically on `created_at`
 * so a page rendered twice is the same page.
 */

export interface PromptRow {
  audience?: 'public' | 'brand';
  id: string;
  slug: string;
  source: PromptSource;
  authorId: string | null;
  authorHandle: string | null;
  status: PromptStatus;
  models: string[];
  title: string;
  titleKo: string | null;
  promptText: string;
  /** The "how it was made" write-up (markdown), per locale. Null is the common case. */
  processMd: string | null;
  processMdKo: string | null;
  /** Where the creator originally posted it (their SNS post), if they gave a link. */
  sourceUrl: string | null;
  textVisibility: Visibility;
  media: unknown;
  useCase: string[];
  featured: boolean;
  /** docs/TEMPLATES-IA.md — what this template produces; the catalogue's first split. */
  medium: TemplateMedium;
  /** docs/CAST-CATEGORIES.md — who is in it; `solo` for every row older than 0078. */
  cast: TemplateCast;
  /** One render, in USD cents. 0 = not for sale yet (the detail page says so, no button). */
  priceCents: number;
  /** The fixed won price a Korean page shows (0018, founder 2026-09-07); 0 = the x,900 suggestion from the dollar price. */
  priceKrw: number;
  /** The 1080p price (0039), same two currencies; 0 = 1080p not offered (lib/twings/resolution.ts). */
  price1080Cents: number;
  price1080Krw: number;
  /** Films only; null for an image template (CHECK in 0015). */
  runtimeSeconds: number | null;
  /** docs/TEMPLATES-IA.md §7 — the render engine (lib/images/engines.ts ids); null = the medium's default. */
  engine: string | null;
  /** The aspect the make step opens in ('4:5', '9:16', …); null = the medium's default. */
  aspectDefault: string | null;
  rejectReason: string | null;
  /** When the weekly-drop alert went out for this template (0023); null = never. One shot. */
  announcedAt: string | null;
  createdAt: string | null;
  publishedAt: string | null;
  /** False for unlisted / blog-hosted creator formats (`0208`); omitted from official storefront listings. */
  catalogListed?: boolean;
  /**
   * docs/PERSONAL-STUDIO.md §3.4.10 — set only when the template is written for one style and `TWINGS_TEMPLATE_LOOK=on`;
   * absent = for anyone (and always absent with the switch off).
   */
  look?: TemplateLook;
  /** Semantic template revision (0234): 1 before first tested change, bumped automatically on edit after staff test/QC. */
  versionNumber?: number;
  /** Deterministic post-process overlay config (0216): logo, subtitles, audio loudness, HyperFrames HTML. */
  postProcessSpec?: PostProcessSpec | null;
  /** Per-template custom text input slots (0236), e.g. custom English name injected into prompt tokens. */
  textInputs?: TemplateTextInputSpec[];
  /** Soft-delete & 30-day trash grace metadata (0232). */
  deletedAt?: string | null;
  purgeAfter?: string | null;
  deletedFromStatus?: PromptStatus | null;
  deletedBy?: string | null;
  purgedAt?: string | null;
  /** Async 720p QC gate status & close metadata (0243). */
  qcStatus?: PromptQcStatus;
  qcClosedAt?: string | null;
  qcClosedReason?: string | null;
}

interface RawRow {
  audience: 'public' | 'brand';
  id: string;
  slug: string;
  source: PromptSource;
  author_id: string | null;
  author_handle: string | null;
  status: PromptStatus;
  models: string[];
  title: string;
  title_ko: string | null;
  prompt_text: string;
  process_md: string | null;
  process_md_ko: string | null;
  source_url: string | null;
  text_visibility: Visibility;
  media: unknown;
  use_case: string[] | null;
  featured: boolean;
  medium: TemplateMedium;
  cast_kind?: string | null;
  price_cents: number;
  price_krw: number | null;
  price_1080_cents?: number | null;
  price_1080_krw?: number | null;
  runtime_seconds: number | null;
  engine: string | null;
  aspect_default: string | null;
  reject_reason: string | null;
  version_number?: number | null;
  announced_at?: Date | string | null;
  created_at: Date | string | null;
  published_at: Date | string | null;
  catalog_listed?: boolean | null;
  /** Present only while `TWINGS_TEMPLATE_LOOK=on` (see `columns()`). */
  look?: string | null;
  post_process_spec?: unknown;
  text_inputs?: unknown;
  deleted_at?: Date | string | null;
  purge_after?: Date | string | null;
  deleted_from_status?: PromptStatus | null;
  deleted_by?: string | null;
  purged_at?: Date | string | null;
  qc_status?: string | null;
  qc_closed_at?: Date | string | null;
  qc_closed_reason?: string | null;
}

/**
 * The 1080p price (0039) read through the row's JSON, so a database that has not had 0039 applied
 * yet (the cloud, between merge and migration) still serves every template page — as 720p-only.
 * Writes name the columns directly: they need the migration, and fail loudly without it.
 */
const PRICE_1080_COLUMNS = `coalesce((to_jsonb(prompt_items.*)->>'price_1080_cents')::int, 0) as price_1080_cents,
                 coalesce((to_jsonb(prompt_items.*)->>'price_1080_krw')::int, 0) as price_1080_krw`;

/**
 * docs/CAST-CATEGORIES.md — who is in it (0078). Read through the row's JSON like the 1080p price, so
 * a database without 0078 serves every template as `solo`, which is what every row was before it.
 */
const CAST_COLUMN = `coalesce(to_jsonb(prompt_items.*)->>'cast_kind', 'solo') as cast_kind`;
const CATALOG_LISTED_FALLBACK_COLUMN = `coalesce((to_jsonb(prompt_items.*)->>'catalog_listed')::boolean, true) as catalog_listed`;

function baseColumns(hasCatalogListed: boolean): string {
  const catalogCol = hasCatalogListed ? 'catalog_listed' : CATALOG_LISTED_FALLBACK_COLUMN;
  return `id, audience, slug, source, author_id, author_handle, status, models, title, title_ko,
                 prompt_text, process_md, process_md_ko, source_url,
                 text_visibility::text as text_visibility, media, use_case, featured,
                 medium, price_cents, price_krw, runtime_seconds, engine, aspect_default,
                 ${PRICE_1080_COLUMNS},
                 ${CAST_COLUMN},
                 to_jsonb(prompt_items.*)->'post_process_spec' as post_process_spec,
                 to_jsonb(prompt_items.*)->'text_inputs' as text_inputs,
                 to_jsonb(prompt_items.*)->>'deleted_at' as deleted_at,
                 to_jsonb(prompt_items.*)->>'purge_after' as purge_after,
                 to_jsonb(prompt_items.*)->>'deleted_from_status' as deleted_from_status,
                 to_jsonb(prompt_items.*)->>'deleted_by' as deleted_by,
                 to_jsonb(prompt_items.*)->>'purged_at' as purged_at,
                 to_jsonb(prompt_items.*)->>'qc_status' as qc_status,
                 to_jsonb(prompt_items.*)->>'qc_closed_at' as qc_closed_at,
                 to_jsonb(prompt_items.*)->>'qc_closed_reason' as qc_closed_reason,
                 ${catalogCol},
                 coalesce((to_jsonb(prompt_items.*)->>'version_number')::int, 1) as version_number,
                 reject_reason, created_at, published_at, announced_at`;
}

/**
 * docs/PERSONAL-STUDIO.md §3.4.10 — who the template is written for (0190), read through the row's JSON like the cast,
 * so a database without 0190 serves every template as `any`. Selected ONLY while `TWINGS_TEMPLATE_LOOK=on`: with the
 * switch off no query names the column, and every row reads exactly as before.
 */
const LOOK_COLUMN = `coalesce(to_jsonb(prompt_items.*)->>'look', 'any') as look`;

/** The select list, decided per query so the switch is read at call time (the tests flip it per case). */
function columns(hasCatalogListed = false): string {
  const cols = baseColumns(hasCatalogListed);
  return templateLookOpen() ? `${cols},\n                 ${LOOK_COLUMN}` : cols;
}

/** Whether migration 0208 (`catalog_listed` on `prompt_items` and `platform_formats`) is applied. */
export async function catalogListedReady(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(
    `select (
       select count(*) from pg_attribute
        where attrelid in (to_regclass('public.prompt_items'), to_regclass('public.platform_formats'))
          and attname = 'catalog_listed'
          and not attisdropped
     ) = 2 as ready`,
  );
  return rows[0]?.ready === true;
}

/** Defense-in-depth exclusion for trashed/purged rows; safe on pre-0232 schemas via `to_jsonb`. */
const NOT_DELETED = "(to_jsonb(prompt_items.*)->>'deleted_at') is null";

/** Whether migration 0232 (soft delete + 30-day trash columns on `prompt_items`) is applied. */
export async function promptSoftDeleteSchemaReady(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(
    `select (
       select count(*) from pg_attribute
        where attrelid = to_regclass('public.prompt_items')
          and attname in ('deleted_at', 'purge_after', 'deleted_from_status', 'deleted_by', 'purged_at')
          and not attisdropped
     ) = 5 as ready`,
  );
  return rows[0]?.ready === true;
}

/** §13.2 — the one ordering, so the gallery, the admin list and the sitemap never disagree. */
const RAIL_ORDER = 'featured desc, published_at desc nulls last, created_at desc, slug asc';

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function toRow(raw: RawRow): PromptRow {
  return {
    audience: raw.audience,
    id: raw.id,
    slug: raw.slug,
    source: raw.source,
    authorId: raw.author_id,
    authorHandle: raw.author_handle,
    status: raw.status,
    models: raw.models ?? [],
    title: raw.title,
    titleKo: raw.title_ko,
    promptText: raw.prompt_text,
    processMd: raw.process_md,
    processMdKo: raw.process_md_ko,
    sourceUrl: raw.source_url,
    textVisibility: raw.text_visibility,
    media: raw.media,
    useCase: raw.use_case ?? [],
    featured: raw.featured,
    medium: raw.medium,
    cast: toTemplateCast(raw.cast_kind),
    priceCents: raw.price_cents,
    priceKrw: raw.price_krw ?? 0,
    price1080Cents: raw.price_1080_cents ?? 0,
    price1080Krw: raw.price_1080_krw ?? 0,
    runtimeSeconds: raw.runtime_seconds,
    engine: raw.engine,
    aspectDefault: raw.aspect_default,
    rejectReason: raw.reject_reason,
    announcedAt: toIso(raw.announced_at ?? null),
    createdAt: toIso(raw.created_at),
    publishedAt: toIso(raw.published_at),
    catalogListed: raw.catalog_listed !== false,
    ...(isTemplateLook(raw.look) ? { look: raw.look } : {}),
    postProcessSpec: parseStoredPostProcessSpec(raw.post_process_spec),
    textInputs: parseTemplateTextInputs(raw.text_inputs),
    versionNumber: typeof raw.version_number === 'number' && Number.isInteger(raw.version_number) && raw.version_number >= 1 ? raw.version_number : 1,
    deletedAt: toIso(raw.deleted_at ?? null),
    purgeAfter: toIso(raw.purge_after ?? null),
    deletedFromStatus: raw.deleted_from_status ?? null,
    deletedBy: raw.deleted_by ?? null,
    purgedAt: toIso(raw.purged_at ?? null),
    ...(isPromptQcStatus(raw.qc_status) ? { qcStatus: raw.qc_status } : {}),
    qcClosedAt: toIso(raw.qc_closed_at ?? null),
    qcClosedReason: raw.qc_closed_reason ?? null,
  };
}

function parseStoredPostProcessSpec(raw: unknown): PostProcessSpec | null {
  if (raw === null || raw === undefined) return null;
  const parsed = PostProcessSpecSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------
// read paths
// ---------------------------------------------------------------------------

/** Every PUBLISHED & catalog-listed item, both rails, in rail order. The gallery's single query. */
export async function loadPublishedPrompts(sql: SqlRunner): Promise<PromptRow[]> {
  const hasCatalogListed = await catalogListedReady(sql);
  const listedClause = hasCatalogListed ? '\n        and catalog_listed = true' : '';
  const { rows } = await sql.query<RawRow>(
    `select ${columns(hasCatalogListed)} from prompt_items
      where status = 'published'
        and audience = 'public'
        and ${NOT_DELETED}${listedClause}
      order by ${RAIL_ORDER}`,
  );
  return rows.map(toRow);
}

/** Published public items by explicit slug list (includes unlisted `catalog_listed = false` blog/link formats). */
export async function loadPublishedPromptsBySlugs(sql: SqlRunner, slugs: readonly string[]): Promise<PromptRow[]> {
  if (slugs.length === 0) return [];
  const { rows } = await sql.query<RawRow>(
    `select ${columns()} from prompt_items
      where slug = any($1::text[])
        and status = 'published'
        and audience = 'public'
        and ${NOT_DELETED}
      order by ${RAIL_ORDER}`,
    [slugs],
  );
  return rows.map(toRow);
}

/** A maker's own published public items (both catalog-listed and unlisted blog-make formats). */
export async function loadMakerPublishedPrompts(sql: SqlRunner, userId: string): Promise<PromptRow[]> {
  const { rows } = await sql.query<RawRow>(
    `select ${columns()} from prompt_items
      where status = 'published'
        and audience = 'public'
        and ${NOT_DELETED}
        and (
          author_id = $1
          or exists (
            select 1 from platform_formats f
             where f.template_id = prompt_items.id and f.user_id = $1 and f.status = 'accepted'
          )
        )
      order by ${RAIL_ORDER}`,
    [userId],
  );
  return rows.map(toRow);
}

/**
 * By slug, WHATEVER the status.
 *
 * Deliberately unfiltered: the caller decides what a `pending` row means (404 on the public detail
 * page, an editable card in `/admin/prompts`, a "in review" line on `/account`). A repo that
 * filtered here would need three variants and one of them would drift.
 */
export async function loadPromptBySlug(sql: SqlRunner, slug: string): Promise<PromptRow | null> {
  const { rows } = await sql.query<RawRow>(
    `select ${columns()} from prompt_items where slug = $1`,
    [slug],
  );
  return rows[0] ? toRow(rows[0]) : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * By id, with the shape check done HERE rather than at every call site.
 *
 * The id arrives from a URL segment (`/api/prompts/copy/[id]`, `/api/prompts/media/[ref]`), so a
 * malformed one is an ordinary request, not an exception: Postgres would raise `invalid input
 * syntax for type uuid` and turn a 404 into a 500. `null` is the right answer and it is the same
 * answer an unknown-but-well-formed id gets, which is also what a prober should learn.
 */
export async function loadPromptById(sql: SqlRunner, id: string): Promise<PromptRow | null> {
  if (!UUID.test(id)) return null;
  const { rows } = await sql.query<RawRow>(`select ${columns()} from prompt_items where id = $1`, [id]);
  return rows[0] ? toRow(rows[0]) : null;
}

/**
 * §13.2 detail — "4 related (same source or shared use_case, newest)".
 *
 * Shared use-case first (a genuine relation), then same-rail neighbours (a weak one), so a prompt
 * with an unusual tag still gets a full strip instead of an empty one.
 */
export async function loadRelatedPrompts(
  sql: SqlRunner,
  item: { id: string; source: PromptSource; useCase: string[] },
  limit = 4,
): Promise<PromptRow[]> {
  const hasCatalogListed = await catalogListedReady(sql);
  const listedClause = hasCatalogListed ? '\n        and catalog_listed = true' : '';
  const { rows } = await sql.query<RawRow & { shared: boolean }>(
    `select ${columns(hasCatalogListed)}, (use_case && $2::text[]) as shared
       from prompt_items
      where status = 'published'
        and audience = 'public'
        and ${NOT_DELETED}${listedClause}
        and id <> $1
      order by (use_case && $2::text[]) desc,
               (source = $3) desc,
               published_at desc nulls last,
               created_at desc
      limit $4`,
    [item.id, item.useCase, item.source, limit],
  );
  return rows.map(toRow);
}

/** `/account` — "your submissions" (§13.1: slug, status, reject_reason when rejected). */
export async function loadSubmissionsByAuthor(sql: SqlRunner, userId: string): Promise<PromptRow[]> {
  const { rows } = await sql.query<RawRow>(
    `select ${columns()} from prompt_items where author_id = $1 and ${NOT_DELETED} order by created_at desc`,
    [userId],
  );
  return rows.map(toRow);
}

/** The moderation queue: pending first (oldest first — a queue), then everything else. */
export async function loadPromptsByStatus(
  sql: SqlRunner,
  status: PromptStatus,
): Promise<PromptRow[]> {
  const order = status === 'pending' ? 'created_at asc' : RAIL_ORDER;
  const { rows } = await sql.query<RawRow>(
    `select ${columns()} from prompt_items where status = $1 and audience = 'public' and ${NOT_DELETED} order by ${order}`,
    [status],
  );
  return rows.map(toRow);
}

export async function loadAllPrompts(sql: SqlRunner): Promise<PromptRow[]> {
  const { rows } = await sql.query<RawRow>(
    `select ${columns()} from prompt_items where audience = 'public' and ${NOT_DELETED}
      order by (status = 'pending') desc, ${RAIL_ORDER}`,
  );
  return rows.map(toRow);
}

/** Soft-deleted public templates awaiting restoration or 30-day permanent purge. */
export async function loadTrashedPrompts(sql: SqlRunner): Promise<PromptRow[]> {
  if (!(await promptSoftDeleteSchemaReady(sql))) return [];
  const { rows } = await sql.query<RawRow>(
    `select ${columns()} from prompt_items
      where audience = 'public'
        and deleted_at is not null
        and purged_at is null
      order by purge_after asc nulls last, deleted_at desc`,
  );
  return rows.map(toRow);
}

export async function slugExists(sql: SqlRunner, slug: string, exceptId?: string): Promise<boolean> {
  const { rows } = await sql.query<{ n: number }>(
    `select count(*)::int as n from prompt_items where slug = $1 and ($2::uuid is null or id <> $2)`,
    [slug, exceptId ?? null],
  );
  return (rows[0]?.n ?? 0) > 0;
}

// ---------------------------------------------------------------------------
// rate limit (§13.1 — 3 submissions/day/user)
// ---------------------------------------------------------------------------

/**
 * How many items this user has created inside the window.
 *
 * Counted over ALL statuses on purpose: a rejected submission still consumed a moderation slot,
 * and letting a rejection refill the quota is exactly the loop an abuser would run.
 */
export async function countRecentSubmissions(
  sql: SqlRunner,
  userId: string,
  windowHours: number,
): Promise<number> {
  const { rows } = await sql.query<{ n: number }>(
    `select count(*)::int as n from prompt_items
      where author_id = $1 and created_at > now() - ($2 || ' hours')::interval`,
    [userId, String(windowHours)],
  );
  return rows[0]?.n ?? 0;
}

// ---------------------------------------------------------------------------
// write paths
// ---------------------------------------------------------------------------

export interface InsertPromptArgs {
  id: string;
  slug: string;
  source: PromptSource;
  authorId: string | null;
  authorHandle: string | null;
  status: PromptStatus;
  models: string[];
  title: string;
  titleKo: string | null;
  promptText: string;
  processMd?: string | null;
  processMdKo?: string | null;
  sourceUrl?: string | null;
  textVisibility: Visibility;
  media: unknown;
  useCase: string[];
  featured: boolean;
  /** docs/TEMPLATES-IA.md — default 'video' / 0 / null: a row born before templates is a video not yet for sale. */
  medium?: TemplateMedium;
  /** docs/CAST-CATEGORIES.md — default 'solo'. A non-solo cast needs 0078 and says so loudly without it. */
  cast?: TemplateCast;
  priceCents?: number;
  priceKrw?: number;
  price1080Cents?: number;
  price1080Krw?: number;
  runtimeSeconds?: number | null;
  engine?: string | null;
  aspectDefault?: string | null;
  /**
   * Written in the SAME statement as the status, never after it: the
   * `prompt_items_reject_reason_present` CHECK fires at INSERT, so a two-step "insert rejected,
   * then explain why" is rejected by the database — correctly.
   */
  rejectReason?: string | null;
  /** Set only when the row is born published (YAGI authoring); pending rows have none. */
  publishedAt?: 'now' | null;
}

export async function insertPrompt(sql: SqlRunner, args: InsertPromptArgs): Promise<void> {
  await sql.query(
    `insert into prompt_items
       (id, slug, source, author_id, author_handle, status, models, title, title_ko,
        prompt_text, process_md, process_md_ko, source_url,
        text_visibility, media, use_case, featured, reject_reason, published_at,
        medium, price_cents, price_krw, runtime_seconds, engine, aspect_default,
        price_1080_cents, price_1080_krw)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
             $14::visibility, $15::jsonb, $16, $17, $18,
             case when $19::boolean then now() else null end,
             $20, $21, $22, $23, $24, $25, $26, $27)`,
    [
      args.id,
      args.slug,
      args.source,
      args.authorId,
      args.authorHandle,
      args.status,
      args.models,
      args.title,
      args.titleKo,
      args.promptText,
      args.processMd ?? null,
      args.processMdKo ?? null,
      args.sourceUrl ?? null,
      args.textVisibility,
      args.media === null || args.media === undefined ? null : JSON.stringify(args.media),
      args.useCase,
      args.featured,
      args.rejectReason ?? null,
      args.publishedAt === 'now',
      args.medium ?? 'video',
      args.priceCents ?? 0,
      args.priceKrw ?? 0,
      args.runtimeSeconds ?? null,
      args.engine ?? null,
      args.aspectDefault ?? null,
      args.price1080Cents ?? 0,
      args.price1080Krw ?? 0,
    ],
  );
  // The column defaults to 'solo', so only another cast needs the second statement.
  if (args.cast !== undefined && args.cast !== 'solo') await setPromptCast(sql, args.id, args.cast);
}

/** Whether 0078 is applied — the cloud can run this code between merge and migration. */
export async function castSchemaReady(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(
    `select exists (select 1 from information_schema.columns
                     where table_name = 'prompt_items' and column_name = 'cast_kind') as ready`,
  );
  return rows[0]?.ready === true;
}

/**
 * docs/CAST-CATEGORIES.md — who is in it. A database without 0078 holds only `solo` templates, so
 * writing `solo` there is a no-op; any other cast refuses with the migration's name instead of
 * silently publishing a pet or couple template as a solo one.
 */
export async function setPromptCast(sql: SqlRunner, id: string, cast: TemplateCast): Promise<void> {
  if (!(await castSchemaReady(sql))) {
    if (cast === 'solo') return;
    throw new Error('prompt_items.cast_kind is missing — apply 0078_core_template_cast first');
  }
  await sql.query('update prompt_items set cast_kind = $2 where id = $1', [id, cast]);
}

/** Whether 0190 is applied to `prompt_items` — the admin form shows the style select only then. */
export async function promptLookSchemaReady(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(
    `select exists (select 1 from information_schema.columns
                     where table_name = 'prompt_items' and column_name = 'look') as ready`,
  );
  return rows[0]?.ready === true;
}

/**
 * docs/PERSONAL-STUDIO.md §3.4.10 — the admin form's current value: 'any' for every row before it is labelled, and null
 * when 0190 is not applied (the form then offers no select). Read through the row's JSON whatever the switch says: the
 * admin labels templates BEFORE the switch is turned on.
 */
export async function loadPromptLook(sql: SqlRunner, id: string): Promise<TemplateAudience | null> {
  const { rows } = await sql.query<{ present: boolean; look: string | null }>(
    // The column is NOT NULL, so a JSON null here means the key is absent (0190 not applied).
    `select (to_jsonb(p.*)->'look') is not null as present, to_jsonb(p.*)->>'look' as look from prompt_items p where id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row || !row.present) return null;
  return toTemplateAudience(row.look);
}

/**
 * The style a template is written for. Like the cast: a database without 0190 holds only `any` templates, so writing
 * `any` there is a no-op; any other value refuses with the migration's name instead of silently dropping the label.
 */
export async function setPromptLook(sql: SqlRunner, id: string, look: TemplateAudience): Promise<void> {
  if (!(await promptLookSchemaReady(sql))) {
    if (look === 'any') return;
    throw new Error('prompt_items.look is missing — apply 0190_core_template_look first');
  }
  await sql.query('update prompt_items set look = $2 where id = $1', [id, look]);
}

/** Whether migration 0216 (`prompt_items.post_process_spec`) is applied. */
export async function promptPostProcessSchemaReady(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(
    `select exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'prompt_items' and column_name = 'post_process_spec') as ready`,
  );
  return rows[0]?.ready === true;
}

/** Saves or clears a template's post-process overlay spec (0216). */
export async function savePromptPostProcessSpec(
  sql: SqlRunner,
  id: string,
  spec: PostProcessSpec | null,
): Promise<void> {
  if (!(await promptPostProcessSchemaReady(sql))) {
    if (spec === null || !spec.enabled) return;
    throw new Error('prompt_items.post_process_spec is missing — apply 0216_core_admin_mcp_and_post_process first');
  }
  await sql.query('update prompt_items set post_process_spec = $2::jsonb where id = $1', [
    id,
    spec === null ? null : JSON.stringify(spec),
  ]);
}

/** Whether migration 0236 (`prompt_items.text_inputs`) is applied. */
export async function promptTextInputsSchemaReady(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(
    `select exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'prompt_items' and column_name = 'text_inputs') as ready`,
  );
  return rows[0]?.ready === true;
}

/** Saves or clears a template's custom text input slot specs (0236). */
export async function savePromptTextInputs(
  sql: SqlRunner,
  id: string,
  specs: readonly TemplateTextInputSpec[] | null,
): Promise<void> {
  const cleaned = specs && specs.length > 0 ? specs : null;
  if (!(await promptTextInputsSchemaReady(sql))) {
    if (cleaned === null) return;
    throw new Error('prompt_items.text_inputs is missing — apply 0236_core_template_text_inputs first');
  }
  await sql.query('update prompt_items set text_inputs = $2::jsonb where id = $1', [
    id,
    cleaned === null ? null : JSON.stringify(cleaned),
  ]);
}

/** Stamp the published media refs back onto the row after the copier has run (§13.1 lifecycle). */
export async function updatePromptMedia(
  sql: SqlRunner,
  id: string,
  media: unknown,
): Promise<void> {
  await sql.query('update prompt_items set media = $2::jsonb where id = $1', [
    id,
    media === null || media === undefined ? null : JSON.stringify(media),
  ]);
}

export interface UpdatePromptArgs {
  id: string;
  slug: string;
  title: string;
  titleKo: string | null;
  promptText: string;
  processMd?: string | null;
  processMdKo?: string | null;
  sourceUrl?: string | null;
  useCase: string[];
  /** Omitted ⇒ keep existing `author_id`; `string | null` sets/clears `author_id` (trigger 0060 syncs handle). */
  authorId?: string | null;
  authorHandle: string | null;
  textVisibility: Visibility;
  featured: boolean;
  models: string[];
  /** Omitted ⇒ unchanged (a form that predates templates keeps what the row had). */
  medium?: TemplateMedium;
  /** Omitted ⇒ unchanged, like `medium`. */
  cast?: TemplateCast;
  priceCents?: number;
  priceKrw?: number;
  price1080Cents?: number;
  price1080Krw?: number;
  runtimeSeconds?: number | null;
  engine?: string | null;
  aspectDefault?: string | null;
}

export async function updatePrompt(sql: SqlRunner, args: UpdatePromptArgs): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update prompt_items
        set slug = $2, title = $3, title_ko = $4, prompt_text = $5, use_case = $6,
            author_id = case when $25::boolean then $26::uuid else author_id end,
            author_handle = $7, text_visibility = $8::visibility, featured = $9,
            process_md = $10, process_md_ko = $11, source_url = $12, models = $13,
            medium = coalesce($14, medium),
            price_cents = coalesce($15::int, price_cents),
            price_krw = coalesce($22::int, price_krw),
            price_1080_cents = coalesce($23::int, price_1080_cents),
            price_1080_krw = coalesce($24::int, price_1080_krw),
            runtime_seconds = case when $16::boolean then $17::int else runtime_seconds end,
            engine = case when $18::boolean then $19::text else engine end,
            aspect_default = case when $20::boolean then $21::text else aspect_default end
      where id = $1 and ${NOT_DELETED}
      returning id`,
    [
      args.id,
      args.slug,
      args.title,
      args.titleKo,
      args.promptText,
      args.useCase,
      args.authorHandle,
      args.textVisibility,
      args.featured,
      args.processMd ?? null,
      args.processMdKo ?? null,
      args.sourceUrl ?? null,
      args.models,
      args.medium ?? null,
      args.priceCents ?? null,
      args.runtimeSeconds !== undefined,
      args.runtimeSeconds ?? null,
      args.engine !== undefined,
      args.engine ?? null,
      args.aspectDefault !== undefined,
      args.aspectDefault ?? null,
      args.priceKrw ?? null,
      args.price1080Cents ?? null,
      args.price1080Krw ?? null,
      args.authorId !== undefined,
      args.authorId ?? null,
    ],
  );
  if (rows.length > 0 && args.cast !== undefined) await setPromptCast(sql, args.id, args.cast);
  return rows.length > 0;
}

/** Approval: pending → published, with the editable fields applied in the same statement. */
export async function approvePrompt(
  sql: SqlRunner,
  args: { id: string; slug: string; authorHandle: string | null; useCase: string[]; featured: boolean },
): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update prompt_items
        set status = 'published',
            slug = $2, author_handle = $3, use_case = $4, featured = $5,
            reject_reason = null,
            published_at = coalesce(published_at, now())
      where id = $1 and status in ('pending','rejected') and ${NOT_DELETED}
      returning id`,
    [args.id, args.slug, args.authorHandle, args.useCase, args.featured],
  );
  return rows.length > 0;
}

export async function rejectPrompt(sql: SqlRunner, id: string, reason: string): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update prompt_items set status = 'rejected', reject_reason = $2
      where id = $1 and status = 'pending' and ${NOT_DELETED}
      returning id`,
    [id, reason],
  );
  return rows.length > 0;
}

export async function setPromptFeatured(
  sql: SqlRunner,
  id: string,
  featured: boolean,
): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update prompt_items set featured = $2 where id = $1 and ${NOT_DELETED} returning id`,
    [id, featured],
  );
  return rows.length > 0;
}

/**
 * Founder direction (2026-08-13): free presets are a one-press decision, not a form edit. YAGI
 * rows only — a community row is always public (§13.3-1, and the CHECK underneath would refuse
 * anyway), so the guard makes "not a YAGI prompt" read as notFound rather than a constraint error.
 */
export async function setPromptTextVisibility(
  sql: SqlRunner,
  id: string,
  visibility: 'public' | 'pro',
): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update prompt_items set text_visibility = $2 where id = $1 and source = 'yagi' and ${NOT_DELETED} returning id`,
    [id, visibility],
  );
  return rows.length > 0;
}

/** §13.1/F — "unpublish → archived". Never a delete: the slug stays taken and the row stays audit. */
export async function setPromptArchived(
  sql: SqlRunner,
  id: string,
  archived: boolean,
): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update prompt_items
        set status = case when $2::boolean then 'archived' else 'published' end,
            published_at = case when $2::boolean then published_at else coalesce(published_at, now()) end
      where id = $1 and status in ('published','archived') and ${NOT_DELETED}
      returning id`,
    [id, archived],
  );
  return rows.length > 0;
}
