/**
 * Krea-inspired Campaign Operations Hub rendered on `/brand/home` in `캠페인 운영` (`team`) mode.
 * Pure server-renderable markup delegating interactive reel playback to `ReelCard` (client island).
 */
import type { ReactNode } from 'react';
import type { RoomAlertItem } from '@/components/brand-rooms/seams';
import { roomHref } from '@/components/brand-rooms/room/visibility';
import { RAIL_ICON } from '@/components/brand-workspace/rail-model';
import { scopedHref } from '@/lib/brands/workspace/selection';
import { interpolate } from '@/lib/i18n/format';
import type { HomeAnnouncement } from '@/lib/brand-news/contracts';
import type { CampaignOpsV2Copy } from '@/messages/campaign-ops-v2';
import type { BrandHomeCopy } from '@/messages/brand-home';
import type { RoomsChatCopy } from '@/messages/rooms-chat';
import type { RoomsShellCopy } from '@/messages/rooms-shell';
import { ReelCard } from '@/components/brand-workspace/campaign-ops/reel-card';
import { HomeNewsLine, type BrandNewsCopy } from './news-line';
import type { TeamHomeProject } from './team-home';
import homeStyles from './home.module.css';
import s from './campaign-ops-home.module.css';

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
  const heading = interpolate(copy.home.heading, { name: organizationName });

  const chats = props.projects.filter((p) => p.unread > 0);
  const waitingCount = props.reviews.length + chats.length;

  const totalViews = props.posts.reduce((sum, post) => sum + (post.views ?? 0), 0);
  const totalEngagement = props.posts.reduce(
    (sum, post) => sum + (post.likes ?? 0) + (post.comments ?? 0),
    0,
  );
  const latestMeasured = props.posts
    .map((p) => p.measuredAt)
    .filter((v): v is string => Boolean(v))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;

  const subModes: Array<{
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

  return (
    <div
      className={s.opsHome}
      data-workspace-home={organizationId}
      data-follows-rail-mode=""
      data-home-mode="team"
      data-campaign-ops-home-v2="true"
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

      {/* Krea-style Hero Action Banner */}
      <header className={s.hero}>
        <div className={s.heroTop}>
          <div className={s.heroCopy}>
            <p className={s.heroEyebrow}>
              {heading} · {v2.eyebrow}
            </p>
            <h1 className={s.heroTitle}>{v2.headline}</h1>
            <p className={s.heroSub}>{v2.subhead}</p>
          </div>
          <div className={s.heroActions}>
            {canRequest ? (
              <a
                href={scope('/brand/projects/new?track=creator_campaign&start=ops')}
                className="bs-btn"
                data-variant="solid"
                data-size="md"
                data-home-action="commission"
              >
                <svg viewBox="0 0 20 20" aria-hidden="true" className={homeStyles.teamActionIcon}>
                  <path d={RAIL_ICON.commission} />
                </svg>
                <span>{v2.primaryCta}</span>
              </a>
            ) : null}
            <a href={scope('/brand/meetings')} className={s.ghostBtn} data-home-action="meetings">
              <span>{v2.meetingCta}</span>
            </a>
          </div>
        </div>

        <ol className={s.workflowStrip} aria-label={v2.eyebrow}>
          {v2.workflowStrip.map((stepText) => (
            <li key={stepText} className={s.workflowStep}>
              {stepText}
            </li>
          ))}
        </ol>

        <nav className={s.quickBar} aria-label={v2.doors.sectionTitle}>
          <a href={scope('/brand/campaigns')} className={s.quickPill}>
            {v2.quickLinks.campaigns}
          </a>
          <a href={scope('/brand/production')} className={s.quickPill}>
            {v2.quickLinks.production}
          </a>
          <a href={scope('/brand/meetings')} className={s.quickPill}>
            {v2.quickLinks.meetings}
          </a>
          {!props.selfStudioClosed ? (
            <a href={scope('/brand/templates')} className={s.quickPill}>
              {v2.quickLinks.templates}
            </a>
          ) : null}
          <a href={scope('/brand/rooms')} className={s.quickPill}>
            {v2.quickLinks.rooms}
          </a>
        </nav>
      </header>

      {/* 3 Primary Product Doors (Krea Action Grid) */}
      <section className={s.doorsSection} aria-labelledby="ops-home-doors" data-home-campaign-doors="">
        <div className={s.sectionHeader}>
          <h2 id="ops-home-doors" className={s.sectionTitle}>
            {v2.doors.sectionTitle}
          </h2>
        </div>

        <div className={s.doorsGrid}>
          {/* Door 1: Creator Campaign (Locked format / Freestyle / Contest) */}
          <article className={s.doorCard} data-home-door="campaigns">
            <div className={s.doorMediaThree}>
              <img
                src="/reel/landing/v7/rx-runway-duo.jpg"
                alt={v2.doors.campaigns.title}
                loading="lazy"
                decoding="async"
                className={s.doorThumb}
              />
              <img
                src="/reel/landing/v7/rx-beauty-orig.jpg"
                alt={v2.doors.campaigns.title}
                loading="lazy"
                decoding="async"
                className={s.doorThumb}
              />
              <img
                src="/reel/campaigns/retro-phone-01.jpg"
                alt={v2.doors.campaigns.title}
                loading="lazy"
                decoding="async"
                className={s.doorThumb}
              />
            </div>

            <div className={s.doorBody}>
              <span className={s.doorBadge}>{v2.doors.campaigns.badge}</span>
              <h3 className={s.doorTitle}>{v2.doors.campaigns.title}</h3>
              <p className={s.doorDesc}>{v2.doors.campaigns.body}</p>
              <p className={s.subModesLabel}>{v2.doors.campaigns.subModesLabel}</p>
              <div className={s.subModesList}>
                {subModes.map(({ key, preset }) => {
                  const sub = v2.doors.campaigns.subModes[key];
                  return (
                    <a
                      key={key}
                      href={scope(
                        `/brand/projects/new?track=creator_campaign&start=ops&mode=${key}&preset=${preset}`,
                      )}
                      className={s.subModeTile}
                      data-home-submode={key}
                    >
                      <span className={s.subModeCopy}>
                        <span className={s.subModeTitle}>{sub.title}</span>
                        <span className={s.subModeDesc}>{sub.desc}</span>
                      </span>
                      <span className={s.subModeArrow} aria-hidden="true">
                        →
                      </span>
                    </a>
                  );
                })}
              </div>
            </div>

            <div className={s.doorFooter}>
              <a href={scope('/brand/campaigns')} className={s.sectionLink}>
                {v2.doors.campaigns.viewAll} →
              </a>
            </div>
          </article>

          {/* Door 2: Single Film Production (Frame-accurate Collaboration Room) */}
          <article className={s.doorCard} data-home-door="production">
            <div className={s.doorMediaTwo}>
              <img
                src="/reel/brands/house-french-blue-hero-1080p.jpg"
                alt={v2.doors.production.title}
                loading="lazy"
                decoding="async"
                className={s.doorThumb}
              />
              <img
                src="/reel/brands/studio-editorial-blue-1080p.jpg"
                alt={v2.doors.production.title}
                loading="lazy"
                decoding="async"
                className={s.doorThumb}
              />
            </div>

            <div className={s.doorBody}>
              <span className={s.doorBadge}>{v2.doors.production.badge}</span>
              <h3 className={s.doorTitle}>{v2.doors.production.title}</h3>
              <p className={s.doorDesc}>{v2.doors.production.body}</p>
              <ul className={s.highlightList}>
                {v2.doors.production.highlights.map((item) => (
                  <li key={item} className={s.highlightItem}>
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className={s.doorFooter}>
              {canRequest ? (
                <a
                  href={scope('/brand/projects/new?track=studio_film&start=ops')}
                  className={s.doorSecondaryBtn}
                >
                  {v2.doors.production.cta} →
                </a>
              ) : null}
              <a href={scope('/brand/production')} className={s.sectionLink}>
                {v2.doors.production.viewAll} →
              </a>
            </div>
          </article>

          {/* Door 3: Template-Only Build */}
          <article className={s.doorCard} data-home-door="template">
            <div className={s.doorMediaTwo}>
              <img
                src="/reel/studio-demo/reference-selfie.jpeg"
                alt={v2.doors.template.title}
                loading="lazy"
                decoding="async"
                className={s.doorThumb}
              />
              <img
                src="/reel/studio-demo/different-person.jpg"
                alt={v2.doors.template.title}
                loading="lazy"
                decoding="async"
                className={s.doorThumb}
              />
            </div>

            <div className={s.doorBody}>
              <span className={s.doorBadge}>{v2.doors.template.badge}</span>
              <h3 className={s.doorTitle}>{v2.doors.template.title}</h3>
              <p className={s.doorDesc}>{v2.doors.template.body}</p>
              <ul className={s.highlightList}>
                {v2.doors.template.highlights.map((item) => (
                  <li key={item} className={s.highlightItem}>
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className={s.doorFooter}>
              {canRequest && !props.selfStudioClosed ? (
                <a
                  href={scope('/brand/projects/new?track=template_build&start=ops')}
                  className={s.doorSecondaryBtn}
                >
                  {v2.doors.template.cta} →
                </a>
              ) : null}
              {!props.selfStudioClosed ? (
                <a href={scope('/brand/templates')} className={s.sectionLink}>
                  {v2.doors.template.viewAll} →
                </a>
              ) : null}
            </div>
          </article>
        </div>
      </section>

      {/* Content & Performance Wall (shows live uploaded posts + metrics, OR format reels showcase when empty) */}
      <section
        className={s.performanceSection}
        aria-labelledby="ops-home-performance"
        data-home-performance-wall=""
      >
        <div className={s.sectionHeader}>
          <div>
            <h2 id="ops-home-performance" className={s.sectionTitle}>
              {props.posts.length > 0 ? v2.performanceWall.title : v2.performanceWall.showcaseTitle}
            </h2>
            <p className={s.sectionSubtitle}>
              {props.posts.length > 0 ? v2.performanceWall.subtitle : v2.performanceWall.noPostsYet}
            </p>
          </div>
          {latestMeasured ? (
            <span className={s.sectionSubtitle}>
              {interpolate(v2.performanceWall.lastMeasured, {
                date: formatKstDateTime(latestMeasured, locale),
              })}
            </span>
          ) : null}
        </div>

        {props.posts.length > 0 ? (
          <>
            <div className={s.kpiRow}>
              <div className={s.kpiCard}>
                <span className={s.kpiLabel}>{v2.performanceWall.postsMetric}</span>
                <strong className={s.kpiValue}>{props.posts.length.toLocaleString(locale)}</strong>
              </div>
              <div className={s.kpiCard}>
                <span className={s.kpiLabel}>{v2.performanceWall.viewsMetric}</span>
                <strong className={s.kpiValue}>{totalViews.toLocaleString(locale)}</strong>
              </div>
              <div className={s.kpiCard}>
                <span className={s.kpiLabel}>{v2.performanceWall.engagementMetric}</span>
                <strong className={s.kpiValue}>{totalEngagement.toLocaleString(locale)}</strong>
              </div>
            </div>

            <ul className={s.postGrid}>
              {props.posts.slice(0, 8).map((post) => (
                <li key={post.id} className={s.postCard}>
                  <div className={s.postTopBar}>
                    <span className={s.platformBadge}>{post.platform.toUpperCase()}</span>
                    <a
                      href={scope(`/brand/projects/${post.projectId}#performance`)}
                      className={s.rowTitle}
                    >
                      {post.handle ? `@${post.handle}` : post.projectTitle}
                    </a>
                  </div>
                  <div className={s.rowMain}>
                    {post.thumbnailUrl ? (
                      <div className={s.postThumbWrap}>
                        <img src={post.thumbnailUrl} alt={post.projectTitle} loading="lazy" decoding="async" />
                      </div>
                    ) : null}
                    <span className={s.postProjectTitle}>{post.projectTitle}</span>
                  </div>
                  <dl className={s.postStats}>
                    <div className={s.postStatCell}>
                      <dt className={s.postStatLabel}>{v2.performanceWall.viewsMetric}</dt>
                      <dd className={s.postStatValue}>
                        {post.views !== null ? post.views.toLocaleString(locale) : '—'}
                      </dd>
                    </div>
                    <div className={s.postStatCell}>
                      <dt className={s.postStatLabel}>{v2.performanceWall.engagementMetric}</dt>
                      <dd className={s.postStatValue}>
                        {post.likes !== null || post.comments !== null
                          ? ((post.likes ?? 0) + (post.comments ?? 0)).toLocaleString(locale)
                          : '—'}
                      </dd>
                    </div>
                  </dl>
                  <a
                    href={post.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${s.sectionLink} ${s.postFooterLink}`}
                  >
                    {v2.performanceWall.openPost} ↗
                  </a>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className={s.showcaseGrid}>
            {[
              {
                key: 'wearable_look',
                poster: '/reel/brands/house-runway-1080p.jpg',
                video: '/reel/brands/house-runway-1080p.mp4',
                title: v2.doors.campaigns.subModes.locked_format.title,
                body: v2.doors.campaigns.subModes.locked_format.desc,
                href: '/brand/projects/new?track=creator_campaign&start=ops&mode=locked_format&preset=wearable_look',
              },
              {
                key: 'product_closeup',
                poster: '/reel/campaigns/beauty-rose.jpg',
                video: '/reel/campaigns/beauty-rose.mp4',
                title: v2.doors.campaigns.subModes.freestyle.title,
                body: v2.doors.campaigns.subModes.freestyle.desc,
                href: '/brand/projects/new?track=creator_campaign&start=ops&mode=freestyle&preset=beauty_closeup',
              },
              {
                key: 'trend_challenge',
                poster: '/reel/campaigns/retro-phone-01.jpg',
                video: '/reel/campaigns/retro-phone-01.mp4',
                title: v2.doors.campaigns.subModes.contest.title,
                body: v2.doors.campaigns.subModes.contest.desc,
                href: '/brand/projects/new?track=creator_campaign&start=ops&mode=contest&preset=trend_challenge',
              },
            ].map((item) => (
              <div key={item.key} className={s.showcaseCard}>
                <ReelCard poster={item.poster} video={item.video} alt={item.title} label={item.title} />
                <strong className={s.subModeTitle}>{item.title}</strong>
                <p className={s.doorDesc}>{item.body}</p>
                {canRequest ? (
                  <a href={scope(item.href)} className={s.sectionLink}>
                    {v2.performanceWall.useFormat} →
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Split Panels: Waiting Items + Upcoming Meetings */}
      <div className={s.splitPanels}>
        <section className={s.panelCard} aria-labelledby="ops-home-meetings" data-home-meetings="">
          <div className={s.sectionHeader}>
            <h2 id="ops-home-meetings" className={s.sectionTitle}>
              {v2.meetingsPanel.title}
            </h2>
            <a href={scope('/brand/meetings')} className={s.sectionLink}>
              {v2.meetingsPanel.manageLink} →
            </a>
          </div>
          {props.upcomingMeetings.length > 0 ? (
            <ul className={s.listRows}>
              {props.upcomingMeetings.slice(0, 4).map((meeting) => (
                <li key={meeting.id} className={s.listRow}>
                  <div className={s.rowMain}>
                    <span className={s.rowTitle}>{formatKstDateTime(meeting.startsAt, locale)}</span>
                    <span className={s.rowMeta}>
                      {props.meetingFormats[meeting.format]} ·{' '}
                      {props.meetingStatuses[meeting.status as keyof typeof props.meetingStatuses] ?? meeting.status}
                      {meeting.topic ? ` · ${meeting.topic}` : ''}
                    </span>
                  </div>
                  {meeting.meetUrl ? (
                    <a
                      href={meeting.meetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={s.sectionLink}
                    >
                      {v2.meetingsPanel.openMeet} ↗
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.doorDesc}>{v2.meetingsPanel.empty}</p>
          )}
        </section>

        <section className={s.panelCard} aria-labelledby="ops-home-waiting" data-home-team-waiting={waitingCount}>
          <div className={s.sectionHeader}>
            <h2 id="ops-home-waiting" className={s.sectionTitle}>
              {copy.overview.todoTitle} ({waitingCount})
            </h2>
            <a href={scope('/brand')} className={s.sectionLink} data-home-all-projects>
              {copy.space.list.all} →
            </a>
          </div>
          {waitingCount > 0 ? (
            <ul className={s.listRows}>
              {props.reviews.slice(0, 4).map((alert) => (
                <li key={alert.id} className={s.listRow}>
                  <div className={s.rowMain}>
                    <a href={alertHref(alert)} className={s.rowTitle} data-home-review={alert.kind}>
                      {alert.title || alert.projectTitle}
                    </a>
                    <span className={s.rowMeta}>
                      {alert.projectTitle} · {alertLine(alert)}
                    </span>
                  </div>
                </li>
              ))}
              {chats.slice(0, 3).map((project) => (
                <li key={`chat-${project.id}`} className={s.listRow}>
                  <div className={s.rowMain}>
                    <a
                      href={roomHref(project.id, organizationId, 'chat')}
                      className={s.rowTitle}
                      data-home-chat={project.id}
                    >
                      {project.title}
                    </a>
                    <span className={s.rowMeta}>
                      {interpolate(copy.overview.todoChatLine, { count: project.unread })}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.doorDesc}>{copy.space.empty.body}</p>
          )}
        </section>
      </div>

      {/* Active Projects & Campaigns List (preserving campaign detail & room links) */}
      {props.projects.length > 0 ? (
        <section className={s.panelCard} aria-labelledby="ops-home-projects" data-home-team-projects={props.projects.length}>
          <div className={s.sectionHeader}>
            <h2 id="ops-home-projects" className={s.sectionTitle}>
              {copy.space.title} ({props.totalProjects})
            </h2>
            <a href={scope('/brand')} className={s.sectionLink}>
              {copy.space.list.all} →
            </a>
          </div>
          <ul className={s.listRows}>
            {props.projects.map((project) => {
              const isCampaign = props.campaignIds.includes(project.id);
              return (
                <li key={project.id} className={s.listRow}>
                  <div className={s.rowMain}>
                    <a
                      href={roomHref(project.id, organizationId)}
                      className={s.rowTitle}
                      data-home-project={project.id}
                      data-home-project-stage={project.stage}
                    >
                      {project.title}
                    </a>
                    <span className={s.rowMeta}>
                      {copy.overview.stageNow} · {copy.overview.stages[project.stage]}
                    </span>
                  </div>
                  {isCampaign ? (
                    <a
                      href={scope(`/brand/projects/${project.id}`)}
                      className={s.sectionLink}
                      data-home-campaign-detail={project.id}
                    >
                      {props.campaignDetailLabel} →
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
