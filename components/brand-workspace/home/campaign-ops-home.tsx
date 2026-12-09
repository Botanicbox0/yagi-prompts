/**
 * Campaign Operations Home rendered on `/brand/home` in `캠페인 운영` (`team`) mode.
 * State-adaptive Obsidian Media-First Operations Cockpit delegating video playback to interactive `ReelCard`.
 */
import type { ReactNode } from 'react';
import type { RoomAlertItem, RoomStage } from '@/components/brand-rooms/seams';
import { roomHref } from '@/components/brand-rooms/room/visibility';
import { ReelCard } from '@/components/brand-workspace/campaign-ops/reel-card';
import { RAIL_ICON } from '@/components/brand-workspace/rail-model';
import {
  APPROVED_CAMPAIGN_OPS_MEDIA,
  buildOpsActionQueue,
  formatBudgetKrwCompact,
  formatDeadlineKst,
  formatWaitingAgeKst,
  resolveLinearStageDots,
  resolveProjectCoverFallback,
  resolveUnifiedOpsStage,
  sortPerformancePosts,
  summarizeCampaignPostsByProject,
  summarizePerformance,
  type OpsActionQueueItem,
} from '@/lib/brands/workspace/ops-home-model';
import { scopedHref } from '@/lib/brands/workspace/selection';
import type { HomeAnnouncement } from '@/lib/brand-news/contracts';
import { interpolate } from '@/lib/i18n/format';
import type { BrandHomeCopy } from '@/messages/brand-home';
import type { CampaignOpsV2Copy } from '@/messages/campaign-ops-v2';
import type { RoomsChatCopy } from '@/messages/rooms-chat';
import type { RoomsShellCopy } from '@/messages/rooms-shell';
import homeStyles from './home.module.css';
import s from './campaign-ops-home.module.css';
import { HomeNewsLine, type BrandNewsCopy } from './news-line';
import type { TeamHomeProject } from './team-home';

export interface HomePerformancePostSummary {
  id: string;
  projectId: string;
  projectTitle: string;
  url: string;
  platform: 'instagram' | 'tiktok' | 'x' | 'youtube';
  handle: string | null;
  thumbnailUrl: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  measuredAt: string | null;
  projectCoverUrl?: string | null;
  projectTrack?: 'creator_campaign' | 'studio_film' | 'template_build' | 'other';
}

export interface HomeUpcomingMeeting {
  id: string;
  startsAt: string;
  format: 'in_person' | 'online';
  status: string;
  meetUrl: string | null;
  topic: string;
}

export interface CampaignOpsHomeProps {
  organizationId: string;
  organizationName: string;
  locale: 'ko' | 'en';
  projects: readonly TeamHomeProject[];
  totalProjects: number;
  campaignIds: readonly string[];
  reviews: readonly RoomAlertItem[];
  posts: readonly HomePerformancePostSummary[];
  upcomingMeetings: readonly HomeUpcomingMeeting[];
  canRequest: boolean;
  selfStudioClosed?: boolean;
  nowIso?: string;
  viewerNote?: boolean;
  notice?: ReactNode;
  news?: HomeAnnouncement | null;
  v2: CampaignOpsV2Copy['home'];
  meetingFormats: CampaignOpsV2Copy['meetings']['formats'];
  meetingStatuses: CampaignOpsV2Copy['meetings']['statuses'];
  campaignDetailLabel: string;
  copy: {
    home: BrandHomeCopy;
    nav: RoomsShellCopy['nav'];
    space: RoomsShellCopy['space'];
    overview: RoomsShellCopy['overview'];
    inbox: RoomsChatCopy['inbox'];
    brandNews?: BrandNewsCopy;
  };
}

const PLATFORM_LABEL: Record<HomePerformancePostSummary['platform'], string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  x: 'X',
  youtube: 'YouTube',
};

function formatKstDateTime(iso: string, locale: 'ko' | 'en'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'ko-KR', {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Seoul',
  }).format(date);
}

function formatKstShortDate(iso: string, locale: 'ko' | 'en'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'ko-KR', {
    month: 'numeric',
    day: 'numeric',
    timeZone: 'Asia/Seoul',
  }).format(date);
}

