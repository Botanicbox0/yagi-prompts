"use client";
/**
 * Regrouped Brand Assets Hub container (`BrandAssetHub` when `spine` prop is passed, slice 2b).
 * Renders the 4-tab bar (프로젝트별 · 브랜드 자료 · 미분류 · 모든 파일), the 프로젝트별 overview (§5.3),
 * opened scopes via `ScopeView` (§5.4, §5.5), post-mutation refresh plan (§5.6), and `"보기"` switching inside
 * `모든 파일` (§5.7).
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type {
  BrandProjectFilesScope,
  BrandProjectViewFilter,
  StudioBrandProjectArchive,
  StudioBrandProjectFiles,
  StudioBrandProjectGroup,
  StudioBrandProjectOverview,
  StudioState,
} from "@/lib/brand-studio/contracts";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import type { StudioApi } from "../api";
import type { HubDeliverable, HubEntry, HubSection } from "../asset-hub-model";
import s from "../asset-hub.module.css";
import type { StudioCopy, StudioLocale } from "../copy";
import { MoveToProjectDialog } from "../project-chip";
import { fill } from "../rail/text";
import { ArchiveView } from "./archive-view";
import sp from "./asset-hub-spine.module.css";
import {
  IDLE_OVERVIEW_RELOAD,
  brandArchiveHref,
  brandMaterialsCountsWithLogo,
  buildAllViewOptions,
  buildSpineTabs,
  defaultSelectedProjectId,
  deliverableCountsByProject,
  filterOverviewProjects,
  finishedFilesSummary,
  initialSpineTab,
  isFinishedProjectGroup,
  libraryProjectsSwitch,
  orderOverviewProjects,
  parseLibraryProjectsFilter,
  planSpineRefresh,
  requestOverviewReload,
  resolveSingleMoveProjectId,
  scopeMarker,
  selectableMoveProjects,
  settleOverviewReload,
  singleEntryMoveInput,
  singleMoveReturnSelectors,
  sumProjectCounts,
  unlistedProjectCount,
  type OverviewReloadState,
  type ScopeControls,
  type ScopeKindFilter,
  type ScopePageState,
  type ScopeRoleFilter,
  type SpineHubTab,
  type SpineMutationKind,
  type SpineOrgLogo,
} from "./model";
import { ScopeView, type ScopeTileSelectOpts } from "./scope-view";

export type { SpineOrgLogo };

const BRAND_MATERIALS_SCOPE: BrandProjectFilesScope = Object.freeze({ kind: "brand_materials" });
const UNFILED_SCOPE: BrandProjectFilesScope = Object.freeze({ kind: "unfiled" });
const EMPTY_FILM_IDS: readonly string[] = Object.freeze([]);

export interface SpineScopeSeed {
  page?: StudioBrandProjectFiles | null;
  state?: ScopePageState;
  kind?: ScopeKindFilter;
  role?: ScopeRoleFilter;
  selecting?: boolean;
  selectedKeys?: readonly string[];
}

export interface SingleMoveRequest {
  entry: HubEntry;
  projectId: string | null | undefined;
}

export interface AssetHubSpineProps {
  overview: StudioBrandProjectOverview;
  filter?: BrandProjectViewFilter;
  canMove: boolean;
  copy: Dictionary["projectSpine"];
  filmMeta: string;
  orgLogo?: SpineOrgLogo | null;
  initialProjectGroup?: StudioBrandProjectGroup | null;
}

export interface AssetHubSpineViewProps {
  organizationId: string;
  locale?: StudioLocale;
  studioCopy: StudioCopy;
  libraryCopy: Dictionary["studioLibrary"];
  state: StudioState | null;
  loadFailed: boolean;
  notice: string | null;
  onRetryLoad(): void;
  onNotice(message: string | null): void;
  deliverables: readonly HubDeliverable[];
  canOpenStudio: boolean;
  canCreate?: boolean;
  api: StudioApi;
  likedKeys: ReadonlySet<string>;
  spine: AssetHubSpineProps;
  allSection?: ReactNode;
  renderAllSection?(viewControl: ReactNode): ReactNode;
  renderAllFilters?(viewControl: ReactNode): ReactNode;
  renderAllBody?(): ReactNode;
  allView?: HubSection;
  availableSections?: readonly HubSection[];
  onAllViewChange?(next: HubSection): void;
  mutationSignal?: { seq: number; kind: SpineMutationKind } | null;
  onReloadStudioState?(): void;
  onMaterialsRoleChange?(role: ScopeRoleFilter): void;
  emptyActions?: ReactNode;
  forceAllNonce?: number;
  filmHref?(filmId: string): string | null;
  renderScopeTile(entry: HubEntry, scopeKey: string, selectOpts?: ScopeTileSelectOpts, controls?: ScopeControls): ReactNode;
  singleMove?: SingleMoveRequest | null;
  onCloseSingleMove?(): void;
  /** Optional initial state overrides for deterministic SSR tests (§6). */
  initialTab?: SpineHubTab;
  initialOpenedScope?: BrandProjectFilesScope | null;
  initialArchiveOpen?: boolean;
  initialArchive?: StudioBrandProjectArchive | null;
  initialQuery?: string;
  initialScopeQuery?: string;
  initialScopeSeed?: SpineScopeSeed;
}

