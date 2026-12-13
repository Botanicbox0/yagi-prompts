import { AdminShell, OutcomeBanner, OpForm } from '@/components/admin/chrome';
import { AdminPageHeader, StatusPill, type AdminTone } from '@/components/admin/patterns';
import { PublicLink } from '@/components/admin/public-link';
import { QcBoardActions } from '@/components/admin/qc-board-actions';
import { QcFilterBar } from '@/components/admin/qc-filter-bar';
import { QcRunCard } from '@/components/admin/qc-run-card';
import { formatCount } from '@/lib/admin/format';
import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { personalEditSheetOpen } from '@/lib/flags';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { interpolate } from '@/lib/i18n/format';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { selfieLibrary, selfieLimit } from '@/lib/identity/selfie-service';
import {
  adminPromptInspectPath,
  adminPromptPath,
} from '@/lib/prompts/links';
import {
  qcBoardFilter,
  qcBoardHref,
  type QcBoardFilter,
  type QcTestableTemplate,
  type QcVerdict,
} from '@/lib/prompts/qc-types';
import {
  loadQcTestableTemplates,
  loadTemplateQcBoard,
  loadTemplateQcSummaryMap,
  type TemplateQcGroup,
} from '@/lib/prompts/qc-versions';
import {
  loadAutoQcBoardSummary,
  templateAutoQcEnabled,
  type AutoQcPipelineSummary,
} from '@/lib/prompts/auto-qc';
import type { PromptStatus } from '@/lib/prompts/schemas';

/**
 * `/admin/prompts/qc` — Staff `@yagiworkshop.xyz` template test QC board (TWINGS Design System v2.1
 * Admin Compact White UI).
 *
 * Splits templates by Medium (`전체 | 영상 | 이미지`) and Live (`전체 | 라이브 | 미게시`),
 * keeps New Test & External Import inside header-launched `<dialog>` modals, and pairs multi-shot
 * image outputs with a 1-click fullscreen slide lightbox directly on the board.
 */
export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

function one(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
}

function unlistedTone(status: PromptStatus): AdminTone {
  if (status === 'pending') return 'action';
  if (status === 'rejected') return 'fail';
  return 'hold';
}

function testHrefWithFilter(filter: QcBoardFilter, slug: string): string {
  const base = qcBoardHref(filter, {});
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}test=${encodeURIComponent(slug)}#qc-test-runner`;
}

