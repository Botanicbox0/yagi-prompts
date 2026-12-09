import type { Metadata } from "next";
import { campaignListReturnPath } from "@/lib/brands/workspace/navigation";
import { notFound } from "next/navigation";
import { brandContext } from "@/components/brand-workspace/context";
import { ProjectDetail } from "@/components/brand-workspace/project-detail";
import { buildProjectPrototypeLayer } from "@/components/brand-workspace/project-prototype-layer";
import { CampaignApplicants, CampaignPayments } from "@/components/brand-workspace/campaign-sections";
import { loadBrandProject } from "@/lib/brands/workspace/service";
import { loadBrandUsage } from "@/lib/brands/usage/service";
import { usagePaymentsOpen } from "@/lib/brands/usage/runtime";
import { adminProjectHref } from "@/components/brand-workspace/staff-notice";
import { loadProjectApplicants, loadProjectCollaboration } from "@/lib/campaigns/collaboration/service";
import { loadFundingProject } from "@/lib/campaigns/funding/service";
import { fundingDeps, fundingRuntime } from "@/lib/campaigns/funding/runtime";
import { open } from "@/lib/campaigns/funding/core";
import { loadPromptBySlug } from "@/lib/prompts/repo";
import { influencersOpen } from "@/lib/influencers/rules";
import { poolVisible, scopedHref } from "@/lib/brands/workspace/selection";
import { POOL_PATH } from "@/lib/brands/creator-pool";
import { loadBrandShortlist, loadStudioShortlist } from "@/lib/brands/shortlist/service";
import { CampaignShortlist } from "@/components/brand-workspace/shortlist";
import { ShortlistAdmin } from "@/components/brand-workspace/shortlist-admin";
import { OutcomeBanner } from "@/components/admin/chrome";
import { BrandStatusForms } from "@/components/admin/brand-status";
import { StudioCoverForm } from "@/components/brand-workspace/studio-cover-forms";
import { loadFeaturePolicy } from "@/lib/brands/entitlements";
import { featureDenied, isSandboxedClientOrganization } from "@/lib/brands/features";
import { brandRoomsOpen } from "@/lib/flags";
import { campaignOpsOpenForViewer } from "@/lib/brands/workspace/campaign-ops";
import { campaignOpsV2Ready } from "@/lib/campaigns/ops-v2-schema";
import { loadApprovedEntries, loadContestById } from "@/lib/contests/repo";
import type { CampaignPayoutSummary } from "@/components/brand-workspace/performance";
import type { LinkedContestSummary } from "@/components/brand-workspace/project-detail";
import { RoomEntry } from "@/components/brand-rooms/room/room-entry";
import { roomHref, roomsOpenFor } from "@/components/brand-rooms/room/visibility";
import { roomTrack, roomUnreadCounts } from "@/lib/brand-rooms/overview";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const [{ id }, { sql, viewer, verifiedEmail }] = await Promise.all([params, brandContext()]);
  if (!sql) return {};
  const project = await loadBrandProject({ sql, verifiedEmail }, viewer, id).catch(() => null);
  return project ? { title: project.title } : {};
}

