'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ChangeEvent } from 'react';
import { Badge, Button, Drawer, Textarea } from '@/components/ui';
import {
  SCREEN_ATLAS,
  atlasSummaryCounts,
  buildAgentReviewBriefMarkdown,
  groupScreensByFlow,
  type ReviewVerdict,
  type ScreenAtlasEntry,
  type ScreenReviewState,
  type ScreenStatus,
  type ScreenSurface,
} from '@/lib/design/screen-atlas';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import s from './board.module.css';

export type AtlasCopy = Dictionary['adminConsole']['screenAtlas'];
export type AtlasSurfaceFilter = 'all' | 'consumer-public' | 'consumer-app' | 'brand' | 'admin' | 'legacy';
export type AtlasStatusFilter = 'all' | ScreenStatus | 'flaggedReview';
export type AtlasViewport = 'desktop' | 'mobile';
export type AtlasViewMode = 'canvas' | 'table';
export type AtlasZoom = 60 | 80 | 100;

export interface AtlasShotManifest {
  capturedAt: string | null;
  shots: string[];
  resolvedSamplePaths?: Record<string, string>;
}

export interface ScreenAtlasBoardProps {
  locale: 'ko' | 'en';
  copy: AtlasCopy;
  manifest: AtlasShotManifest;
}

const STORAGE_KEY = 'twings.screenAtlas.reviews.v1';

const ZOOM_CARD_WIDTH: Record<AtlasViewport, Record<AtlasZoom, number>> = {
  desktop: { 60: 230, 80: 290, 100: 360 },
  mobile: { 60: 185, 80: 225, 100: 270 },
};

const VERDICT_ORDER: readonly ReviewVerdict[] = ['unreviewed', 'approved', 'needs_edit', 'merge_or_drop'];

function statusBadgeVariant(status: ScreenStatus): 'success' | 'warning' | 'danger' {
  if (status === 'live') return 'success';
  if (status === 'flag_off') return 'warning';
  return 'danger';
}

function verdictBadgeVariant(verdict: ReviewVerdict): 'neutral' | 'success' | 'warning' | 'danger' {
  if (verdict === 'approved') return 'success';
  if (verdict === 'needs_edit') return 'warning';
  if (verdict === 'merge_or_drop') return 'danger';
  return 'neutral';
}

function matchesSurfaceFilter(surface: ScreenSurface, filter: AtlasSurfaceFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'brand') return surface === 'brand' || surface === 'shared';
  return surface === filter;
}

function resolveDisplaySamplePath(entry: ScreenAtlasEntry, manifest: AtlasShotManifest): string {
  return manifest.resolvedSamplePaths?.[entry.id] ?? entry.samplePath;
}

function shotFilenameFor(entryId: string, viewport: AtlasViewport): string {
  return `${entryId}-${viewport}.webp`;
}

