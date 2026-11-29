import type { SqlRunner } from '@/lib/db/sql-runner';
import type { HostKind } from '@/lib/contests/schemas';
import { campaignOpsV2Ready } from './ops-v2-schema';
import {
  parseGuidelines,
  parsePayoutRule,
  parseRequirements,
  type ApplicationStatus,
  type CampaignLocalized,
  type CampaignMode,
  type CampaignPlatform,
  type CampaignSelectionMode,
  type CampaignStatus,
  type Deliverable,
  type MeasurementMode,
  type PayoutRule,
  type Requirements,
  type ReviewTiming,
} from './schemas';

/**
 * Campaigns — the database boundary (docs/CAMPAIGNS.md §5).
 *
 * Same doctrine as `lib/contests/repo.ts`: one column list per table spelled once, rows mapped to
 * camelCase with jsonb parsed through zod (a malformed payout rule becomes `null`, which the
 * publish gate refuses, rather than a crash on the listing), and an optimistic-concurrency token
 * (`version` = `updated_at` at microsecond precision) on the rows the moderation forms carry.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// rows
// ---------------------------------------------------------------------------

export interface CampaignRow {
  id: string;
  slug: string;
  status: CampaignStatus;
  title: CampaignLocalized;
  summary: CampaignLocalized;
  brief: CampaignLocalized | null;
  hostName: string;
  hostKind: HostKind;
  hostUrl: string | null;
  media: unknown;
  styleSlug: string | null;
  platforms: CampaignPlatform[];
  deliverable: Deliverable;
  slots: number;
  applicationsCloseAt: string | null;
  postDeadlineAt: string | null;
  payout: PayoutRule | null;
  requirements: Requirements;
  budgetCents: number | null;
  campaignMode: CampaignMode;
  selectionMode: CampaignSelectionMode;
  participantCap: number | null;
  reviewTiming: ReviewTiming;
  settlementWindowDays: number;
  measurementMode: MeasurementMode;
  guidelines: string[];
  contestId: string | null;
  budgetCapCents: number | null;
  createdAt: string | null;
  publishedAt: string | null;
}

export interface ApplicationRow {
  id: string;
  campaignId: string;
  creatorId: string;
  status: ApplicationStatus;
  pitch: string;
  snsUrl: string;
  followerCount: number;
  selectedAt: string | null;
  draftUrl: string | null;
  draftSubmittedAt: string | null;
  draftApprovedAt: string | null;
  disclosureConfirmed: boolean;
  postUrl: string | null;
  postPlatform: CampaignPlatform | null;
  postedAt: string | null;
  verifiedAt: string | null;
  holdUntil: string | null;
  viewsSnapshot: number | null;
  latestLikes: number | null;
  latestComments: number | null;
  latestShares: number | null;
  latestSaves: number | null;
  metricsMeasuredAt: string | null;
  computedBonusCents: number | null;
  settlementLockAt: string | null;
  metricsSource: 'self' | 'admin' | 'api' | null;
  payoutCents: number | null;
  paidAt: string | null;
  payoutRef: string | null;
  rejectReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** `updated_at` at microsecond precision — the moderation forms' concurrency token. */
  version: string;
}

/** Per-campaign counters for the admin board and the public "N of M slots" line. */
export interface CampaignCounts {
  applied: number;
  selected: number;
  posted: number;
  verified: number;
  paid: number;
  /** selected + posted + verified + rejected + paid — the slots in use. */
  slotsTaken: number;
}

interface RawCampaign {
  id: string;
  slug: string;
  status: CampaignStatus;
  title: CampaignLocalized;
  summary: CampaignLocalized;
  brief: CampaignLocalized | null;
  host_name: string;
  host_kind: string;
  host_url: string | null;
  media: unknown;
  style_slug: string | null;
  platforms: string[] | null;
  deliverable: string;
  slots: number;
  applications_close_at: Date | string | null;
  post_deadline_at: Date | string | null;
  payout: unknown;
  requirements: unknown;
  budget_cents: number | string | null;
  campaign_mode?: string | null;
  selection_mode?: string | null;
  participant_cap?: number | null;
  review_timing?: string | null;
  settlement_window_days?: number | null;
  measurement_mode?: string | null;
  guidelines?: unknown;
  contest_id?: string | null;
  budget_cap_cents?: number | string | null;
  created_at: Date | string | null;
  published_at: Date | string | null;
}