export function CampaignOpsHome(props: CampaignOpsHomeProps) {
  const { organizationId, organizationName, locale, v2, copy, canRequest } = props;
  const scope = (path: string) => scopedHref(path, { id: organizationId });
  const numLocale = locale === 'en' ? 'en-US' : 'ko-KR';
  const nowDate = props.nowIso ? new Date(props.nowIso) : new Date();

  const alertLine = (alert: RoomAlertItem) =>
    alert.kind === 'storyboard'
      ? interpolate(copy.inbox.alertStoryboard, { version: alert.version })
      : alert.openNotes > 0
        ? interpolate(copy.inbox.alertReviewNotes, { version: alert.version, count: alert.openNotes })
        : interpolate(copy.inbox.alertReview, { version: alert.version });

  const alertHref = (alert: RoomAlertItem) =>
    roomHref(alert.projectId, organizationId, alert.kind === 'storyboard' ? 'storyboard' : 'review', {
      [alert.kind === 'storyboard' ? 'board' : 'review']: alert.targetId,
    });

  const actionQueue = buildOpsActionQueue({
    reviews: props.reviews.map((alert) => ({
      id: alert.id,
      projectId: alert.projectId,
      projectTitle: alert.projectTitle,
      kind: alert.kind === 'storyboard' ? 'storyboard' : 'draft',
      title: alert.title || alertLine(alert),
      updatedAt: alert.updatedAt,
      href: alertHref(alert),
    })),
    projects: props.projects.map((project) => ({
      id: project.id,
      title: project.title,
      track: project.track,
      pendingContentCount: project.pendingContentCount ?? 0,
      pendingContentTitle: project.pendingContentTitle ?? null,
      shortlist: project.shortlist ?? null,
      unread: project.unread,
      coverUrl: project.coverUrl ?? null,
      previewImageUrl: project.previewImageUrl ?? null,
      projectHref: scope(`/brand/projects/${project.id}`),
      roomHref: roomHref(project.id, organizationId),
    })),
    meetings: props.upcomingMeetings.map((meeting) => ({
      id: meeting.id,
      topic: meeting.topic,
      startsAt: meeting.startsAt,
      format: meeting.format,
      status:
        (['requested', 'confirmed', 'rescheduled', 'cancelled', 'completed'].includes(meeting.status)
          ? meeting.status
          : 'requested') as 'requested' | 'confirmed' | 'rescheduled' | 'cancelled' | 'completed',
      meetUrl: meeting.meetUrl,
      href: scope('/brand/meetings'),
    })),
  });

  const urgentItems = actionQueue.filter((item) => item.kind !== 'meeting');
  const urgentCount = urgentItems.length;
  const activeCount = props.totalProjects > 0 ? props.totalProjects : props.projects.length;
  const isActiveBrand =
    props.projects.length > 0 || props.reviews.length > 0 || props.posts.length > 0 || urgentCount > 0;
  const homeState: 'active' | 'fresh' = isActiveBrand ? 'active' : 'fresh';

  const sortedPosts = sortPerformancePosts(props.posts);
  const perfSummary = summarizePerformance(sortedPosts);
  const postsByProject = summarizeCampaignPostsByProject(sortedPosts);
  const wallPosts = sortedPosts.slice(0, 4);
  const latestMeasured =
    sortedPosts
      .map((p) => p.measuredAt)
      .filter((v): v is string => Boolean(v))
      .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;

  const campaignIdSet = new Set(props.campaignIds);
  const reviewById = new Map(props.reviews.map((r) => [`room-review:${r.id}`, r]));
  const roomAlertsByProject = new Map<string, number>();
  const firstRoomAlertByProject = new Map<string, RoomAlertItem>();
  for (const alert of props.reviews) {
    roomAlertsByProject.set(alert.projectId, (roomAlertsByProject.get(alert.projectId) ?? 0) + 1);
    if (!firstRoomAlertByProject.has(alert.projectId)) {
      firstRoomAlertByProject.set(alert.projectId, alert);
    }
  }

  const subModes: ReadonlyArray<{
    key: 'locked_format' | 'freestyle' | 'contest';
    preset: string;
  }> = [
    { key: 'locked_format', preset: 'wearable_look' },
    { key: 'freestyle', preset: 'custom' },
    { key: 'contest', preset: 'trend_challenge' },
  ];

  const firstReviewItemId =
    urgentItems.find(
      (item) => item.kind === 'room_review' || item.kind === 'content_review' || item.kind === 'shortlist_pick',
    )?.id ?? null;

  const queueKindMeta = (item: OpsActionQueueItem): { badge: string; headline: string; cta: string; meta: string } => {
    if (item.kind === 'room_review') {
      const source = reviewById.get(item.id);
      const age = formatWaitingAgeKst(item.updatedAt, nowDate, locale);
      const detail = source ? alertLine(source) : '';
      return {
        badge:
          item.reviewKind === 'storyboard' ? v2.actionQueue.storyboardReviewBadge : v2.actionQueue.roomReviewBadge,
        headline: item.subtitle || item.title,
        cta: v2.waitingReviewCta,
        meta: [item.title, detail, age].filter(Boolean).join(' · '),
      };
    }
    if (item.kind === 'content_review') {
      const headline = interpolate(v2.actionQueue.contentReviewLine, { count: item.count ?? 1 });
      return {
        badge: v2.actionQueue.contentReviewBadge,
        headline: item.subtitle ? `${headline} · ${item.subtitle}` : headline,
        cta: v2.actionQueue.contentReviewCta,
        meta: item.title,
      };
    }
    if (item.kind === 'shortlist_pick') {
      return {
        badge: v2.actionQueue.shortlistBadge,
        headline: interpolate(v2.actionQueue.shortlistLine, { count: item.count ?? 1 }),
        cta: v2.actionQueue.shortlistCta,
        meta: item.title,
      };
    }
    if (item.kind === 'room_unread') {
      return {
        badge: v2.actionQueue.unreadBadge,
        headline: interpolate(v2.actionQueue.unreadLine, { count: item.count ?? 1 }),
        cta: v2.actionQueue.unreadCta,
        meta: item.title,
      };
    }
    const formatText =
      item.meetingFormat === 'online' ? props.meetingFormats.online : props.meetingFormats.in_person;
    return {
      badge: v2.actionQueue.meetingBadge,
      headline: item.title || v2.meetingsPanel.title,
      cta: item.externalHref ? v2.meetingsPanel.openMeet : v2.waitingOpenCta,
      meta: interpolate(v2.actionQueue.meetingLine, {
        when: formatKstDateTime(item.subtitle, locale),
        format: formatText,
      }),
    };
  };

  const kpiSection =
    homeState === 'active' ? (
      <section className={s.kpiGrid} aria-label={v2.eyebrow} data-ops-kpi-strip="">
        <a href="#ops-home-waiting" className={s.kpiTile} data-ops-kpi="pending">
          <p className={s.kpiLabel}>{v2.kpi.pendingLabel}</p>
          <p className={s.kpiValue}>{urgentCount.toLocaleString(numLocale)}</p>
          <p className={s.kpiHint}>
            {urgentCount > 0 ? interpolate(v2.kpi.pendingCountHint, { count: urgentCount }) : v2.kpi.pendingZeroHint}
          </p>
        </a>

        <a href="#ops-home-projects" className={s.kpiTile} data-ops-kpi="projects">
          <p className={s.kpiLabel}>{v2.kpi.activeLabel}</p>
          <p className={s.kpiValue}>{activeCount.toLocaleString(numLocale)}</p>
          <p className={s.kpiHint}>
            {perfSummary.totalPosts > 0
              ? interpolate(v2.kpi.campaignsAndPostsHint, { posts: perfSummary.totalPosts.toLocaleString(numLocale) })
              : v2.campaignNoPostsYet}
          </p>
        </a>

        <a href="#ops-home-performance" className={s.kpiTile} data-ops-kpi="views">
          <p className={s.kpiLabel}>{v2.kpi.viewsLabel}</p>
          <p className={s.kpiValue}>{perfSummary.totalViews.toLocaleString(numLocale)}</p>
          <p className={s.kpiHint}>
            {perfSummary.measuredViewsCount > 0
              ? interpolate(v2.performanceWall.measuredBasis, { count: perfSummary.measuredViewsCount })
              : v2.campaignNoPostsYet}
          </p>
        </a>

        <a href="#ops-home-performance" className={s.kpiTile} data-ops-kpi="reactions">
          <p className={s.kpiLabel}>{v2.kpi.reactionsLabel}</p>
          <p className={s.kpiValue}>{perfSummary.totalReactions.toLocaleString(numLocale)}</p>
          <p className={s.kpiHint}>
            {perfSummary.hasPartialReactions
              ? interpolate(v2.performanceWall.measuredBasis, { count: perfSummary.measuredReactionsCount })
              : latestMeasured
                ? interpolate(v2.performanceWall.lastMeasured, { date: formatKstShortDate(latestMeasured, locale) })
                : v2.campaignNoPostsYet}
          </p>
        </a>
      </section>
    ) : null;

  const actionQueueSection =
    homeState === 'active' ? (
      urgentItems.length > 0 ? (
        <section
          id="ops-home-waiting"
          className={s.section}
          aria-labelledby="ops-home-waiting-heading"
          data-home-team-waiting={urgentItems.length}
        >
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <h2 id="ops-home-waiting-heading" className={s.sectionTitle}>
                {v2.actionQueue.title}
              </h2>
              <span className={s.sectionCount}>{interpolate(v2.actionQueue.countBadge, { count: urgentItems.length })}</span>
            </div>
          </div>

          <ul className={s.queueList}>
            {urgentItems.slice(0, 6).map((item) => {
              const info = queueKindMeta(item);
              const isPrimaryDecision = item.id === firstReviewItemId;
              return (
                <li
                  key={item.id}
                  className={s.queueRow}
                  data-ops-queue-kind={item.kind}
                  data-home-chat={item.kind === 'room_unread' ? (item.projectId ?? '') : undefined}
                >
                  <div className={s.queueThumb}>
                    <img
                      src={item.thumbnailUrl}
                      alt={item.title || info.headline}
                      loading="eager"
                      decoding="async"
                      className={s.queueThumbImg}
                    />
                  </div>
                  <div className={s.queueMain}>
                    <div className={s.queueMetaRow}>
                      <span className={s.queueKindChip}>{info.badge}</span>
                      {info.meta ? <span className={s.queueMetaText}>{info.meta}</span> : null}
                    </div>
                    <p className={s.queueTitle}>{info.headline}</p>
                  </div>
                  <a
                    href={item.href}
                    target={item.externalHref ? '_blank' : undefined}
                    rel={item.externalHref ? 'noopener noreferrer' : undefined}
                    className={isPrimaryDecision ? s.primaryPill : s.outlineBtn}
                    data-home-primary-review={isPrimaryDecision ? '' : undefined}
                  >
                    {item.externalHref ? `${info.cta} ↗` : info.cta}
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <section id="ops-home-waiting" className={s.allClearBar} aria-label={v2.actionQueue.title}>
          <p className={s.allClearTitle}>{v2.actionQueue.allClearTitle}</p>
          <p className={s.allClearBody}>{v2.actionQueue.allClearBody}</p>
        </section>
      )
    ) : null;

  const projectsSection =
    props.projects.length > 0 ? (
      <section className={s.section} aria-labelledby="ops-home-projects" data-home-projects="">
        <div className={s.sectionHeader}>
          <div className={s.sectionTitleGroup}>
            <h2 id="ops-home-projects" className={s.sectionTitle}>
              {v2.projectsTitle}
            </h2>
            <span className={s.sectionCount}>{activeCount}</span>
          </div>
          {props.totalProjects > props.projects.length ? (
            <a href={scope('/brand')} className={s.inlineLink}>
              {v2.viewAllProjects}
            </a>
          ) : null}
        </div>

        <div className={s.projectsGrid}>
          {props.projects.map((project) => {
            const isCampaign = campaignIdSet.has(project.id);
            const postMetrics = postsByProject.get(project.id);
            const effectivePublished = Math.max(project.publishedCount ?? 0, postMetrics?.postCount ?? 0);
            const pendingContentCount = project.pendingContentCount ?? 0;
            const shortlistPending = project.shortlist?.pendingCount ?? 0;
            const roomAlerts = roomAlertsByProject.get(project.id) ?? 0;
            const firstRoomAlert = firstRoomAlertByProject.get(project.id) ?? null;
            const pendingOpsCount = pendingContentCount + shortlistPending + project.unread + roomAlerts;

            const stageKey = resolveUnifiedOpsStage({
              status: project.status,
              stage: project.stage,
              publishedCount: effectivePublished,
              pendingContentCount,
              shortlist: project.shortlist,
            });
            const badgeText = v2.badges[stageKey];
            const effectiveStageForDots: RoomStage =
              stageKey === 'done'
                ? 'done'
                : stageKey === 'live' || stageKey === 'draft'
                  ? 'draft'
                  : stageKey === 'revision'
                    ? 'revision'
                    : stageKey === 'shortlist' || stageKey === 'storyboard'
                      ? 'storyboard'
                      : project.stage;
            const stageDots = resolveLinearStageDots(effectiveStageForDots, project.status);
            const stageAria = interpolate(v2.stageProgressAria, {
              step: stageDots.currentIndex,
              label: badgeText,
            });
            const trackKey = project.track ?? (isCampaign ? 'creator_campaign' : 'other');
            const cover = resolveProjectCoverFallback({
              projectId: project.id,
              track: trackKey,
              coverUrl: project.coverUrl,
              previewImageUrl: project.previewImageUrl,
            });
            const deadline = formatDeadlineKst(project.endsOn, nowDate, locale);
            const budget = formatBudgetKrwCompact(project.budgetKrw, locale);
            const factParts = [
              deadline ? `${deadline.dateLabel} · ${deadline.ddayLabel}` : v2.projectCard.noScheduleLabel,
              budget,
            ].filter(Boolean);

            return (
              <article key={project.id} className={s.projectCard} data-ops-project-card={project.id}>
                <div className={s.projectHeroRow}>
                  <div className={s.projectMedia}>
                    <ReelCard
                      poster={cover.poster}
                      video={cover.video}
                      alt={project.title}
                      ratio="4 / 5"
                      eager
                      playLabel={v2.playPreview}
                      pauseLabel={v2.pausePreview}
                    />
                  </div>

                  <div className={s.projectSummary}>
                    <div className={s.projectBadgeRow}>
                      <span className={s.trackChip}>{v2.projectCard.tracks[trackKey]}</span>
                      <span className={s.stageBadge} data-ops-badge={stageKey}>
                        {badgeText}
                      </span>
                    </div>

                    <h3 className={s.projectTitle}>{project.title}</h3>
                    <p className={s.projectFacts}>{factParts.join(' · ')}</p>

                    <div className={s.stageProgress} data-ops-stage={stageDots.currentKey} aria-label={stageAria}>
                      <ol className={s.stageDots}>
                        {stageDots.dots.map((dot) => (
                          <li key={dot.key} className={s.stageDot} data-dot-state={dot.state} />
                        ))}
                      </ol>
                      <span className={s.stageProgressText}>{stageDots.currentIndex} / 4</span>
                      {stageDots.isRevision ? <span className={s.revisionInlineTag}>{v2.revisionTag}</span> : null}
                    </div>
                  </div>
                </div>

                <dl className={s.telemetryRow}>
                  <div className={s.telemetryCell}>
                    <dt className={s.telemetryLabel}>{v2.projectCard.postsMetricLabel}</dt>
                    <dd className={s.telemetryNum}>{effectivePublished.toLocaleString(numLocale)}</dd>
                  </div>
                  <div className={s.telemetryCell}>
                    <dt className={s.telemetryLabel}>{v2.projectCard.viewsMetricLabel}</dt>
                    <dd className={s.telemetryNum}>
                      {postMetrics && postMetrics.measuredViewsCount > 0
                        ? postMetrics.totalViews.toLocaleString(numLocale)
                        : '—'}
                    </dd>
                  </div>
                  <div className={s.telemetryCell}>
                    <dt className={s.telemetryLabel}>{v2.projectCard.pendingMetricLabel}</dt>
                    <dd className={s.telemetryNum}>{pendingOpsCount.toLocaleString(numLocale)}</dd>
                  </div>
                </dl>

                <div className={s.cardActions}>
                  {pendingContentCount > 0 ? (
                    <div className={s.cardQuickPills}>
                      <a href={`${scope(`/brand/projects/${project.id}`)}#review`} className={s.outlineBtn}>
                        {interpolate(v2.projectCard.reviewAction, { count: pendingContentCount })}
                      </a>
                    </div>
                  ) : shortlistPending > 0 ? (
                    <div className={s.cardQuickPills}>
                      <a href={`${scope(`/brand/projects/${project.id}`)}#shortlist`} className={s.outlineBtn}>
                        {interpolate(v2.projectCard.shortlistAction, { count: shortlistPending })}
                      </a>
                    </div>
                  ) : roomAlerts > 0 && firstRoomAlert ? (
                    <div className={s.cardQuickPills}>
                      <a href={alertHref(firstRoomAlert)} className={s.outlineBtn}>
                        {interpolate(v2.projectCard.reviewAction, { count: roomAlerts })}
                      </a>
                    </div>
                  ) : null}

                  <div className={s.cardLinks}>
                    {isCampaign ? (
                      <a
                        href={scope(`/brand/projects/${project.id}`)}
                        className={s.inlineLink}
                        data-home-campaign-detail={project.id}
                      >
                        {props.campaignDetailLabel}
                      </a>
                    ) : null}
                    <a href={roomHref(project.id, organizationId)} className={s.inlineLink}>
                      {v2.openRoomCta}
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    ) : null;

  const performanceSection =
    sortedPosts.length > 0 ? (
      <section
        id="ops-home-performance"
        className={s.section}
        aria-labelledby="ops-home-performance-heading"
        data-home-performance-wall=""
      >
        <div className={s.sectionHeader}>
          <div className={s.sectionTitleGroup}>
            <h2 id="ops-home-performance-heading" className={s.sectionTitle}>
              {v2.performanceWall.title}
            </h2>
            <span className={s.sectionCount}>{sortedPosts.length}</span>
          </div>

          <div className={s.sectionHeaderTools}>
            {perfSummary.hasPartialViews || perfSummary.hasPartialReactions ? (
              <p className={s.sectionNote}>
                {interpolate(v2.performanceWall.measuredBasis, {
                  count: perfSummary.hasPartialViews
                    ? perfSummary.measuredViewsCount
                    : perfSummary.measuredReactionsCount,
                })}
              </p>
            ) : null}
            {sortedPosts.length > 4 ? (
              <a href={scope('/brand/campaigns')} className={s.inlineLink}>
                {v2.performanceWall.viewAllPerformance}
              </a>
            ) : null}
          </div>
        </div>

        <ul className={s.reelsWall}>
          {wallPosts.map((post) => {
            const hasViews = typeof post.views === 'number' && Number.isFinite(post.views);
            const hasReactions =
              (typeof post.likes === 'number' && Number.isFinite(post.likes)) ||
              (typeof post.comments === 'number' && Number.isFinite(post.comments));
            const handleText = post.handle
              ? `@${post.handle.replace(/^@+/, '')}`
              : PLATFORM_LABEL[post.platform];
            const mediaFallback = resolveProjectCoverFallback({
              projectId: post.thumbnailUrl || post.projectCoverUrl ? post.projectId : post.id,
              track: post.projectTrack,
              coverUrl: post.thumbnailUrl ?? post.projectCoverUrl,
            });

            return (
              <li key={post.id} className={s.reelWallCard}>
                <ReelCard
                  poster={mediaFallback.poster}
                  video={mediaFallback.video}
                  alt={handleText}
                  ratio="4 / 5"
                  eager
                  label={PLATFORM_LABEL[post.platform]}
                  playLabel={v2.playPreview}
                  pauseLabel={v2.pausePreview}
                  className={s.reelWallMedia}
                />

                <div className={s.reelWallBody}>
                  <div className={s.reelWallHead}>
                    <p className={s.reelWallHandle}>{handleText}</p>
                    <p className={s.reelWallProject}>{post.projectTitle}</p>
                  </div>

                  <dl className={s.reelWallMetrics}>
                    <div className={s.reelWallMetricCell}>
                      <dt className={s.reelWallMetricLabel}>{v2.performanceWall.viewsLabel}</dt>
                      <dd className={s.reelWallMetricNum}>
                        {hasViews ? (
                          post.views!.toLocaleString(numLocale)
                        ) : (
                          <span aria-label={v2.performanceWall.unmeasuredLabel}>—</span>
                        )}
                      </dd>
                    </div>
                    <div className={s.reelWallMetricCell}>
                      <dt className={s.reelWallMetricLabel}>{v2.performanceWall.likesCommentsLabel}</dt>
                      <dd className={s.reelWallMetricNum}>
                        {hasReactions ? (
                          `${(post.likes ?? 0).toLocaleString(numLocale)} · ${(post.comments ?? 0).toLocaleString(numLocale)}`
                        ) : (
                          <span aria-label={v2.performanceWall.unmeasuredLabel}>—</span>
                        )}
                      </dd>
                    </div>
                  </dl>

                  <div className={s.reelWallFooter}>
                    <span className={s.reelWallDate}>
                      {post.measuredAt
                        ? interpolate(v2.performanceWall.lastMeasured, {
                            date: formatKstShortDate(post.measuredAt, locale),
                          })
                        : v2.performanceWall.unmeasuredLabel}
                    </span>
                    <a
                      href={post.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={s.inlineLink}
                    >
                      {v2.performanceWall.openPost} ↗
                    </a>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    ) : homeState === 'fresh' ? (
      <section
        id="ops-home-performance"
        className={s.section}
        aria-labelledby="ops-home-showcase-heading"
        data-home-performance-wall=""
        data-ops-showcase-sample="true"
      >
        <div className={s.sectionHeader}>
          <h2 id="ops-home-showcase-heading" className={s.sectionTitle}>
            {v2.performanceWall.showcaseTitle}
          </h2>
          <span className={s.samplePill}>{v2.performanceWall.sampleLabel}</span>
        </div>

        <div className={s.showcaseGrid}>
          {APPROVED_CAMPAIGN_OPS_MEDIA.showcase.map((item) => {
            const title = v2.performanceWall.showcaseNames[item.id];
            return (
              <div key={item.id} className={s.showcaseItem}>
                <ReelCard
                  poster={item.poster}
                  video={item.video}
                  alt={title}
                  ratio="4 / 5"
                  eager
                  playLabel={v2.playPreview}
                  pauseLabel={v2.pausePreview}
                />
                <div className={s.showcaseMeta}>
                  <span className={s.showcaseName}>{title}</span>
                  {canRequest ? (
                    <a
                      href={scope(
                        `/brand/projects/new?track=creator_campaign&start=ops&mode=${item.mode}&preset=${item.preset}`,
                      )}
                      className={s.inlineLink}
                    >
                      {v2.performanceWall.useFormat}
                    </a>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    ) : null;

  const tracksSection = (
    <section
      className={s.section}
      aria-labelledby="ops-home-doors"
      data-home-campaign-doors=""
      data-density={homeState === 'fresh' ? 'rich' : 'compact'}
    >
      <div className={s.sectionHeader}>
        <h2 id="ops-home-doors" className={s.sectionTitle}>
          {v2.doors.sectionTitle}
        </h2>
      </div>

      <div className={s.tracksList}>
        {/* Track 1: Creator Campaign */}
        <article className={s.trackCard} data-home-door="campaigns">
          <div className={s.trackMedia}>
            <ReelCard
              poster={APPROVED_CAMPAIGN_OPS_MEDIA.campaignPoster}
              video={APPROVED_CAMPAIGN_OPS_MEDIA.campaignVideo}
              alt={v2.doors.campaigns.title}
              ratio={homeState === 'fresh' ? '4 / 5' : '16 / 9'}
              portrait={homeState === 'fresh'}
              eager
              playLabel={v2.playPreview}
              pauseLabel={v2.pausePreview}
              className={s.trackReelFrame}
            />
          </div>

          <div className={s.trackBody}>
            <div className={s.trackHead}>
              <h3 className={s.trackTitle}>{v2.doors.campaigns.title}</h3>
              <a href={scope('/brand/campaigns')} className={s.inlineLink}>
                {v2.doors.campaigns.viewAll}
              </a>
            </div>

            <dl className={s.outcomePair}>
              <div className={s.outcomeItem}>
                <dt className={s.outcomeTerm}>{v2.doors.prepareLabel}</dt>
                <dd className={s.outcomeDesc}>{v2.doors.campaigns.prepare}</dd>
              </div>
              <div className={s.outcomeItem}>
                <dt className={s.outcomeTerm}>{v2.doors.receiveLabel}</dt>
                <dd className={s.outcomeDesc}>{v2.doors.campaigns.receive}</dd>
              </div>
            </dl>

            <div className={s.spectrumBlock}>
              {homeState === 'fresh' ? (
                <div className={s.spectrumAxis} aria-hidden="true">
                  <span>{v2.doors.campaigns.spectrumLeft}</span>
                  <span className={s.spectrumRule} />
                  <span className={s.spectrumCenter}>{v2.doors.campaigns.spectrumCenter}</span>
                  <span className={s.spectrumRule} />
                  <span>{v2.doors.campaigns.spectrumRight}</span>
                </div>
              ) : null}

              <div className={s.subModeGrid}>
                {subModes.map(({ key, preset }) => {
                  const sub = v2.doors.campaigns.subModes[key];
                  const href = scope(
                    `/brand/projects/new?track=creator_campaign&start=ops&mode=${key}&preset=${preset}`,
                  );
                  const inner = (
                    <>
                      <span className={s.subModeHead}>
                        <span className={s.subModeTitle}>{sub.title}</span>
                        {canRequest ? (
                          <span className={s.hoverArrow} aria-hidden="true">
                            →
                          </span>
                        ) : null}
                      </span>
                      <span className={s.subModeDesc}>{sub.desc}</span>
                    </>
                  );
                  return canRequest ? (
                    <a key={key} href={href} className={s.subModeLink} data-home-submode={key}>
                      {inner}
                    </a>
                  ) : (
                    <div key={key} className={s.subModeLink} data-home-submode={key}>
                      {inner}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </article>

        {/* Track 2: Single Film Production */}
        <article className={s.trackCard} data-home-door="production">
          <div className={s.trackMedia}>
            <ReelCard
              poster={APPROVED_CAMPAIGN_OPS_MEDIA.productionPoster}
              video={APPROVED_CAMPAIGN_OPS_MEDIA.productionVideo}
              alt={v2.doors.production.title}
              ratio={homeState === 'fresh' ? '4 / 5' : '16 / 9'}
              portrait={homeState === 'fresh'}
              eager
              playLabel={v2.playPreview}
              pauseLabel={v2.pausePreview}
              className={s.trackReelFrame}
            />
          </div>

          <div className={s.trackBody}>
            <div className={s.trackHead}>
              <h3 className={s.trackTitle}>{v2.doors.production.title}</h3>
            </div>

            <dl className={s.outcomePair}>
              <div className={s.outcomeItem}>
                <dt className={s.outcomeTerm}>{v2.doors.prepareLabel}</dt>
                <dd className={s.outcomeDesc}>{v2.doors.production.prepare}</dd>
              </div>
              <div className={s.outcomeItem}>
                <dt className={s.outcomeTerm}>{v2.doors.receiveLabel}</dt>
                <dd className={s.outcomeDesc}>{v2.doors.production.receive}</dd>
              </div>
            </dl>

            <div className={s.trackActions}>
              {canRequest ? (
                <a href={scope('/brand/projects/new?track=studio_film&start=ops')} className={s.outlineBtn}>
                  {v2.doors.production.cta}
                </a>
              ) : null}
              <a href={scope('/brand/production')} className={s.inlineLink}>
                {v2.doors.production.viewAll}
              </a>
            </div>
          </div>
        </article>

        {/* Track 3: Brand-Exclusive Template */}
        <article className={s.trackCard} data-home-door="template">
          <div className={s.trackMedia}>
            <div className={s.templateMediaPair}>
              <ReelCard
                poster={APPROVED_CAMPAIGN_OPS_MEDIA.templateResultPoster}
                video={APPROVED_CAMPAIGN_OPS_MEDIA.templateResultVideo}
                alt={v2.doors.template.title}
                ratio={homeState === 'fresh' ? '4 / 5' : '16 / 9'}
                portrait={homeState === 'fresh'}
                eager
                playLabel={v2.playPreview}
                pauseLabel={v2.pausePreview}
                className={s.trackReelFrame}
              />
              <span className={s.templateRefInset}>
                <img
                  src={APPROVED_CAMPAIGN_OPS_MEDIA.templateRef}
                  alt=""
                  aria-hidden="true"
                  loading="eager"
                  decoding="async"
                  className={s.templateRefImg}
                />
              </span>
            </div>
          </div>

          <div className={s.trackBody}>
            <div className={s.trackHead}>
              <h3 className={s.trackTitle}>{v2.doors.template.title}</h3>
              <span className={s.pricingNote}>{v2.doors.template.pricingNote}</span>
            </div>

            <dl className={s.outcomePair}>
              <div className={s.outcomeItem}>
                <dt className={s.outcomeTerm}>{v2.doors.prepareLabel}</dt>
                <dd className={s.outcomeDesc}>{v2.doors.template.prepare}</dd>
              </div>
              <div className={s.outcomeItem}>
                <dt className={s.outcomeTerm}>{v2.doors.receiveLabel}</dt>
                <dd className={s.outcomeDesc}>{v2.doors.template.receive}</dd>
              </div>
            </dl>

            <div className={s.trackActions}>
              {canRequest ? (
                <a href={scope('/brand/projects/new?track=template_build&start=ops')} className={s.outlineBtn}>
                  {v2.doors.template.cta}
                </a>
              ) : null}
              {!props.selfStudioClosed ? (
                <a href={scope('/brand/templates')} className={s.inlineLink}>
                  {v2.doors.template.viewAll}
                </a>
              ) : null}
            </div>
          </div>
        </article>
      </div>
    </section>
  );

  const meetingsSection = (
    <section className={s.meetingsCard} aria-labelledby="ops-home-meetings" data-home-meetings="">
      <div className={s.sectionHeader}>
        <h2 id="ops-home-meetings" className={s.sectionTitle}>
          {v2.meetingsPanel.title}
        </h2>
        <a href={scope('/brand/meetings')} className={s.outlineBtn}>
          {v2.meetingsPanel.bookNew}
        </a>
      </div>

      {props.upcomingMeetings.length > 0 ? (
        <ul className={s.meetingList}>
          {props.upcomingMeetings.slice(0, 4).map((meeting) => {
            const statusText =
              props.meetingStatuses[meeting.status as keyof typeof props.meetingStatuses] ?? meeting.status;
            return (
              <li key={meeting.id} className={s.meetingRow}>
                <div className={s.meetingCopy}>
                  <p className={s.meetingTitle}>{formatKstDateTime(meeting.startsAt, locale)}</p>
                  <p className={s.meetingMeta}>
                    {props.meetingFormats[meeting.format]} · {statusText}
                    {meeting.topic ? ` · ${meeting.topic}` : ''}
                  </p>
                </div>
                {meeting.meetUrl ? (
                  <a
                    href={meeting.meetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={s.inlineLink}
                  >
                    {v2.meetingsPanel.openMeet} ↗
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={s.sectionNote}>{v2.meetingsPanel.empty}</p>
      )}
    </section>
  );

  return (
    <div
      className={s.opsHome}
      data-workspace-home={organizationId}
      data-follows-rail-mode=""
      data-home-mode="team"
      data-campaign-ops-home-v2="true"
      data-home-state={homeState}
      data-home-read-only={canRequest ? undefined : 'true'}
    >
      {props.viewerNote ? (
        <p className={homeStyles.note} data-home-viewer-note>
          {copy.home.viewerNote}
        </p>
      ) : null}
      {props.notice}
      {props.news && copy.brandNews ? (
        <HomeNewsLine organizationId={organizationId} news={props.news} copy={copy.brandNews} />
      ) : null}

      <header className={s.topBar}>
        <div className={s.topIdentity}>
          <p className={s.workspaceEyebrow}>{v2.eyebrow}</p>
          <h1 className={s.workspaceHeading}>{interpolate(v2.workspaceTitle, { name: organizationName })}</h1>
          <p className={s.freshLead}>
            {homeState === 'active'
              ? interpolate(v2.activeSubtitle, {
                  projects: activeCount.toLocaleString(numLocale),
                  waiting: urgentCount.toLocaleString(numLocale),
                  views: perfSummary.totalViews.toLocaleString(numLocale),
                })
              : v2.freshLead}
          </p>
        </div>

        <div className={s.topActions}>
          {canRequest ? (
            <a
              href={scope('/brand/projects/new?track=creator_campaign&start=ops')}
              className="bs-btn"
              data-variant="solid"
              data-size="sm"
              data-home-action="commission"
            >
              <svg viewBox="0 0 20 20" aria-hidden="true" className={s.btnIcon}>
                <path d={RAIL_ICON.commission} />
              </svg>
              <span>{v2.primaryCta}</span>
            </a>
          ) : null}
        </div>
      </header>

      {homeState === 'active' ? (
        <>
          {kpiSection}
          {actionQueueSection}
          {projectsSection}
          {performanceSection}
          {tracksSection}
          {meetingsSection}
        </>
      ) : (
        <>
          {tracksSection}
          {performanceSection}
          {meetingsSection}
        </>
      )}
    </div>
  );
}
