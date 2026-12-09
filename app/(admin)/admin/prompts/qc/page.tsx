import { QcExternalImportPanel } from '@/components/admin/qc-external-import';
import { QcRunCard } from '@/components/admin/qc-run-card';
import { QcTestRunner } from '@/components/admin/qc-test-runner';
import { AdminShell, OutcomeBanner } from '@/components/admin/chrome';
import {
  AdminPageHeader,
  FilterPills,
  MetricStrip,
  StatusPill,
  type AdminTone,
} from '@/components/admin/patterns';
import { PublicLink } from '@/components/admin/public-link';
import { formatCount } from '@/lib/admin/format';
import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { personalEditSheetOpen } from '@/lib/flags';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { interpolate } from '@/lib/i18n/format';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { selfieLibrary, selfieLimit } from '@/lib/identity/selfie-service';
import {
  ADMIN_PROMPTS_PATH,
  ADMIN_PROMPTS_QC_PATH,
  adminPromptInspectPath,
  adminPromptPath,
} from '@/lib/prompts/links';
import {
  QC_BOARD_LIVE_FILTERS,
  QC_BOARD_RESOLUTION_FILTERS,
  QC_BOARD_VERDICT_FILTERS,
  loadQcTestableTemplates,
  loadTemplateQcBoard,
  loadTemplateQcSummaryMap,
  qcBoardFilter,
  qcBoardHref,
  type QcBoardFilter,
  type QcTestableTemplate,
  type QcVerdict,
  type TemplateQcGroup,
} from '@/lib/prompts/qc-versions';
import type { PromptStatus } from '@/lib/prompts/schemas';

/**
 * `/admin/prompts/qc` — Staff `@yagiworkshop.xyz` template test QC board.
 *
 * Splits templates and runs between Live (`published`) and Not-live (`pending` / `archived` /
 * `rejected`), distinguishes active-version tests from prior-version tests, displays full inputs
 * (face photo, outfit/prop/scene reference slots, custom prompt edits) alongside a 2-way comparison
 * against the TWINGS template original, and supports both inline runs and chat/external imports.
 */
export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

function one(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
}

