import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { RAIL_MODE_COOKIE, parseRailModeCookie, rememberedRailMode, resolveRailMode, type RailMode } from '@/components/brand-workspace/rail-mode';
import { brandContext } from '@/components/brand-workspace/context';
import { brandScope, selectedAccess } from '@/components/brand-workspace/scope';
import { StaffNotice, adminOrganizationHref } from '@/components/brand-workspace/staff-notice';
import { WorkspaceHome } from '@/components/brand-workspace/home/home-view';
import { type SpineHomeProps } from '@/components/brand-workspace/home/project-cards';
import { parseProjectsFilter } from '@/components/brand-workspace/home/project-cards/model';
import { WorkspaceTeamHome, type TeamHomeProject } from '@/components/brand-workspace/home/team-home';
import type { HomePerformancePostSummary, HomeUpcomingMeeting } from '@/components/brand-workspace/home/campaign-ops-home';
import { campaignOpsProjectKind } from '@/components/brand-workspace/campaign-ops/model';
import { campaignOpsV2Ready } from '@/lib/campaigns/ops-v2-schema';
import { roomsOpenFor } from '@/components/brand-rooms/room/visibility';
import type { RoomAlertItem } from '@/components/brand-rooms/seams';
import { loadRoomSummary } from '@/lib/brand-rooms/messages';
import { loadRoomOverview, roomTrack, roomUnreadCounts } from '@/lib/brand-rooms/overview';
import type { ProjectShortlistSummary } from '@/lib/brands/workspace/ops-home-model';
import { loadHomeAnnouncement } from '@/lib/brand-news/service';
import { brandProjectSpineOpen, memberSeesBrandProjects } from '@/lib/brand-studio/brand-projects';
import { studioEnv } from '@/lib/brand-studio/env';
import { createStudioMediaStore } from '@/lib/brand-studio/media-store';
import { jobsOf, viewsOf } from '@/lib/brand-studio/repo';
import { studioRuntimeDeps } from '@/lib/brand-studio/runtime';
import { runStudioOperation } from '@/lib/brand-studio/service';
import { allowanceViewWithRefill } from '@/lib/brand-studio/allowance-refill';
import { allowanceView, loadAllowance } from '@/lib/brand-studio/usage';
import { billingPlanCatalogue } from '@/lib/brands/billing-page-data';
import { featureDenied, isSandboxedClientOrganization } from '@/lib/brands/features';
import { brandHomeVisible, homeLayout, homeResults, teamHomeProjects } from '@/lib/brands/workspace/home';
import { loadFirstRunChecklistState } from '@/lib/brands/workspace/home-checklist';
import { homeChecklistDismissCookieName, readChecklistDismissedFromCookie } from '@/lib/brands/workspace/home-checklist-cookie';
import { loadBrandWorkspace } from '@/lib/brands/workspace/service';
import { billingChecklistLinkVisible, scopedHref } from '@/lib/brands/workspace/selection';
import { brandRoomsOpen, brandSoundStudioOpen, brandStudioV2Open } from '@/lib/flags';
import { campaignOpsOpenForViewer } from '@/lib/brands/workspace/campaign-ops';
import { soundStudioVisible } from '@/lib/brand-studio/visibility';

/**
 * `/brand/home` — the workspace home (docs/BRAND-STUDIO-V3.md §12): what this brand can do (one card per
 * screen it actually has) and what is waiting for it (drafts to review in its project rooms, its newest
 * studio results). Where sign-in lands for a brand with the studio (`/brand/start`).
 *
 * The gate runs before any read: a sandboxed client (Morphic), a brand whose policy closes generative
 * media, an address naming a brand this account cannot open and a deployment with studio v2 off all get
 * a 404 that names nothing. A brand without the studio (project-only, a campaign-only guest, no brand
 * yet) is sent to `/brand`, its landing as before.
 *
 * Two homes, one per rail mode (components/brand-workspace/rail-mode.ts, founder 2026-11-20): 직접 만들기
 * gets the making home above; 야기 팀과 gets the team home (team-home.tsx): what waits on the person, the
 * projects with their stage and 새 프로젝트 의뢰, with nothing of the making side. The mode comes from the
 * same cookie the rail reads, on the server, so the page never flips after it loads.
 */
export const dynamic = 'force-dynamic';

