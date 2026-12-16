import type { Viewer } from '@/lib/auth/identity';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { campaignOpsV2Ready } from './ops-v2-schema';
import {
  ApplicationLocked,
  countRecentApplicationWrites,
  loadApplication,
  loadApplicationsByCreator,
  loadCampaignById,
  loadCampaignsByIds,
  loadCampaignBySlug,
  loadCampaignCounts,
  recordApplicationWrite,
  reportViews,
  submitDraft,
  submitPost,
  upsertApplication,
  type ApplicationRow,
  type CampaignRow,
} from './repo';
import {
  APPLICATION_WRITES_PER_DAY,
  ApplySchema,
  DraftSchema,
  MetricsSchema,
  PostSchema,
  isApplyField,
  platformOfUrl,
  type ApplyField,
} from './schemas';
import {
  acceptsApplications,
  acceptsPosts,
  computeSettlementLockAt,
  isCampaignPublic,
} from './state';
import { toCampaignCard, type CampaignCard } from './catalog';
import { loadProfileSnsUrl, saveProfileSnsUrl } from '@/lib/contests/repo';
import {
  loadCreatorPhoneHash,
  loadCreatorTrustStatus,
  normalizeSnsIdentityUrl,
  profileTrustSchemaReady,
  profileTrustV2SchemaReady,
} from '@/lib/identity/phone-verify';
import { loadCreatorProduction, loadCreatorProductions, type CreatorProduction } from './production';
import { normalizeBrandPostUrl } from '@/lib/brands/workspace/schemas';
import { campaignAccess } from '@/lib/influencers/visibility';

/** A creator receives their participation terms, never the brand's internal budget row. */
export type CreatorCampaign = CampaignCard & Pick<CampaignRow, 'payout'>;
function creatorCampaign(row: CampaignRow, slotsTaken = 0): CreatorCampaign {
  return { ...toCampaignCard(row, slotsTaken), payout: row.payout };
}

/**
 * The creator's three moves — apply, submit the post link, report the seven-day views — as one
 * injectable service, on the shape `lib/contests/submit.ts` established: the server action is a
 * thin wrapper, every decision is here, and nothing is trusted from the form except the fields a
 * creator owns. The status, the campaign and the creator id are all supplied by the server.
 */

export interface CampaignServiceDeps {
  sql: SqlRunner;
  now?: Date | number;
  /** When true (and 0251 schema is present), requires verified country + phone OTP before applying. */
  requireCreatorTrust?: boolean;
}

const RATE_WINDOW_HOURS = 24;

export type ApplyFailure =
  | { code: 'sign_in_required' }
  | { code: 'not_found' }
  | { code: 'not_open' }
  | { code: 'slots_full' }
  | { code: 'locked' }
  /** docs/PLATFORM-2.0.md §17.2 — an `influencers` campaign and a member without a verified 3,000+ account. */
  | { code: 'influencer_required' }
  /** Migration 0251/0253 — creator must select country & verify regional identity (KR phone / global OAuth email). */
  | { code: 'country_required' }
  | { code: 'phone_verification_required' }
  | { code: 'global_verification_required' }
  | { code: 'duplicate_phone_in_open_campaign' }
  | { code: 'duplicate_sns_in_campaign' }
  | { code: 'invalid'; detail: string; field?: ApplyField }
  | { code: 'rate_limited' };

export type ApplyOutcome = { ok: true; id: string; resubmitted: boolean } | ({ ok: false } & ApplyFailure);

export interface ApplyInputRaw {
  pitch: string;
  snsUrl: string;
  followerCount: string;
  consent: boolean;
  rememberSns?: boolean;
}

export interface ApplyState {
  campaign: CreatorCampaign;
  existing: ApplicationRow | null;
  open: boolean;
  slotsLeft: number;
  snsPrefill: string | null;
  /**
   * `influencer_required` when the campaign is for influencers and this viewer does not qualify
   * yet: the page shows the terms and the way to link an account instead of the form. A campaign
   * the viewer may not see at all (`invited`, not on the list) is not found (null).
   */
  audienceBlock: 'influencer_required' | null;
}