interface RawApplication {
  id: string;
  campaign_id: string;
  creator_id: string;
  status: ApplicationStatus;
  pitch: string;
  sns_url: string;
  follower_count: number;
  selected_at: Date | string | null;
  draft_url?: string | null;
  draft_submitted_at?: Date | string | null;
  draft_approved_at?: Date | string | null;
  disclosure_confirmed?: boolean | null;
  post_url: string | null;
  post_platform: string | null;
  posted_at: Date | string | null;
  verified_at: Date | string | null;
  hold_until: Date | string | null;
  views_snapshot: number | string | null;
  latest_likes?: number | string | null;
  latest_comments?: number | string | null;
  latest_shares?: number | string | null;
  latest_saves?: number | string | null;
  metrics_measured_at?: Date | string | null;
  computed_bonus_cents?: number | string | null;
  settlement_lock_at?: Date | string | null;
  metrics_source: string | null;
  payout_cents: number | string | null;
  paid_at: Date | string | null;
  payout_ref: string | null;
  reject_reason: string | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
  version: string;
}

const CAMPAIGN_COLUMNS_V2 = `id, slug, status, title, summary, brief, host_name, host_kind, host_url, media,
                          style_slug, platforms, deliverable, slots, applications_close_at, post_deadline_at,
                          payout, requirements, budget_cents, campaign_mode, selection_mode, participant_cap,
                          review_timing, settlement_window_days, measurement_mode, guidelines, contest_id,
                          budget_cap_cents, created_at, published_at`;

const CAMPAIGN_COLUMNS_LEGACY = `id, slug, status, title, summary, brief, host_name, host_kind, host_url, media,
                          style_slug, platforms, deliverable, slots, applications_close_at, post_deadline_at,
                          payout, requirements, budget_cents, created_at, published_at`;

