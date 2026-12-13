import { OpForm } from '@/components/admin/chrome';
import { StatusPill, type AdminTone } from '@/components/admin/patterns';
import { QcDeleteFailedRunButton } from '@/components/admin/qc-board-actions';
import { QcVideoCompare } from '@/components/admin/qc-video-compare';
import { formatAdminTime, formatUsd, shortId } from '@/lib/admin/format';
import { renderTone } from '@/lib/admin/render-board';
import { adminRenderMediaHref } from '@/lib/admin/render-media';
import type { Locale } from '@/lib/i18n/config';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { interpolate } from '@/lib/i18n/format';
import {
  QC_VERDICTS,
  qcVersionState,
  type QcVerdict,
  type QcVersionState,
} from '@/lib/prompts/qc-types';
import type { AutoQcJobBadge } from '@/lib/prompts/auto-qc';
import type { TemplateQcRun } from '@/lib/prompts/qc-versions';
import type { PromptStatus } from '@/lib/prompts/schemas';
import { formatDirectorSpecSummaryLines } from '@/lib/template-director/summary-lines';

export interface QcRunCardProps {
  run: TemplateQcRun;
  promptId?: string;
  autoJob?: AutoQcJobBadge | null;
  publicExampleVisible?: boolean | null;
  templateTitle: string;
  templateStatus: PromptStatus;
  currentVersion: number;
  templateVideoUrl: string | null;
  templatePosterUrl: string | null;
  templateGalleryUrls?: string[];
  compactHeader?: boolean;
  allowDeleteFailed?: boolean;
  locale: Locale;
  dict: Dictionary;
  backUrl?: string;
  op?: 'prompt.qcReview';
}

function verdictTone(verdict: QcVerdict | null): AdminTone {
  if (verdict === 'pass') return 'done';
  if (verdict === 'fail') return 'fail';
  if (verdict === 'hold') return 'hold';
  return 'progress';
}

function versionStateTone(state: QcVersionState): AdminTone {
  if (state === 'live') return 'done';
  if (state === 'stale') return 'hold';
  return 'action';
}

function autoQcTone(status: AutoQcJobBadge['status']): AdminTone {
  if (status === 'passed') return 'done';
  if (status === 'failed') return 'fail';
  if (status === 'needs_human') return 'hold';
  if (status === 'awaiting_ai_review' || status === 'ai_reviewing' || status === 'rendering') {
    return 'action';
  }
  return 'progress';
}

function formatActorDisplay(name: string | null | undefined, email: string | null | undefined, fallback: string): string {
  const cleanName = name?.trim() ?? '';
  const cleanEmail = email?.trim() ?? '';
  if (cleanName && cleanEmail && cleanName !== cleanEmail) return `${cleanName} (${cleanEmail})`;
  return cleanName || cleanEmail || fallback;
}

/**
 * Shared QC run card rendered across `/admin/prompts/qc`, `/admin/prompts/[id]`, and
 * `/admin/prompts/[id]/inspect` with compact metadata, media compare + fullscreen lightbox,
 * inline verdict submission, and cumulative author-attributed review comment history.
 */