/** The apply page's state: a public campaign, the viewer's own row if any, and whether the door is open. */
export async function loadApplyState(deps: CampaignServiceDeps, slug: string, userId: string | null): Promise<ApplyState | null> {
  const campaign = await loadCampaignBySlug(deps.sql, slug);
  if (campaign === null || !isCampaignPublic(campaign.status)) return null;
  const existing = userId === null ? null : await loadApplication(deps.sql, campaign.id, userId);
  // Someone already on the campaign keeps it, whatever happened to their status since (§6.1).
  const access = existing === null ? await campaignAccess(deps.sql, campaign.id, userId) : 'ok';
  if (access === 'hidden') return null;
  const snsPrefill = userId === null ? null : existing?.snsUrl ?? await loadProfileSnsUrl(deps.sql, userId);
  const counts = await loadCampaignCounts(deps.sql, [campaign.id]);
  const taken = counts.get(campaign.id)?.slotsTaken ?? 0;
  const effectiveSlots =
    campaign.selectionMode === 'open_ugc' ? (campaign.participantCap ?? campaign.slots) : campaign.slots;
  return {
    campaign: creatorCampaign(campaign, taken),
    existing,
    open: acceptsApplications(campaign, deps.now ?? Date.now()),
    slotsLeft: Math.max(0, effectiveSlots - taken),
    snsPrefill,
    audienceBlock: access === 'influencer_required' ? 'influencer_required' : null,
  };
}

