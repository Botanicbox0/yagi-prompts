'use client';

import { useEffect, useState } from 'react';
import { roomHref } from '@/components/brand-rooms/room/visibility';
import type { RoomTrack } from '@/lib/brand-rooms/overview';
import { interpolate } from '@/lib/i18n/format';
import { scopedHref } from '@/lib/brands/workspace/selection';
import type { BrandProjectSummary } from '@/lib/brands/workspace/types';
import type { CampaignOpsV2Copy } from '@/messages/campaign-ops-v2';
import type { BrandCopy } from '../action-form';
import { BrandProjectCard, type CampaignListRooms } from '../campaign-list';
import {
  campaignOpsProjectTrack,
  filterProjectsByStatus,
  sortCampaignOpsProjects,
  usedStatuses,
  type CampaignOpsKind,
  type CampaignOpsStatusFilter,
} from './model';
import s from './campaign-ops.module.css';

const DEFAULT_OPS_COPY: CampaignOpsV2Copy['ops'] = {
  viewCard: 'Cards',
  viewTable: 'Table',
  searchPlaceholder: 'Search campaigns, briefs, or formats...',
  productionSearchPlaceholder: 'Search production projects or briefs...',
  modeCol: 'Format',
  stageCol: 'Stage',
  metricsCol: 'Live output',
  updatedCol: 'Updated',
  openAction: 'Open',
  postsCount: '{count} posts',
  viewsCount: '{views} views',
  noPostsYet: 'Awaiting posts',
  explainers: {
    campaignsTitle: 'Three execution structures',
    campaignsSubtitle: 'Choose how strictly your visual format is locked versus creator direction.',
    modes: {
      locked_format: {
        badge: '1 -> N Lock',
        title: 'Locked format rollout',
        desc: 'One verified master beat multiplies cleanly into creator cuts.',
        ratioLabel: '9:16 Master Lock',
        metricTag: 'Frame sync',
      },
      freestyle: {
        badge: 'Adaptive Frame',
        title: 'Freestyle creative',
        desc: 'Mandatory product cues locked, framing adapts across 9:16, 4:5, and 16:9.',
        ratioLabel: 'Multi-ratio guide',
        metricTag: 'Creator voice',
      },
      contest: {
        badge: 'Ranking Funnel',
        title: 'Creative contest',
        desc: 'Open creator entries filter down to your top-performing brand winners.',
        ratioLabel: 'Entries -> Winners',
        metricTag: 'Performance pick',
      },
    },
    productionTitle: 'Single-film production flow',
    productionSubtitle: 'Aligned frame-by-frame in the room from first brief through final master.',
    productionSteps: {
      brief: 'Brief lock',
      storyboard: 'Storyboard sign-off',
      draft: 'Cut review',
      master: 'Master delivery',
    },
  },
};

export interface CampaignOpsListProps {
  kind: CampaignOpsKind;
  organizationId: string;
  projects: readonly BrandProjectSummary[];
  listTitle: string;
  listEmpty: string;
  allLabel: string;
  detailLabel?: string;
  b: BrandCopy;
  locale: string;
  rooms: CampaignListRooms;
  trackLabels: Record<RoomTrack, string>;
  initialStatus?: CampaignOpsStatusFilter;
  opsCopy?: CampaignOpsV2Copy['ops'];
}