const VERSION_EXPR = `to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const APPLICATION_COLUMNS_V2 = `id, campaign_id, creator_id, status, pitch, sns_url, follower_count, selected_at,
                             draft_url, draft_submitted_at, draft_approved_at, disclosure_confirmed,
                             post_url, post_platform, posted_at, verified_at, hold_until, views_snapshot,
                             latest_likes, latest_comments, latest_shares, latest_saves,
                             metrics_measured_at, computed_bonus_cents, settlement_lock_at,
                             metrics_source, payout_cents, paid_at, payout_ref, reject_reason,
                             created_at, updated_at, ${VERSION_EXPR} as version`;

const APPLICATION_COLUMNS_LEGACY = `id, campaign_id, creator_id, status, pitch, sns_url, follower_count, selected_at,
                             post_url, post_platform, posted_at, verified_at, hold_until, views_snapshot,
                             metrics_source, payout_cents, paid_at, payout_ref, reject_reason,
                             created_at, updated_at, ${VERSION_EXPR} as version`;

async function campaignColumns(sql: SqlRunner): Promise<string> {
  return (await campaignOpsV2Ready(sql)) ? CAMPAIGN_COLUMNS_V2 : CAMPAIGN_COLUMNS_LEGACY;
}

async function applicationColumns(sql: SqlRunner): Promise<string> {
  return (await campaignOpsV2Ready(sql)) ? APPLICATION_COLUMNS_V2 : APPLICATION_COLUMNS_LEGACY;
}

function toIso(value: Date | string | null): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function toInt(value: number | string | null): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === 'string' ? Number.parseInt(value, 10) : value;
  return Number.isFinite(n) ? n : null;
}

const HOST_KINDS: readonly string[] = ['brand', 'platform', 'studio', 'creator', 'community'];
const PLATFORMS: readonly string[] = ['instagram', 'tiktok', 'youtube'];
const DELIVERABLES: readonly string[] = ['reel', 'feed', 'story', 'short', 'video'];
const CAMPAIGN_MODES_LIST: readonly string[] = ['locked_format', 'freestyle', 'contest'];
const SELECTION_MODES_LIST: readonly string[] = ['brand_selects', 'studio_selects', 'open_ugc'];
const REVIEW_TIMINGS_LIST: readonly string[] = ['post_publish', 'pre_publish'];
const MEASUREMENT_MODES_LIST: readonly string[] = ['creator_self', 'studio_crawl', 'platform_api'];

export function toCampaign(raw: RawCampaign): CampaignRow {
  return {
    id: raw.id,
    slug: raw.slug,
    status: raw.status,
    title: raw.title,
    summary: raw.summary,
    brief: raw.brief,
    hostName: raw.host_name,
    hostKind: (HOST_KINDS.includes(raw.host_kind) ? raw.host_kind : 'brand') as HostKind,
    hostUrl: raw.host_url,
    media: raw.media,
    styleSlug: raw.style_slug,
    platforms: (raw.platforms ?? []).filter((p): p is CampaignPlatform => PLATFORMS.includes(p)),
    deliverable: (DELIVERABLES.includes(raw.deliverable) ? raw.deliverable : 'reel') as Deliverable,
    slots: raw.slots,
    applicationsCloseAt: toIso(raw.applications_close_at),
    postDeadlineAt: toIso(raw.post_deadline_at),
    payout: parsePayoutRule(raw.payout),
    requirements: parseRequirements(raw.requirements),
    budgetCents: toInt(raw.budget_cents),
    campaignMode: (CAMPAIGN_MODES_LIST.includes(raw.campaign_mode ?? '')
      ? raw.campaign_mode
      : 'locked_format') as CampaignMode,
    selectionMode: (SELECTION_MODES_LIST.includes(raw.selection_mode ?? '')
      ? raw.selection_mode
      : 'brand_selects') as CampaignSelectionMode,
    participantCap: toInt(raw.participant_cap ?? null),
    reviewTiming: (REVIEW_TIMINGS_LIST.includes(raw.review_timing ?? '')
      ? raw.review_timing
      : 'post_publish') as ReviewTiming,
    settlementWindowDays: Math.min(14, Math.max(7, toInt(raw.settlement_window_days ?? null) ?? 7)),
    measurementMode: (MEASUREMENT_MODES_LIST.includes(raw.measurement_mode ?? '')
      ? raw.measurement_mode
      : 'creator_self') as MeasurementMode,
    guidelines: parseGuidelines(raw.guidelines),
    contestId: raw.contest_id ?? null,
    budgetCapCents: toInt(raw.budget_cap_cents ?? null),
    createdAt: toIso(raw.created_at),
    publishedAt: toIso(raw.published_at),
  };
}

function toApplication(raw: RawApplication): ApplicationRow {
  return {
    id: raw.id,
    campaignId: raw.campaign_id,
    creatorId: raw.creator_id,
    status: raw.status,
    pitch: raw.pitch,
    snsUrl: raw.sns_url,
    followerCount: raw.follower_count,
    selectedAt: toIso(raw.selected_at),
    draftUrl: raw.draft_url ?? null,
    draftSubmittedAt: toIso(raw.draft_submitted_at ?? null),
    draftApprovedAt: toIso(raw.draft_approved_at ?? null),
    disclosureConfirmed: raw.disclosure_confirmed === true,
    postUrl: raw.post_url,
    postPlatform: PLATFORMS.includes(raw.post_platform ?? '') ? (raw.post_platform as CampaignPlatform) : null,
    postedAt: toIso(raw.posted_at),
    verifiedAt: toIso(raw.verified_at),
    holdUntil: toIso(raw.hold_until),
    viewsSnapshot: toInt(raw.views_snapshot),
    latestLikes: toInt(raw.latest_likes ?? null),
    latestComments: toInt(raw.latest_comments ?? null),
    latestShares: toInt(raw.latest_shares ?? null),
    latestSaves: toInt(raw.latest_saves ?? null),
    metricsMeasuredAt: toIso(raw.metrics_measured_at ?? null),
    computedBonusCents: toInt(raw.computed_bonus_cents ?? null),
    settlementLockAt: toIso(raw.settlement_lock_at ?? null),
    metricsSource:
      raw.metrics_source === 'self' || raw.metrics_source === 'admin' || raw.metrics_source === 'api'
        ? raw.metrics_source
        : null,
    payoutCents: toInt(raw.payout_cents),
    paidAt: toIso(raw.paid_at),
    payoutRef: raw.payout_ref,
    rejectReason: raw.reject_reason,
    createdAt: toIso(raw.created_at),
    updatedAt: toIso(raw.updated_at),
    version: raw.version,
  };
}

// ---------------------------------------------------------------------------
// campaigns — reads
// ---------------------------------------------------------------------------

/**
 * The public listing: recruiting first, soonest application deadline first. Only `audience = 'public'`
 * campaigns (0056): one shown only to influencers or to invited accounts never reaches this cached page.
 */
export async function loadPublicCampaigns(sql: SqlRunner): Promise<CampaignRow[]> {
  const cols = await campaignColumns(sql);
  const { rows } = await sql.query<RawCampaign>(
    `select ${cols} from campaigns
      where status in ('recruiting','selecting','running') and audience = 'public'
      order by (status = 'recruiting') desc, applications_close_at asc nulls last, slug asc`,
  );
  return rows.map(toCampaign);
}

/** By slug, whatever the status — the caller decides what a draft means. */
export async function loadCampaignBySlug(sql: SqlRunner, slug: string): Promise<CampaignRow | null> {
  const cols = await campaignColumns(sql);
  const { rows } = await sql.query<RawCampaign>(`select ${cols} from campaigns where slug = $1`, [slug]);
  return rows[0] ? toCampaign(rows[0]) : null;
}

export async function loadCampaignById(sql: SqlRunner, id: string): Promise<CampaignRow | null> {
  if (!UUID.test(id)) return null;
  const cols = await campaignColumns(sql);
  const { rows } = await sql.query<RawCampaign>(`select ${cols} from campaigns where id = $1`, [id]);
  return rows[0] ? toCampaign(rows[0]) : null;
}
export async function loadCampaignsByIds(sql: SqlRunner, ids: string[]): Promise<CampaignRow[]> {
  if (!ids.length) return [];
  const cols = await campaignColumns(sql);
  return (await sql.query<RawCampaign>(`select ${cols} from campaigns where id=any($1::uuid[])`, [ids])).rows.map(toCampaign);
}

/** The admin board: drafts first, then the live ones, then newest. */
export async function loadAllCampaigns(sql: SqlRunner): Promise<CampaignRow[]> {
  const cols = await campaignColumns(sql);
  const { rows } = await sql.query<RawCampaign>(
    `select ${cols} from campaigns
      order by (status = 'draft') desc,
               (status in ('recruiting','selecting','running')) desc,
               coalesce(published_at, created_at) desc, slug asc`,
  );
  return rows.map(toCampaign);
}

export async function campaignSlugExists(sql: SqlRunner, slug: string, exceptId?: string): Promise<boolean> {
  const { rows } = await sql.query<{ n: number }>(
    `select count(*)::int as n from campaigns where slug = $1 and ($2::uuid is null or id <> $2)`,
    [slug, exceptId ?? null],
  );
  return (rows[0]?.n ?? 0) > 0;
}

export async function loadCampaignCounts(sql: SqlRunner, campaignIds: string[]): Promise<Map<string, CampaignCounts>> {
  const counts = new Map<string, CampaignCounts>();
  if (campaignIds.length === 0) return counts;
  const { rows } = await sql.query<{ campaign_id: string; status: ApplicationStatus; n: number }>(
    `select campaign_id, status, count(*)::int as n
       from campaign_applications
      where campaign_id = any($1::uuid[])
      group by campaign_id, status`,
    [campaignIds],
  );
  for (const id of campaignIds) counts.set(id, { applied: 0, selected: 0, posted: 0, verified: 0, paid: 0, slotsTaken: 0 });
  for (const row of rows) {
    const c = counts.get(row.campaign_id);
    if (!c) continue;
    if (row.status === 'applied') c.applied += row.n;
    if (row.status === 'selected') c.selected += row.n;
    if (row.status === 'posted') c.posted += row.n;
    if (row.status === 'verified') c.verified += row.n;
    if (row.status === 'paid') c.paid += row.n;
    if (['selected', 'posted', 'verified', 'rejected', 'paid'].includes(row.status)) c.slotsTaken += row.n;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// campaigns — writes
// ---------------------------------------------------------------------------

export interface CampaignWriteArgs {
  slug: string;
  title: CampaignLocalized;
  summary: CampaignLocalized;
  brief: CampaignLocalized | null;
  hostName: string;
  hostKind: HostKind;
  hostUrl: string | null;
  styleSlug: string | null;
  platforms: CampaignPlatform[];
  deliverable: Deliverable;
  slots: number;
  applicationsCloseAt: string | null;
  postDeadlineAt: string | null;
  payout: PayoutRule;
  requirements: Requirements;
  budgetCents: number | null;
  campaignMode?: CampaignMode;
  selectionMode?: CampaignSelectionMode;
  participantCap?: number | null;
  reviewTiming?: ReviewTiming;
  settlementWindowDays?: number;
  measurementMode?: MeasurementMode;
  guidelines?: string[];
  contestId?: string | null;
  budgetCapCents?: number | null;
}

export async function insertCampaign(sql: SqlRunner, args: CampaignWriteArgs & { id: string }): Promise<void> {
  if (!(await campaignOpsV2Ready(sql))) {
    await sql.query(
      `insert into campaigns
         (id, slug, status, title, summary, brief, host_name, host_kind, host_url, style_slug, platforms,
          deliverable, slots, applications_close_at, post_deadline_at, payout, requirements, budget_cents)
       values ($1, $2, 'draft', $3::jsonb, $4::jsonb, $5::jsonb, $6, $7, $8, $9, $10::text[],
               $11, $12, $13::timestamptz, $14::timestamptz, $15::jsonb, $16::jsonb, $17)`,
      [
        args.id,
        args.slug,
        JSON.stringify(args.title),
        JSON.stringify(args.summary),
        args.brief === null ? null : JSON.stringify(args.brief),
        args.hostName,
        args.hostKind,
        args.hostUrl,
        args.styleSlug,
        args.platforms,
        args.deliverable,
        args.slots,
        args.applicationsCloseAt,
        args.postDeadlineAt,
        JSON.stringify(args.payout),
        JSON.stringify(args.requirements),
        args.budgetCents,
      ],
    );
    return;
  }
  await sql.query(
    `insert into campaigns
       (id, slug, status, title, summary, brief, host_name, host_kind, host_url, style_slug, platforms,
        deliverable, slots, applications_close_at, post_deadline_at, payout, requirements, budget_cents,
        campaign_mode, selection_mode, participant_cap, review_timing, settlement_window_days,
        measurement_mode, guidelines, contest_id, budget_cap_cents)
     values ($1, $2, 'draft', $3::jsonb, $4::jsonb, $5::jsonb, $6, $7, $8, $9, $10::text[],
             $11, $12, $13::timestamptz, $14::timestamptz, $15::jsonb, $16::jsonb, $17,
             $18, $19, $20, $21, $22, $23, $24::jsonb, $25, $26)`,
    [
      args.id,
      args.slug,
      JSON.stringify(args.title),
      JSON.stringify(args.summary),
      args.brief === null ? null : JSON.stringify(args.brief),
      args.hostName,
      args.hostKind,
      args.hostUrl,
      args.styleSlug,
      args.platforms,
      args.deliverable,
      args.slots,
      args.applicationsCloseAt,
      args.postDeadlineAt,
      JSON.stringify(args.payout),
      JSON.stringify(args.requirements),
      args.budgetCents,
      args.campaignMode ?? 'locked_format',
      args.selectionMode ?? 'brand_selects',
      args.participantCap ?? null,
      args.reviewTiming ?? 'post_publish',
      args.settlementWindowDays ?? 7,
      args.measurementMode ?? 'creator_self',
      JSON.stringify(args.guidelines ?? []),
      args.contestId ?? null,
      args.budgetCapCents ?? null,
    ],
  );
}

export async function updateCampaign(sql: SqlRunner, id: string, args: CampaignWriteArgs, preserveStoredPayout = false): Promise<boolean> {
  if (!(await campaignOpsV2Ready(sql))) {
    const { rows } = await sql.query<{ id: string }>(
      `update campaigns
          set slug = $2, title = $3::jsonb, summary = $4::jsonb, brief = $5::jsonb, host_name = $6, host_kind = $7,
              host_url = $8, style_slug = $9, platforms = $10::text[], deliverable = $11, slots = $12,
              applications_close_at = $13::timestamptz, post_deadline_at = $14::timestamptz,
              payout = case when $18::boolean then payout else $15::jsonb end, requirements = $16::jsonb, budget_cents = $17
        where id = $1
        returning id`,
      [
        id,
        args.slug,
        JSON.stringify(args.title),
        JSON.stringify(args.summary),
        args.brief === null ? null : JSON.stringify(args.brief),
        args.hostName,
        args.hostKind,
        args.hostUrl,
        args.styleSlug,
        args.platforms,
        args.deliverable,
        args.slots,
        args.applicationsCloseAt,
        args.postDeadlineAt,
        JSON.stringify(args.payout),
        JSON.stringify(args.requirements),
        args.budgetCents,
        preserveStoredPayout,
      ],
    );
    return rows.length > 0;
  }
  const { rows } = await sql.query<{ id: string }>(
    `update campaigns
        set slug = $2, title = $3::jsonb, summary = $4::jsonb, brief = $5::jsonb, host_name = $6, host_kind = $7,
            host_url = $8, style_slug = $9, platforms = $10::text[], deliverable = $11, slots = $12,
            applications_close_at = $13::timestamptz, post_deadline_at = $14::timestamptz,
            payout = case when $18::boolean then payout else $15::jsonb end, requirements = $16::jsonb, budget_cents = $17,
            campaign_mode = $19, selection_mode = $20, participant_cap = $21, review_timing = $22,
            settlement_window_days = $23, measurement_mode = $24, guidelines = $25::jsonb,
            contest_id = $26, budget_cap_cents = $27
      where id = $1
      returning id`,
    [
      id,
      args.slug,
      JSON.stringify(args.title),
      JSON.stringify(args.summary),
      args.brief === null ? null : JSON.stringify(args.brief),
      args.hostName,
      args.hostKind,
      args.hostUrl,
      args.styleSlug,
      args.platforms,
      args.deliverable,
      args.slots,
      args.applicationsCloseAt,
      args.postDeadlineAt,
      JSON.stringify(args.payout),
      JSON.stringify(args.requirements),
      args.budgetCents,
      preserveStoredPayout,
      args.campaignMode ?? 'locked_format',
      args.selectionMode ?? 'brand_selects',
      args.participantCap ?? null,
      args.reviewTiming ?? 'post_publish',
      args.settlementWindowDays ?? 7,
      args.measurementMode ?? 'creator_self',
      JSON.stringify(args.guidelines ?? []),
      args.contestId ?? null,
      args.budgetCapCents ?? null,
    ],
  );
  return rows.length > 0;
}

/**
 * Status changes go through here and nowhere else. `published_at` is stamped the first time a
 * campaign leaves draft; the CHECKs in 0013 refuse a public status without dates, payout, localized
 * copy and a servable poster — the TypeScript gate (`recruitBlockers`) runs first so the admin gets
 * a sentence, and the database stays the thing that is actually true.
 */
export async function setCampaignStatus(sql: SqlRunner, id: string, status: CampaignStatus): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update campaigns
        set status = $2,
            published_at = case when $2 in ('draft','archived') then published_at else coalesce(published_at, now()) end
      where id = $1
      returning id`,
    [id, status],
  );
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// applications
// ---------------------------------------------------------------------------