export async function applyToCampaign(
  deps: CampaignServiceDeps,
  viewer: Viewer,
  slug: string,
  input: ApplyInputRaw,
): Promise<ApplyOutcome> {
  if (viewer.userId === null) return { ok: false, code: 'sign_in_required' };
  const userId = viewer.userId;

  const followers = Number.parseInt(input.followerCount.replace(/[,\s]/g, ''), 10);
  const parsed = ApplySchema.safeParse({
    pitch: input.pitch,
    snsUrl: input.snsUrl,
    followerCount: Number.isFinite(followers) ? followers : -1,
    consent: input.consent === true ? true : undefined,
  });
  if (!parsed.success) {
    const detail = parsed.error.issues
      .slice(0, 4)
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    const first = parsed.error.issues[0]?.path[0];
    const field = typeof first === 'string' && isApplyField(first) ? first : null;
    return { ok: false, code: 'invalid', detail, ...(field === null ? {} : { field }) };
  }

  const state = await loadApplyState(deps, slug, userId);
  if (state === null) return { ok: false, code: 'not_found' };
  if (state.audienceBlock) return { ok: false, code: state.audienceBlock };
  if (!state.open) return { ok: false, code: 'not_open' };
  // A creator who already holds a slot cannot rewrite their pitch; a fresh applicant needs a slot.
  if (state.existing !== null && state.existing.status !== 'applied') return { ok: false, code: 'locked' };
  if (state.existing === null && state.slotsLeft === 0) return { ok: false, code: 'slots_full' };

  const recent = await countRecentApplicationWrites(deps.sql, userId, RATE_WINDOW_HOURS);
  if (recent >= APPLICATION_WRITES_PER_DAY) return { ok: false, code: 'rate_limited' };

  const trustSchema = await profileTrustSchemaReady(deps.sql);
  const trustV2Schema = trustSchema ? await profileTrustV2SchemaReady(deps.sql) : false;
  const trustStatus = trustSchema ? await loadCreatorTrustStatus(deps.sql, userId) : null;
  const phoneHash = trustSchema ? await loadCreatorPhoneHash(deps.sql, userId) : null;
  if (deps.requireCreatorTrust === true && trustStatus?.schemaReady) {
    if (!trustStatus.countryCode) return { ok: false, code: 'country_required' };
    if (trustStatus.countryCode === 'KR') {
      if (!trustStatus.phoneVerified) return { ok: false, code: 'phone_verification_required' };
    } else if (!trustStatus.identityVerified) {
      return { ok: false, code: 'global_verification_required' };
    }
  }

  const normalizedSns = normalizeSnsIdentityUrl(parsed.data.snsUrl) ?? parsed.data.snsUrl.trim().toLowerCase().replace(/\/+$/, '');
  const v2Ready = await campaignOpsV2Ready(deps.sql);

  try {
    const out = await deps.sql.transaction(async (tx) => {
      const locked = v2Ready
        ? (
            await tx.query<{ selection_mode: string; participant_cap: number | null; slots: number }>(
              `select selection_mode, participant_cap, slots from campaigns where id = $1 for update`,
              [state.campaign.id],
            )
          ).rows[0]
        : (
            await tx.query<{ slots: number }>(
              `select slots from campaigns where id = $1 for update`,
              [state.campaign.id],
            )
          ).rows.map((r) => ({ selection_mode: 'brand_selects', participant_cap: null, slots: r.slots }))[0];
      if (!locked) return { full: false as const, notFound: true as const, dupPhone: false as const, dupSns: false as const };

      if (trustV2Schema) {
        // Prevent the exact same Instagram/SNS handle from entering the same campaign twice via different accounts.
        const dupSnsRes = await tx.query<{ id: string }>(
          `select id from campaign_applications
            where campaign_id = $1 and normalized_sns_url = $2 and creator_id <> $3
            limit 1`,
          [state.campaign.id, normalizedSns, userId],
        );
        if (dupSnsRes.rows.length > 0) {
          return { full: false as const, notFound: false as const, dupPhone: false as const, dupSns: true as const };
        }

        // On auto-selected `open_ugc` paid campaigns, allow 1 active slot per operator phone to block sybil farming.
        // (`brand_selects` allows multiple AI influencer personas under 1 operator phone because the brand reviews each persona.)
        if (locked.selection_mode === 'open_ugc' && phoneHash) {
          const dupPhoneRes = await tx.query<{ id: string }>(
            `select id from campaign_applications
              where campaign_id = $1 and phone_sha256 = $2 and creator_id <> $3
                and status in ('applied','selected','posted','verified','paid')
              limit 1`,
            [state.campaign.id, phoneHash, userId],
          );
          if (dupPhoneRes.rows.length > 0) {
            return { full: false as const, notFound: false as const, dupPhone: true as const, dupSns: false as const };
          }
        }
      }

      if (locked.selection_mode === 'open_ugc') {
        const held = (
          await tx.query<{ n: number }>(
            `select count(*)::int as n
               from campaign_applications
              where campaign_id = $1
                and status in ('selected','rejected','posted','verified','paid')`,
            [state.campaign.id],
          )
        ).rows[0]!.n;
        const cap = Number(locked.participant_cap ?? locked.slots);
        if (state.existing === null && held >= cap) {
          return { full: true as const, notFound: false as const, dupPhone: false as const, dupSns: false as const };
        }
      }

      const application = await upsertApplication(tx, {
        campaignId: state.campaign.id,
        creatorId: userId,
        pitch: parsed.data.pitch,
        snsUrl: parsed.data.snsUrl,
        followerCount: parsed.data.followerCount,
        ...(locked.selection_mode === 'open_ugc'
          ? {
              initialStatus: 'selected',
              selectedAt: new Date(deps.now ?? Date.now()).toISOString(),
            }
          : {}),
      });
      await recordApplicationWrite(tx, userId, state.campaign.id);
      if (trustV2Schema && trustStatus?.schemaReady) {
        await tx
          .query(
            `update campaign_applications
                set country_code = $2,
                    phone_verified = $3,
                    phone_sha256 = $4,
                    normalized_sns_url = $5
              where id = $1`,
            [application.id, trustStatus.countryCode, trustStatus.identityVerified, phoneHash, normalizedSns],
          )
          .catch(() => undefined);
      } else if (trustStatus?.schemaReady) {
        await tx
          .query(
            `update campaign_applications set country_code = $2, phone_verified = $3 where id = $1`,
            [application.id, trustStatus.countryCode, trustStatus.phoneVerified],
          )
          .catch(() => undefined);
      }
      if (input.rememberSns === true) await saveProfileSnsUrl(tx, userId, parsed.data.snsUrl);
      return { full: false as const, notFound: false as const, dupPhone: false as const, dupSns: false as const, ...application };
    });
    if (out.notFound) return { ok: false, code: 'not_found' };
    if (out.dupSns) return { ok: false, code: 'duplicate_sns_in_campaign' };
    if (out.dupPhone) return { ok: false, code: 'duplicate_phone_in_open_campaign' };
    if (out.full) return { ok: false, code: 'slots_full' };
    return { ok: true, id: out.id, resubmitted: !out.created };
  } catch (error) {
    if (error instanceof ApplicationLocked) return { ok: false, code: 'locked' };
    throw error;
  }
}

