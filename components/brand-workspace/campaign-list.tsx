'use client';
import { useEffect, useState } from 'react';
import type { BrandProjectSummary } from '@/lib/brands/workspace/types';
import type { BrandCopy } from './action-form';
import { interpolate } from '@/lib/i18n/format';
import { WorkspacePreview } from './preview';
import { campaignListReturnPath } from '@/lib/brands/workspace/navigation';
import { campaignDateLine } from '@/lib/brands/workspace/schedule';
import { RoomEntry } from '@/components/brand-rooms/room/room-entry';
import { roomHref } from '@/components/brand-rooms/room/visibility';
import type { RoomsShellCopy } from '@/messages/rooms-shell';

const campaignStatuses = ['all', 'requested', 'active', 'completed', 'cancelled'] as const;
type CampaignFilters = { query: string; status: string };
export function campaignFiltersFromUrl(search: string): CampaignFilters {
  const params = new URLSearchParams(search);
  const status = params.get('status') ?? 'all';
  return { query: params.get('q') ?? '', status: campaignStatuses.includes(status as typeof campaignStatuses[number]) ? status : 'all' };
}
export function campaignFilterHref(href: string, filters: CampaignFilters): string {
  const url = new URL(href);
  if (filters.query) url.searchParams.set('q', filters.query); else url.searchParams.delete('q');
  if (filters.status !== 'all') url.searchParams.set('status', filters.status); else url.searchParams.delete('status');
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Project rooms (docs/BRAND-ROOMS.md §3): a "룸 열기" chip on each shared campaign card, with that room's
 * unread count. Given by the page only while rooms are open for the selected brand; absent, the list
 * renders exactly as before.
 */
export interface CampaignListRooms {
  organizationId: string;
  unread: Record<string, number>;
  copy: RoomsShellCopy['entry'];
  /** The project space's own words for the filters, count, search and attention note (rooms open). */
  list?: RoomsShellCopy['space']['list'];
}

export function BrandProjectCard({
  project: p,
  href,
  b,
  locale,
  rooms = null,
  trackLabel,
  detailLink,
}: {
  project: BrandProjectSummary;
  href: string;
  b: BrandCopy;
  locale: string;
  rooms?: CampaignListRooms | null;
  trackLabel?: string;
  detailLink?: { href: string; label: string };
}) {
  const d = b.dashboard;
  const needsAction = p.status === 'active' && (p.overview?.pending ?? 0) > 0;
  const shortDate = (date: string) => new Intl.DateTimeFormat(locale === 'ko' ? 'ko-KR' : 'en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date));
  /** Factual per status: never "to be agreed" on an active, completed or cancelled campaign. */
  const line = campaignDateLine(p);
  const dateText = !line ? null : line.kind === 'pending' ? d.noDate : `${b.endsOn} · ${shortDate(line.date)}`;
  const activityText =
    p.status === 'active' && p.overview?.pending
      ? interpolate(d.reviewCount, { count: p.overview.pending })
      : p.overview?.published
        ? interpolate(d.publishedCount, { count: p.overview.published })
        : d.allClear;
  return (
    <li>
      <a className="bw-campaign-card" href={href}>
        <div className="bw-campaign-art">
          <WorkspacePreview cover={p.coverUrl} content={p.overview?.contents.find(c => c.mime?.startsWith('image/')) ?? p.overview?.contents[0]} b={b} title={p.organizationName}/>
          <span className="bw-status" data-state={p.status}>{b.status[p.status]}</span>
        </div>
        <div className="bw-card-copy">
          <p>{p.organizationName}{trackLabel ? <span data-project-track-label> · {trackLabel}</span> : null}{p.clientVisible===false&&<small className="bw-private-label" data-campaign-unshared>{b.managed.prepared}</small>}</p>
          <h2>{p.title}</h2>
          {line && <span data-campaign-date={line.kind}>{dateText}</span>}
          <footer><strong className={needsAction ? 'bw-action-needed' : ''}>{activityText}</strong><span aria-hidden="true">↗</span></footer>
        </div>
      </a>
      {rooms && p.clientVisible !== false ? <RoomEntry href={roomHref(p.id, rooms.organizationId)} unread={rooms.unread[p.id] ?? 0} copy={rooms.copy} variant="card"/> : null}
      {detailLink ? (
        <a className="bw-campaign-detail-link" href={detailLink.href} data-campaign-detail-link="">
          <span>{detailLink.label}</span>
          <span aria-hidden="true">→</span>
        </a>
      ) : null}
    </li>
  );
}

export function CampaignList({ projects, b, locale, studio = false, rooms = null }: { projects: BrandProjectSummary[]; b: BrandCopy; locale: string; studio?: boolean; rooms?: CampaignListRooms | null }) {
  const [{ query, status }, setFilters] = useState<CampaignFilters>({ query: '', status: 'all' });
  const [returnLocation, setReturnLocation] = useState<string | null>(null);
  useEffect(() => {
    const restore = () => {
      setFilters(campaignFiltersFromUrl(window.location.search));
      setReturnLocation(window.location.pathname + window.location.search + window.location.hash);
    };
    restore();
    window.addEventListener('popstate', restore);
    window.addEventListener('hashchange', restore);
    return () => { window.removeEventListener('popstate', restore); window.removeEventListener('hashchange', restore); };
  }, []);
  function updateFilters(filters: CampaignFilters) {
    setFilters(filters);
    const href = campaignFilterHref(window.location.href, filters);
    window.history.replaceState(window.history.state, '', href);
    setReturnLocation(href);
  }
  const d = b.dashboard;
  // In the project space (rooms open) the list speaks of projects, not campaigns.
  const words = rooms && !studio && rooms.list
    ? { all: rooms.list.all, resultCount: rooms.list.resultCount, search: rooms.list.search, searchPlaceholder: rooms.list.searchPlaceholder, noMatch: rooms.list.noMatch, attentionNote: rooms.list.attentionNote }
    : { all: b.performance.allCampaigns, resultCount: d.resultCount, search: d.search, searchPlaceholder: d.searchPlaceholder, noMatch: b.performance.noCampaignMatch, attentionNote: d.attentionNote };
  const link = (p: BrandProjectSummary) => {
    if (rooms && !studio && p.clientVisible !== false) return roomHref(p.id, rooms.organizationId);
    const detail = `${studio ? '/admin/brand-workspace' : '/brand/projects'}/${p.id}`;
    return returnLocation === null ? detail : `${detail}?${new URLSearchParams({ returnTo: campaignListReturnPath(returnLocation, p.organizationId, studio) })}`;
  };
  const needsAction = (p: BrandProjectSummary) => studio ? p.status === 'requested' || (p.status === 'active' && (p.overview?.changes ?? 0) > 0) : p.status === 'active' && (p.overview?.pending ?? 0) > 0;
  const attention = projects.filter(needsAction);
  const filtered = projects.filter(p => (status === 'all' || p.status === status) && `${p.organizationName} ${p.title}`.toLocaleLowerCase(locale).includes(query.toLocaleLowerCase(locale)));
  const order = { requested: 0, active: 1, completed: 2, cancelled: 3 };
  const sorted = filtered.slice().sort((a, z) => Number(needsAction(z)) - Number(needsAction(a)) || order[a.status] - order[z.status] || Date.parse(z.updatedAt) - Date.parse(a.updatedAt));
  const latest = projects.flatMap(p => (p.overview?.contents ?? []).map(content => ({ p, content }))).sort((a,z) => Date.parse(z.content.createdAt) - Date.parse(a.content.createdAt)).slice(0, 4);
  const shortDate = (date: string) => new Intl.DateTimeFormat(locale === 'ko' ? 'ko-KR' : 'en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date));
  /** Factual per status: never "to be agreed" on an active, completed or cancelled campaign. */
  const dateLine = (p: BrandProjectSummary, labelled = true) => {
    const line = campaignDateLine(p);
    return !line ? null : line.kind === 'pending' ? d.noDate : labelled ? `${b.endsOn} · ${shortDate(line.date)}` : shortDate(line.date);
  };
  function activity(p: BrandProjectSummary) {
    if (studio && p.status === 'requested') return d.openRequest;
    if (studio && p.status === 'active' && p.overview?.changes) return interpolate(d.changeCount, { count: p.overview.changes });
    if (p.status === 'active' && p.overview?.pending) return interpolate(d.reviewCount, { count: p.overview.pending });
    return p.overview?.published ? interpolate(d.publishedCount, { count: p.overview.published }) : d.allClear;
  }
  return <div data-campaign-queue data-workspace-board>
    {attention.length > 0 && <section className="bw-attention" data-home-attention>
      <div><h2>{studio ? d.studioAttention : d.attention}<span>{attention.length}</span></h2><p>{interpolate(studio ? d.studioAttentionNote : words.attentionNote, { count: attention.length })}</p></div>
      <div className="bw-attention-links">{attention.map(p => <a key={p.id} href={`${link(p)}${studio ? '' : '#review'}`}><span>{p.title}</span><strong>{studio ? (p.status === 'requested' ? d.openRequest : d.openChanges) : d.openReview} <i aria-hidden="true">↗</i></strong></a>)}</div>
    </section>}
    <section className="bw-campaign-section">
      <div className="bw-board-toolbar">
        <div className="bw-status-tabs" role="group" aria-label={b.projectStatus}>{(['all','requested','active','completed','cancelled'] as const).map(key => <button type="button" key={key} aria-pressed={status === key} onClick={() => updateFilters({ query, status: key })}>{key === 'all' ? words.all : b.status[key]}<span>{(key === 'all' ? projects : projects.filter(p => p.status === key)).length}</span></button>)}</div>
        <label className="bw-search"><span className="sr-only">{words.search}</span><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/></svg><input value={query} onChange={e => updateFilters({ query: e.target.value, status })} placeholder={words.searchPlaceholder}/></label>
      </div>
      <div className="bw-filter-summary"><p role="status" aria-live="polite">{interpolate(words.resultCount, { count: sorted.length })}</p>{(query || status !== 'all') && <button type="button" onClick={() => updateFilters({ query: '', status: 'all' })}>{d.resetFilters}</button>}</div>
      {!sorted.length ? <p className="bw-board-empty" role="status">{words.noMatch}</p> : studio ? <div className="bw-ops-list">
        <div className="bw-ops-labels" aria-hidden="true"><span>{d.campaign}</span><span>{d.activity}</span><span>{d.schedule}</span></div>
        {sorted.map(p => <a className="bw-ops-row" key={p.id} href={link(p)}><div className="bw-ops-name"><WorkspacePreview cover={p.coverUrl} content={p.overview?.contents.find(c => c.mime?.startsWith('image/')) ?? p.overview?.contents[0]} b={b} title={p.organizationName}/><div><small>{p.organizationName}</small><h3>{p.title}</h3><span className="bw-status" data-state={p.status}>{b.status[p.status]}</span>{p.clientVisible===false&&<small className="bw-private-label">{b.managed.prepared}</small>}</div></div><span className={needsAction(p) ? 'bw-action-needed' : 'bw-muted'}>{activity(p)}</span><span className="bw-ops-date" data-campaign-date={campaignDateLine(p)?.kind ?? 'none'}>{dateLine(p, false) ?? '—'}<span aria-hidden="true">↗</span></span></a>)}
      </div> : <ul className="bw-campaign-grid">{sorted.map(p => <BrandProjectCard key={p.id} project={p} href={link(p)} b={b} locale={locale} rooms={rooms} />)}</ul>}
    </section>
    {/* Rooms open: the old content versions are always empty for room-era projects, so nothing shows. */}
    {!studio && !(rooms && latest.length === 0) && <section className="bw-recent" data-home-recent><header><h2>{d.recent}</h2><p>{d.recentNote}</p></header>{latest.length ? <div className="bw-content-grid">{latest.map(({ p, content }) => <a key={content.id} href={`${link(p)}#review`} className="bw-content-card"><WorkspacePreview content={content} poster={p.coverUrl} b={b} title={p.organizationName}/><div><span className="bw-status" data-state={content.decision}>{b.decisionStates[content.decision]}</span><h3>{content.title}</h3><p>{p.title}</p><small>{interpolate(b.version, { number: content.version })}</small></div></a>)}</div> : <p className="bw-board-empty">{d.noRecent}</p>}</section>}
  </div>;
}