export async function loadApplicationsForCampaign(sql: SqlRunner, campaignId: string): Promise<ApplicationRow[]> {
  const cols = await applicationColumns(sql);
  const { rows } = await sql.query<RawApplication>(
    `select ${cols} from campaign_applications
      where campaign_id = $1
      order by (status = 'applied') desc, (status = 'posted') desc, created_at asc`,
    [campaignId],
  );
  return rows.map(toApplication);
}

export async function loadApplicationsByCreator(sql: SqlRunner, creatorId: string): Promise<ApplicationRow[]> {
  const cols = await applicationColumns(sql);
  const { rows } = await sql.query<RawApplication>(
    `select ${cols} from campaign_applications
      where creator_id = $1 order by created_at desc`,
    [creatorId],
  );
  return rows.map(toApplication);
}

export async function loadApplication(sql: SqlRunner, campaignId: string, creatorId: string): Promise<ApplicationRow | null> {
  const cols = await applicationColumns(sql);
  const { rows } = await sql.query<RawApplication>(
    `select ${cols} from campaign_applications where campaign_id = $1 and creator_id = $2`,
    [campaignId, creatorId],
  );
  return rows[0] ? toApplication(rows[0]) : null;
}

export async function loadApplicationById(sql: SqlRunner, id: string): Promise<ApplicationRow | null> {
  if (!UUID.test(id)) return null;
  const cols = await applicationColumns(sql);
  const { rows } = await sql.query<RawApplication>(
    `select ${cols} from campaign_applications where id = $1`,
    [id],
  );
  return rows[0] ? toApplication(rows[0]) : null;
}