const RECENT_JOBS = 24;

/** The rail mode this browser last used for this brand; null when the cookie is missing or unreadable. */
async function rememberedMode(organizationId: string): Promise<RailMode | null> {
  try {
    return rememberedRailMode(parseRailModeCookie((await cookies()).get(RAIL_MODE_COOKIE)?.value), organizationId);
  } catch {
    return null;
  }
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ organizationId?: string | string[] }>;
}): Promise<Metadata> {
  if (!brandStudioV2Open()) return {};
  const [{ organizationId }, { sql, viewer, verifiedEmail, dict }] = await Promise.all([searchParams, brandContext()]);
  if (!sql) return {};
  const { choice } = await brandScope({ sql, verifiedEmail }, viewer, organizationId);
  if (!brandHomeVisible(choice, true)) return {};
  return { title: dict.brandHome.title };
}

export default async function BrandWorkspaceHome({
  searchParams,
}: {
  searchParams: Promise<{ organizationId?: string | string[]; projects?: string | string[] }>;
}) {
  const [{ organizationId, projects }, { sql, viewer, verifiedEmail, dict, locale, b, brandHost }] = await Promise.all([
    searchParams,
    brandContext(),
  ]);
  if (!sql) notFound();
  const { selection, choice, projectOrganizations } = await brandScope({ sql, verifiedEmail }, viewer, organizationId);
  if (selection.state === 'unavailable') notFound();
  // Sandbox first (hardline): nothing below may run for a sandboxed or generation-closed brand.
  if (choice && (isSandboxedClientOrganization(choice) || featureDenied(choice.denied, 'generative_media'))) notFound();
  if (!brandStudioV2Open()) notFound();
  if (!choice || !brandHomeVisible(choice, true)) redirect(scopedHref('/brand', choice));

  const access = selectedAccess(choice, Object.values(projectOrganizations).filter((o) => o === choice.id));
  const rooms = roomsOpenFor(choice, brandRoomsOpen());
  const canRequest = !access.staff && access.canRequest;
  const layout = homeLayout({ choice, flagOn: true, canRequest, rooms, sound: soundStudioVisible(choice, true, brandSoundStudioOpen()) });
  if (!layout) notFound();
  // The rail's mode for this brand (rail-mode.ts): the home is shared by both sides, so the remembered
  // one decides which home this is. The TWINGS team view has no rooms in its rail, so no modes either.
  const modes = rooms && choice.role !== 'studio';
  const remembered = modes ? await rememberedMode(choice.id) : null;
  const mode = resolveRailMode({ studio: true, rooms: modes, path: '/brand/home', remembered }) ?? 'make';
  const viewerNote = choice.role === 'viewer';
  const notice = access.staff ? <StaffNotice b={b} manageHref={viewer.isAdmin ? adminOrganizationHref(choice.id, brandHost) : null} /> : null;

  if (mode === 'team') {
    const teamLocale: 'ko' | 'en' = locale === 'en' ? 'en' : 'ko';
    // Every read is scoped to the brand the guard above resolved for this account. Nothing of the making
    // side is read: no credits, no runs.
    const [summary, workspace, news] = await Promise.all([
      loadRoomSummary({ sql }, viewer, choice.id).catch(() => null),
      loadBrandWorkspace({ sql, verifiedEmail }, viewer, { organizationId: choice.id }).catch(() => ({ organizations: [], projects: [] })),
      loadHomeAnnouncement({ sql }, viewer, { organizationId: choice.id, mode: 'team', locale: teamLocale }, 'team_home').catch(() => null),
    ]);
    const reviews: RoomAlertItem[] = summary && summary.ok ? (summary.alerts ?? []) : [];
    const visible = workspace.projects.filter((p) => p.clientVisible !== false);
    const unread = viewer.userId
      ? await roomUnreadCounts(sql, { organizationId: choice.id, userId: viewer.userId, projectIds: visible.map((p) => p.id) }).catch(() => ({}) as Record<string, number>)
      : ({} as Record<string, number>);
    const waiting: Record<string, number> = { ...unread };
    for (const alert of reviews) waiting[alert.projectId] = (waiting[alert.projectId] ?? 0) + 1;
    for (const p of visible) if ((p.overview?.pending ?? 0) > 0) waiting[p.id] = (waiting[p.id] ?? 0) + (p.overview?.pending ?? 0);
    const shown = teamHomeProjects(visible, waiting);
    const opsOpen = campaignOpsOpenForViewer(choice);
    const shownIds = shown.map((p) => p.id);
    const shortlistRows =
      opsOpen && shownIds.length > 0
        ? await sql
            .query<{
              project_id: string;
              pending_count: number | string;
              picked_count: number | string;
              reviewing_count: number | string;
              confirmed_count: number | string;
              total_count: number | string;
            }>(
              `select project_id,
                      count(*) filter (where picked_at is null and reviewing_at is null and passed_at is null and confirmed_at is null)::int as pending_count,
                      count(*) filter (where picked_at is not null)::int as picked_count,
                      count(*) filter (where reviewing_at is not null)::int as reviewing_count,
                      count(*) filter (where confirmed_at is not null)::int as confirmed_count,
                      count(*)::int as total_count
                 from brand_shortlist_candidates
                where project_id = any($1::uuid[])
                  and shared_at is not null
                  and excluded_at is null
                group by project_id`,
              [shownIds],
            )
            .catch(() => ({ rows: [] }))
        : { rows: [] };
    const shortlistByProject = new Map<string, ProjectShortlistSummary>(
      shortlistRows.rows.map((r) => [
        String(r.project_id),
        {
          pendingCount: Number(r.pending_count ?? 0),
          pickedCount: Number(r.picked_count ?? 0),
          reviewingCount: Number(r.reviewing_count ?? 0),
          confirmedCount: Number(r.confirmed_count ?? 0),
          totalCount: Number(r.total_count ?? 0),
        },
      ]),
    );
    const projects: TeamHomeProject[] = await Promise.all(
      shown.map(async (p) => {
        const overview = await loadRoomOverview(sql, {
          organizationId: choice.id,
          project: { id: p.id, status: p.status, createdAt: p.createdAt, updatedAt: p.updatedAt, title: p.title },
          userId: viewer.userId ?? '',
        }).catch(() => null);
        const contents = p.overview?.contents ?? [];
        const pendingContent = contents.find((c) => c.decision === 'pending') ?? null;
        const previewImage = contents.find((c) => c.mediaUrl && (!c.mime || c.mime.startsWith('image/'))) ?? null;
        return {
          id: p.id,
          title: p.title,
          status: p.status,
          track: roomTrack(p),
          stage: overview?.stage ?? 'requested',
          steps: overview?.steps ?? (['requested', 'storyboard', 'draft', 'revision', 'done'] as const).map((stage, i) => ({ stage, state: i === 0 ? 'current' : 'ahead', at: null }) as const),
          unread: unread[p.id] ?? 0,
          coverUrl: p.coverUrl ?? null,
          previewImageUrl: previewImage?.mediaUrl ?? null,
          pendingContentCount: p.overview?.pending ?? 0,
          pendingContentTitle: pendingContent?.title ?? null,
          publishedCount: p.overview?.published ?? 0,
          budgetKrw: p.budgetKrw ?? null,
          endsOn: p.endsOn ?? null,
          shortlist: shortlistByProject.get(p.id) ?? null,
        };
      }),
    );
    const campaignIds = opsOpen
      ? shown.filter((p) => campaignOpsProjectKind(p) === 'campaigns').map((p) => p.id)
      : [];
    let opsPosts: HomePerformancePostSummary[] = [];
    let opsMeetings: HomeUpcomingMeeting[] = [];
    if (opsOpen) {
      const visibleIds = visible.map((p) => p.id);
      const titlesById = new Map(visible.map((p) => [p.id, p.title]));
      const coversById = new Map(
        visible.map((p) => [
          p.id,
          p.coverUrl ?? p.overview?.contents.find((c) => c.mediaUrl && (!c.mime || c.mime.startsWith('image/')))?.mediaUrl ?? null,
        ]),
      );
      const tracksById = new Map(visible.map((p) => [p.id, roomTrack(p)]));
      if (visibleIds.length > 0) {
        const postRows = await sql
          .query<{
            id: string;
            project_id: string;
            url: string;
            platform: string;
            creator_handle: string | null;
            thumbnail_attachment_id: string | null;
            views: number | string | null;
            likes: number | string | null;
            comments: number | string | null;
            measured_at: Date | string | null;
          }>(
            `select id, project_id, url, platform, creator_handle, thumbnail_attachment_id,
                    views, likes, comments, measured_at
               from brand_posts
              where organization_id = $1
                and project_id = any($2::uuid[])
              order by views desc nulls last, coalesce(measured_at, created_at) desc, id asc
              limit 100`,
            [choice.id, visibleIds],
          )
          .catch(() => ({ rows: [] }));
        opsPosts = postRows.rows.map((r) => ({
          id: r.id,
          projectId: r.project_id,
          projectTitle: titlesById.get(r.project_id) ?? '',
          url: r.url,
          platform: (['instagram', 'tiktok', 'x', 'youtube'].includes(r.platform) ? r.platform : 'instagram') as HomePerformancePostSummary['platform'],
          handle: r.creator_handle,
          thumbnailUrl: r.thumbnail_attachment_id ? `/api/brand-workspace/attachments/${r.thumbnail_attachment_id}` : null,
          views: r.views == null ? null : Number(r.views),
          likes: r.likes == null ? null : Number(r.likes),
          comments: r.comments == null ? null : Number(r.comments),
          measuredAt: r.measured_at ? new Date(String(r.measured_at)).toISOString() : null,
          projectCoverUrl: coversById.get(r.project_id) ?? null,
          projectTrack: tracksById.get(r.project_id) ?? 'creator_campaign',
        }));
      }
      if (await campaignOpsV2Ready(sql)) {
        const meetingRows = await sql
          .query<{
            id: string;
            starts_at: Date | string;
            format: 'in_person' | 'online';
            status: string;
            meet_url: string | null;
            topic: string;
          }>(
            `select id, starts_at, format, status, meet_url, topic
               from brand_meeting_bookings
              where organization_id = $1
                and status in ('requested', 'confirmed', 'rescheduled')
                and starts_at >= now() - interval '2 hours'
              order by starts_at asc
              limit 4`,
            [choice.id],
          )
          .catch(() => ({ rows: [] }));
        opsMeetings = meetingRows.rows.map((m) => ({
          id: m.id,
          startsAt: new Date(String(m.starts_at)).toISOString(),
          format: m.format,
          status: m.status,
          meetUrl: m.meet_url,
          topic: m.topic ?? '',
        }));
      }
    }
    return (
      <WorkspaceTeamHome
        organizationId={choice.id}
        organizationName={choice.name}
        projects={projects}
        totalProjects={visible.filter((p) => p.status !== 'cancelled').length}
        reviews={reviews}
        canRequest={canRequest}
        viewerNote={viewerNote}
        notice={notice}
        {...(news ? { news } : {})}
        {...(opsOpen
          ? {
              campaignOps: {
                copy: dict.campaignOps.home,
                campaignIds,
                v2: dict.campaignOpsV2.home,
                locale: teamLocale,
                posts: opsPosts,
                upcomingMeetings: opsMeetings,
                roomsOpen: rooms,
                selfStudioClosed: featureDenied(choice.denied, 'self_studio'),
                nowIso: new Date().toISOString(),
                defaultContactValue: verifiedEmail ?? viewer.email ?? '',
                meetingFormats: dict.campaignOpsV2.meetings.formats,
                meetingStatuses: dict.campaignOpsV2.meetings.statuses,
              },
            }
          : {})}
        copy={{
          home: dict.brandHome,
          nav: dict.roomsShell.nav,
          space: dict.roomsShell.space,
          overview: dict.roomsShell.overview,
          inbox: dict.roomsChat.inbox,
          ...(news ? { brandNews: dict.brandNews } : {}),
        }}
      />
    );
  }

  const readOnly = choice.role === 'viewer' || access.staff;
  const media = createStudioMediaStore();
  const studioLocale: 'ko' | 'en' = locale === 'en' ? 'en' : 'ko';
  const projectsFilter = parseProjectsFilter(projects);
  const spineCardsPromise = memberSeesBrandProjects({ staff: access.staff, role: choice.role })
    ? brandProjectSpineOpen(sql, choice.id)
        .then((open) =>
          open
            ? studioRuntimeDeps(sql).then((deps) =>
                runStudioOperation(deps, viewer, 'project.cards', { organizationId: choice.id, filter: projectsFilter }),
              )
            : null,
        )
        .catch(() => null)
    : Promise.resolve(null);
  // Every read is scoped to the brand the guard above resolved for this account.
  const [allowance, jobs, summary, workspace, spineCards, news] = await Promise.all([
    loadAllowance(sql, choice.id, studioEnv()).catch(() => null),
    jobsOf(sql, choice.id, RECENT_JOBS)
      .then((rows) => viewsOf(sql, rows, media))
      .catch(() => []),
    rooms ? loadRoomSummary({ sql }, viewer, choice.id).catch(() => null) : Promise.resolve(null),
    loadBrandWorkspace({ sql, verifiedEmail }, viewer, { organizationId: choice.id }).catch(() => ({ organizations: [], projects: [] })),
    spineCardsPromise,
    loadHomeAnnouncement({ sql }, viewer, { organizationId: choice.id, mode, locale: studioLocale }).catch(() => null),
  ]);
  const cards =
    spineCards && spineCards.ok && 'projects' in spineCards && 'unfiled' in spineCards && !('brandMaterials' in spineCards)
      ? spineCards
      : null;
  const spineHome: SpineHomeProps | undefined = cards
    ? {
        cards,
        canCreate: !access.staff && (choice.role === 'owner' || choice.role === 'editor'),
        roomsOpen: rooms,
        filter: projectsFilter,
      }
    : undefined;
  const checklistCookie = (await cookies()).get(homeChecklistDismissCookieName(choice.id))?.value;
  const checklistDismissed = readChecklistDismissedFromCookie(choice.id, checklistCookie);
  const checklist =
    readOnly || checklistDismissed
      ? null
      : await loadFirstRunChecklistState(sql, choice.id, {
          capKrw: allowance?.capKrw ?? 0,
          logoUrl: choice.logoUrl,
        }).catch(() => null);
  const reviews: RoomAlertItem[] = summary && summary.ok ? (summary.alerts ?? []) : [];
  const activeProjects = workspace.projects.filter((p) => p.status === 'active').length;
  const dock = dict.brandStudio.dock;
  // R4: the refill fact beside the window (no statement unless the base cap is 0); a failed read keeps today's view.
  const allowanceForScreen = allowance
    ? await allowanceViewWithRefill(sql, choice.id, allowance).catch(() => allowanceView(allowance))
    : null;

  const baseCopy = {
    home: dict.brandHome,
    shell: dict.studioShell,
    roomsNav: dict.roomsShell.nav,
    inbox: dict.roomsChat.inbox,
    prompt: { label: dock.label, placeholder: { image: dock.placeholder, video: dock.placeholderVideo } },
    activeStatus: b.status.active,
    allAssets: dict.studioLibrary.allAssets,
    closedRequestDraft: dock.closedRequestDraft,
    closedRequestOrgFallback: dock.closedRequestOrgFallback,
    billingCustomer: dict.brandBilling.customer,
    ...(news ? { brandNews: dict.brandNews } : {}),
  };
  const campaignOpsOpen = campaignOpsOpenForViewer(choice);
  const sharedProps = {
    organizationId: choice.id,
    organizationName: choice.name,
    locale: studioLocale,
    layout,
    allowance: allowanceForScreen,
    reviews,
    results: homeResults(jobs, choice.id),
    activeProjects,
    // A viewer and the TWINGS team view cannot create here: no prompt bar. Only a viewer gets the note.
    readOnly,
    viewerNote: choice.role === 'viewer',
    notice: access.staff ? <StaffNotice b={b} manageHref={viewer.isAdmin ? adminOrganizationHref(choice.id, brandHost) : null} /> : null,
    checklist,
    canOpenBilling: billingChecklistLinkVisible(choice, viewer.isAdmin),
    planCatalogue: billingPlanCatalogue(),
    ...(news ? { news } : {}),
    ...(campaignOpsOpen ? { teamModeLabel: dict.campaignOps.mode.label } : {}),
  };

  return spineHome ? (
    <WorkspaceHome
      {...sharedProps}
      spineHome={spineHome}
      copy={{
        ...baseCopy,
        projectHome: dict.projectHome,
        projectSpine: dict.projectSpine,
        libraryHub: dict.studioLibrary.hub,
        roomsOverview: dict.roomsShell.overview,
      }}
    />
  ) : (
    <WorkspaceHome {...sharedProps} copy={baseCopy} />
  );
}