export function CampaignOpsList({
  kind,
  organizationId,
  projects,
  listTitle,
  listEmpty,
  allLabel,
  detailLabel,
  b,
  locale,
  rooms,
  trackLabels,
  initialStatus = 'all',
  opsCopy,
}: CampaignOpsListProps) {
  const ui = opsCopy ?? DEFAULT_OPS_COPY;
  const [status, setStatus] = useState<CampaignOpsStatusFilter>(initialStatus);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [searchQuery, setSearchQuery] = useState('');
  const statuses = usedStatuses(projects);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.location?.search) return;
    const param = new URLSearchParams(window.location.search).get('status');
    if (param === 'all' || param === 'requested' || param === 'active' || param === 'completed' || param === 'cancelled') {
      setStatus(param);
    }
  }, []);

  const selectStatus = (next: CampaignOpsStatusFilter) => {
    setStatus(next);
    if (typeof window !== 'undefined' && window.location?.href && window.history?.replaceState) {
      try {
        const url = new URL(window.location.href);
        if (next === 'all') {
          url.searchParams.delete('status');
        } else {
          url.searchParams.set('status', next);
        }
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      } catch {
        // Ignore history errors in non-standard environments.
      }
    }
  };

  const query = searchQuery.trim().toLowerCase();
  const filtered = sortCampaignOpsProjects(filterProjectsByStatus(projects, status)).filter((project) => {
    if (!query) return true;
    const trackLabel = trackLabels[campaignOpsProjectTrack(project)] ?? '';
    return (
      project.title.toLowerCase().includes(query) ||
      project.objective.toLowerCase().includes(query) ||
      trackLabel.toLowerCase().includes(query)
    );
  });

  const searchPlaceholder =
    kind === 'production' ? ui.productionSearchPlaceholder : ui.searchPlaceholder;
  const linkFor = (project: BrandProjectSummary) =>
    project.clientVisible !== false
      ? roomHref(project.id, organizationId)
      : scopedHref(`/brand/projects/${project.id}`, { id: organizationId });

  const formatShortDate = (iso: string) => {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'ko-KR', {
      month: 'short',
      day: 'numeric',
      timeZone: 'Asia/Seoul',
    }).format(parsed);
  };

  return (
    <section
      className={s.listSection}
      aria-labelledby="campaign-ops-list-heading"
      data-campaign-ops-list=""
      data-ops-view={viewMode}
    >
      <div className={s.listHead}>
        <h2 id="campaign-ops-list-heading" className={s.listTitle}>
          {listTitle}
        </h2>
        <div className={s.listControls}>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className={s.searchInput}
            data-ops-search=""
          />
          <div className={s.viewToggle} role="group" aria-label={ui.viewCard}>
            <button
              type="button"
              className={s.viewBtn}
              aria-pressed={viewMode === 'cards'}
              data-ops-view-btn="cards"
              onClick={() => setViewMode('cards')}
            >
              {ui.viewCard}
            </button>
            <button
              type="button"
              className={s.viewBtn}
              aria-pressed={viewMode === 'table'}
              data-ops-view-btn="table"
              onClick={() => setViewMode('table')}
            >
              {ui.viewTable}
            </button>
          </div>
        </div>
        <div className={s.filters} role="group" aria-label={b.projectStatus} data-campaign-ops-filters="">
          <button
            type="button"
            className={s.filterChip}
            aria-pressed={status === 'all'}
            data-filter-status="all"
            onClick={() => selectStatus('all')}
          >
            <span>{allLabel}</span>
            <span className={s.filterCount}>{projects.length}</span>
          </button>
          {statuses.map((key) => (
            <button
              key={key}
              type="button"
              className={s.filterChip}
              aria-pressed={status === key}
              data-filter-status={key}
              onClick={() => selectStatus(key)}
            >
              <span>{b.status[key]}</span>
              <span className={s.filterCount}>{projects.filter((p) => p.status === key).length}</span>
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className={s.listEmpty} role="status" data-campaign-ops-empty="">
          {listEmpty}
        </p>
      ) : viewMode === 'table' ? (
        <div className={s.opsTableWrap} data-campaign-ops-table="">
          <table className={s.opsTable}>
            <thead>
              <tr>
                <th>{listTitle}</th>
                <th>{ui.modeCol}</th>
                <th>{ui.stageCol}</th>
                <th>{ui.metricsCol}</th>
                <th>{ui.updatedCol}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((project) => {
                const published = project.overview?.published ?? 0;
                const pending = project.overview?.pending ?? 0;
                const trackLabel = trackLabels[campaignOpsProjectTrack(project)] ?? project.productionMode;
                const metricText =
                  published > 0
                    ? interpolate(ui.postsCount, { count: published })
                    : pending > 0
                      ? interpolate(b.dashboard.reviewCount, { count: pending })
                      : ui.noPostsYet;
                return (
                  <tr key={project.id} data-ops-table-row={project.id}>
                    <td>
                      <a href={linkFor(project)} className={s.opsTableTitleLink}>
                        {project.title}
                      </a>
                    </td>
                    <td>{trackLabel}</td>
                    <td>
                      <span className={s.opsStatusChip}>{b.status[project.status]}</span>
                    </td>
                    <td>{metricText}</td>
                    <td>{formatShortDate(project.updatedAt)}</td>
                    <td>
                      <div className={s.opsRowLinks}>
                        {kind === 'campaigns' && project.clientVisible !== false && detailLabel ? (
                          <a
                            href={`${scopedHref(`/brand/projects/${project.id}`, { id: organizationId })}#performance`}
                            className={s.howLink}
                          >
                            {detailLabel}
                          </a>
                        ) : null}
                        <a href={linkFor(project)} className={s.quickChip}>
                          {ui.openAction}
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className={`bw-campaign-grid ${s.grid}`} data-campaign-ops-grid="">
          {filtered.map((project) => (
            <BrandProjectCard
              key={project.id}
              project={project}
              href={linkFor(project)}
              b={b}
              locale={locale}
              rooms={rooms}
              trackLabel={kind === 'production' ? trackLabels[campaignOpsProjectTrack(project)] : undefined}
              detailLink={
                kind === 'campaigns' && project.clientVisible !== false && detailLabel
                  ? {
                      href: `${scopedHref(`/brand/projects/${project.id}`, { id: organizationId })}#performance`,
                      label: detailLabel,
                    }
                  : undefined
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
}