/** The payout queue across every campaign: verified, hold ended, oldest first. */
export async function loadPayoutQueue(sql: SqlRunner, now: Date): Promise<ApplicationRow[]> {
  const cols = await applicationColumns(sql);
  const { rows } = await sql.query<RawApplication>(
    `select ${cols} from campaign_applications
      where status = 'verified' and hold_until <= $1::timestamptz
      order by hold_until asc`,
    [now.toISOString()],
  );
  return rows.map(toApplication);
}

export interface ApplyArgs {
  campaignId: string;
  creatorId: string;
  pitch: string;
  snsUrl: string;
  followerCount: number;
  initialStatus?: 'applied' | 'selected';
  selectedAt?: string | null;
}

/**
 * One application per creator per campaign. A second submission while still `applied` REPLACES the
 * pitch (the same "resubmit while open replaces" rule as contest entries); once selected or beyond,
 * the row is the creator's record and the apply form is not offered.
 */
export async function upsertApplication(sql: SqlRunner, args: ApplyArgs): Promise<{ id: string; created: boolean }> {
  const initialStatus = args.initialStatus ?? 'applied';
  const selectedAt = initialStatus === 'selected' ? (args.selectedAt ?? new Date().toISOString()) : null;
  const { rows } = await sql.query<{ id: string; created: boolean }>(
    `insert into campaign_applications (campaign_id, creator_id, status, selected_at, pitch, sns_url, follower_count)
     values ($1, $2, $3, $4::timestamptz, $5, $6, $7)
     on conflict (campaign_id, creator_id) do update
        set pitch = excluded.pitch, sns_url = excluded.sns_url, follower_count = excluded.follower_count
      where campaign_applications.status = 'applied'
     returning id, (xmax = 0) as created`,
    [args.campaignId, args.creatorId, initialStatus, selectedAt, args.pitch, args.snsUrl, args.followerCount],
  );
  const row = rows[0];
  if (!row) throw new ApplicationLocked();
  return row;
}