export function AssetHubSpine({
  organizationId,
  locale,
  studioCopy,
  libraryCopy,
  state,
  loadFailed,
  notice,
  onRetryLoad,
  onNotice,
  deliverables,
  canOpenStudio,
  canCreate,
  api,
  likedKeys,
  spine,
  allSection = null,
  renderAllSection,
  renderAllFilters,
  renderAllBody,
  allView = "all",
  availableSections = ["all", "uploads", "generated", "folders", "liked"],
  onAllViewChange,
  mutationSignal = null,
  onReloadStudioState,
  onMaterialsRoleChange,
  emptyActions,
  forceAllNonce = 0,
  filmHref,
  renderScopeTile,
  singleMove = null,
  onCloseSingleMove,
  initialTab,
  initialOpenedScope = null,
  initialArchiveOpen = false,
  initialArchive = null,
  initialQuery = "",
  initialScopeQuery = "",
  initialScopeSeed,
}: AssetHubSpineViewProps) {
  const {
    overview: initialOverview,
    filter: overviewFilter,
    canMove,
    copy: projectSpineCopy,
    filmMeta,
    orgLogo = null,
    initialProjectGroup = null,
  } = spine;
  const activeFilter = parseLibraryProjectsFilter(overviewFilter);
  const h = libraryCopy.hub;
  const spineCopy = h.spine;
  const viewLocale: StudioLocale = locale ?? (libraryCopy.label === "Assets" ? "en" : "ko");
  const hasOrgLogo = Boolean(orgLogo);

  const [overview, setOverview] = useState(initialOverview);
  const overviewRef = useRef(overview);
  overviewRef.current = overview;
  useEffect(() => {
    setOverview(initialOverview);
  }, [initialOverview]);

  const [activeTab, setActiveTab] = useState<SpineHubTab>(
    () => initialTab ?? initialSpineTab(initialOverview, hasOrgLogo),
  );
  const [openedScope, setOpenedScope] = useState<BrandProjectFilesScope | null>(initialOpenedScope);
  const initialScopeKind = initialOpenedScope?.kind ?? null;
  const initialScopeProjectId = initialOpenedScope?.kind === "project" ? initialOpenedScope.brandProjectId : null;
  const addressScopeId = initialOpenedScope ? scopeMarker(initialOpenedScope) : null;
  const addressKey = `${initialTab ?? ""}|${addressScopeId ?? ""}|${initialArchiveOpen ? "1" : "0"}`;
  const prevAddressKeyRef = useRef(addressKey);
  useEffect(() => {
    if (prevAddressKeyRef.current === addressKey) return;
    prevAddressKeyRef.current = addressKey;
    setSeedConsumed(false);
    setScopeQuery(initialScopeQuery);
    setUnfiledSelecting(false);
    if (initialScopeKind === "project" && initialScopeProjectId !== null) {
      setActiveTab("by_project");
      setOpenedScope({ kind: "project", brandProjectId: initialScopeProjectId });
    } else if (initialScopeKind === "unfiled" || initialScopeKind === "brand_materials") {
      setActiveTab("by_project");
      setOpenedScope({ kind: initialScopeKind });
    } else if (initialArchiveOpen) {
      setOpenedScope(null);
      setActiveTab("by_project");
    } else {
      setOpenedScope(null);
      setActiveTab(initialTab ?? initialSpineTab(overviewRef.current, hasOrgLogo));
    }
  }, [addressKey, hasOrgLogo, initialArchiveOpen, initialScopeKind, initialScopeProjectId, initialScopeQuery, initialTab]);

  const showArchive = Boolean(initialArchiveOpen && activeTab === "by_project" && !openedScope);
  const [seedScopeId] = useState<string | null>(() => {
    if (initialOpenedScope) return scopeMarker(initialOpenedScope);
    if (initialTab === "brand_materials" || initialTab === "unfiled") return initialTab;
    return null;
  });
  const [seedConsumed, setSeedConsumed] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [scopeQuery, setScopeQuery] = useState(initialScopeQuery);
  const [unfiledSelecting, setUnfiledSelecting] = useState(false);
  const [scopeRefreshNonce, setScopeRefreshNonce] = useState(0);

  const orderedProjects = useMemo(
    () => orderOverviewProjects(overview.projects, activeFilter),
    [activeFilter, overview.projects],
  );
  const filteredProjects = useMemo(
    () => filterOverviewProjects(orderedProjects, query),
    [orderedProjects, query],
  );
  const deliverableCounts = useMemo(
    () => deliverableCountsByProject(deliverables),
    [deliverables],
  );
  const finishedSummary = useMemo(
    () => finishedFilesSummary(overview, activeFilter, organizationId),
    [activeFilter, organizationId, overview],
  );
  const archiveCount = useMemo(
    () => unlistedProjectCount(overview, activeFilter),
    [activeFilter, overview],
  );
  const materialsCounts = useMemo(
    () => brandMaterialsCountsWithLogo(overview.brandMaterials, hasOrgLogo),
    [hasOrgLogo, overview.brandMaterials],
  );
  const unfiledTotal = useMemo(
    () => sumProjectCounts(overview.unfiled.counts),
    [overview.unfiled.counts],
  );

  const activeProjectId =
    openedScope?.kind === "project"
      ? openedScope.brandProjectId
      : defaultSelectedProjectId(overview, activeFilter);
  const selectedProjectScope: BrandProjectFilesScope | null = useMemo(
    () => (activeProjectId ? { kind: "project", brandProjectId: activeProjectId } : null),
    [activeProjectId],
  );
  const pickerProjects = useMemo(() => {
    if (
      activeProjectId &&
      initialProjectGroup &&
      initialProjectGroup.project.id.toLowerCase() === activeProjectId.toLowerCase() &&
      !filteredProjects.some((g) => g.project.id.toLowerCase() === activeProjectId.toLowerCase()) &&
      (!query.trim() || initialProjectGroup.project.title.toLowerCase().includes(query.trim().toLowerCase()))
    ) {
      return [initialProjectGroup, ...filteredProjects];
    }
    return filteredProjects;
  }, [activeProjectId, filteredProjects, initialProjectGroup, query]);

  const overviewReloadRef = useRef<OverviewReloadState>({ ...IDLE_OVERVIEW_RELOAD });
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const lastMutationSeqRef = useRef(0);

  const effectiveByProjectScope = activeTab === "by_project" && !showArchive ? selectedProjectScope : null;
  const hasOpenScope =
    Boolean(effectiveByProjectScope) ||
    openedScope?.kind === "brand_materials" ||
    openedScope?.kind === "unfiled" ||
    activeTab === "brand_materials" ||
    activeTab === "unfiled";

  const kickOverviewRead = useCallback(() => {
    void api
      .loadBrandProjectOverview(overviewFilter ? { filter: overviewFilter } : undefined)
      .then((res) => {
        if (mountedRef.current && res.ok) setOverview(res);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!mountedRef.current) {
          overviewReloadRef.current = IDLE_OVERVIEW_RELOAD;
          return;
        }
        const { next, startRead } = settleOverviewReload(overviewReloadRef.current);
        overviewReloadRef.current = next;
        if (startRead) kickOverviewRead();
      });
  }, [api, overviewFilter]);

  const reloadOverviewOnce = useCallback(() => {
    const { next, startRead } = requestOverviewReload(overviewReloadRef.current);
    overviewReloadRef.current = next;
    if (startRead) kickOverviewRead();
  }, [kickOverviewRead]);

  const runRefreshPlan = useCallback(
    (kind: SpineMutationKind) => {
      const plan = planSpineRefresh(kind, hasOpenScope);
      if (plan.reloadOverview) reloadOverviewOnce();
      if (plan.reloadStudioState) onReloadStudioState?.();
      if (plan.restartOpenScope) setScopeRefreshNonce((n) => n + 1);
    },
    [hasOpenScope, onReloadStudioState, reloadOverviewOnce],
  );

  useEffect(() => {
    if (!mutationSignal || mutationSignal.seq <= lastMutationSeqRef.current) return;
    lastMutationSeqRef.current = mutationSignal.seq;
    runRefreshPlan(mutationSignal.kind);
  }, [mutationSignal, runRefreshPlan]);

  useEffect(() => {
    if (forceAllNonce <= 0) return;
    setActiveTab("all");
    setOpenedScope(null);
    setUnfiledSelecting(false);
    onMaterialsRoleChange?.("all");
  }, [forceAllNonce, onMaterialsRoleChange]);

  const tabs = useMemo(
    () =>
      buildSpineTabs(
        overview,
        {
          byProject: spineCopy.tabByProject,
          brandMaterials: spineCopy.tabMaterials,
          unfiled: projectSpineCopy.unfiled,
          all: spineCopy.tabAll,
        },
        hasOrgLogo,
      ),
    [hasOrgLogo, overview, projectSpineCopy.unfiled, spineCopy.tabAll, spineCopy.tabByProject, spineCopy.tabMaterials],
  );

  const viewOptions = useMemo(
    () =>
      buildAllViewOptions(
        {
          all: spineCopy.viewAll,
          uploads: spineCopy.viewUploaded,
          generated: spineCopy.viewMade,
          liked: h.sections.liked,
          folders: h.sections.folders,
          deliverables: h.sections.deliverables,
        },
        availableSections,
      ),
    [
      availableSections,
      h.sections.deliverables,
      h.sections.folders,
      h.sections.liked,
      spineCopy.viewAll,
      spineCopy.viewMade,
      spineCopy.viewUploaded,
    ],
  );

  const handleScopeGone = useCallback(
    (message: string) => {
      onNotice(message);
      setOpenedScope(null);
      setActiveTab("by_project");
      setScopeQuery("");
      reloadOverviewOnce();
    },
    [onNotice, reloadOverviewOnce],
  );

  const handleMoved = useCallback(
    (_projectId: string | null, toast: string) => {
      onNotice(toast);
      setUnfiledSelecting(false);
      runRefreshPlan("move");
    },
    [onNotice, runRefreshPlan],
  );

  const handleDeleted = useCallback(
    (toast: string) => {
      onNotice(toast);
      runRefreshPlan("result_delete");
    },
    [onNotice, runRefreshPlan],
  );

  const openProjectScope = (projectId: string) => {
    onNotice(null);
    setSeedConsumed(true);
    setActiveTab("by_project");
    setOpenedScope({ kind: "project", brandProjectId: projectId });
    setScopeQuery("");
    setUnfiledSelecting(false);
    onMaterialsRoleChange?.("all");
  };

  const selectTab = (tabId: SpineHubTab) => {
    onNotice(null);
    setSeedConsumed(true);
    setActiveTab(tabId);
    setOpenedScope(null);
    setScopeQuery("");
    setUnfiledSelecting(false);
    if (tabId !== "brand_materials") onMaterialsRoleChange?.("all");
  };

  const openedProjectDeliverables = selectedProjectScope
    ? deliverables.filter((d) => d.projectId === selectedProjectScope.brandProjectId).length
    : 0;

  const viewControl = (
    <span className={s.selectWrap} data-active={allView !== "all" ? "" : undefined}>
      <select
        className={s.select}
        aria-label={spineCopy.viewLabel}
        value={allView}
        onChange={(e) => onAllViewChange?.(e.target.value as HubSection)}
        data-asset-hub-view={allView}
      >
        {viewOptions.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
    </span>
  );

  const seedPropsFor = (scope: BrandProjectFilesScope): SpineScopeSeed | undefined =>
    !seedConsumed && initialScopeSeed && seedScopeId === scopeMarker(scope) ? initialScopeSeed : undefined;

  const projectSeed = selectedProjectScope ? seedPropsFor(selectedProjectScope) : undefined;
  const materialsSeed = seedPropsFor(BRAND_MATERIALS_SCOPE);
  const unfiledSeed = seedPropsFor(UNFILED_SCOPE);
  const projectList = useMemo(() => selectableMoveProjects(overview.projects), [overview.projects]);
  const projectsSwitch = useMemo(
    () =>
      libraryProjectsSwitch(overview, activeFilter, organizationId, {
        active: spineCopy.viewActive,
        all: spineCopy.viewAll,
      }),
    [activeFilter, organizationId, overview, spineCopy.viewActive, spineCopy.viewAll],
  );
  const effectiveOpenedScope = activeTab === "by_project" && !showArchive ? selectedProjectScope : openedScope;
  const singleMoveInput = useMemo(
    () =>
      canMove && singleMove
        ? singleEntryMoveInput(
            singleMove.entry,
            resolveSingleMoveProjectId(singleMove.entry, singleMove.projectId, {
              activeTab,
              openedScope: effectiveOpenedScope,
              overview,
              initialProjectGroup,
            }),
            activeTab === "brand_materials",
          )
        : null,
    [canMove, singleMove, activeTab, effectiveOpenedScope, overview, initialProjectGroup],
  );

  const hasDeleteCap = canCreate ?? canMove;

  return (
    <>
      <section className={s.toolbar} aria-label={h.sectionsLabel}>
        <div className={s.segTrack} role="tablist" aria-label={h.sectionsLabel}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              className={s.segBtn}
              aria-selected={activeTab === tab.id}
              data-asset-hub-tab={tab.id}
              onClick={() => selectTab(tab.id)}
            >
              <span>{tab.label}</span>
              {typeof tab.count === "number" && tab.count > 0 && <span className={s.segNum}>{tab.count}</span>}
            </button>
          ))}
        </div>

        {activeTab === "by_project" && !showArchive ? (
          <div className={s.filters}>
            {projectsSwitch && (
              <div className={sp.switchTrack} role="group" aria-label={spineCopy.tabByProject} data-asset-hub-projects-switch="">
                {[projectsSwitch.active, projectsSwitch.all].map((item) => (
                  <a
                    key={item.key}
                    href={item.href}
                    className={sp.switchLink}
                    aria-current={item.current ? "page" : undefined}
                    data-projects-filter={item.key}
                  >
                    <span>{item.label}</span>
                    <span className={sp.switchNum}>{item.count}</span>
                  </a>
                ))}
              </div>
            )}
            <div className={s.searchWrap}>
              <input
                type="search"
                className={s.searchInput}
                aria-label={spineCopy.projectPickerSearch}
                placeholder={spineCopy.projectPickerSearch}
                title={spineCopy.projectPickerSearch}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-asset-hub-project-search=""
              />
              {query && (
                <button
                  type="button"
                  className={s.searchClear}
                  aria-label={h.clearSearch}
                  onClick={() => setQuery("")}
                >
                  ×
                </button>
              )}
            </div>
          </div>
        ) : activeTab === "all" && renderAllFilters ? (
          renderAllFilters(viewControl)
        ) : null}
      </section>

      {activeTab !== "all" && notice && (
        <p className={s.notice} role="status" aria-live="polite">
          {notice}
        </p>
      )}

      {activeTab !== "all" && loadFailed && (
        <div className={s.empty} role="alert">
          <p>{libraryCopy.loadFailed}</p>
          <button type="button" className={s.ghostBtn} onClick={onRetryLoad}>
            {libraryCopy.retry}
          </button>
        </div>
      )}

      {activeTab === "by_project" ? (
        showArchive ? (
          <ArchiveView
            organizationId={organizationId}
            locale={viewLocale}
            libraryCopy={libraryCopy}
            projectSpineCopy={projectSpineCopy}
            canOpenStudio={canOpenStudio}
            canCreate={hasDeleteCap}
            deliverables={deliverables}
            api={api}
            refreshNonce={scopeRefreshNonce}
            initialArchive={initialArchive}
            initialQuery={initialQuery}
          />
        ) : (
          <div className={sp.spine} data-asset-hub-spine="">
            {(pickerProjects.length > 0 || query.trim()) && (
              <section className={sp.projectPicker} data-asset-hub-project-picker="">
                {pickerProjects.length > 0 ? (
                  <div className={sp.projectPillList} role="group" aria-label={spineCopy.projectPickerLabel}>
                    {pickerProjects.map((group) => {
                      const isSelected =
                        selectedProjectScope?.brandProjectId.toLowerCase() === group.project.id.toLowerCase();
                      const count =
                        sumProjectCounts(group.counts) +
                        (group.project.origin === "team" ? (deliverableCounts.get(group.project.id) ?? 0) : 0);
                      const finished = isFinishedProjectGroup(group);
                      return (
                        <button
                          key={group.project.id}
                          type="button"
                          className={sp.projectPill}
                          aria-pressed={isSelected}
                          data-asset-hub-project-pick={group.project.id}
                          data-origin={group.project.origin}
                          data-finished={finished ? "" : undefined}
                          onClick={() => openProjectScope(group.project.id)}
                        >
                          <span className={sp.projectPillName}>{group.project.title}</span>
                          {group.project.origin === "team" && (
                            <span className={sp.projectPillTag}>{h.projects.team}</span>
                          )}
                          {finished && <span className={sp.projectPillTag}>{spineCopy.finishedMark}</span>}
                          {count > 0 && <span className={sp.projectPillNum}>{count}</span>}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className={sp.groupEmpty} data-asset-hub-project-no-match="">
                    {spineCopy.projectPickerNoMatch}
                  </p>
                )}
              </section>
            )}

            {selectedProjectScope ? (
              <ScopeView
                key={`project:${selectedProjectScope.brandProjectId}`}
                organizationId={organizationId}
                locale={viewLocale}
                scope={selectedProjectScope}
                overview={overview}
                libraryCopy={libraryCopy}
                projectSpineCopy={projectSpineCopy}
                studioCopy={studioCopy}
                filmMeta={filmMeta}
                canOpenStudio={canOpenStudio}
                canMove={canMove}
                canDelete={hasDeleteCap}
                hideBackButton={true}
                stateAssets={state?.assets}
                api={api}
                query={scopeQuery}
                onQueryChange={setScopeQuery}
                likedKeys={likedKeys}
                deliverableCount={openedProjectDeliverables}
                deliverables={deliverables}
                refreshNonce={scopeRefreshNonce}
                onScopeGone={handleScopeGone}
                onMoved={handleMoved}
                onDeleted={handleDeleted}
                filmHref={filmHref}
                renderTile={renderScopeTile}
                fallbackProjectGroup={initialProjectGroup}
                initialPage={projectSeed?.page}
                initialState={projectSeed?.state}
                initialKind={projectSeed?.kind}
                initialRole={projectSeed?.role}
                initialSelecting={projectSeed?.selecting}
                initialSelectedKeys={projectSeed?.selectedKeys}
              />
            ) : !query.trim() ? (
              <section className={s.empty} data-asset-hub-empty="by_project">
                <p>{spineCopy.projectPickerEmpty}</p>
                {emptyActions}
                {(materialsCounts.count > 0 || unfiledTotal > 0) && (
                  <div className={sp.projectEmptyQuick}>
                    {materialsCounts.count > 0 && (
                      <button
                        type="button"
                        className={s.ghostBtn}
                        onClick={() => selectTab("brand_materials")}
                        data-asset-hub-quick-materials=""
                      >
                        {`${spineCopy.tabMaterials} (${materialsCounts.count})`}
                      </button>
                    )}
                    {unfiledTotal > 0 && (
                      <button
                        type="button"
                        className={s.ghostBtn}
                        onClick={() => selectTab("unfiled")}
                        data-asset-hub-quick-unfiled=""
                      >
                        {`${projectSpineCopy.unfiled} (${unfiledTotal})`}
                      </button>
                    )}
                  </div>
                )}
              </section>
            ) : null}

            {(finishedSummary || (archiveCount > 0 && organizationId)) && (
              <div className={sp.pickerLinksRow}>
                {finishedSummary && (
                  <div className={sp.finishedFooter} data-asset-hub-finished-files={finishedSummary.count}>
                    <a className={sp.finishedLink} href={finishedSummary.href} data-asset-hub-finished-link="">
                      {fill(spineCopy.finishedFiles, { n: finishedSummary.count })}
                    </a>
                  </div>
                )}
                {archiveCount > 0 && organizationId && (
                  <div className={sp.finishedFooter} data-asset-hub-archive-count={archiveCount}>
                    <Link className={sp.finishedLink} href={brandArchiveHref(organizationId)} data-asset-hub-archive-link="">
                      {fill(spineCopy.archiveLink, { n: archiveCount })}
                    </Link>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      ) : activeTab === "brand_materials" ? (
        <ScopeView
          key="brand_materials"
          organizationId={organizationId}
          locale={viewLocale}
          scope={BRAND_MATERIALS_SCOPE}
          overview={overview}
          libraryCopy={libraryCopy}
          projectSpineCopy={projectSpineCopy}
          studioCopy={studioCopy}
          filmMeta={filmMeta}
          canOpenStudio={canOpenStudio}
          canMove={canMove}
          canDelete={hasDeleteCap}
          stateAssets={state?.assets}
          orgLogo={orgLogo}
          api={api}
          query={scopeQuery}
          onQueryChange={setScopeQuery}
          likedKeys={likedKeys}
          refreshNonce={scopeRefreshNonce}
          onScopeGone={handleScopeGone}
          onMoved={handleMoved}
          onDeleted={handleDeleted}
          onRoleFilterChange={onMaterialsRoleChange}
          filmHref={filmHref}
          renderTile={renderScopeTile}
          initialPage={materialsSeed?.page}
          initialState={materialsSeed?.state}
          initialKind={materialsSeed?.kind}
          initialRole={materialsSeed?.role}
          initialSelecting={materialsSeed?.selecting}
          initialSelectedKeys={materialsSeed?.selectedKeys}
        />
      ) : activeTab === "unfiled" ? (
        <ScopeView
          key="unfiled"
          organizationId={organizationId}
          locale={viewLocale}
          scope={UNFILED_SCOPE}
          overview={overview}
          libraryCopy={libraryCopy}
          projectSpineCopy={projectSpineCopy}
          studioCopy={studioCopy}
          filmMeta={filmMeta}
          canOpenStudio={canOpenStudio}
          canMove={canMove}
          canDelete={hasDeleteCap}
          stateAssets={state?.assets}
          api={api}
          query={scopeQuery}
          onQueryChange={setScopeQuery}
          likedKeys={likedKeys}
          unfiledSelecting={unfiledSelecting}
          refreshNonce={scopeRefreshNonce}
          onScopeGone={handleScopeGone}
          onMoved={handleMoved}
          onDeleted={handleDeleted}
          onStopSelecting={() => setUnfiledSelecting(false)}
          filmHref={filmHref}
          renderTile={renderScopeTile}
          initialPage={unfiledSeed?.page}
          initialState={unfiledSeed?.state}
          initialKind={unfiledSeed?.kind}
          initialRole={unfiledSeed?.role}
          initialSelecting={unfiledSeed?.selecting}
          initialSelectedKeys={unfiledSeed?.selectedKeys}
        />
      ) : renderAllBody ? (
        renderAllBody()
      ) : renderAllSection ? (
        renderAllSection(viewControl)
      ) : (
        allSection
      )}

      {canMove && singleMove && singleMoveInput && (
        <MoveToProjectDialog
          projects={projectList}
          currentScope={singleMoveInput.currentScope}
          jobIds={singleMoveInput.jobIds}
          assetIds={singleMoveInput.assetIds}
          filmIds={EMPTY_FILM_IDS}
          locale={viewLocale}
          copy={projectSpineCopy}
          onMove={api.moveToBrandProject}
          onMoved={(res) => {
            onCloseSingleMove?.();
            handleMoved(res.projectId, res.toast);
          }}
          onClose={() => onCloseSingleMove?.()}
          returnFocus={() => {
            if (typeof document === "undefined") return null;
            const selectors = singleMoveReturnSelectors(singleMove.entry.key);
            const menuBtn = document.querySelector<HTMLElement>(selectors.menu);
            if (menuBtn && (typeof menuBtn.getClientRects !== "function" || menuBtn.getClientRects().length > 0)) return menuBtn;
            return document.querySelector<HTMLElement>(selectors.open);
          }}
        />
      )}
    </>
  );
}
