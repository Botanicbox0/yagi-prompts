import { OpForm } from '@/components/admin/chrome';
import { StatusPill, type AdminTone } from '@/components/admin/patterns';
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
import type { TemplateQcRun } from '@/lib/prompts/qc-versions';
import type { PromptStatus } from '@/lib/prompts/schemas';

export interface QcRunCardProps {
  run: TemplateQcRun;
  templateTitle: string;
  templateStatus: PromptStatus;
  currentVersion: number;
  templateVideoUrl: string | null;
  templatePosterUrl: string | null;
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

/**
 * Shared QC run card rendered across `/admin/prompts/qc`, `/admin/prompts/[id]`, and
 * `/admin/prompts/[id]/inspect` so staff always see input face photos, extra reference slots,
 * prompt variations, side-by-side comparison against the template original, live/stale/unlisted
 * version badge, and inline verdict controls in one place.
 */
export function QcRunCard({
  run,
  templateTitle,
  templateStatus,
  currentVersion,
  templateVideoUrl,
  templatePosterUrl,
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
    vState === 'live'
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
  const promptLines = directorSummaryLines(run, dict, qc);

  return (
    <div
      id={`qc-run-${run.renderId}`}
      data-qc-run={run.renderId}
      data-prompt-qc-run={run.renderId}
      data-qc-version={String(run.templateVersion)}
      data-qc-version-state={vState}
      data-qc-resolution={run.medium === 'image' ? 'image' : (run.resolution ?? '720p')}
      data-qc-verdict={run.verdict ?? 'unreviewed'}
      className="p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="admin-pill" data-tone={versionStateTone(vState)}>
            {versionText}
          </span>
          <span
            data-qc-resolution-badge
            className="rounded-full bg-[var(--admin-wash)] px-2.5 py-0.5 font-mono text-[11.5px] font-medium"
          >
            {resBadge}
          </span>
          <StatusPill tone={renderTone(run.status)}>{a.renderStatuses[run.status]}</StatusPill>
          <StatusPill tone={verdictTone(run.verdict)}>{verdictLabel}</StatusPill>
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
                      <p className="py-3 text-center text-[10.5px] opacity-55">{qc.slotExpired}</p>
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
          templateTitle={templateTitle}
          templateVideoUrl={templateVideoUrl}
          templatePosterUrl={templatePosterUrl}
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

      {op && backUrl ? (
        <OpForm
          op={op}
          back={backUrl}
          className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-[12px] border border-hairline bg-white p-3.5"
        >
          <input type="hidden" name="renderId" value={run.renderId} />
          <label className="w-40 shrink-0">
            <span className="block text-[11.5px] font-medium opacity-75">{qc.verdictLabel}</span>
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
            <span className="block text-[11.5px] font-medium opacity-75">{qc.noteLabel}</span>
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
      ) : run.note || run.reviewedAt ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-hairline bg-[var(--admin-wash)] px-3.5 py-2.5 text-[12.5px]">
          <div className="min-w-0 flex-1">
            {run.note ? (
              <p className="break-words">
                <span className="font-medium opacity-75">{qc.readOnlyNoteLabel}: </span>
                {run.note}
              </p>
            ) : null}
          </div>
          {run.reviewedAt ? (
            <span className="font-mono text-[11px] opacity-60">
              {interpolate(qc.lastReviewed, {
                date: formatAdminTime(run.reviewedAt, locale),
              })}
              {run.reviewerEmail ? ` · ${run.reviewerEmail}` : ''}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