export function ScreenAtlasBoard({ locale, copy, manifest }: ScreenAtlasBoardProps) {
  const [surfaceFilter, setSurfaceFilter] = useState<AtlasSurfaceFilter>('all');
  const [statusFilter, setStatusFilter] = useState<AtlasStatusFilter>('all');
  const [viewport, setViewport] = useState<AtlasViewport>('desktop');
  const [viewMode, setViewMode] = useState<AtlasViewMode>('canvas');
  const [zoom, setZoom] = useState<AtlasZoom>(80);
  const [query, setQuery] = useState('');
  const [reviews, setReviews] = useState<ScreenReviewState>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const shotSet = useMemo(() => new Set(manifest.shots), [manifest.shots]);
  const counts = useMemo(() => atlasSummaryCounts(SCREEN_ATLAS), []);
  const activeCounts = useMemo(
    () => atlasSummaryCounts(SCREEN_ATLAS.filter((entry) => entry.status !== 'legacy')),
    [],
  );

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setReviews(parsed as ScreenReviewState);
        }
      }
    } catch {
      // Ignore corrupt localStorage payload
    }
  }, []);

  const persistReviews = (next: ScreenReviewState) => {
    setReviews(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const flashToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((curr) => (curr === message ? null : curr));
    }, 2600);
  };

  const updateVerdict = (id: string, verdict: ReviewVerdict) => {
    const prev = reviews[id];
    persistReviews({
      ...reviews,
      [id]: {
        verdict,
        note: prev?.note ?? '',
        updatedAt: new Date().toISOString(),
      },
    });
  };

  const updateNote = (id: string, note: string) => {
    const prev = reviews[id];
    persistReviews({
      ...reviews,
      [id]: {
        verdict: prev?.verdict ?? 'unreviewed',
        note,
        updatedAt: new Date().toISOString(),
      },
    });
  };

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return SCREEN_ATLAS.filter((entry) => {
      if (surfaceFilter === 'legacy') {
        if (entry.status !== 'legacy') return false;
      } else {
        if (statusFilter !== 'legacy' && entry.status === 'legacy') return false;
        if (!matchesSurfaceFilter(entry.surface, surfaceFilter)) return false;
      }
      const verdict = reviews[entry.id]?.verdict ?? 'unreviewed';
      if (statusFilter === 'flaggedReview') {
        if (verdict !== 'needs_edit' && verdict !== 'merge_or_drop') return false;
      } else if (statusFilter !== 'all' && entry.status !== statusFilter) {
        return false;
      }
      if (!needle) return true;
      const haystack = [
        entry.id,
        entry.routePattern,
        entry.file,
        entry.title.ko,
        entry.title.en,
        entry.intent.ko,
        entry.intent.en,
        entry.primaryAction.ko,
        entry.primaryAction.en,
        entry.flagName ?? '',
        ...entry.domains,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [query, reviews, statusFilter, surfaceFilter]);

  const groupedLanes = useMemo(() => groupScreensByFlow(filteredEntries), [filteredEntries]);
  const selectedScreen = useMemo(
    () => (selectedId ? SCREEN_ATLAS.find((entry) => entry.id === selectedId) ?? null : null),
    [selectedId],
  );

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flashToast(label);
    } catch {
      flashToast(label);
    }
  };

  const handleExportJson = () => {
    const payload = {
      schema: 'twings.screen-atlas.reviews.v1',
      exportedAt: new Date().toISOString(),
      reviews,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `twings-screen-reviews-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { reviews?: ScreenReviewState } | ScreenReviewState;
      const incoming =
        parsed && typeof parsed === 'object' && 'reviews' in parsed && parsed.reviews
          ? parsed.reviews
          : (parsed as ScreenReviewState);
      if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
        flashToast(copy.actions.importFailed);
        return;
      }
      const next: ScreenReviewState = { ...reviews };
      let importedCount = 0;
      for (const [key, item] of Object.entries(incoming)) {
        if (item && typeof item === 'object' && typeof item.verdict === 'string') {
          next[key] = {
            verdict: VERDICT_ORDER.includes(item.verdict as ReviewVerdict)
              ? (item.verdict as ReviewVerdict)
              : 'unreviewed',
            note: typeof item.note === 'string' ? item.note : '',
            updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
          };
          importedCount++;
        }
      }
      persistReviews(next);
      flashToast(copy.actions.importDone.replace('{count}', String(importedCount)));
    } catch {
      flashToast(copy.actions.importFailed);
    }
  };

  const surfaceOptions: Array<{ key: AtlasSurfaceFilter; label: string; count: number }> = [
    { key: 'all', label: copy.surfaces.all, count: activeCounts.total },
    { key: 'consumer-public', label: copy.surfaces['consumer-public'], count: activeCounts.bySurface['consumer-public'] },
    { key: 'consumer-app', label: copy.surfaces['consumer-app'], count: activeCounts.bySurface['consumer-app'] },
    { key: 'brand', label: copy.surfaces.brand, count: activeCounts.bySurface.brand + activeCounts.bySurface.shared },
    { key: 'admin', label: copy.surfaces.admin, count: activeCounts.bySurface.admin },
    { key: 'legacy', label: copy.surfaces.legacy, count: counts.byStatus.legacy },
  ];

  const cardGridStyle = {
    '--atlas-card-width': `${ZOOM_CARD_WIDTH[viewport][zoom]}px`,
  } as CSSProperties;

  const selectedShot =
    selectedScreen && shotSet.has(shotFilenameFor(selectedScreen.id, viewport))
      ? `/api/admin/screen-atlas/${shotFilenameFor(selectedScreen.id, viewport)}`
      : null;

  const selectedResolvedPath = selectedScreen ? resolveDisplaySamplePath(selectedScreen, manifest) : '';
  const selectedHasPlaceholder = selectedResolvedPath.includes('{');
  const selectedReview = selectedScreen ? reviews[selectedScreen.id] : undefined;

  return (
    <div className={s.atlas} data-screen-atlas>
      <header className={s.controlBar} data-screen-atlas-controls>
        <div className={s.topRow}>
          <div>
            <div className={s.titleGroup}>
              <h1 className={s.title}>{copy.title}</h1>
              <span className={s.countPill}>{copy.totalLabel.replace('{count}', String(filteredEntries.length))}</span>
              <span className={s.countPill}>{copy.capturedCount.replace('{count}', String(manifest.shots.length))}</span>
              {toast && (
                <span role="status" className={s.toastInline}>
                  {toast}
                </span>
              )}
            </div>
            <p className={s.lede}>{copy.lede}</p>
          </div>

          <div className={s.actionRow}>
            <Button
              variant="primary"
              size="sm"
              onClick={() => copyText(buildAgentReviewBriefMarkdown(reviews, locale), copy.actions.copiedBrief)}
            >
              {copy.actions.copyBrief}
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportJson}>
              {copy.actions.exportJson}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              {copy.actions.importJson}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJson}
              className={s.hiddenInput}
              aria-label={copy.actions.importJson}
            />
          </div>
        </div>

        <div className={s.toolbarRow}>
          <div className={s.filterGroup} role="group" aria-label="Surface filter">
            <div className={s.segGroup}>
              {surfaceOptions.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={surfaceFilter === opt.key}
                  data-atlas-surface-tab={opt.key}
                  className={s.segBtn}
                  onClick={() => {
                    setSurfaceFilter(opt.key);
                    if (opt.key === 'legacy' && (statusFilter === 'live' || statusFilter === 'flag_off')) {
                      setStatusFilter('all');
                    } else if (opt.key !== 'legacy' && statusFilter === 'legacy') {
                      setStatusFilter('all');
                    }
                  }}
                >
                  <span>{opt.label}</span>
                  <span>{opt.count}</span>
                </button>
              ))}
            </div>

            <div className={s.segGroup} role="group" aria-label="Status filter">
              {(['all', 'live', 'flag_off', 'legacy', 'flaggedReview'] as const).map((statusKey) => (
                <button
                  key={statusKey}
                  type="button"
                  aria-pressed={statusFilter === statusKey}
                  data-atlas-status-filter={statusKey}
                  className={s.segBtn}
                  onClick={() => setStatusFilter(statusKey)}
                >
                  {copy.statuses[statusKey]}
                </button>
              ))}
            </div>
          </div>

          <div className={s.filterGroup}>
            <div className={s.searchBox}>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={copy.searchPlaceholder}
                aria-label={copy.searchPlaceholder}
                className={s.searchInput}
                data-atlas-search
              />
            </div>

            <div className={s.segGroup} role="group" aria-label="Viewport">
              {(['desktop', 'mobile'] as const).map((vp) => (
                <button
                  key={vp}
                  type="button"
                  aria-pressed={viewport === vp}
                  data-atlas-viewport={vp}
                  className={s.segBtn}
                  onClick={() => setViewport(vp)}
                >
                  {copy.viewports[vp]}
                </button>
              ))}
            </div>

            <div className={s.segGroup} role="group" aria-label="View mode">
              {(['canvas', 'table'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={viewMode === mode}
                  data-atlas-view-mode={mode}
                  className={s.segBtn}
                  onClick={() => setViewMode(mode)}
                >
                  {copy.viewModes[mode]}
                </button>
              ))}
            </div>

            {viewMode === 'canvas' && (
              <div className={s.segGroup} role="group" aria-label={copy.zoomLabel}>
                {([60, 80, 100] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={zoom === level}
                    className={s.segBtn}
                    onClick={() => setZoom(level)}
                  >
                    {level}%
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      <div className={s.bannerNote}>
        <span>
          {manifest.capturedAt
            ? copy.capturedAt.replace('{time}', manifest.capturedAt)
            : copy.noCapturesYet}
        </span>
        <span>
          LIVE {counts.byStatus.live} · FLAG OFF {counts.byStatus.flag_off} · LEGACY {counts.byStatus.legacy}
        </span>
      </div>

      {filteredEntries.length === 0 ? (
        <div className={s.emptyState}>{copy.emptyFiltered}</div>
      ) : viewMode === 'table' ? (
        <div className={s.tableWrap}>
          <table className={s.specTable}>
            <thead>
              <tr>
                <th>{copy.table.route}</th>
                <th>{copy.table.surface}</th>
                <th>{copy.table.status}</th>
                <th>{copy.table.intent}</th>
                <th>{copy.table.file}</th>
                <th>{copy.table.verdict}</th>
              </tr>
            </thead>
            <tbody>
              {filteredEntries.map((entry) => {
                const verdict = reviews[entry.id]?.verdict ?? 'unreviewed';
                return (
                  <tr key={entry.id}>
                    <td>
                      <button
                        type="button"
                        className={s.tableTitleBtn}
                        onClick={() => setSelectedId(entry.id)}
                      >
                        {entry.title[locale]}
                      </button>
                      <div className={s.routeMono}>{entry.routePattern}</div>
                    </td>
                    <td>
                      <div>{entry.surface}</div>
                      <div className={s.routeMono}>{entry.flowId}</div>
                    </td>
                    <td>
                      <Badge variant={statusBadgeVariant(entry.status)} size="sm">
                        {copy.statuses[entry.status]}
                      </Badge>
                      {entry.flagName && <div className={s.routeMono}>{entry.flagName}</div>}
                    </td>
                    <td>
                      <div>{entry.intent[locale]}</div>
                      <div className={s.ctaRow}>{entry.primaryAction[locale]}</div>
                    </td>
                    <td>
                      <div className={s.routeMono}>{entry.file}</div>
                      <div className={s.domainList}>
                        {entry.domains.map((d) => (
                          <Badge key={d} variant="neutral" size="sm">
                            {d}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td>
                      <Badge variant={verdictBadgeVariant(verdict)} size="sm">
                        {copy.verdicts[verdict]}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={s.lanesWrap}>
          {groupedLanes.map(({ lane, screens }) => (
            <section
              key={lane.id}
              className={s.laneSection}
              data-atlas-flow-lane={lane.id}
            >
              <header className={s.laneHeader}>
                <div className={s.laneTitleRow}>
                  <h2 className={s.laneTitle}>{lane.title[locale]}</h2>
                  <Badge variant="neutral" size="sm">
                    {screens.length}
                  </Badge>
                </div>
                <p className={s.laneSummary}>{lane.summary[locale]}</p>
              </header>

              <div className={s.cardsGrid} style={cardGridStyle}>
                {screens.map((entry) => {
                  const shotName = shotFilenameFor(entry.id, viewport);
                  const hasShot = shotSet.has(shotName);
                  const verdict = reviews[entry.id]?.verdict ?? 'unreviewed';
                  return (
                    <article
                      key={entry.id}
                      className={s.screenCard}
                      data-atlas-screen={entry.id}
                      data-verdict={verdict}
                    >
                      <div className={s.cardTopMeta}>
                        <span className={s.stepChip}>
                          {copy.card.stepPrefix.replace('{step}', String(entry.stepOrder))}
                        </span>
                        <div className={s.cardBadges}>
                          <Badge variant={statusBadgeVariant(entry.status)} size="sm">
                            {copy.statuses[entry.status]}
                          </Badge>
                          <Badge variant="neutral" size="sm">
                            {entry.authRole}
                          </Badge>
                          {verdict !== 'unreviewed' && (
                            <Badge variant={verdictBadgeVariant(verdict)} size="sm">
                              {copy.verdicts[verdict]}
                            </Badge>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        className={s.previewTrigger}
                        onClick={() => setSelectedId(entry.id)}
                        aria-label={entry.title[locale]}
                      >
                        <div className={viewport === 'desktop' ? s.previewFrameDesktop : s.previewFrameMobile}>
                          {hasShot ? (
                            <img
                              src={`/api/admin/screen-atlas/${shotName}`}
                              alt={`${entry.title[locale]} (${viewport})`}
                              loading="lazy"
                              className={s.previewImg}
                            />
                          ) : (
                            <div className={s.wireframe} data-surface={entry.surface}>
                              <div className={s.wireframeBar}>
                                <span>{entry.surface}</span>
                                <span>{viewport === 'desktop' ? '1440' : '390'}</span>
                              </div>
                              <div className={s.wireframeBody}>
                                <span className={s.wireframeRoute}>{entry.routePattern}</span>
                                <span className={s.wireframeCta}>{entry.primaryAction[locale]}</span>
                              </div>
                              <span className={s.wireframeFoot}>{copy.card.wireframeNote}</span>
                            </div>
                          )}
                        </div>
                      </button>

                      <div className={s.cardBody}>
                        <button
                          type="button"
                          className={s.cardTitleBtn}
                          onClick={() => setSelectedId(entry.id)}
                        >
                          {entry.title[locale]}
                        </button>
                        <div className={s.routeMono}>{entry.routePattern}</div>
                        <p className={s.intentText}>{entry.intent[locale]}</p>
                        <div className={s.ctaRow}>
                          <strong>{copy.card.ctaLabel}:</strong> {entry.primaryAction[locale]}
                        </div>
                      </div>

                      <div className={s.verdictBar} role="group" aria-label={copy.drawer.verdictLabel}>
                        {VERDICT_ORDER.map((option) => (
                          <button
                            key={option}
                            type="button"
                            aria-pressed={verdict === option}
                            className={s.verdictBtn}
                            onClick={() => updateVerdict(entry.id, option)}
                          >
                            {copy.verdicts[option]}
                          </button>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <Drawer
        open={selectedScreen !== null}
        onClose={() => setSelectedId(null)}
        side="right"
        title={selectedScreen ? selectedScreen.title[locale] : ''}
        description={selectedScreen ? selectedScreen.routePattern : undefined}
        closeLabel={copy.drawer.closeLabel}
      >
        {selectedScreen && (
          <div className={s.drawerBody}>
            {selectedShot && (
              <div className={s.drawerShotBox}>
                <img
                  src={selectedShot}
                  alt={selectedScreen.title[locale]}
                  className={s.drawerShotImg}
                />
              </div>
            )}

            {!selectedHasPlaceholder ? (
              <a
                href={selectedResolvedPath}
                target="_blank"
                rel="noopener noreferrer"
                className={s.liveOpenLink}
              >
                {copy.actions.openLive} ↗
              </a>
            ) : (
              <p className={s.routeMono}>{copy.card.dynamicRouteNote}</p>
            )}

            <section className={s.drawerSection}>
              <h4 className={s.drawerHeading}>{copy.drawer.sectionSpec}</h4>
              <dl className={s.kvList}>
                <dt>{copy.card.intentLabel}</dt>
                <dd>{selectedScreen.intent[locale]}</dd>
                <dt>{copy.card.ctaLabel}</dt>
                <dd>{selectedScreen.primaryAction[locale]}</dd>
                <dt>{copy.drawer.authLabel}</dt>
                <dd>{selectedScreen.authRole}</dd>
                <dt>{copy.table.status}</dt>
                <dd>
                  <Badge variant={statusBadgeVariant(selectedScreen.status)} size="sm">
                    {copy.statuses[selectedScreen.status]}
                  </Badge>
                </dd>
                {selectedScreen.flagName && (
                  <>
                    <dt>{copy.drawer.flagLabel}</dt>
                    <dd className={s.routeMono}>{selectedScreen.flagName}</dd>
                  </>
                )}
              </dl>
            </section>

            <section className={s.drawerSection}>
              <h4 className={s.drawerHeading}>{copy.drawer.sectionCode}</h4>
              <div className={s.codeRow}>
                <span>{selectedScreen.file}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => copyText(selectedScreen.file, copy.actions.copiedPath)}
                >
                  {copy.actions.copyPath}
                </Button>
              </div>
              <div className={s.domainList}>
                {selectedScreen.domains.map((domain) => (
                  <Badge key={domain} variant="neutral" size="sm">
                    lib/{domain}
                  </Badge>
                ))}
              </div>
            </section>

            <section className={s.drawerSection}>
              <h4 className={s.drawerHeading}>{copy.drawer.sectionCanvas}</h4>
              <p className={s.lede}>{copy.drawer.canvasHelp}</p>
              <div className={s.codeRow}>
                <span>npm run canvas -- pull {selectedScreen.id}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    copyText(`npm run canvas -- pull ${selectedScreen.id}`, copy.actions.copiedCanvasCmd)
                  }
                >
                  {copy.actions.copyCanvasCmd}
                </Button>
              </div>
            </section>

            <section className={s.drawerSection}>
              <h4 className={s.drawerHeading}>{copy.drawer.sectionReview}</h4>
              <div className={s.verdictBar}>
                {VERDICT_ORDER.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={(selectedReview?.verdict ?? 'unreviewed') === option}
                    className={s.verdictBtn}
                    onClick={() => updateVerdict(selectedScreen.id, option)}
                  >
                    {copy.verdicts[option]}
                  </button>
                ))}
              </div>
              <Textarea
                label={copy.drawer.noteLabel}
                placeholder={copy.drawer.notePlaceholder}
                rows={4}
                value={selectedReview?.note ?? ''}
                onChange={(e) => updateNote(selectedScreen.id, e.target.value)}
              />
            </section>
          </div>
        )}
      </Drawer>
    </div>
  );
}