// ---------------------------------------------------------------------------
// the post link
// ---------------------------------------------------------------------------

export type PostFailure =
  | { code: 'sign_in_required' }
  | { code: 'not_found' }
  | { code: 'not_selected' }
  | { code: 'not_open' }
  | { code: 'wrong_platform' }
  | { code: 'production_required' }
  | { code: 'draft_approval_required' }
  | { code: 'invalid'; detail: string };

export type PostOutcome = { ok: true } | ({ ok: false } & PostFailure);

export async function submitCampaignDraft(
  deps: CampaignServiceDeps,
  viewer: Viewer,
  applicationId: string,
  input: { draftUrl: string },
): Promise<PostOutcome> {
  if (viewer.userId === null) return { ok: false, code: 'sign_in_required' };
  const parsed = DraftSchema.safeParse({ draftUrl: input.draftUrl });
  if (!parsed.success) {
    return { ok: false, code: 'invalid', detail: parsed.error.issues[0]?.message ?? 'invalid link' };
  }
  const mine = (await loadApplicationsByCreator(deps.sql, viewer.userId)).find((a) => a.id === applicationId) ?? null;
  if (mine === null) return { ok: false, code: 'not_found' };
  if (mine.status !== 'selected' && mine.status !== 'rejected') return { ok: false, code: 'not_selected' };
  const campaign = await loadCampaignById(deps.sql, mine.campaignId);
  if (campaign === null) return { ok: false, code: 'not_found' };
  if (!acceptsPosts(campaign, deps.now ?? Date.now())) return { ok: false, code: 'not_open' };
  const saved = await submitDraft(deps.sql, mine.id, parsed.data.draftUrl);
  return saved ? { ok: true } : { ok: false, code: 'not_selected' };
}