export function QcRunCard({
  run,
  promptId,
  autoJob = null,
  publicExampleVisible = null,
  templateTitle,
  templateStatus,
  currentVersion,
  templateVideoUrl,
  templatePosterUrl,
  templateGalleryUrls,
  compactHeader = false,
  allowDeleteFailed = false,
  locale,
  dict,
  backUrl,
  op,
}: QcRunCardProps) {
  const a = dict.admin;
  const qc = dict.adminConsole.promptsQc;
  const mp = dict.adminConsole.renders.mediaPanel;

  const vState = qcVersionState(templateStatus, run.templateVersion, currentVersion);
  const versionText =
    compactHeader && vState !== 'stale'
      ? `v${run.templateVersion}`
      : vState === 'live'
        ? interpolate(qc.versionLiveLabel, { version: run.templateVersion })
        : vState === 'stale'
          ? interpolate(qc.versionStaleLabel, { version: run.templateVersion })
          : interpolate(qc.versionUnlistedLabel, { version: run.templateVersion });

  const verdictLabel = run.verdict ? qc.verdicts[run.verdict] : qc.verdicts.unreviewed;
  const resBadge =
    run.medium === 'image'
      ? qc.resolutions.image
      : run.resolution === '480p' || run.resolution === '720p' || run.resolution === '1080p'
        ? qc.resolutions[run.resolution]
        : (run.resolution ?? qc.resolutions['720p']);
  const promptLines = formatDirectorSpecSummaryLines(run.directorSpec, dict);
  const testerDisplay = formatActorDisplay(run.testerName, run.testerEmail, shortId(run.testerId));
  const latestReviewerDisplay =
    run.reviewerName || run.reviewerEmail
      ? formatActorDisplay(run.reviewerName, run.reviewerEmail, '')
      : null;

  const inputHref = run.hasInput ? adminRenderMediaHref(run.renderId, { kind: 'input' }) : null;
  const primaryResultHref = run.hasResult
    ? adminRenderMediaHref(run.renderId, { kind: 'result' })
    : null;
  const canPromotePublicExample = Boolean(autoJob?.subjectAllowPublicExample);
  const subjectLabel = autoJob
    ? locale === 'ko'
      ? (autoJob.subjectLabelKo ?? autoJob.subjectSlug)
      : (autoJob.subjectSlug ?? autoJob.subjectLabelKo)
    : null;
  const subjectThumbUrl = autoJob?.subjectThumbUrl ?? inputHref;
  const promoteActionSlot =
    op && backUrl && promptId && run.status === 'succeeded' && run.hasResult ? (
      canPromotePublicExample || publicExampleVisible ? (
        <OpForm op="prompt.qcExampleToggle" back={backUrl} className="inline-flex">
          <input type="hidden" name="promptId" value={promptId} />
          <input type="hidden" name="renderId" value={run.renderId} />
          <input type="hidden" name="visible" value={publicExampleVisible ? 'false' : 'true'} />
          <button
            type="submit"
            data-qc-example-toggle={run.renderId}
            data-size="sm"
            className={publicExampleVisible ? 'admin-btn' : 'admin-btn admin-btn-primary'}
          >
            {publicExampleVisible ? qc.promotePublicSlotActive : qc.promotePublicSlotCta}
          </button>
        </OpForm>
      ) : (
        <button
          type="button"
          disabled
          data-qc-example-toggle={run.renderId}
          title={qc.promotePublicSlotDisabledHint}
          data-size="sm"
          className="admin-btn opacity-55"
        >
          {qc.promotePublicSlotCta}
        </button>
      )
    ) : null;
  const resultFrames =
    run.hasResult && run.outputs.length > 0
      ? run.outputs.map((out, idx) => ({
          position: out.position,
          stepId: out.stepId,
          url:
            idx === 0
              ? adminRenderMediaHref(run.renderId, { kind: 'result' })
              : adminRenderMediaHref(run.renderId, { kind: 'result', frame: out.position + 1 }),
          downloadUrl: adminRenderMediaHref(run.renderId, {
            kind: 'result',
            frame: out.position + 1,
            download: true,
          }),
          mime: out.mime,
        }))
      : undefined;

  return (
    <div
      id={`qc-run-${run.renderId}`}
      data-qc-run={run.renderId}
      data-prompt-qc-run={run.renderId}
      data-qc-version={String(run.templateVersion)}
      data-qc-version-state={vState}
      data-qc-resolution={run.medium === 'image' ? 'image' : (run.resolution ?? '720p')}
      data-qc-verdict={run.verdict ?? 'unreviewed'}
      className="bg-white p-4 md:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="admin-pill"
            data-tone={versionStateTone(vState)}
            title={
              vState === 'live'
                ? interpolate(qc.versionLiveLabel, { version: run.templateVersion })
                : vState === 'stale'
                  ? interpolate(qc.versionStaleLabel, { version: run.templateVersion })
                  : interpolate(qc.versionUnlistedLabel, { version: run.templateVersion })
            }
          >
            {versionText}
          </span>
          <span
            data-qc-resolution-badge
            className="inline-flex h-[22px] items-center rounded-full bg-[var(--admin-wash)] px-2.5 text-[11.5px] font-medium text-[var(--admin-body)]"
          >
            {resBadge}
          </span>
          {run.status !== 'succeeded' ? (
            <StatusPill tone={renderTone(run.status)}>{a.renderStatuses[run.status]}</StatusPill>
          ) : null}
          <StatusPill tone={verdictTone(run.verdict)}>{verdictLabel}</StatusPill>
          {autoJob ? (
            <span
              data-qc-auto-badge={autoJob.status}
              className="admin-pill"
              data-tone={autoQcTone(autoJob.status)}
            >
              {autoJob.status === 'rendering' || autoJob.status === 'queued'
                ? qc.autoQcBadgeRendering
                : autoJob.status === 'awaiting_ai_review'
                  ? qc.autoQcBadgeAwaiting
                  : autoJob.status === 'ai_reviewing'
                    ? qc.autoQcBadgeReviewing
                    : autoJob.status === 'passed'
                      ? interpolate(qc.autoQcBadgePassed, {
                          confidence: Math.round((autoJob.aiConfidence ?? 0.9) * 100),
                        })
                      : autoJob.status === 'needs_human'
                        ? qc.autoQcBadgeNeedsHuman
                        : qc.autoQcBadgeFailed}
            </span>
          ) : null}
          {autoJob?.publishedByAutoQc ? (
            <span data-qc-auto-published className="admin-pill" data-tone="done">
              {qc.autoQcPublishedPill}
            </span>
          ) : null}
          {publicExampleVisible === true ? (
            <span data-qc-example-visible className="admin-pill" data-tone="done">
              {qc.publicExampleVisiblePill}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-[var(--admin-muted)] tabular-nums">
          <span>{testerDisplay}</span>
          <span aria-hidden="true">·</span>
          <span>{formatUsd(run.costUsd)}</span>
          <span aria-hidden="true">·</span>
          <span>{formatAdminTime(run.createdAt, locale)}</span>
          <span aria-hidden="true">·</span>
          <a
            href={`/admin/renders/${run.renderId}`}
            className="font-medium text-[var(--admin-ink)] underline underline-offset-2"
            title={qc.openRenderPrompt}
          >
            {qc.openRender}
          </a>
          {allowDeleteFailed && run.status === 'failed' ? (
            <QcDeleteFailedRunButton
              renderId={run.renderId}
              labels={{
                deleteLabel: qc.deleteFailedRun,
                deletingLabel: qc.deletingFailedRun,
                confirm: qc.deleteFailedConfirm,
                error: qc.deleteFailedError,
              }}
            />
          ) : null}
        </div>
      </div>

      {run.errorCode ? (
        <p className="mt-2.5 rounded-[8px] border border-[var(--admin-line-strong)] bg-[var(--admin-canvas)] px-3 py-2 font-mono text-[12px] text-[var(--admin-ink)]">
          {run.errorCode}
          {run.errorMessage ? `: ${run.errorMessage}` : ''}
        </p>
      ) : null}

      <div className="mt-3.5 grid gap-3.5 xl:grid-cols-[248px_minmax(0,1fr)]">
        <div
          data-qc-inputs
          className="flex flex-col gap-3 rounded-[12px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-3"
        >
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-[11px] font-medium text-[var(--admin-muted)]">{qc.inputTitle}</p>
              {inputHref ? (
                <a
                  href={inputHref}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-[var(--admin-muted)] underline underline-offset-2 hover:text-[var(--admin-ink)]"
                >
                  {qc.openOriginal}
                </a>
              ) : null}
            </div>
            {inputHref ? (
              <a
                href={inputHref}
                target="_blank"
                rel="noreferrer"
                className="block overflow-hidden rounded-[8px] bg-black"
              >
                <img
                  src={inputHref}
                  alt={qc.inputTitle}
                  className="max-h-44 w-full object-contain"
                />
              </a>
            ) : (
              <p className="py-5 text-center text-[12px] text-[var(--admin-muted)]">{qc.noInput}</p>
            )}
          </div>

          {run.slots.length > 0 ? (
            <div data-qc-input-slots className="border-t border-[var(--admin-line)] pt-2.5">
              <p className="mb-1.5 text-[11px] font-medium text-[var(--admin-muted)]">
                {qc.slotsHeading}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {run.slots.map((slotItem) => (
                  <div
                    key={slotItem.slot}
                    data-qc-slot={slotItem.slot}
                    className="rounded-[8px] border border-[var(--admin-line)] bg-white p-1.5"
                  >
                    <p className="truncate text-[10.5px] font-medium text-[var(--admin-body)]">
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
                          className="h-20 w-full object-cover"
                        />
                      </a>
                    ) : (
                      <p className="py-3 text-center text-[10.5px] text-[var(--admin-muted)]">
                        {qc.slotExpired}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {run.customTextInputs && Object.keys(run.customTextInputs).length > 0 ? (
            <div data-qc-custom-text-inputs className="border-t border-[var(--admin-line)] pt-2.5">
              <p className="mb-1 text-[11px] font-medium text-[var(--admin-muted)]">
                {qc.customTextInputsHeading}
              </p>
              <ul className="space-y-1 text-[11.5px] leading-snug">
                {Object.entries(run.customTextInputs).map(([key, val]) => (
                  <li
                    key={key}
                    className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--admin-line)] bg-white px-2 py-1 text-[var(--admin-ink)]"
                  >
                    <span className="font-mono text-[10.5px] text-[var(--admin-muted)]">{key}</span>
                    <span className="truncate font-medium">{val}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {promptLines.length > 0 ? (
            <div data-qc-director-spec className="border-t border-[var(--admin-line)] pt-2.5">
              <p className="mb-1 text-[11px] font-medium text-[var(--admin-muted)]">
                {qc.promptEditsHeading}
              </p>
              <ul className="space-y-1 text-[11.5px] leading-snug">
                {promptLines.map((line, index) => (
                  <li
                    key={`${index}-${line.slice(0, 24)}`}
                    className="break-words rounded-[6px] border border-[var(--admin-line)] bg-white px-2 py-1 text-[var(--admin-ink)]"
                  >
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <QcVideoCompare
          templateTitle={templateTitle}
          templateVideoUrl={templateVideoUrl}
          templatePosterUrl={templatePosterUrl}
          templateGalleryUrls={templateGalleryUrls}
          inputUrl={inputHref}
          resultUrl={primaryResultHref}
          resultPosterUrl={
            run.hasPoster
              ? adminRenderMediaHref(run.renderId, { kind: 'result', poster: true })
              : null
          }
          resultFrames={resultFrames}
          resultMime={run.resultMime}
          medium={run.medium}
          subjectLabel={subjectLabel}
          subjectThumbUrl={subjectThumbUrl}
          actionSlot={promoteActionSlot}
          labels={{
            templateOriginalTitle: qc.templateOriginalTitle,
            outputTitle: qc.outputTitle,
            inputTitle: qc.inputTitle,
            showcaseFaceUnlinked: qc.showcaseFaceUnlinkedTag,
            qcSubjectInput: qc.qcSubjectInputTag,
            syncPlay: qc.syncPlay,
            syncPause: qc.syncPause,
            syncRestart: qc.syncRestart,
            noTemplatePreview: qc.noTemplatePreview,
            noInput: qc.noInput,
            noOutput: qc.noOutput,
            openOriginal: qc.openOriginal,
            openFullscreenSlides: qc.openFullscreenSlides,
            openFullscreenCompare: qc.openFullscreenCompare,
            framesCount: qc.framesCount,
            previousSlide: qc.previousSlide,
            nextSlide: qc.nextSlide,
            closeLightbox: qc.closeLightbox,
            lightboxModeCompare: qc.lightboxModeCompare,
            lightboxModeSingle: qc.lightboxModeSingle,
            lightboxDownload: qc.lightboxDownload,
            lightboxShotLabel: qc.lightboxShotLabel,
            lightboxKeyboardHint: qc.lightboxKeyboardHint,
          }}
        />
      </div>

      {op && backUrl ? (
        (() => {
          const canPass = run.status === 'succeeded' && run.hasResult;
          const initialVerdict = run.verdict ?? (canPass ? 'pass' : 'fail');
          return (
        <OpForm
          op={op}
          back={backUrl}
          className="mt-3.5 flex flex-wrap items-end justify-between gap-2.5 rounded-[12px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-3"
        >
          <input type="hidden" name="renderId" value={run.renderId} />
          <label className="w-36 shrink-0">
            <span className="block text-[11px] font-medium text-[var(--admin-muted)]">
              {qc.verdictLabel}
            </span>
            <select
              name="verdict"
              defaultValue={initialVerdict}
              className="mt-1 w-full rounded-[8px] border border-[var(--admin-line-strong)] bg-white px-2.5 py-1.5 text-[13px] text-[var(--admin-ink)]"
            >
              {QC_VERDICTS.map((v) => (
                <option key={v} value={v} disabled={v === 'pass' && !canPass}>
                  {qc.verdicts[v]}
                </option>
              ))}
            </select>
          </label>

          <label className="min-w-[220px] flex-1">
            <span className="block text-[11px] font-medium text-[var(--admin-muted)]">
              {qc.noteLabel}
            </span>
            <textarea
              name="note"
              rows={1}
              defaultValue={run.note}
              placeholder={qc.notePlaceholder}
              maxLength={1000}
              className="mt-1 min-h-[36px] w-full resize-y rounded-[8px] border border-[var(--admin-line-strong)] bg-white px-2.5 py-1.5 text-[13px] text-[var(--admin-ink)]"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2.5">
            {run.reviewedAt ? (
              <span className="text-[11px] text-[var(--admin-muted)] tabular-nums">
                {interpolate(qc.lastReviewed, {
                  date: formatAdminTime(run.reviewedAt, locale),
                })}
                {latestReviewerDisplay
                  ? ` · ${interpolate(qc.reviewedBy, { author: latestReviewerDisplay })}`
                  : ''}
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
          );
        })()
      ) : run.note || run.reviewedAt ? (
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] px-3.5 py-2 text-[12.5px]">
          <div className="min-w-0 flex-1">
            {run.note ? (
              <p className="break-words text-[var(--admin-ink)]">
                <span className="font-medium text-[var(--admin-muted)]">
                  {qc.readOnlyNoteLabel}:{' '}
                </span>
                {run.note}
              </p>
            ) : null}
          </div>
          {run.reviewedAt ? (
            <span className="text-[11px] text-[var(--admin-muted)] tabular-nums">
              {interpolate(qc.lastReviewed, {
                date: formatAdminTime(run.reviewedAt, locale),
              })}
              {latestReviewerDisplay
                ? ` · ${interpolate(qc.reviewedBy, { author: latestReviewerDisplay })}`
                : ''}
            </span>
          ) : null}
        </div>
      ) : null}

      {run.reviewNotes.length > 0 ? (
        <div
          data-qc-review-history={run.renderId}
          className="mt-2.5 rounded-[10px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] px-3.5 py-2.5"
        >
          <p className="mb-1.5 text-[11px] font-semibold text-[var(--admin-muted)]">
            {interpolate(qc.reviewHistoryHeading, { count: String(run.reviewNotes.length) })}
          </p>
          <ul className="space-y-1.5">
            {run.reviewNotes.map((entry) => (
              <li
                key={entry.id}
                data-qc-review-note={entry.id}
                data-author-type={entry.authorType}
                className="flex flex-wrap items-baseline justify-between gap-2 text-[12px] leading-snug text-[var(--admin-ink)]"
              >
                <div className="min-w-0 flex-1 space-x-1.5">
                  <span className="inline-flex rounded-full bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[var(--admin-body)] ring-1 ring-[var(--admin-line)]">
                    {qc.authorTypeLabels[entry.authorType]}
                  </span>
                  {entry.authorLabel ? (
                    <span className="font-medium text-[var(--admin-ink)]">{entry.authorLabel}</span>
                  ) : null}
                  <StatusPill tone={verdictTone(entry.verdict)}>{qc.verdicts[entry.verdict]}</StatusPill>
                  {entry.note ? <span className="break-words text-[var(--admin-body)]">{entry.note}</span> : null}
                </div>
                <span className="shrink-0 text-[11px] text-[var(--admin-muted)] tabular-nums">
                  {formatAdminTime(entry.createdAt, locale)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