export default async function TemplateQcBoardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const viewer = await requireAdmin();
  const [locale, params, sql] = await Promise.all([
    getLocaleFromHeaders(),
    searchParams,
    getSqlRunner(),
  ]);

  const dict = getDictionary(locale);
  const a = dict.admin;
  const c = dict.adminConsole;
  const qc = c.promptsQc;
  const filter = qcBoardFilter(params);
  const initialSlug = one(params, 'test') ?? null;

  const emptyAutoSummary: AutoQcPipelineSummary = {
    schemaReady: false,
    counts: { rendering: 0, awaitingAiReview: 0, aiReviewing: 0, needsHuman: 0, passed: 0, failed: 0 },
    subjects: [],
    byRenderId: new Map(),
    latestByPromptId: new Map(),
    visibleExampleByRenderId: new Map(),
  };

  const [board, testableTemplates, qcSummaryMap, selfieLib, autoSummary] =
    sql === null
      ? [
          null,
          [] as QcTestableTemplate[],
          new Map(),
          { items: [] as Array<{ id: string; label: string | null }> },
          emptyAutoSummary,
        ]
      : await Promise.all([
          loadTemplateQcBoard(sql, filter),
          loadQcTestableTemplates(sql, locale, dict),
          loadTemplateQcSummaryMap(sql),
          viewer.userId
            ? selfieLibrary(sql, viewer.userId, selfieLimit()).catch(() => ({
                items: [] as Array<{ id: string; label: string | null }>,
              }))
            : Promise.resolve({ items: [] as Array<{ id: string; label: string | null }> }),
          loadAutoQcBoardSummary(sql),
        ]);

  const e = dict.editSheet;
  const partsCopyBase = {
    heading: dict.templates.fixed.heading,
    styledHeading: dict.templates.fixed.styledHeading,
    lockedAll: e.lockedAll,
    locked: dict.templates.fixed.locked,
    styled: dict.templates.fixed.styled,
    photo: dict.templates.fixed.photo,
    choiceLabel: e.styleChoiceLabel,
    template: e.styleTemplate,
    mine: e.styleMine,
    templateNoteVideo: e.styleTemplateNote,
    templateNoteImage: e.styleTemplateNoteImage,
    mineHair: e.styleMineHair,
    mineMakeup: e.styleMineMakeup,
    overridden: e.styleOverridden,
    outfitPhoto: e.styleOutfitPhoto,
    outfitPhotoCta: e.styleOutfitPhotoCta,
    outfitAttached: e.styleOutfitAttached,
    tooLong: e.tooLong,
  };

  const originFilteredTemplates = testableTemplates.filter((t) => {
    if (filter.origin === 'internal') return t.source !== 'community';
    if (filter.origin === 'maker') return t.source === 'community';
    return true;
  });
  const mediumFilteredTemplates = originFilteredTemplates.filter(
    (t) => filter.medium === 'all' || t.medium === filter.medium,
  );
  const liveTemplatesTotal = mediumFilteredTemplates.filter((t) => t.status === 'published').length;
  const unlistedTemplatesTotal = mediumFilteredTemplates.length - liveTemplatesTotal;

  const liveGroups = board ? board.groups.filter((g) => g.status === 'published') : [];
  const unlistedGroups = board ? board.groups.filter((g) => g.status !== 'published') : [];

  const qLower = filter.query.trim().toLowerCase();
  const showUntested = filter.verdict === 'all' && filter.resolution === 'all';
  const untestedPool = showUntested
    ? mediumFilteredTemplates.filter(
        (t) =>
          !qcSummaryMap.has(t.id) &&
          (!qLower ||
            t.slug.toLowerCase().includes(qLower) ||
            t.title.toLowerCase().includes(qLower) ||
            (t.titleKo ?? '').toLowerCase().includes(qLower) ||
            (t.authorHandle ?? '').toLowerCase().includes(qLower)),
      )
    : [];
  const untestedLive = untestedPool.filter((t) => t.status === 'published');
  const untestedUnlisted = untestedPool.filter((t) => t.status !== 'published');

  const hasActiveFilters = Boolean(
    filter.origin !== 'all' ||
      filter.medium !== 'all' ||
      filter.live !== 'all' ||
      filter.verdict !== 'all' ||
      filter.resolution !== 'all' ||
      filter.sort !== 'latest' ||
      filter.includeFailed ||
      filter.query,
  );
  const visibleFailedRenderIds = board
    ? board.groups
        .flatMap((group) => group.runs)
        .filter((run) => run.status === 'failed')
        .map((run) => run.renderId)
    : [];

  const renderSection = (opts: {
    kind: 'live' | 'unlisted';
    heading: string;
    lede: string;
    groups: TemplateQcGroup[];
    untested: QcTestableTemplate[];
  }) => {
    const testedRunCount = opts.groups.reduce((sum, g) => sum + g.runs.length, 0);
    return (
      <section key={opts.kind} data-qc-section={opts.kind} className="mt-6">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--admin-line)] pb-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold tracking-tight text-[var(--admin-ink)]">
                {opts.heading}
              </h2>
              <span
                className="admin-pill"
                data-tone={opts.kind === 'live' ? 'done' : 'action'}
              >
                {interpolate(qc.count, { count: formatCount(testedRunCount, locale) })}
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--admin-muted)]">{opts.lede}</p>
          </div>
        </div>

        {opts.groups.length === 0 ? (
          <p className="rounded-[12px] border border-[var(--admin-line)] bg-white px-4 py-3.5 text-[13px] text-[var(--admin-muted)]">
            {qc.noSectionRuns}
          </p>
        ) : (
          <div className="flex flex-col gap-5">
            {opts.groups.map((group) => {
              const titleText = group.titleKo || group.title;
              const inspectHref = adminPromptInspectPath(group.promptId);
              const editHref = `${adminPromptPath(group.promptId)}${group.hasFailInCurrentVersion ? '?fromQc=1' : ''}`;
              const testHref = testHrefWithFilter(filter, group.slug);
              const isLive = group.status === 'published';
              const statusPillLabel = isLive
                ? `${qc.liveStatusPill} · v${group.currentVersion}`
                : `${interpolate(qc.unlistedStatusPill, {
                    status: a.statusLabels[group.status],
                  })} · v${group.currentVersion}`;

              return (
                <article
                  key={group.promptId}
                  data-qc-template={group.slug}
                  data-qc-template-live={isLive ? 'true' : 'false'}
                  className="overflow-visible rounded-[14px] bg-white shadow-[var(--admin-ring)]"
                >
                  <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--admin-line)] px-4 py-3.5 md:px-5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[15px] font-semibold tracking-tight text-[var(--admin-ink)]">
                          {titleText}
                        </h3>
                        <span
                          className="admin-pill"
                          data-qc-origin={group.source === 'community' ? 'maker' : 'internal'}
                          data-tone={group.source === 'community' ? 'action' : undefined}
                        >
                          {group.source === 'community'
                            ? group.authorHandle
                              ? `${qc.originBadgeMaker} · @${group.authorHandle}`
                              : qc.originBadgeMaker
                            : qc.originBadgeInternal}
                        </span>
                        <StatusPill tone={isLive ? 'done' : unlistedTone(group.status)}>
                          {statusPillLabel}
                        </StatusPill>
                        {group.qcStatus && group.qcStatus !== 'passed' ? (
                          <span
                            data-qc-gate-status={group.qcStatus}
                            className="inline-flex items-center"
                          >
                            <StatusPill
                              tone={
                                group.qcStatus === 'closed'
                                  ? 'fail'
                                  : group.qcStatus === 'needs_human'
                                    ? 'warn'
                                    : 'action'
                              }
                            >
                              {group.qcStatus === 'closed'
                                ? qc.qcGateClosed
                                : group.qcStatus === 'needs_human'
                                  ? qc.qcGateNeedsHuman
                                  : qc.qcGatePending}
                            </StatusPill>
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 font-mono text-[11.5px] text-[var(--admin-muted)]">
                        {group.slug} · {a.templateMedia[group.medium]}
                        {group.engine ? ` · ${group.engine}` : ''} ·{' '}
                        {interpolate(qc.count, {
                          count: formatCount(group.runs.length, locale),
                        })}
                      </p>
                      {group.qcStatus === 'closed' && group.qcClosedReason ? (
                        <p
                          data-qc-closed-reason={group.slug}
                          className="mt-1 text-[12px] text-[var(--op-danger-ink)]"
                        >
                          {qc.qcClosedReasonBadge}: {group.qcClosedReason}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {group.qcStatus === 'closed' && group.status === 'archived' ? (
                        <OpForm
                          op="prompt.qcReopen"
                          back={qcBoardHref(filter, {})}
                          className="inline-flex"
                        >
                          <input type="hidden" name="promptId" value={group.promptId} />
                          <button
                            type="submit"
                            data-qc-reopen={group.slug}
                            data-size="sm"
                            className="admin-btn admin-btn-primary"
                          >
                            {qc.qcReopenLabel}
                          </button>
                        </OpForm>
                      ) : null}
                      {autoSummary.schemaReady && autoSummary.subjects.length > 0 ? (
                        <OpForm
                          op="prompt.autoQcRun"
                          back={qcBoardHref(filter, {})}
                          className="inline-flex items-center gap-1"
                        >
                          <input type="hidden" name="promptId" value={group.promptId} />
                          <select
                            name="subjectSlug"
                            aria-label={qc.autoQcSubjectAuto}
                            defaultValue=""
                            className="h-[30px] rounded-[8px] border border-[var(--admin-line-strong)] bg-white px-2 text-[12px] text-[var(--admin-body)]"
                          >
                            <option value="">{qc.autoQcSubjectAuto}</option>
                            {autoSummary.subjects.map((sub) => (
                              <option key={sub.id} value={sub.slug}>
                                {locale === 'ko' ? sub.labelKo : sub.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="submit"
                            data-qc-auto-run={group.slug}
                            data-size="sm"
                            className="admin-btn"
                          >
                            {qc.autoQcTriggerLabel}
                          </button>
                        </OpForm>
                      ) : null}
                      {group.hasFailInCurrentVersion ? (
                        <a
                          href={editHref}
                          data-qc-revise={group.slug}
                          data-size="sm"
                          className="admin-btn"
                        >
                          {interpolate(qc.reviseToNext, { next: group.currentVersion + 1 })}
                        </a>
                      ) : (
                        <a
                          href={testHref}
                          data-size="sm"
                          className="admin-btn"
                        >
                          {qc.testHere}
                        </a>
                      )}
                      <a
                        href={inspectHref}
                        data-qc-inspect={group.slug}
                        data-size="sm"
                        data-variant="ghost"
                        className="admin-btn"
                      >
                        {qc.openInspector}
                      </a>
                      <details className="relative">
                        <summary data-size="sm" data-variant="ghost" className="admin-btn list-none">
                          {qc.actionsMenu}
                        </summary>
                        <div className="absolute right-0 z-20 mt-1.5 flex min-w-[180px] flex-col rounded-[12px] border border-[var(--admin-line-strong)] bg-white p-1.5 shadow-lg">
                          {group.hasFailInCurrentVersion ? (
                            <a
                              href={testHref}
                              className="rounded-[8px] px-2.5 py-1.5 text-[12.5px] text-[var(--admin-ink)] hover:bg-[var(--admin-wash)]"
                            >
                              {qc.testHere}
                            </a>
                          ) : (
                            <a
                              href={editHref}
                              data-qc-edit={group.slug}
                              className="rounded-[8px] px-2.5 py-1.5 text-[12.5px] text-[var(--admin-ink)] hover:bg-[var(--admin-wash)]"
                            >
                              {qc.openEditor}
                            </a>
                          )}
                          <PublicLink
                            href={`/renders/preview/${encodeURIComponent(group.slug)}`}
                            className="rounded-[8px] px-2.5 py-1.5 text-[12.5px] text-[var(--admin-ink)] hover:bg-[var(--admin-wash)]"
                          >
                            {qc.runStaffTest}
                          </PublicLink>
                        </div>
                      </details>
                    </div>
                  </header>

                  <div className="divide-y divide-[var(--admin-line)]">
                    {group.runs.slice(0, 1).map((run) => (
                      <QcRunCard
                        key={run.renderId}
                        run={run}
                        promptId={group.promptId}
                        autoJob={autoSummary.byRenderId.get(run.renderId) ?? null}
                        publicExampleVisible={autoSummary.visibleExampleByRenderId.get(run.renderId) ?? null}
                        templateTitle={titleText}
                        templateStatus={group.status}
                        currentVersion={group.currentVersion}
                        templateVideoUrl={group.templateVideoUrl}
                        templatePosterUrl={group.templatePosterUrl}
                        templateGalleryUrls={group.templateGalleryUrls}
                        compactHeader
                        allowDeleteFailed={filter.includeFailed && run.status === 'failed'}
                        locale={locale}
                        dict={dict}
                        backUrl={qcBoardHref(filter, {})}
                        op="prompt.qcReview"
                      />
                    ))}
                    {group.runs.length > 1 ? (
                      <details
                        data-qc-older-runs={group.slug}
                        open={
                          filter.includeFailed &&
                          group.runs.slice(1).some((item) => item.status === 'failed')
                        }
                        className="bg-[var(--admin-canvas)]"
                      >
                        <summary className="cursor-pointer list-none px-4 py-2.5 text-[12px] font-medium text-[var(--admin-muted)] hover:text-[var(--admin-ink)] md:px-5">
                          {interpolate(qc.olderRunsToggle, {
                            count: formatCount(group.runs.length - 1, locale),
                          })}
                        </summary>
                        <div className="divide-y divide-[var(--admin-line)] border-t border-[var(--admin-line)]">
                          {group.runs.slice(1).map((run) => (
                            <QcRunCard
                              key={run.renderId}
                              run={run}
                              promptId={group.promptId}
                              autoJob={autoSummary.byRenderId.get(run.renderId) ?? null}
                              publicExampleVisible={autoSummary.visibleExampleByRenderId.get(run.renderId) ?? null}
                              templateTitle={titleText}
                              templateStatus={group.status}
                              currentVersion={group.currentVersion}
                              templateVideoUrl={group.templateVideoUrl}
                              templatePosterUrl={group.templatePosterUrl}
                              templateGalleryUrls={group.templateGalleryUrls}
                              compactHeader
                              allowDeleteFailed={filter.includeFailed && run.status === 'failed'}
                              locale={locale}
                              dict={dict}
                              backUrl={qcBoardHref(filter, {})}
                              op="prompt.qcReview"
                            />
                          ))}
                        </div>
                      </details>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {opts.untested.length > 0 ? (
          <details
            data-qc-untested-section={opts.kind}
            open={opts.groups.length === 0}
            className="mt-4 rounded-[14px] border border-[var(--admin-line)] bg-white p-4 shadow-[var(--admin-ring)]"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[13.5px] font-semibold text-[var(--admin-ink)]">
              <span>
                {qc.untestedHeading} ({formatCount(opts.untested.length, locale)})
              </span>
              <span className="text-[12px] font-normal text-[var(--admin-muted)]">
                {qc.actionsMenu}
              </span>
            </summary>
            <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2.5 border-t border-[var(--admin-line)] pt-3 md:grid-cols-2">
              {opts.untested.map((item) => {
                const titleText = item.titleKo || item.title;
                const isLive = item.status === 'published';
                return (
                  <div
                    key={item.id}
                    data-qc-untested-template={item.slug}
                    className="flex min-w-0 flex-col items-stretch gap-2.5 rounded-[10px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      {item.templatePosterUrl ? (
                        <img
                          src={item.templatePosterUrl}
                          alt={titleText}
                          className="h-10 w-10 shrink-0 rounded-[6px] bg-[#09090b] object-cover"
                        />
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="truncate text-[13px] font-semibold text-[var(--admin-ink)]">
                            {titleText}
                          </span>
                          <span
                            className="admin-pill"
                            data-qc-origin={item.source === 'community' ? 'maker' : 'internal'}
                            data-tone={item.source === 'community' ? 'action' : undefined}
                          >
                            {item.source === 'community'
                              ? item.authorHandle
                                ? `${qc.originBadgeMaker} · @${item.authorHandle}`
                                : qc.originBadgeMaker
                              : qc.originBadgeInternal}
                          </span>
                          {!isLive ? (
                            <span
                              className="admin-pill"
                              data-tone={unlistedTone(item.status)}
                            >
                              {interpolate(qc.unlistedStatusPill, {
                                status: a.statusLabels[item.status],
                              })}
                              {` · v${item.currentVersion}`}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--admin-muted)]">
                          {item.slug} · v{item.currentVersion} · {a.templateMedia[item.medium]}
                          {item.engine ? ` · ${item.engine}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <a
                        href={testHrefWithFilter(filter, item.slug)}
                        data-size="sm"
                        className="admin-btn"
                      >
                        {qc.testHere}
                      </a>
                      <a
                        href={adminPromptInspectPath(item.id)}
                        data-size="sm"
                        data-variant="ghost"
                        className="admin-btn"
                      >
                        {qc.openInspector}
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </details>
        ) : null}
      </section>
    );
  };

  return (
    <AdminShell dict={a} locale={locale} active="promptsQc">
      <AdminPageHeader
        title={c.nav.promptsQc}
        {...(board
          ? {
              count: formatCount(board.totalRuns, locale),
              countLabel: interpolate(qc.count, { count: formatCount(board.totalRuns, locale) }),
            }
          : {})}
        actions={
          <QcBoardActions
            navPromptsLabel={a.navPrompts}
            runnerProps={{
              templates: testableTemplates,
              savedSelfies: selfieLib.items.map((item) => ({ id: item.id, label: item.label })),
              initialSlug,
              locale,
              editSheet: personalEditSheetOpen() ? dict.editSheet : null,
              lockCopy: dict.editSheet,
              castCopy: dict.cast.photo,
              partsCopyBase,
              statusLabels: a.statusLabels,
              copy: qc,
              textInputsCopy: {
                latinHint: dict.studio.textInputLatinHint,
                shortHint: dict.studio.textInputShortHint,
                needRequired: dict.studio.textInputNeedRequired,
                invalidLatin: dict.studio.textInputInvalidLatin,
                tooLong: dict.studio.textInputTooLong,
                unsafe: dict.studio.textInputUnsafe,
              },
            }}
          />
        }
      />

      <OutcomeBanner
        dict={a}
        {...(one(params, 'ok') ? { ok: one(params, 'ok')! } : {})}
        {...(one(params, 'err') ? { err: one(params, 'err')! } : {})}
        {...(one(params, 'detail') ? { detail: one(params, 'detail')! } : {})}
      />

      {board === null ? (
        <p role="status" className="admin-notice">
          {dict.adminWorkflow.unavailable}
        </p>
      ) : (
        <section className="admin-section" data-prompt-qc-board aria-label={qc.title}>
          <div
            data-qc-kpi-bar
            className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[14px] border border-[var(--admin-line)] bg-white px-4 py-2.5 text-[12.5px] shadow-[var(--admin-ring)]"
          >
            <a
              href={qcBoardHref(filter, { live: 'live', verdict: 'all' })}
              className={`inline-flex items-center gap-1.5 font-medium tabular-nums transition hover:text-[var(--admin-ink)] ${
                filter.live === 'live' ? 'text-[var(--admin-ink)] underline underline-offset-4' : 'text-[var(--admin-muted)]'
              }`}
            >
              <span>{qc.summaryLiveTemplates}</span>
              <strong className="text-[var(--admin-ink)]">{formatCount(liveTemplatesTotal, locale)}</strong>
            </a>
            <span aria-hidden="true" className="text-[var(--admin-line-strong)]">·</span>
            <a
              href={qcBoardHref(filter, { live: 'unlisted', verdict: 'all' })}
              className={`inline-flex items-center gap-1.5 font-medium tabular-nums transition hover:text-[var(--admin-ink)] ${
                filter.live === 'unlisted' ? 'text-[var(--admin-ink)] underline underline-offset-4' : 'text-[var(--admin-muted)]'
              }`}
            >
              <span>{qc.summaryUnlistedTemplates}</span>
              <strong className="text-[var(--admin-ink)]">{formatCount(unlistedTemplatesTotal, locale)}</strong>
            </a>
            <span aria-hidden="true" className="text-[var(--admin-line-strong)]">·</span>
            <a
              href={qcBoardHref(filter, { verdict: 'all' })}
              className={`inline-flex items-center gap-1.5 font-medium tabular-nums transition hover:text-[var(--admin-ink)] ${
                filter.verdict === 'all' ? 'text-[var(--admin-ink)] underline underline-offset-4' : 'text-[var(--admin-muted)]'
              }`}
            >
              <span>{qc.summaryRuns}</span>
              <strong className="text-[var(--admin-ink)]">{formatCount(board.counts.all, locale)}</strong>
            </a>
            <span aria-hidden="true" className="text-[var(--admin-line-strong)]">·</span>
            <a
              href={qcBoardHref(filter, { verdict: 'unreviewed' })}
              className={`inline-flex items-center gap-1.5 font-medium tabular-nums transition hover:text-[var(--admin-ink)] ${
                filter.verdict === 'unreviewed' ? 'text-[var(--admin-ink)] underline underline-offset-4' : 'text-[var(--admin-muted)]'
              }`}
            >
              <span>{qc.summaryUnreviewed}</span>
              <strong
                className={
                  board.counts.unreviewed > 0
                    ? 'text-[var(--admin-accent-text)]'
                    : 'text-[var(--admin-ink)]'
                }
              >
                {formatCount(board.counts.unreviewed, locale)}
              </strong>
            </a>
            <span aria-hidden="true" className="text-[var(--admin-line-strong)]">·</span>
            <a
              href={qcBoardHref(filter, { verdict: 'fail' })}
              className={`inline-flex items-center gap-1.5 font-medium tabular-nums transition hover:text-[var(--admin-ink)] ${
                filter.verdict === 'fail' ? 'text-[var(--admin-ink)] underline underline-offset-4' : 'text-[var(--admin-muted)]'
              }`}
            >
              <span>{qc.summaryFailed}</span>
              <strong
                className={
                  board.counts.fail > 0
                    ? 'rounded-full bg-[var(--admin-ink)] px-2 py-0.5 text-[11.5px] text-white'
                    : 'text-[var(--admin-ink)]'
                }
              >
                {formatCount(board.counts.fail, locale)}
              </strong>
            </a>
            <span aria-hidden="true" className="text-[var(--admin-line-strong)]">·</span>
            <a
              href={qcBoardHref(filter, { verdict: 'pass' })}
              className={`inline-flex items-center gap-1.5 font-medium tabular-nums transition hover:text-[var(--admin-ink)] ${
                filter.verdict === 'pass' ? 'text-[var(--admin-ink)] underline underline-offset-4' : 'text-[var(--admin-muted)]'
              }`}
            >
              <span>{qc.summaryPassed}</span>
              <strong className="text-[var(--admin-ink)]">{formatCount(board.counts.pass, locale)}</strong>
            </a>
          </div>

          {autoSummary.schemaReady ? (
            <div
              data-qc-auto-strip
              className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[14px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] px-4 py-2.5 text-[12px]"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold text-[var(--admin-ink)]">{qc.autoQcHeading}</span>
                <span className="admin-pill" data-tone={autoSummary.subjects.length > 0 ? 'progress' : 'hold'}>
                  {autoSummary.subjects.length > 0
                    ? interpolate(qc.autoQcSubjectsCount, {
                        count: formatCount(autoSummary.subjects.length, locale),
                      })
                    : qc.autoQcNoSubjects}
                </span>
                {!templateAutoQcEnabled() ? (
                  <span className="text-[11.5px] text-[var(--admin-muted)]">{qc.autoQcDisabledHint}</span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--admin-body)] tabular-nums">
                <span>
                  {interpolate(qc.autoQcCountsRendering, {
                    count: formatCount(autoSummary.counts.rendering, locale),
                  })}
                </span>
                <span aria-hidden="true" className="text-[var(--admin-line-strong)]">·</span>
                <span>
                  {interpolate(qc.autoQcCountsAwaiting, {
                    count: formatCount(autoSummary.counts.awaitingAiReview + autoSummary.counts.aiReviewing, locale),
                  })}
                </span>
                <span aria-hidden="true" className="text-[var(--admin-line-strong)]">·</span>
                <span>
                  {interpolate(qc.autoQcCountsNeedsHuman, {
                    count: formatCount(autoSummary.counts.needsHuman, locale),
                  })}
                </span>
                <span aria-hidden="true" className="text-[var(--admin-line-strong)]">·</span>
                <span>
                  {interpolate(qc.autoQcCountsPassed, {
                    count: formatCount(autoSummary.counts.passed, locale),
                  })}
                </span>
              </div>
            </div>
          ) : null}

          <QcFilterBar
            filter={filter}
            originCounts={board.originCounts}
            mediumTemplateCounts={board.mediumTemplateCounts}
            liveCounts={board.liveCounts}
            failedCount={board.failedCount}
            failedRenderIds={visibleFailedRenderIds}
            hasActiveFilters={hasActiveFilters}
            copy={{
              originFilter: qc.originFilter,
              originFilters: qc.originFilters,
              mediumFilter: qc.mediumFilter,
              mediumFilters: qc.mediumFilters,
              liveFilter: qc.liveFilter,
              liveFilters: qc.liveFilters,
              verdictFilter: qc.verdictFilter,
              verdicts: qc.verdicts,
              resolutionFilter: qc.resolutionFilter,
              resolutions: {
                all: qc.resolutions.all,
                '480p': qc.resolutions['480p'],
                '720p': qc.resolutions['720p'],
                '1080p': qc.resolutions['1080p'],
              },
              sortFilter: qc.sortFilter,
              sortOptions: qc.sortOptions,
              searchPlaceholder: qc.searchPlaceholder,
              filterApply: qc.filterApply,
              filterReset: qc.filterReset,
              searchLabel: c.list.search,
              showFailedToggle: qc.showFailedToggle,
              hideFailedToggle: qc.hideFailedToggle,
              hideFailedToggleEmpty: qc.hideFailedToggleEmpty,
              purgeFailedRuns: qc.purgeFailedRuns,
              purgingFailedRuns: qc.purgingFailedRuns,
              purgeFailedConfirm: qc.purgeFailedConfirm,
              purgeFailedError: qc.purgeFailedError,
            }}
          />

          {filter.live === 'live' ? (
            renderSection({
              kind: 'live',
              heading: qc.liveSectionHeading,
              lede: qc.liveSectionLede,
              groups: liveGroups,
              untested: untestedLive,
            })
          ) : filter.live === 'unlisted' ? (
            renderSection({
              kind: 'unlisted',
              heading: qc.unlistedSectionHeading,
              lede: qc.unlistedSectionLede,
              groups: unlistedGroups,
              untested: untestedUnlisted,
            })
          ) : (
            <>
              {renderSection({
                kind: 'live',
                heading: qc.liveSectionHeading,
                lede: qc.liveSectionLede,
                groups: liveGroups,
                untested: untestedLive,
              })}
              {renderSection({
                kind: 'unlisted',
                heading: qc.unlistedSectionHeading,
                lede: qc.unlistedSectionLede,
                groups: unlistedGroups,
                untested: untestedUnlisted,
              })}
            </>
          )}
        </section>
      )}
    </AdminShell>
  );
}