export class ApplicationLocked extends Error {
  constructor() {
    super('the application is past the point where it can be rewritten');
    this.name = 'ApplicationLocked';
  }
}

/** Guarded status write: `version` must still match, or the form was stale and nothing happens. */
export async function transitionApplication(
  sql: SqlRunner,
  id: string,
  version: string,
  to: ApplicationStatus,
  patch: Partial<{
    selectedAt: string | null;
    postUrl: string | null;
    postPlatform: CampaignPlatform | null;
    postedAt: string | null;
    verifiedAt: string | null;
    holdUntil: string | null;
    viewsSnapshot: number | null;
    metricsSource: 'self' | 'admin' | 'api' | null;
    payoutCents: number | null;
    paidAt: string | null;
    payoutRef: string | null;
    rejectReason: string | null;
  }> = {},
): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update campaign_applications
        set status = $3,
            selected_at   = coalesce($4::timestamptz, selected_at),
            post_url      = coalesce($5, post_url),
            post_platform = coalesce($6, post_platform),
            posted_at     = coalesce($7::timestamptz, posted_at),
            verified_at   = coalesce($8::timestamptz, verified_at),
            hold_until    = coalesce($9::timestamptz, hold_until),
            views_snapshot = coalesce($10::bigint, views_snapshot),
            metrics_source = coalesce($11, metrics_source),
            payout_cents  = coalesce($12::bigint, payout_cents),
            paid_at       = coalesce($13::timestamptz, paid_at),
            payout_ref    = coalesce($14, payout_ref),
            reject_reason = case when $3 = 'rejected' then $15 else reject_reason end
      where id = $1 and ${VERSION_EXPR} = $2
      returning id`,
    [
      id,
      version,
      to,
      patch.selectedAt ?? null,
      patch.postUrl ?? null,
      patch.postPlatform ?? null,
      patch.postedAt ?? null,
      patch.verifiedAt ?? null,
      patch.holdUntil ?? null,
      patch.viewsSnapshot ?? null,
      patch.metricsSource ?? null,
      patch.payoutCents ?? null,
      patch.paidAt ?? null,
      patch.payoutRef ?? null,
      patch.rejectReason ?? null,
    ],
  );
  return rows.length > 0;
}

/** The creator's own link submission — no version token, they own the row. */
export async function submitPost(
  sql: SqlRunner,
  id: string,
  post: {
    postUrl: string;
    postPlatform: CampaignPlatform | null;
    disclosureConfirmed?: boolean;
    settlementLockAt?: string | null;
  },
): Promise<boolean> {
  if (!(await campaignOpsV2Ready(sql))) {
    const { rows } = await sql.query<{ id: string }>(
      `update campaign_applications
          set status = 'posted',
              post_url = $2,
              post_platform = $3,
              posted_at = now(),
              reject_reason = null
        where id = $1 and status in ('selected','rejected')
        returning id`,
      [id, post.postUrl, post.postPlatform],
    );
    return rows.length > 0;
  }
  const { rows } = await sql.query<{ id: string }>(
    `update campaign_applications
        set status = 'posted',
            post_url = $2,
            post_platform = $3,
            posted_at = now(),
            reject_reason = null,
            disclosure_confirmed = coalesce($4::boolean, disclosure_confirmed),
            settlement_lock_at = coalesce($5::timestamptz, settlement_lock_at)
      where id = $1 and status in ('selected','rejected')
      returning id`,
    [
      id,
      post.postUrl,
      post.postPlatform,
      post.disclosureConfirmed ?? null,
      post.settlementLockAt ?? null,
    ],
  );
  return rows.length > 0;
}

export async function submitDraft(
  sql: SqlRunner,
  id: string,
  draftUrl: string,
): Promise<boolean> {
  if (!(await campaignOpsV2Ready(sql))) return false;
  const { rows } = await sql.query<{ id: string }>(
    `update campaign_applications
        set draft_url = $2,
            draft_submitted_at = now(),
            draft_approved_at = null,
            draft_approved_by = null
      where id = $1 and status in ('selected', 'rejected')
      returning id`,
    [id, draftUrl],
  );
  return rows.length > 0;
}

export async function approveDraft(
  sql: SqlRunner,
  id: string,
  approverId: string,
): Promise<boolean> {
  if (!(await campaignOpsV2Ready(sql))) return false;
  const { rows } = await sql.query<{ id: string }>(
    `update campaign_applications
        set draft_approved_at = now(),
            draft_approved_by = $2
      where id = $1 and status in ('selected', 'rejected') and draft_url is not null
      returning id`,
    [id, approverId],
  );
  return rows.length > 0;
}

/** The creator's seven-day number (v1 self-report); the admin confirms it when releasing the payout. */
export async function reportViews(sql: SqlRunner, id: string, views: number): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update campaign_applications
        set views_snapshot = $2, metrics_source = 'self'
      where id = $1 and status in ('posted','verified')
      returning id`,
    [id, views],
  );
  return rows.length > 0;
}

export async function countRecentApplicationWrites(sql: SqlRunner, creatorId: string, hours: number): Promise<number> {
  const { rows } = await sql.query<{ n: number }>(
    `select count(*)::int as n from campaign_application_writes
      where creator_id = $1 and created_at > now() - ($2::int * interval '1 hour')`,
    [creatorId, hours],
  );
  return rows[0]?.n ?? 0;
}

export async function recordApplicationWrite(sql: SqlRunner, creatorId: string, campaignId: string): Promise<void> {
  await sql.query(`insert into campaign_application_writes (creator_id, campaign_id) values ($1, $2)`, [
    creatorId,
    campaignId,
  ]);
}
