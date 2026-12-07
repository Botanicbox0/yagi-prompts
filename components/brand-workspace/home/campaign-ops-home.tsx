/**
 * Campaign Operations Home rendered on `/brand/home` in `캠페인 운영` (`team`) mode.
 * State-adaptive server markup delegating interactive hover/focus video playback to `ReelCard`.
 */
import type { ReactNode } from 'react';
import type { RoomAlertItem } from '@/components/brand-rooms/seams';
import { roomHref } from '@/components/brand-rooms/room/visibility';
import { ReelCard } from '@/components/brand-workspace/campaign-ops/reel-card';
import { RAIL_ICON } from '@/components/brand-workspace/rail-model';
import {
  APPROVED_CAMPAIGN_OPS_MEDIA,
  formatWaitingAgeKst,
  resolveHomePrimaryAction,
  resolveLinearStageDots,
  resolveOpsProjectBadge,
  sortPerformancePosts,
  summarizeCampaignPostsByProject,
  summarizePerformance,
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

export function CampaignOpsHome(props: CampaignOpsHomeProps) {
  const { organizationId, organizationName, locale, v2, copy, canRequest } = props;
  const scope = (path: string) => scopedHref(path, { id: organizationId });
  const numLocale = locale === 'en' ? 'en-US' : 'ko-KR';
  const nowDate = props.nowIso ? new Date(props.nowIso) : new Date();

  const chats = props.projects.filter((p) => p.unread > 0);
  const waitingCount = props.reviews.length + chats.length;
  const isActiveBrand =
    props.projects.length > 0 || props.reviews.length > 0 || props.posts.length > 0 || chats.length > 0;
  const homeState: 'active' | 'fresh' = isActiveBrand ? 'active' : 'fresh';
  const primaryAction = resolveHomePrimaryAction({ reviewCount: props.reviews.length, canRequest });

  const sortedPosts = sortPerformancePosts(props.posts);
  const perfSummary = summarizePerformance(sortedPosts);
  const postsByProject = summarizeCampaignPostsByProject(sortedPosts);
  const topPosts = sortedPosts.slice(0, 5);
  const latestMeasured =
    sortedPosts
      .map((p) => p.measuredAt)
      .filter((v): v is string => Boolean(v))
      .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;

  const campaignIdSet = new Set(props.campaignIds);

  const subModes: ReadonlyArray<{
    key: 'locked_format' | 'freestyle' | 'contest';
    preset: string;
  }> = [
    { key: 'locked_format', preset: 'wearable_look' },
    { key: 'freestyle', preset: 'custom' },
    { key: 'contest', preset: 'trend_challenge' },
  ];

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
        <article className={s.trackRow} data-home-door="campaigns">
          <div className={s.trackMedia}>
            <ReelCard
              poster={APPROVED_CAMPAIGN_OPS_MEDIA.campaignPoster}
              video={APPROVED_CAMPAIGN_OPS_MEDIA.campaignVideo}
              alt={v2.doors.campaigns.title}
              ratio="4 / 5"
              className={s.trackReel}
            />
          </div>

          <div className={s.trackBody}>
            <div className={s.trackHead}>
              <h3 className={s.trackTitle}>{v2.doors.campaigns.title}</h3>
              {homeState === 'fresh' ? (
                <a href={scope('/brand/campaigns')} className={s.inlineLink}>
                  {v2.doors.campaigns.viewAll}
                </a>
              ) : null}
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
              <div className={s.spectrumAxis} aria-hidden="true">
                <span className={s.spectrumEnd}>{v2.doors.campaigns.spectrumLeft}</span>
                <span className={s.spectrumRule} />
                <span className={s.spectrumCenter}>{v2.doors.campaigns.spectrumCenter}</span>
                <span className={s.spectrumRule} />
                <span className={s.spectrumEnd}>{v2.doors.campaigns.spectrumRight}</span>
              </div>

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
        <article className={s.trackRow} data-home-door="production">
          <div className={s.trackMedia}>
            <ReelCard
              poster={APPROVED_CAMPAIGN_OPS_MEDIA.productionPoster}
              video={APPROVED_CAMPAIGN_OPS_MEDIA.productionVideo}
              alt={v2.doors.production.title}
              ratio="4 / 5"
              className={s.trackReel}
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
                <a
                  href={scope('/brand/projects/new?track=studio_film&start=ops')}
                  className={s.outlineBtn}
                >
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
        <article className={s.trackRow} data-home-door="template">
          <div className={s.trackMedia}>
            <div className={s.templateMediaPair}>
              <ReelCard
                poster={APPROVED_CAMPAIGN_OPS_MEDIA.templateResultPoster}
                video={APPROVED_CAMPAIGN_OPS_MEDIA.templateResultVideo}
                alt={v2.doors.template.title}
                ratio="4 / 5"
                className={s.trackReel}
              />
              <span className={s.templateRefInset}>
                <img
                  src={APPROVED_CAMPAIGN_OPS_MEDIA.templateRef}
                  alt=""
                  aria-hidden="true"
                  loading="lazy"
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
                <a
                  href={scope('/brand/projects/new?track=template_build&start=ops')}
                  className={s.outlineBtn}
                >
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
    <section className={s.section} aria-labelledby="ops-home-meetings" data-home-meetings="">
      {props.upcomingMeetings.length > 0 ? (
        <>
          <div className={s.sectionHeader}>
            <h2 id="ops-home-meetings" className={s.sectionTitle}>
              {v2.meetingsPanel.title}
            </h2>
            <a href={scope('/brand/meetings')} className={s.inlineLink}>
              {v2.meetingsPanel.bookNew}
            </a>
          </div>

          <ul className={s.ledgerList}>
            {props.upcomingMeetings.slice(0, 4).map((meeting) => {
              const statusText =
                props.meetingStatuses[meeting.status as keyof typeof props.meetingStatuses] ?? meeting.status;
              return (
                <li key={meeting.id} className={s.ledgerRow}>
                  <div className={s.rowMain}>
                    <p className={s.rowTitle}>{formatKstDateTime(meeting.startsAt, locale)}</p>
                    <p className={s.rowMeta}>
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
        </>
      ) : (
        <div className={s.meetingUtilityRow}>
          <div className={s.meetingUtilityCopy}>
            <h2 id="ops-home-meetings" className={s.meetingUtilityTitle}>
              {v2.meetingsPanel.title}
            </h2>
            <p className={s.meetingEmptyText}>{v2.meetingsPanel.empty}</p>
          </div>
          <a href={scope('/brand/meetings')} className={s.inlineLink}>
            {v2.meetingsPanel.bookNew}
          </a>
        </div>
      )}
    </section>
  );

  const performanceSection =
    sortedPosts.length > 0 ? (
      <section
        id="ops-home-performance"
        className={s.section}
        aria-labelledby="ops-home-performance-heading"
        data-home-performance-wall=""
      >
        <div className={s.sectionHeader}>
          <h2 id="ops-home-performance-heading" className={s.sectionTitle}>
            {v2.performanceWall.title}
          </h2>
          <div className={s.sectionHeaderRight}>
            {latestMeasured ? (
              <span className={s.sectionMeta}>
                {interpolate(v2.performanceWall.lastMeasured, {
                  date: formatKstDateTime(latestMeasured, locale),
                })}
              </span>
            ) : null}
            {sortedPosts.length > 5 ? (
              <a href={scope('/brand/campaigns')} className={s.inlineLink}>
                {v2.performanceWall.viewAllPerformance}
              </a>
            ) : null}
          </div>
        </div>

        <div className={s.kpiStrip}>
          <div className={s.kpiCell}>
            <span className={s.kpiLabel}>{v2.performanceWall.postsMetric}</span>
            <strong className={s.kpiValue}>{perfSummary.totalPosts.toLocaleString(numLocale)}</strong>
          </div>
          <div className={s.kpiCell}>
            <span className={s.kpiLabel}>{v2.performanceWall.viewsMetric}</span>
            <strong className={s.kpiValue}>{perfSummary.totalViews.toLocaleString(numLocale)}</strong>
            {perfSummary.hasPartialViews ? (
              <span className={s.kpiSub}>
                {interpolate(v2.performanceWall.measuredBasis, {
                  count: perfSummary.measuredViewsCount.toLocaleString(numLocale),
                })}
              </span>
            ) : null}
          </div>
          <div className={s.kpiCell}>
            <span className={s.kpiLabel}>{v2.performanceWall.engagementMetric}</span>
            <strong className={s.kpiValue}>{perfSummary.totalReactions.toLocaleString(numLocale)}</strong>
            {perfSummary.hasPartialReactions ? (
              <span className={s.kpiSub}>
                {interpolate(v2.performanceWall.measuredBasis, {
                  count: perfSummary.measuredReactionsCount.toLocaleString(numLocale),
                })}
              </span>
            ) : null}
          </div>
        </div>

        <ul className={s.postLedger}>
          {topPosts.map((post) => {
            const cleanHandle = post.handle ? `@${post.handle.replace(/^@/, '')}` : null;
            const identityLabel = cleanHandle
              ? `${PLATFORM_LABEL[post.platform]} · ${cleanHandle}`
              : PLATFORM_LABEL[post.platform];
            const hasReactions = post.likes !== null || post.comments !== null;
            return (
              <li key={post.id} className={s.postRow}>
                <div className={s.postIdentity}>
                  {post.thumbnailUrl ? (
                    <span className={s.postThumb}>
                      <img src={post.thumbnailUrl} alt={post.projectTitle} loading="lazy" decoding="async" />
                    </span>
                  ) : null}
                  <div className={s.postIdentityText}>
                    <a
                      href={scope(`/brand/projects/${post.projectId}#performance`)}
                      className={s.postHandle}
                    >
                      {identityLabel}
                    </a>
                    <span className={s.postProject}>{post.projectTitle}</span>
                  </div>
                </div>

                <dl className={s.postMetrics}>
                  <div className={s.metricCell}>
                    <dt className={s.metricLabel}>{v2.performanceWall.viewsLabel}</dt>
                    <dd className={s.metricNum}>
                      {post.views !== null ? (
                        post.views.toLocaleString(numLocale)
                      ) : (
                        <span aria-label={v2.performanceWall.unmeasuredLabel}>—</span>
                      )}
                    </dd>
                  </div>
                  <div className={s.metricCell}>
                    <dt className={s.metricLabel}>{v2.performanceWall.likesCommentsLabel}</dt>
                    <dd className={s.metricNum}>
                      {hasReactions ? (
                        `${(post.likes ?? 0).toLocaleString(numLocale)} · ${(post.comments ?? 0).toLocaleString(numLocale)}`
                      ) : (
                        <span aria-label={v2.performanceWall.unmeasuredLabel}>—</span>
                      )}
                    </dd>
                  </div>
                </dl>

                <div className={s.postAction}>
                  <a
                    href={post.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={s.inlineLink}
                  >
                    {v2.performanceWall.openPost} ↗
                  </a>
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
                  className={s.showcaseReel}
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

  const waitingSection =
    waitingCount > 0 ? (
      <section className={s.section} aria-labelledby="ops-home-waiting" data-home-team-waiting={waitingCount}>
        <div className={s.sectionHeader}>
          <h2 id="ops-home-waiting" className={s.sectionTitle}>
            {v2.waitingTitle} <span className={s.sectionCount}>{waitingCount}</span>
          </h2>
        </div>

        <ul className={s.ledgerList}>
          {props.reviews.slice(0, 6).map((alert, index) => {
            const waitingAge = formatWaitingAgeKst(alert.updatedAt, nowDate, locale);
            const metaLine = [alert.projectTitle, alertLine(alert), waitingAge].filter(Boolean).join(' · ');
            const isPrimary = index === 0 && primaryAction === 'review';
            return (
              <li key={alert.id} className={s.ledgerRow}>
                <div className={s.rowMain}>
                  <p className={s.rowMeta}>{metaLine}</p>
                  <p className={s.rowTitle}>{alert.title || alert.projectTitle}</p>
                </div>
                <a
                  href={alertHref(alert)}
                  className={isPrimary ? 'bs-btn' : s.outlineBtn}
                  data-variant={isPrimary ? 'solid' : undefined}
                  data-size={isPrimary ? 'sm' : undefined}
                  data-home-review={alert.kind}
                  data-home-primary-review={isPrimary ? '' : undefined}
                >
                  {v2.waitingReviewCta}
                </a>
              </li>
            );
          })}
          {chats.slice(0, 4).map((project) => (
            <li key={`chat-${project.id}`} className={s.ledgerRow}>
              <div className={s.rowMain}>
                <p className={s.rowMeta}>
                  {interpolate(copy.overview.todoChatLine, { count: project.unread })}
                </p>
                <p className={s.rowTitle}>{project.title}</p>
              </div>
              <a
                href={roomHref(project.id, organizationId, 'chat')}
                className={s.inlineLink}
                data-home-chat={project.id}
              >
                {v2.waitingOpenCta}
              </a>
            </li>
          ))}
        </ul>
      </section>
    ) : null;

  const projectsSection =
    props.projects.length > 0 ? (
      <section
        className={s.section}
        aria-labelledby="ops-home-projects"
        data-home-team-projects={props.projects.length}
      >
        <div className={s.sectionHeader}>
          <h2 id="ops-home-projects" className={s.sectionTitle}>
            {v2.projectsTitle} <span className={s.sectionCount}>{props.totalProjects}</span>
          </h2>
          {props.totalProjects > props.projects.length ? (
            <a href={scope('/brand/rooms')} className={s.inlineLink}>
              {v2.viewAllProjects}
            </a>
          ) : null}
        </div>

        <ul className={s.ledgerList}>
          {props.projects.map((project) => {
            const isCampaign = campaignIdSet.has(project.id);
            const badgeKey = resolveOpsProjectBadge({ status: project.status, stage: project.stage });
            const badgeLabel = badgeKey === 'unknown' ? null : v2.badges[badgeKey];
            const campaignStats = isCampaign ? postsByProject.get(project.id) : undefined;
            const linear = isCampaign ? null : resolveLinearStageDots(project.stage, project.status);
            const linearLabel = linear ? v2.linearStages[linear.currentKey] : null;

            return (
              <li key={project.id} className={s.projectRow}>
                <div className={s.projectIdentity}>
                  <a
                    href={roomHref(project.id, organizationId)}
                    className={s.projectLink}
                    data-home-project={project.id}
                    data-home-project-stage={project.stage}
                  >
                    {project.title}
                  </a>
                  {badgeLabel ? (
                    <span className={s.statusBadge} data-ops-badge={badgeKey}>
                      {badgeLabel}
                    </span>
                  ) : null}
                </div>

                <div className={s.projectMiddle}>
                  {isCampaign ? (
                    campaignStats && campaignStats.postCount > 0 ? (
                      <a href="#ops-home-performance" className={s.metricLink}>
                        {interpolate(v2.campaignPostsStat, {
                          posts: campaignStats.postCount.toLocaleString(numLocale),
                          views: campaignStats.totalViews.toLocaleString(numLocale),
                        })}
                      </a>
                    ) : (
                      <span className={s.quietStat}>{v2.campaignNoPostsYet}</span>
                    )
                  ) : linear && linearLabel ? (
                    <div
                      className={s.stageDotsWrap}
                      data-ops-stage={linear.currentKey}
                      aria-label={interpolate(v2.stageProgressAria, {
                        step: linear.currentIndex,
                        label: linearLabel,
                      })}
                    >
                      <span className={s.stageDotsTrack} aria-hidden="true">
                        {linear.dots.map((dot) => (
                          <span key={dot.key} className={s.stageDot} data-dot-state={dot.state} />
                        ))}
                      </span>
                      <span className={s.stageLabel}>{linearLabel}</span>
                      {linear.isRevision ? <span className={s.revisionTag}>{v2.revisionTag}</span> : null}
                    </div>
                  ) : null}
                </div>

                <div className={s.rowActions}>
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
              </li>
            );
          })}
        </ul>
      </section>
    ) : null;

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
          <p className={s.workspaceLabel}>
            {organizationName} · {v2.eyebrow}
          </p>
          {homeState === 'fresh' ? <p className={s.freshLead}>{v2.freshLead}</p> : null}
        </div>

        {canRequest ? (
          <a
            href={scope('/brand/projects/new?track=creator_campaign&start=ops')}
            className={primaryAction === 'request' ? 'bs-btn' : s.outlineBtn}
            data-variant={primaryAction === 'request' ? 'solid' : undefined}
            data-size={primaryAction === 'request' ? 'sm' : undefined}
            data-home-action="commission"
          >
            <svg viewBox="0 0 20 20" aria-hidden="true" className={s.btnIcon}>
              <path d={RAIL_ICON.commission} />
            </svg>
            <span>{v2.primaryCta}</span>
          </a>
        ) : null}
      </header>

      {homeState === 'active' ? (
        <>
          {waitingSection}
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