export async function submitCampaignPost(
  deps: CampaignServiceDeps,
  viewer: Viewer,
  applicationId: string,
  input: { postUrl: string; disclosureConfirmed?: boolean },
): Promise<PostOutcome> {
  if (viewer.userId === null) return { ok: false, code: 'sign_in_required' };
  const parsed = PostSchema.safeParse({
    postUrl: input.postUrl,
    ...(input.disclosureConfirmed !== undefined ? { disclosureConfirmed: input.disclosureConfirmed } : {}),
  });
  if (!parsed.success) {
    return { ok: false, code: 'invalid', detail: parsed.error.issues[0]?.message ?? 'invalid link' };
  }
  const mine = (await loadApplicationsByCreator(deps.sql, viewer.userId)).find((a) => a.id === applicationId) ?? null;
  if (mine === null) return { ok: false, code: 'not_found' };
  if (mine.status !== 'selected' && mine.status !== 'rejected') return { ok: false, code: 'not_selected' };
  const campaign = await loadCampaignById(deps.sql, mine.campaignId);
  if (campaign === null) return { ok: false, code: 'not_found' };
  if (!acceptsPosts(campaign, deps.now ?? Date.now())) return { ok: false, code: 'not_open' };
  if (campaign.reviewTiming === 'pre_publish' && mine.draftApprovedAt === null) {
    return { ok: false, code: 'draft_approval_required' };
  }
  const production = await loadCreatorProduction(deps.sql, viewer.userId, mine.id, new Date(deps.now ?? Date.now()));
  if (production?.requiresProduction && production.job?.status !== 'succeeded') return { ok: false, code: 'production_required' };
  if (production?.requiresProduction && !normalizeBrandPostUrl(parsed.data.postUrl)) return { ok: false, code: 'invalid', detail: 'A full HTTPS post URL is required.' };
  // The link must belong to one of the platforms the brief named — checked by host, before a
  // reviewer ever opens it.
  const platform = platformOfUrl(parsed.data.postUrl);
  if (platform === null || !campaign.platforms.includes(platform)) return { ok: false, code: 'wrong_platform' };
  const settlementLockAt = computeSettlementLockAt(
    new Date(deps.now ?? Date.now()),
    campaign.settlementWindowDays,
  ).toISOString();
  const moved = await submitPost(deps.sql, mine.id, {
    postUrl: parsed.data.postUrl,
    postPlatform: platform,
    disclosureConfirmed: parsed.data.disclosureConfirmed,
    settlementLockAt,
  });
  return moved ? { ok: true } : { ok: false, code: 'not_selected' };
}

// ---------------------------------------------------------------------------
// the seven-day number
// ---------------------------------------------------------------------------

export type ViewsOutcome = { ok: true } | { ok: false; code: 'sign_in_required' | 'not_found' | 'not_posted' | 'invalid' };

export async function reportCampaignViews(
  deps: CampaignServiceDeps,
  viewer: Viewer,
  applicationId: string,
  input: { views: string },
): Promise<ViewsOutcome> {
  if (viewer.userId === null) return { ok: false, code: 'sign_in_required' };
  const views = Number.parseInt(input.views.replace(/[,\s]/g, ''), 10);
  const parsed = MetricsSchema.safeParse({ views: Number.isFinite(views) ? views : -1 });
  if (!parsed.success) return { ok: false, code: 'invalid' };
  const mine = (await loadApplicationsByCreator(deps.sql, viewer.userId)).find((a) => a.id === applicationId) ?? null;
  if (mine === null) return { ok: false, code: 'not_found' };
  if (mine.status !== 'posted' && mine.status !== 'verified') return { ok: false, code: 'not_posted' };
  const saved = await reportViews(deps.sql, mine.id, parsed.data.views);
  return saved ? { ok: true } : { ok: false, code: 'not_posted' };
}

// ---------------------------------------------------------------------------
// my campaigns
// ---------------------------------------------------------------------------

export interface MyCampaign {
  production: CreatorProduction | null;
  application: ApplicationRow;
  campaign: CreatorCampaign;
  canPost: boolean;
  canReportViews: boolean;
}

export async function loadMyCampaigns(deps: CampaignServiceDeps, userId: string): Promise<MyCampaign[]> {
  const applications = await loadApplicationsByCreator(deps.sql, userId);
  const now = deps.now ?? Date.now();
  const out: MyCampaign[] = [];
  const rows = await loadCampaignsByIds(deps.sql, [...new Set(applications.map(a => a.campaignId))]);
  const campaigns = new Map(rows.map(c => [c.id, c]));
  const production = await loadCreatorProductions(deps.sql, userId, applications.map(a => a.id), new Date(now));
  for (const application of applications) {
    const campaign = campaigns.get(application.campaignId);
    if (!campaign) continue;
    out.push({
      production: production.get(application.id) ?? null,
      application,
      campaign: creatorCampaign(campaign),
      canPost: (application.status === 'selected' || application.status === 'rejected') && acceptsPosts(campaign, now) && (!production.get(application.id)?.requiresProduction || production.get(application.id)?.job?.status === 'succeeded'),
      canReportViews: (application.status === 'posted' || application.status === 'verified') && campaign.measurementMode === 'creator_self',
    });
  }
  return out;
}