export default async function BrandProject({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, { sql, viewer, verifiedEmail, brandHost, b, dict, locale }, search] = await Promise.all([
    params,
    brandContext(),
    searchParams ?? Promise.resolve({} as Record<string, string | string[] | undefined>),
  ]);
  if (!sql) return <p role="alert">{b.unavailable}</p>;
  const project = await loadBrandProject({ sql, verifiedEmail }, viewer, id);
  if (!project) notFound();
  // Applicants and payment are the brand's own matters: no such tabs for campaign-only guests or the TWINGS view.
  const member = project.role === "owner" || project.role === "editor" || project.role === "viewer";
  // A DB admin in the TWINGS team view manages the shortlist here too (docs/BRAND-STAFF-ACCESS.md).
  const studioTools = project.role === "studio" && viewer.isAdmin;
  // The shortlist is for everyone who can see the campaign, guests included: comparing candidates is why they were invited.
  const [usage, collaboration, applicants, funding, shortlist, studioShortlist, policy] = await Promise.all([
    loadBrandUsage({ sql, verifiedEmail, paymentsOpen: usagePaymentsOpen() }, viewer, id),
    member ? loadProjectCollaboration({ sql }, viewer, id) : Promise.resolve(null),
    member ? loadProjectApplicants({ sql }, viewer, id) : Promise.resolve(null),
    member ? loadFundingProject({ sql }, viewer, id) : Promise.resolve(null),
    loadBrandShortlist({ sql, verifiedEmail }, viewer, id),
    studioTools ? loadStudioShortlist({ sql }, viewer, id) : Promise.resolve(null),
    loadFeaturePolicy(sql, project.organizationId).catch(() => ({ denied: [] as const })),
  ]);
  const generativeMediaAllowed =
    !isSandboxedClientOrganization({ id: project.organizationId, name: project.organizationName }) &&
    !featureDenied(policy.denied, "generative_media");
  // Project rooms (docs/BRAND-ROOMS.md §3): "룸 열기" in the header, only while rooms are open for this
  // brand (flag on, not sandboxed, generation allowed, not the team view) and the brand can see the project.
  // Closed, the prop is not passed at all and the page is exactly as before.
  const roomsOpen =
    roomsOpenFor({ id: project.organizationId, name: project.organizationName, denied: policy.denied, role: project.role }, brandRoomsOpen()) &&
    project.clientVisible !== false;
  const roomEntry = roomsOpen ? (
    <RoomEntry
      href={roomHref(project.id, project.organizationId)}
      unread={(await roomUnreadCounts(sql, { organizationId: project.organizationId, userId: viewer.userId, projectIds: [project.id] }))[project.id] ?? 0}
      copy={dict.roomsShell.entry}
      variant="header"
    />
  ) : null;
  const deps = member ? fundingDeps(sql) : null;
  const requested = project.campaignTerms?.format.kind === "template" ? await loadPromptBySlug(sql, project.campaignTerms.format.slug).catch(() => null) : null;
  const formatTitle = requested ? (locale === "ko" && requested.titleKo ? requested.titleKo : requested.title) : null;
  const prototypeLayer = await buildProjectPrototypeLayer({ project, locale, generativeMediaAllowed });
  const opsOpen = campaignOpsOpenForViewer({ id: project.organizationId, name: project.organizationName, denied: policy.denied, role: project.role });
  const track = roomTrack(project);
  let payoutSummary: CampaignPayoutSummary | null = null;
  let linkedContest: LinkedContestSummary | null = null;
  if (opsOpen && (await campaignOpsV2Ready(sql))) {
    const campaignRows = (
      await sql.query<{
        id: string;
        payout: { model?: string; flatCents?: number } | null;
        settlement_window_days: number;
        budget_cap_cents: number | null;
        contest_id: string | null;
      }>(
        `select c.id, c.payout, c.settlement_window_days, c.budget_cap_cents, c.contest_id
           from campaigns c
          where c.id in (
            select campaign_id from campaign_collaboration_links where project_id = $1
            union
            select p.campaign_id from campaign_productions p
            join brand_production_contracts b on b.id = p.contract_id
            where b.project_id = $1
          )`,
        [project.id],
      )
    ).rows;
    if (campaignRows.length > 0) {
      const ids = campaignRows.map((r) => r.id);
      const appAgg = (
        await sql.query<{
          bonus_sum: string | number;
          measured_count: string | number;
          locked_count: string | number;
          eligible_count: string | number;
        }>(
          `select coalesce(sum(computed_bonus_cents), 0) as bonus_sum,
                  count(*) filter (where metrics_measured_at is not null)::int as measured_count,
                  count(*) filter (where exists (select 1 from campaign_post_snapshots s where s.application_id = a.id and s.locked_for_settlement = true))::int as locked_count,
                  count(*) filter (where status in ('selected','posted','verified','paid'))::int as eligible_count
             from campaign_applications a
            where a.campaign_id = any($1::uuid[])`,
          [ids],
        )
      ).rows[0];
      const firstCampaign = campaignRows[0]!;
      const flatUnit = Number(firstCampaign.payout?.flatCents ?? 0);
      const eligible = Number(appAgg?.eligible_count ?? 0);
      payoutSummary = {
        totalBaseKrw: flatUnit * eligible,
        totalBonusKrw: Number(appAgg?.bonus_sum ?? 0),
        budgetCapKrw: firstCampaign.budget_cap_cents == null ? null : Number(firstCampaign.budget_cap_cents),
        settlementWindowDays: Number(firstCampaign.settlement_window_days ?? 14),
        lockedCount: Number(appAgg?.locked_count ?? 0),
        measuredCount: Number(appAgg?.measured_count ?? 0),
      };
      const contestId = campaignRows.find((r) => r.contest_id)?.contest_id;
      if (contestId) {
        const contest = await loadContestById(sql, contestId).catch(() => null);
        if (contest) {
          const entries = await loadApprovedEntries(sql, contest.id).catch(() => []);
          linkedContest = {
            id: contest.id,
            slug: contest.slug,
            title: contest.title,
            prizeTotal: contest.prizeTotal,
            approvedCount: entries.length,
            winners: entries
              .filter((e) => e.placement !== null)
              .slice(0, 6)
              .map((e) => ({ id: e.id, title: e.title, placement: e.placement, snsUrl: e.snsUrl })),
          };
        }
      }
    }
  }
  const backHref =
    opsOpen && !search.returnTo
      ? scopedHref(track === "creator_campaign" ? "/brand/campaigns" : "/brand/production", { id: project.organizationId })
      : campaignListReturnPath(search.returnTo, project.organizationId);
  // `studio` here is the TWINGS team's read-only view (never the customer's seat): no approve, upload or comment.
  return (
    <ProjectDetail
      backHref={backHref}
      project={project}
      b={b}
      locale={locale}
      generativeMediaAllowed={generativeMediaAllowed}
      prototypeLayer={prototypeLayer}
      usage={usage}
      formatTitle={formatTitle}
      {...(opsOpen ? { opsTrack: track } : {})}
      {...(opsOpen && payoutSummary ? { payoutSummary } : {})}
      {...(opsOpen && linkedContest ? { linkedContest } : {})}
      {...(roomEntry ? { roomEntry } : {})}
      staffManageHref={project.role === "studio" && viewer.isAdmin ? adminProjectHref(project.id, brandHost) : null}
      staffTools={studioTools ? (
        // Every form here returns to #studio-tools, so the outcome banner is in view after the post.
        <div id="studio-tools" data-studio-tools>
          <OutcomeBanner dict={dict.admin} ok={typeof search.ok === "string" ? search.ok : undefined}
            err={typeof search.err === "string" ? search.err : undefined} detail={typeof search.detail === "string" ? search.detail : undefined} />
          <section className="bw-panel" data-studio-status={project.status}>
            <h2>{b.projectStatus}</h2>
            <BrandStatusForms brandHost back={`/brand/projects/${project.id}#studio-tools`} projectId={project.id} status={project.status}
              revision={project.revision} b={b} admin={dict.admin} />
          </section>
          <section className="bw-panel" data-studio-cover={project.coverUrl ? "set" : "none"}>
            <h2>{b.cover.title}</h2>
            {search.cover === "failed" && <p role="alert" className="bw-error" data-studio-cover-failed>{b.studioPrep.coverFailed}</p>}
            <p className="bw-muted">{b.studioPrep.coverHint}</p>
            <StudioCoverForm b={b} projectId={project.id} revision={project.revision} hasCover={Boolean(project.coverUrl)} />
          </section>
          <ShortlistAdmin projectId={project.id} view={studioShortlist} back={`/brand/projects/${project.id}#studio-tools`}
            copy={b.shortlistAdmin} locale={locale} brandHost />
        </div>
      ) : null}
      shortlistCount={shortlist?.candidates.length ?? 0}
      shortlist={shortlist && shortlist.candidates.length > 0 ? (
        <CampaignShortlist candidates={shortlist.candidates} canPick={shortlist.canPick} copy={b.shortlist} locale={locale}
          manageHref={studioTools ? "#studio-tools" : undefined} projectId={project.id} canPreview={project.role === "studio"} />
      ) : null}
      applicants={member ? (
        <CampaignApplicants view={applicants} invitations={collaboration?.campaigns ?? []} canInvite={Boolean(collaboration?.canInvite) && !viewer.isAdmin} b={b} locale={locale} projectId={id}
          poolHref={influencersOpen() && poolVisible(project) ? scopedHref(POOL_PATH, { id: project.organizationId }) : null} />
      ) : null}
      payments={member ? (
        <CampaignPayments view={funding} rollout={fundingRuntime().enabled} enabled={deps !== null && open(deps)} failed={Boolean(search.failed)} b={b} locale={locale} projectId={id} />
      ) : null}
    />
  );
}
