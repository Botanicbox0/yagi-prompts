import { QcTestRunner } from '@/components/admin/qc-test-runner';
import { QcVideoCompare } from '@/components/admin/qc-video-compare';
import { AdminShell, OpForm, OutcomeBanner } from '@/components/admin/chrome';
import {
  AdminPageHeader,
  FilterPills,
  MetricStrip,
  StatusPill,
  type AdminTone,
} from '@/components/admin/patterns';
import { PublicLink } from '@/components/admin/public-link';
import { formatAdminTime, formatCount, formatUsd, shortId } from '@/lib/admin/format';
import { renderTone } from '@/lib/admin/render-board';
import { adminRenderMediaHref } from '@/lib/admin/render-media';
import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { personalEditSheetOpen } from '@/lib/flags';
import { getDictionary, type Dictionary } from '@/lib/i18n/dictionaries';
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
  QC_BOARD_RESOLUTION_FILTERS,
  QC_BOARD_VERDICT_FILTERS,
  QC_VERDICTS,
  loadQcTestableTemplates,
  loadTemplateQcBoard,
  qcBoardFilter,
  qcBoardHref,
  type QcBoardFilter,
  type QcVerdict,
  type TemplateQcRun,
} from '@/lib/prompts/qc-versions';

/**
 * `/admin/prompts/qc` — Staff `@yagiworkshop.xyz` template test QC board.
 *
 * Groups every internal test run (480p Draft, 720p, 1080p, image) by template, shows full inputs
 * (face photo, outfit/prop/scene reference slots, custom prompt edits) alongside a 2-way comparison
 * against the TWINGS template original, records `pass` / `fail` / `hold` verdicts + notes, and lets
 * staff launch consumer-identical QC runs straight from the board.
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

function testHrefWithFilter(filter: QcBoardFilter, slug: string): string {
  const base = qcBoardHref(filter, {});
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}test=${encodeURIComponent(slug)}#qc-test-runner`;
}

function directorSummaryLines(
  run: TemplateQcRun,
  dict: Dictionary,
  qc: Dictionary['adminConsole']['promptsQc'],
): string[] {
  const spec = run.directorSpec;
  if (!spec) return [];
  const lines: string[] = [];
  if (spec.userMessage && spec.userMessage.trim()) {
    lines.push(spec.userMessage.trim());
  }
  if (spec.sheet) {
    for (const item of spec.sheet.change) {
      const slotLabel = dict.editSheet.slots[item.slot] ?? item.slot;
      const range = item.shots
        ? ` (${
            item.shots.from === item.shots.to
              ? interpolate(dict.editSheet.shotOne, { n: item.shots.from })
              : interpolate(dict.editSheet.shotRange, { from: item.shots.from, to: item.shots.to })
          })`
        : '';
      lines.push(`[${dict.editSheet.changeHeading} · ${slotLabel}] ${item.text}${range}`);
    }
    for (const kept of spec.sheet.keep) {
      lines.push(`[${dict.editSheet.keepHeading}] ${kept}`);
    }
    for (const excl of spec.sheet.exclude) {
      lines.push(`[${dict.editSheet.excludeHeading}] ${excl}`);
    }
  } else if (spec.summaryChips && spec.summaryChips.length > 0) {
    for (const chip of spec.summaryChips) {
      lines.push(`[${chip.labelKo}] ${chip.summaryKo}`);
    }
  }
  if (spec.own?.includes('hair')) lines.push(qc.ownHairLabel);
  if (spec.own?.includes('makeup')) lines.push(qc.ownMakeupLabel);
  if (spec.audioMode === 'bgm') {
    lines.push(interpolate(qc.bgmLabel, { mood: spec.bgmMood ?? 'cinematic' }));
  }
  return lines;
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
  const mp = c.renders.mediaPanel;
  const filter = qcBoardFilter(params);
  const initialSlug = one(params, 'test') ?? null;

  const [board, testableTemplates, selfieLib] =
    sql === null
      ? [null, [], { items: [] as Array<{ id: string; label: string | null }> }]
      : await Promise.all([
          loadTemplateQcBoard(sql, filter),
          loadQcTestableTemplates(sql, locale, dict),
          viewer.userId
            ? selfieLibrary(sql, viewer.userId, selfieLimit()).catch(() => ({
                items: [] as Array<{ id: string; label: string | null }>,
              }))
            : Promise.resolve({ items: [] as Array<{ id: string; label: string | null }> }),
        ]);

  const verdictLabel = (verdict: QcVerdict | null): string =>
    verdict ? qc.verdicts[verdict] : qc.verdicts.unreviewed;

  const resolutionLabel = (medium: 'video' | 'image', resolution: string | null): string => {
    if (medium === 'image') return qc.resolutions.image;
    if (resolution === '480p' || resolution === '720p' || resolution === '1080p') {
      return qc.resolutions[resolution];
    }
    return resolution ?? qc.resolutions['720p'];
  };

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
                key: 'templates',
                label: qc.summaryTemplates,
                value: formatCount(board.totalTemplates, locale),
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

          <div className="admin-toolbar mt-6">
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

          {board.groups.length === 0 ? (
            <p className="admin-empty mt-6">{qc.fromInspectorNotice}</p>
          ) : (
            <div className="mt-6 flex flex-col gap-6">
              {board.groups.map((group) => {
                const titleText = group.titleKo || group.title;
                const inspectHref = adminPromptInspectPath(group.promptId);
                const editHref = `${adminPromptPath(group.promptId)}${group.hasFailInCurrentVersion ? '?fromQc=1' : ''}`;
                return (
                  <article
                    key={group.promptId}
                    data-qc-template={group.slug}
                    className="overflow-hidden rounded-[14px] bg-white shadow-[var(--admin-ring)]"
                  >
                    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-[16px] font-semibold tracking-tight">{titleText}</h2>
                          <span className="admin-pill" data-tone="progress">
                            {interpolate(qc.currentVersionChip, { version: group.currentVersion })}
                          </span>
                          <span className="admin-pill" data-tone="done">
                            {a.statusLabels[group.status]}
                          </span>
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
                      {group.runs.map((run) => {
                        const resBadge = resolutionLabel(run.medium, run.resolution);
                        const backUrl = qcBoardHref(filter, {});
                        const promptLines = directorSummaryLines(run, dict, qc);
                        return (
                          <div
                            key={run.renderId}
                            data-qc-run={run.renderId}
                            data-qc-version={String(run.templateVersion)}
                            data-qc-resolution={run.medium === 'image' ? 'image' : (run.resolution ?? '720p')}
                            data-qc-verdict={run.verdict ?? 'unreviewed'}
                            className="p-5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="admin-pill" data-tone="progress">
                                  {interpolate(qc.versionLabel, { version: run.templateVersion })}
                                </span>
                                <span
                                  data-qc-resolution-badge
                                  className="rounded-full bg-[var(--admin-wash)] px-2.5 py-0.5 font-mono text-[11.5px] font-medium"
                                >
                                  {resBadge}
                                </span>
                                <StatusPill tone={renderTone(run.status)}>
                                  {a.renderStatuses[run.status]}
                                </StatusPill>
                                <StatusPill tone={verdictTone(run.verdict)}>
                                  {verdictLabel(run.verdict)}
                                </StatusPill>
                              </div>

                              <div className="flex flex-wrap items-center gap-3 font-mono text-[11.5px] opacity-70">
                                <span>
                                  {qc.testerLabel}: {run.testerEmail ?? shortId(run.testerId)}
                                </span>
                                <span>
                                  {qc.costLabel}: {formatUsd(run.costUsd)}
                                </span>
                                <span>{formatAdminTime(run.createdAt, locale)}</span>
                                <a href={`/admin/renders/${run.renderId}`} className="underline underline-offset-2">
                                  {qc.openRender}
                                </a>
                              </div>
                            </div>

                            {run.errorCode ? (
                              <p className="mt-2 font-mono text-[12px] opacity-75">
                                {run.errorCode}
                                {run.errorMessage ? `: ${run.errorMessage}` : ''}
                              </p>
                            ) : null}

                            <div className="mt-4 grid gap-4 xl:grid-cols-[270px_minmax(0,1fr)]">
                              <div
                                data-qc-inputs
                                className="flex flex-col gap-3 rounded-[12px] border border-hairline bg-[var(--admin-wash)] p-3"
                              >
                                <div>
                                  <div className="mb-1.5 flex items-center justify-between gap-2">
                                    <p className="text-[11px] font-medium opacity-75">{qc.inputTitle}</p>
                                    {run.hasInput ? (
                                      <a
                                        href={adminRenderMediaHref(run.renderId, { kind: 'input' })}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-[11px] underline underline-offset-2 opacity-70"
                                      >
                                        {qc.openOriginal}
                                      </a>
                                    ) : null}
                                  </div>
                                  {run.hasInput ? (
                                    <a
                                      href={adminRenderMediaHref(run.renderId, { kind: 'input' })}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="block overflow-hidden rounded-[8px] bg-black"
                                    >
                                      <img
                                        src={adminRenderMediaHref(run.renderId, { kind: 'input' })}
                                        alt={qc.inputTitle}
                                        className="max-h-48 w-full object-contain"
                                      />
                                    </a>
                                  ) : (
                                    <p className="py-5 text-center text-[12px] opacity-60">{qc.noInput}</p>
                                  )}
                                </div>

                                {run.slots.length > 0 ? (
                                  <div data-qc-input-slots className="border-t border-hairline pt-2.5">
                                    <p className="mb-1.5 text-[11px] font-medium opacity-75">{qc.slotsHeading}</p>
                                    <div className="grid grid-cols-2 gap-2">
                                      {run.slots.map((slotItem) => (
                                        <div
                                          key={slotItem.slot}
                                          data-qc-slot={slotItem.slot}
                                          className="rounded-[8px] border border-hairline bg-white p-1.5"
                                        >
                                          <p className="truncate text-[10.5px] font-medium opacity-75">
                                            {mp.slotLabels[slotItem.slot]}
                                          </p>
                                          {slotItem.available ? (
                                            <a
                                              href={adminRenderMediaHref(run.renderId, {
                                                kind: 'slot',
                                                slot: slotItem.slot,
                                              })}
                                              target="_blank"
                                              rel="noreferrer"
                                              className="mt-1 block overflow-hidden rounded-[6px] bg-black"
                                            >
                                              <img
                                                src={adminRenderMediaHref(run.renderId, {
                                                  kind: 'slot',
                                                  slot: slotItem.slot,
                                                })}
                                                alt={mp.slotLabels[slotItem.slot]}
                                                className="h-24 w-full object-cover"
                                              />
                                            </a>
                                          ) : (
                                            <p className="py-3 text-center text-[10.5px] opacity-55">
                                              {qc.slotExpired}
                                            </p>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ) : null}

                                <div data-qc-director-spec className="border-t border-hairline pt-2.5">
                                  <p className="mb-1 text-[11px] font-medium opacity-75">{qc.promptEditsHeading}</p>
                                  {promptLines.length > 0 ? (
                                    <ul className="space-y-1 text-[11.5px] leading-snug">
                                      {promptLines.map((line, index) => (
                                        <li
                                          key={`${index}-${line.slice(0, 24)}`}
                                          className="rounded-[6px] border border-hairline bg-white px-2 py-1 break-words"
                                        >
                                          {line}
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <p className="text-[11.5px] opacity-60">{qc.promptEditsDefault}</p>
                                  )}
                                </div>
                              </div>

                              <QcVideoCompare
                                templateTitle={titleText}
                                templateVideoUrl={group.templateVideoUrl}
                                templatePosterUrl={group.templatePosterUrl}
                                resultUrl={run.hasResult ? adminRenderMediaHref(run.renderId, { kind: 'result' }) : null}
                                resultPosterUrl={
                                  run.hasPoster
                                    ? adminRenderMediaHref(run.renderId, { kind: 'result', poster: true })
                                    : null
                                }
                                resultMime={run.resultMime}
                                medium={run.medium}
                                labels={{
                                  templateOriginalTitle: qc.templateOriginalTitle,
                                  outputTitle: qc.outputTitle,
                                  syncPlay: qc.syncPlay,
                                  syncPause: qc.syncPause,
                                  syncRestart: qc.syncRestart,
                                  noTemplatePreview: qc.noTemplatePreview,
                                  noOutput: qc.noOutput,
                                  openOriginal: qc.openOriginal,
                                }}
                              />
                            </div>

                            <OpForm
                              op="prompt.qcReview"
                              back={backUrl}
                              className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-[12px] border border-hairline bg-white p-3.5"
                            >
                              <input type="hidden" name="renderId" value={run.renderId} />
                              <label className="w-40 shrink-0">
                                <span className="block text-[11.5px] font-medium opacity-75">
                                  {qc.verdictLabel}
                                </span>
                                <select
                                  name="verdict"
                                  defaultValue={run.verdict ?? 'pass'}
                                  className="mt-1 w-full rounded-[8px] border border-hairline bg-white px-2.5 py-2 text-[13px]"
                                >
                                  {QC_VERDICTS.map((v) => (
                                    <option key={v} value={v}>
                                      {qc.verdicts[v]}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              <label className="min-w-[220px] flex-1">
                                <span className="block text-[11.5px] font-medium opacity-75">
                                  {qc.noteLabel}
                                </span>
                                <textarea
                                  name="note"
                                  rows={2}
                                  defaultValue={run.note}
                                  placeholder={qc.notePlaceholder}
                                  maxLength={1000}
                                  className="mt-1 w-full rounded-[8px] border border-hairline bg-white px-2.5 py-2 text-[13px]"
                                />
                              </label>

                              <div className="flex flex-wrap items-center gap-3">
                                {run.reviewedAt ? (
                                  <span className="font-mono text-[11px] opacity-60">
                                    {interpolate(qc.lastReviewed, {
                                      date: formatAdminTime(run.reviewedAt, locale),
                                    })}
                                    {run.reviewerEmail ? ` · ${run.reviewerEmail}` : ''}
                                  </span>
                                ) : null}
                                <button
                                  type="submit"
                                  data-qc-save={run.renderId}
                                  className="admin-btn admin-btn-primary"
                                >
                                  {qc.saveVerdict}
                                </button>
                              </div>
                            </OpForm>
                          </div>
                        );
                      })}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </AdminShell>
  );
}