function verdictTone(verdict: QcVerdict | null): AdminTone {
  if (verdict === 'pass') return 'done';
  if (verdict === 'fail') return 'fail';
  if (verdict === 'hold') return 'hold';
  return 'progress';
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

  const [board, testableTemplates, qcSummaryMap, selfieLib] =
    sql === null
      ? [
          null,
          [] as QcTestableTemplate[],
          new Map(),
          { items: [] as Array<{ id: string; label: string | null }> },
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
        ]);

  const verdictLabel = (verdict: QcVerdict | null): string =>
    verdict ? qc.verdicts[verdict] : qc.verdicts.unreviewed;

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

  const liveTemplatesTotal = testableTemplates.filter((t) => t.status === 'published').length;
  const unlistedTemplatesTotal = testableTemplates.length - liveTemplatesTotal;

  const liveGroups = board ? board.groups.filter((g) => g.status === 'published') : [];
  const unlistedGroups = board ? board.groups.filter((g) => g.status !== 'published') : [];

  const qLower = filter.query.trim().toLowerCase();
  const showUntested = filter.verdict === 'all' && filter.resolution === 'all';
  const untestedPool = showUntested
    ? testableTemplates.filter(
        (t) =>
          !qcSummaryMap.has(t.id) &&
          (!qLower ||
            t.slug.toLowerCase().includes(qLower) ||
            t.title.toLowerCase().includes(qLower) ||
            (t.titleKo ?? '').toLowerCase().includes(qLower)),
      )
    : [];
  const untestedLive = untestedPool.filter((t) => t.status === 'published');
  const untestedUnlisted = untestedPool.filter((t) => t.status !== 'published');

  const renderSection = (opts: {
    kind: 'live' | 'unlisted';
    heading: string;
    lede: string;
    groups: TemplateQcGroup[];
    untested: QcTestableTemplate[];
  }) => {
    const testedRunCount = opts.groups.reduce((sum, g) => sum + g.runs.length, 0);
    return (
      <section key={opts.kind} data-qc-section={opts.kind} className="mt-7">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-hairline pb-2.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-semibold tracking-tight">{opts.heading}</h2>
              <span
                className="admin-pill"
                data-tone={opts.kind === 'live' ? 'done' : 'action'}
              >
                {interpolate(qc.count, { count: formatCount(testedRunCount, locale) })}
              </span>
            </div>
            <p className="mt-0.5 text-[12.5px] opacity-70">{opts.lede}</p>
          </div>
        </div>

        {opts.groups.length === 0 ? (
          <p className="rounded-[12px] border border-hairline bg-white px-4 py-4 text-[13px] opacity-70">
            {qc.noSectionRuns}
          </p>
        ) : (
          <div className="flex flex-col gap-6">
            {opts.groups.map((group) => {
              const titleText = group.titleKo || group.title;
              const inspectHref = adminPromptInspectPath(group.promptId);
              const editHref = `${adminPromptPath(group.promptId)}${group.hasFailInCurrentVersion ? '?fromQc=1' : ''}`;
              const isLive = group.status === 'published';
              return (
                <article
                  key={group.promptId}
                  data-qc-template={group.slug}
                  data-qc-template-live={isLive ? 'true' : 'false'}
                  className="overflow-hidden rounded-[14px] bg-white shadow-[var(--admin-ring)]"
                >
                  <header className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[16px] font-semibold tracking-tight">{titleText}</h3>
                        <span className="admin-pill" data-tone="progress">
                          {interpolate(qc.currentVersionChip, { version: group.currentVersion })}
                        </span>
                        <StatusPill tone={isLive ? 'done' : unlistedTone(group.status)}>
                          {isLive
                            ? qc.liveStatusPill
                            : interpolate(qc.unlistedStatusPill, {
                                status: a.statusLabels[group.status],
                              })}
                        </StatusPill>
                        <StatusPill tone={verdictTone(group.latestVerdict)}>
                          {verdictLabel(group.latestVerdict)}
                        </StatusPill>
                      </div>
                      <p className="mt-1 font-mono text-[12px] opacity-65">
                        {group.slug} · {a.templateMedia[group.medium]}
                        {group.engine ? ` · ${group.engine}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a href={testHrefWithFilter(filter, group.slug)} className="admin-btn">
                        {qc.testHere}
                      </a>
                      <a href={inspectHref} data-qc-inspect={group.slug} className="admin-btn">
                        {qc.openInspector}
                      </a>
                      <PublicLink
                        href={`/renders/preview/${encodeURIComponent(group.slug)}`}
                        className="admin-btn"
                      >
                        {qc.runStaffTest}
                      </PublicLink>
                      {group.hasFailInCurrentVersion ? (
                        <a
                          href={editHref}
                          data-qc-revise={group.slug}
                          className="admin-btn admin-btn-primary"
                        >
                          {interpolate(qc.reviseToNext, { next: group.currentVersion + 1 })}
                        </a>
                      ) : (
                        <a href={editHref} data-qc-edit={group.slug} className="admin-btn">
                          {qc.openEditor}
                        </a>
                      )}
                    </div>
                  </header>

                  <div className="divide-y divide-hairline">
                    {group.runs.map((run) => (
                      <QcRunCard
                        key={run.renderId}
                        run={run}
                        templateTitle={titleText}
                        templateStatus={group.status}
                        currentVersion={group.currentVersion}
                        templateVideoUrl={group.templateVideoUrl}
                        templatePosterUrl={group.templatePosterUrl}
                        locale={locale}
                        dict={dict}
                        backUrl={qcBoardHref(filter, {})}
                        op="prompt.qcReview"
                      />
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {opts.untested.length > 0 ? (
          <div
            data-qc-untested-section={opts.kind}
            className="mt-4 rounded-[14px] border border-hairline bg-white p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-[13.5px] font-semibold">
                {qc.untestedHeading} ({formatCount(opts.untested.length, locale)})
              </h3>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {opts.untested.map((item) => {
                const titleText = item.titleKo || item.title;
                const isLive = item.status === 'published';
                return (
                  <div
                    key={item.id}
                    data-qc-untested-template={item.slug}
                    className="flex items-center justify-between gap-3 rounded-[10px] border border-hairline bg-[var(--admin-wash)] p-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {item.templatePosterUrl ? (
                        <img
                          src={item.templatePosterUrl}
                          alt={titleText}
                          className="h-12 w-12 shrink-0 rounded-[6px] bg-black object-cover"
                        />
                      ) : null}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-[13px] font-semibold">{titleText}</span>
                          <span
                            className="admin-pill"
                            data-tone={isLive ? 'done' : unlistedTone(item.status)}
                          >
                            {isLive
                              ? qc.liveStatusPill
                              : interpolate(qc.unlistedStatusPill, {
                                  status: a.statusLabels[item.status],
                                })}
                            {` · v${item.currentVersion}`}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[11px] opacity-65">
                          {item.slug} · {a.templateMedia[item.medium]}
                          {item.engine ? ` · ${item.engine}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <a href={testHrefWithFilter(filter, item.slug)} className="admin-btn text-[12px]">
                        {qc.testHere}
                      </a>
                      <a href={adminPromptInspectPath(item.id)} className="admin-btn text-[12px]">
                        {qc.openInspector}
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </section>
    );
  };

  return (
    <AdminShell dict={a} locale={locale} active="promptsQc">
      <AdminPageHeader
        back={{ href: ADMIN_PROMPTS_PATH, label: a.backToPrompts }}
        eyebrow={qc.eyebrow}
        title={qc.title}
        {...(board
          ? {
              count: formatCount(board.totalRuns, locale),
              countLabel: interpolate(qc.count, { count: formatCount(board.totalRuns, locale) }),
            }
          : {})}
        lede={qc.lede}
        actions={
          <a href={ADMIN_PROMPTS_PATH} className="admin-btn">
            {a.navPrompts}
          </a>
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
          <MetricStrip
            label={qc.title}
            items={[
              {
                key: 'live',
                label: qc.summaryLiveTemplates,
                value: formatCount(liveTemplatesTotal, locale),
                tone: 'done',
              },
              {
                key: 'unlisted',
                label: qc.summaryUnlistedTemplates,
                value: formatCount(unlistedTemplatesTotal, locale),
                tone: unlistedTemplatesTotal > 0 ? 'action' : undefined,
              },
              {
                key: 'runs',
                label: qc.summaryRuns,
                value: formatCount(board.counts.all, locale),
              },
              {
                key: 'unreviewed',
                label: qc.summaryUnreviewed,
                value: formatCount(board.counts.unreviewed, locale),
                tone: board.counts.unreviewed > 0 ? 'action' : undefined,
              },
              {
                key: 'fail',
                label: qc.summaryFailed,
                value: formatCount(board.counts.fail, locale),
                tone: board.counts.fail > 0 ? 'fail' : undefined,
              },
              {
                key: 'pass',
                label: qc.summaryPassed,
                value: formatCount(board.counts.pass, locale),
                tone: 'done',
              },
            ]}
          />

          <QcTestRunner
            templates={testableTemplates}
            savedSelfies={selfieLib.items.map((item) => ({ id: item.id, label: item.label }))}
            initialSlug={initialSlug}
            locale={locale}
            editSheet={personalEditSheetOpen() ? dict.editSheet : null}
            lockCopy={dict.editSheet}
            castCopy={dict.cast.photo}
            partsCopyBase={partsCopyBase}
            statusLabels={a.statusLabels}
            copy={qc}
          />

          <QcExternalImportPanel
            templates={testableTemplates}
            locale={locale}
            statusLabels={a.statusLabels}
            copy={qc}
          />

          <div className="admin-toolbar mt-6">
            <FilterPills
              label={qc.liveFilter}
              pills={QC_BOARD_LIVE_FILTERS.map((key) => ({
                key: `live-${key}`,
                label: qc.liveFilters[key],
                href: qcBoardHref(filter, { live: key }),
                count: formatCount(board.liveCounts[key], locale),
                current: filter.live === key,
              }))}
            />

            <FilterPills
              label={qc.verdictFilter}
              pills={QC_BOARD_VERDICT_FILTERS.map((key) => ({
                key,
                label: qc.verdicts[key],
                href: qcBoardHref(filter, { verdict: key }),
                count: formatCount(board.counts[key], locale),
                current: filter.verdict === key,
              }))}
            />

            <FilterPills
              label={qc.resolutionFilter}
              pills={QC_BOARD_RESOLUTION_FILTERS.map((key) => ({
                key: `res-${key}`,
                label: qc.resolutions[key],
                href: qcBoardHref(filter, { resolution: key }),
                current: filter.resolution === key,
              }))}
            />

            <form method="get" action={ADMIN_PROMPTS_QC_PATH} className="admin-search" role="search">
              {filter.live !== 'all' && <input type="hidden" name="live" value={filter.live} />}
              {filter.verdict !== 'all' && <input type="hidden" name="verdict" value={filter.verdict} />}
              {filter.resolution !== 'all' && <input type="hidden" name="resolution" value={filter.resolution} />}
              <input
                type="search"
                name="q"
                defaultValue={filter.query}
                placeholder={qc.searchPlaceholder}
                aria-label={c.list.search}
              />
              <button type="submit" className="admin-btn">
                {c.list.find}
              </button>
              {filter.query ? (
                <a href={qcBoardHref(filter, { query: '' })} className="admin-btn">
                  {c.list.clear}
                </a>
              ) : null}
            </form>
          </div>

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
