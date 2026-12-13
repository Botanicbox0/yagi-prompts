'use client';

import { useEffect, useMemo, useState } from 'react';
import { StatusPill, type AdminTone } from '@/components/admin/patterns';
import { interpolate } from '@/lib/i18n/format';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { adminPromptInspectPath, adminPromptPath } from '@/lib/prompts/links';
import type { LiveFxQuote } from '@/lib/twings/fx-live';
import {
  computeImageRenderBreakdown,
  computeVideo10sBreakdown,
  type ModelPricingMatrix,
  type VideoMatrixResolution,
} from '@/lib/twings/model-pricing-matrix';
import type {
  RepriceRowStatus,
  RepriceSimulationReport,
} from '@/lib/twings/reprice-fx1380';

type PricingCopy = Dictionary['adminConsole']['pricing'];

interface PricingMatrixPanelProps {
  locale: 'ko' | 'en';
  copy: PricingCopy;
  matrix: ModelPricingMatrix;
  fxQuote: LiveFxQuote;
  fxAlertTriggered: boolean;
  fxAlertDeltaKrw: number;
  report: RepriceSimulationReport;
  csvContent: string;
  markdownContent: string;
}

type CurrencyMode = 'krw' | 'usd';
type FxMode = '1380' | '1400' | 'live';
type MediaFilter = 'all' | 'video' | 'image';
type StatusFilter = 'all' | 'issues' | RepriceRowStatus;

function statusTone(status: RepriceRowStatus): AdminTone {
  if (status === 'ok') return 'done';
  if (status === 'deficit_live') return 'fail';
  if (status === 'below_1380_floor' || status === 'below_1400_floor') return 'warn';
  return 'hold';
}

function formatUsdRate(n: number, decimals = 3): string {
  return `$${n.toFixed(decimals).replace(/\.?0+$/, (m) => (m.startsWith('.') ? '' : m))}`;
}

function formatKrw(n: number): string {
  return `${n.toLocaleString('ko-KR')}원`;
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PricingMatrixPanel({
  locale,
  copy,
  matrix,
  fxQuote,
  fxAlertTriggered,
  fxAlertDeltaKrw,
  report,
  csvContent,
  markdownContent,
}: PricingMatrixPanelProps) {
  const [currency, setCurrency] = useState<CurrencyMode>('krw');
  const [fxMode, setFxMode] = useState<FxMode>('1380');
  const [includeSunraFee, setIncludeSunraFee] = useState<boolean>(true);
  const [useRefVideoRate, setUseRefVideoRate] = useState<boolean>(false);
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [query, setQuery] = useState<string>('');
  const [copiedMd, setCopiedMd] = useState<boolean>(false);
  const [activePopoverCell, setActivePopoverCell] = useState<string | null>(null);

  useEffect(() => {
    if (!activePopoverCell || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActivePopoverCell(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePopoverCell]);

  const activeFx =
    fxMode === '1380'
      ? 1380
      : fxMode === '1400'
        ? 1400
        : fxQuote.rateKrwPerUsd;

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return report.rows.filter((row) => {
      if (mediaFilter !== 'all' && row.medium !== mediaFilter) return false;
      if (statusFilter === 'issues') {
        if (
          row.status !== 'deficit_live' &&
          row.status !== 'below_1380_floor' &&
          row.status !== 'below_1400_floor'
        ) {
          return false;
        }
      } else if (statusFilter !== 'all' && row.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return `${row.slug} ${row.displayTitle} ${row.engine}`
        .toLowerCase()
        .includes(q);
    });
  }, [report.rows, mediaFilter, statusFilter, query]);

  const riskCount =
    report.summary.deficitLiveRows +
    report.summary.below1380FloorRows +
    report.summary.below1400FloorRows;

  const belowFloorCount =
    report.summary.below1380FloorRows + report.summary.below1400FloorRows;

  async function handleCopyMarkdown() {
    try {
      await navigator.clipboard.writeText(markdownContent);
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 2000);
    } catch {
      downloadTextFile('twings-fx1380-repricing.md', markdownContent, 'text/markdown;charset=utf-8');
    }
  }

  return (
    <div data-admin-pricing className="flex flex-col gap-5">
      {/* Live FX + Read-Only Guardrail Banner */}
      <section className="rounded-[14px] bg-white p-4 shadow-[var(--admin-ring)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone="hold">{copy.readOnlyBadge}</StatusPill>
            <div
              data-pricing-fx-banner
              data-pricing-fx-status={fxQuote.source}
              className="inline-flex flex-wrap items-center gap-2"
            >
              <StatusPill tone={fxQuote.source === 'live' ? 'done' : 'warn'}>
                {interpolate(
                  fxQuote.source === 'live' ? copy.fxBannerLive : copy.fxBannerFallback,
                  {
                    rate: fxQuote.rateKrwPerUsd.toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    }),
                    fetchedAt: fxQuote.fetchedAtIso.slice(0, 16).replace('T', ' '),
                  },
                )}
              </StatusPill>
              {fxAlertTriggered ? (
                <StatusPill tone="fail">
                  {interpolate(copy.fxThresholdAlert, {
                    delta: Math.round(fxAlertDeltaKrw).toLocaleString('ko-KR'),
                  })}
                </StatusPill>
              ) : null}
            </div>
          </div>

          {/* Interactive Controls Bar */}
          <div className="flex flex-wrap items-center gap-3">
            <div
              data-pricing-currency
              role="group"
              aria-label={copy.controls.currencyLabel}
              className="inline-flex rounded-[9px] border border-[var(--admin-line-strong)] bg-[var(--admin-canvas)] p-0.5"
            >
              {(['krw', 'usd'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  data-currency-option={mode}
                  aria-pressed={currency === mode}
                  onClick={() => setCurrency(mode)}
                  className={`rounded-[7px] px-2.5 py-1 text-[12px] font-medium transition ${
                    currency === mode
                      ? 'bg-white text-[var(--admin-ink)] shadow-xs'
                      : 'text-[var(--admin-muted)] hover:text-[var(--admin-ink)]'
                  }`}
                >
                  {mode === 'krw' ? copy.controls.currencyKrw : copy.controls.currencyUsd}
                </button>
              ))}
            </div>

            <div
              data-pricing-fx-mode
              role="group"
              aria-label={copy.controls.fxModeLabel}
              className="inline-flex rounded-[9px] border border-[var(--admin-line-strong)] bg-[var(--admin-canvas)] p-0.5"
            >
              {(
                [
                  { id: '1380', label: copy.controls.fxMode1380 },
                  { id: '1400', label: copy.controls.fxMode1400 },
                  {
                    id: 'live',
                    label: interpolate(copy.controls.fxModeLive, {
                      rate: Math.round(fxQuote.rateKrwPerUsd).toLocaleString('ko-KR'),
                    }),
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-fx-mode-option={opt.id}
                  aria-pressed={fxMode === opt.id}
                  onClick={() => setFxMode(opt.id)}
                  className={`rounded-[7px] px-2.5 py-1 text-[12px] font-medium tabular-nums transition ${
                    fxMode === opt.id
                      ? 'bg-[#09090b] text-white'
                      : 'text-[var(--admin-muted)] hover:text-[var(--admin-ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-[var(--admin-line)] pt-3 text-[12.5px] text-[var(--admin-body)]">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              data-pricing-sunra-fee
              checked={includeSunraFee}
              onChange={(e) => setIncludeSunraFee(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#09090b]"
            />
            <span>{copy.controls.sunraFeeLabel}</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              data-pricing-ref-discount
              checked={useRefVideoRate}
              onChange={(e) => setUseRefVideoRate(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#09090b]"
            />
            <span>{copy.controls.refDiscountLabel}</span>
          </label>
        </div>
      </section>

      {/* KPI Summary Strip */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-[12px] bg-white px-4 py-3 shadow-[var(--admin-ring)]">
          <p className="text-[11.5px] text-[var(--admin-muted)]">{copy.summaryCards.quoted}</p>
          <p className="mt-1 text-[20px] font-semibold tabular-nums text-[var(--admin-ink)]">
            {report.summary.quotedRows.toLocaleString()}
          </p>
        </div>
        <div className="rounded-[12px] bg-white px-4 py-3 shadow-[var(--admin-ring)]">
          <p className="text-[11.5px] text-[var(--admin-muted)]">{copy.summaryCards.deficit}</p>
          <p
            className={`mt-1 text-[20px] font-semibold tabular-nums ${
              report.summary.deficitLiveRows > 0
                ? 'text-[var(--op-danger-ink)]'
                : 'text-[var(--admin-ink)]'
            }`}
          >
            {report.summary.deficitLiveRows.toLocaleString()}
          </p>
        </div>
        <div className="rounded-[12px] bg-white px-4 py-3 shadow-[var(--admin-ring)]">
          <p className="text-[11.5px] text-[var(--admin-muted)]">{copy.summaryCards.belowFloor}</p>
          <p
            className={`mt-1 text-[20px] font-semibold tabular-nums ${
              belowFloorCount > 0 ? 'text-[var(--op-warn-ink)]' : 'text-[var(--admin-ink)]'
            }`}
          >
            {belowFloorCount.toLocaleString()}
          </p>
        </div>
        <div className="rounded-[12px] bg-white px-4 py-3 shadow-[var(--admin-ring)]">
          <p className="text-[11.5px] text-[var(--admin-muted)]">{copy.summaryCards.avgDelta}</p>
          <p className="mt-1 text-[20px] font-semibold tabular-nums text-[var(--admin-ink)]">
            {report.summary.avgDeltaVsCurrentKrw === null
              ? copy.na
              : `${report.summary.avgDeltaVsCurrentKrw >= 0 ? '+' : ''}${formatKrw(report.summary.avgDeltaVsCurrentKrw)}`}
          </p>
        </div>
      </section>

      {/* Template Price Consistency & FX-1380 Read-Only Simulation (Top Priority Verdict) */}
      <section className="rounded-[14px] bg-white shadow-[var(--admin-ring)]">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--admin-line)] px-4 py-3.5 md:px-5">
          <div>
            <h2 className="text-[14.5px] font-semibold text-[var(--admin-ink)]">
              {copy.consistencySectionTitle}
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--admin-muted)]">
              {copy.consistencySectionHint}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-pricing-export-csv
              data-size="sm"
              className="admin-btn admin-btn-primary"
              onClick={() =>
                downloadTextFile(
                  `twings-fx1380-repricing-${report.generatedAtIso.slice(0, 10)}.csv`,
                  csvContent,
                  'text/csv;charset=utf-8',
                )
              }
            >
              {copy.exportCsv}
            </button>
            <button
              type="button"
              data-pricing-export-md
              data-size="sm"
              className="admin-btn"
              onClick={() =>
                downloadTextFile(
                  `twings-fx1380-repricing-${report.generatedAtIso.slice(0, 10)}.md`,
                  markdownContent,
                  'text/markdown;charset=utf-8',
                )
              }
            >
              {copy.exportMd}
            </button>
            <button
              type="button"
              data-pricing-copy-md
              data-size="sm"
              className="admin-btn"
              onClick={handleCopyMarkdown}
            >
              {copiedMd ? copy.copiedMd : copy.copyMd}
            </button>
          </div>
        </header>

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--admin-line)] px-4 py-2.5 md:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  id: 'all' as const,
                  label: interpolate(copy.allStatuses, {
                    count: report.summary.totalRows,
                  }),
                },
                {
                  id: 'issues' as const,
                  label: `${copy.summaryCards.deficit}/${copy.summaryCards.belowFloor} (${riskCount})`,
                },
                { id: 'deficit_live' as const, label: copy.statusLabels.deficit_live },
                { id: 'below_1400_floor' as const, label: copy.statusLabels.below_1400_floor },
                {
                  id: 'unpriced' as const,
                  label: `${copy.statusLabels.unpriced} (${report.summary.unpricedRows})`,
                },
                {
                  id: 'unquotable' as const,
                  label: `${copy.statusLabels.unquotable} (${report.summary.unquotableRows})`,
                },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition ${
                  statusFilter === pill.id
                    ? 'bg-[#09090b] text-white'
                    : 'bg-[var(--admin-canvas)] text-[var(--admin-body)] hover:text-[var(--admin-ink)]'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={copy.allMedia}
              value={mediaFilter}
              onChange={(e) => setMediaFilter(e.target.value as MediaFilter)}
              className="h-[32px] rounded-[8px] border border-[var(--admin-line-strong)] bg-white px-2.5 text-[12px] text-[var(--admin-ink)]"
            >
              <option value="all">{copy.allMedia}</option>
              <option value="video">{copy.videoOnly}</option>
              <option value="image">{copy.imageOnly}</option>
            </select>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={copy.searchPlaceholder}
              className="h-[32px] w-[220px] rounded-[8px] border border-[var(--admin-line-strong)] bg-white px-2.5 text-[12px] text-[var(--admin-ink)] outline-none focus:border-[#09090b]"
            />
          </div>
        </div>

        <div className="overflow-x-auto px-2 pb-3 pt-1 md:px-3">
          {filteredRows.length === 0 ? (
            <p className="px-3 py-8 text-center text-[13px] text-[var(--admin-muted)]">
              {copy.emptyRows}
            </p>
          ) : (
            <table
              data-pricing-consistency-table
              className="w-full border-collapse text-left text-[12.5px] tabular-nums"
            >
              <thead>
                <tr className="h-[34px] border-b border-[var(--admin-line)] text-[11px] font-semibold text-[var(--admin-muted)]">
                  <th className="px-3 py-1.5">{copy.columns.template}</th>
                  <th className="px-3 py-1.5">{copy.columns.tierEngine}</th>
                  <th className="px-3 py-1.5 text-right">{copy.columns.currentKrw}</th>
                  <th className="px-3 py-1.5 text-right">{copy.columns.floor1400}</th>
                  <th className="px-3 py-1.5 text-right">{copy.columns.floor1380}</th>
                  <th className="px-3 py-1.5 text-right">{copy.columns.deltaKrw}</th>
                  <th className="px-3 py-1.5 text-right">{copy.columns.creditsDelta}</th>
                  <th className="px-3 py-1.5 text-right">{copy.columns.margin1380}</th>
                  <th className="px-3 py-1.5 text-right">{copy.columns.marginLive}</th>
                  <th className="px-3 py-1.5 text-right">{copy.columns.breakEvenFx}</th>
                  <th className="px-3 py-1.5">{copy.columns.status}</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr
                    key={`${row.templateId}-${row.tier}`}
                    data-pricing-template-row={row.slug}
                    className="h-[44px] border-b border-[var(--admin-line)] last:border-b-0 hover:bg-[var(--admin-canvas)]/70"
                  >
                    <td className="px-3 py-2 align-middle">
                      <div className="font-medium text-[var(--admin-ink)]">{row.displayTitle}</div>
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--admin-muted)]">
                        <span>{row.slug}</span>
                        <a
                          href={adminPromptInspectPath(row.templateId)}
                          className="underline hover:text-[var(--admin-ink)]"
                        >
                          {copy.inspectLink}
                        </a>
                        <a
                          href={adminPromptPath(row.templateId)}
                          className="underline hover:text-[var(--admin-ink)]"
                        >
                          {copy.editLink}
                        </a>
                      </div>
                    </td>
                    <td className="px-3 py-2 align-middle">
                      <div className="font-mono text-[11.5px] text-[var(--admin-ink)]">
                        {row.tier} · {row.engine}
                      </div>
                      <div className="text-[11px] text-[var(--admin-muted)]">
                        {row.medium === 'video' && row.runtimeSeconds
                          ? `${row.runtimeSeconds}s`
                          : row.imageFrames
                            ? `${row.imageFrames}f`
                            : copy.na}
                        {row.providerUsd !== null ? ` · $${row.providerUsd.toFixed(3)}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right align-middle font-semibold text-[var(--admin-ink)]">
                      {row.currentPriceKrw > 0 ? formatKrw(row.currentPriceKrw) : copy.na}
                    </td>
                    <td className="px-3 py-2 text-right align-middle text-[var(--admin-body)]">
                      {row.floor1400Krw !== null && row.proposed1400Krw !== null
                        ? `${formatKrw(row.floor1400Krw)} / ${formatKrw(row.proposed1400Krw)}`
                        : copy.na}
                    </td>
                    <td className="px-3 py-2 text-right align-middle font-medium text-[var(--admin-ink)]">
                      {row.floor1380Krw !== null && row.proposed1380Krw !== null
                        ? `${formatKrw(row.floor1380Krw)} / ${formatKrw(row.proposed1380Krw)}`
                        : copy.na}
                    </td>
                    <td className="px-3 py-2 text-right align-middle">
                      {row.deltaVsCurrentKrw === null
                        ? copy.na
                        : `${row.deltaVsCurrentKrw >= 0 ? '+' : ''}${formatKrw(row.deltaVsCurrentKrw)}`}
                    </td>
                    <td className="px-3 py-2 text-right align-middle font-mono text-[11.5px]">
                      {row.credits1400 !== null && row.credits1380 !== null
                        ? `${row.credits1400} → ${row.credits1380}`
                        : copy.na}
                    </td>
                    <td className="px-3 py-2 text-right align-middle">
                      {row.cardMargin1380Pct === null ? copy.na : `${row.cardMargin1380Pct.toFixed(1)}%`}
                    </td>
                    <td className="px-3 py-2 text-right align-middle">
                      <div
                        className={
                          row.cardLiveGrossMarginPct !== null && row.cardLiveGrossMarginPct < 0
                            ? 'font-semibold text-[var(--op-danger-ink)]'
                            : 'text-[var(--admin-ink)]'
                        }
                      >
                        {row.cardLiveGrossMarginPct === null
                          ? copy.na
                          : `${row.cardLiveGrossMarginPct.toFixed(1)}%`}
                      </div>
                      {row.isExternalMaker && row.cardLivePlatformMarginPct !== null ? (
                        <div className="text-[10.5px] text-[var(--admin-muted)]">
                          {interpolate(copy.makerSplitTag, {
                            pct: row.cardLivePlatformMarginPct.toFixed(1),
                          })}
                        </div>
                      ) : row.creditLiveMarginPct !== null ? (
                        <div className="text-[10.5px] text-[var(--admin-muted)]">
                          {interpolate(copy.creditMarginTag, {
                            pct: row.creditLiveMarginPct.toFixed(1),
                          })}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right align-middle text-[var(--admin-body)]">
                      {row.breakEvenFxKrwPerUsd === null
                        ? copy.na
                        : `${row.breakEvenFxKrwPerUsd.toLocaleString('ko-KR')}원`}
                    </td>
                    <td className="px-3 py-2 align-middle">
                      <StatusPill tone={statusTone(row.status)}>
                        {copy.statusLabels[row.status]}
                      </StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Video Model Pricing Matrix (Per-Second + Hover/Focus 10s Popover) */}
      <section className="rounded-[14px] bg-white shadow-[var(--admin-ring)]">
        <header className="border-b border-[var(--admin-line)] px-4 py-3.5 md:px-5">
          <h2 className="text-[14.5px] font-semibold text-[var(--admin-ink)]">
            {copy.videoSectionTitle}
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--admin-muted)]">{copy.videoSectionHint}</p>
        </header>
        <div className="overflow-x-auto px-2 pb-3 pt-1 md:overflow-visible md:px-3">
          <table
            data-pricing-video-table
            className="w-full border-collapse text-left text-[12.5px] tabular-nums"
          >
            <thead>
              <tr className="h-[34px] border-b border-[var(--admin-line)] text-[11px] font-semibold text-[var(--admin-muted)]">
                <th className="px-3 py-1.5">{copy.columns.model}</th>
                <th className="px-3 py-1.5">{copy.columns.source}</th>
                <th className="px-3 py-1.5 text-right">{copy.columns.res480}</th>
                <th className="px-3 py-1.5 text-right">{copy.columns.res720}</th>
                <th className="px-3 py-1.5 text-right">{copy.columns.res1080}</th>
                <th className="px-3 py-1.5">{copy.columns.refDiscount}</th>
                <th className="hidden px-3 py-1.5 lg:table-cell">{copy.columns.notes}</th>
              </tr>
            </thead>
            <tbody>
              {matrix.videoModels.map((model, rowIndex) => {
                const mapToUse =
                  useRefVideoRate && model.usdPerSecondWithRefVideo
                    ? model.usdPerSecondWithRefVideo
                    : model.usdPerSecond;
                return (
                  <tr
                    key={model.id}
                    className="h-[38px] border-b border-[var(--admin-line)] last:border-b-0 hover:bg-[var(--admin-canvas)]/70"
                  >
                    <td className="px-3 py-2 align-middle">
                      <div className="font-medium text-[var(--admin-ink)]">
                        {locale === 'ko' ? model.labelKo : model.label}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--admin-muted)]">
                        {model.modelId}
                      </div>
                    </td>
                    <td className="px-3 py-2 align-middle">
                      <span
                        data-pricing-source={model.source}
                        className="inline-flex items-center rounded-full border border-[var(--admin-line-strong)] bg-[var(--admin-canvas)] px-2 py-0.5 text-[11px] font-semibold text-[var(--admin-ink)]"
                      >
                        {model.source}
                      </span>
                    </td>
                    {(['480p', '720p', '1080p'] as const satisfies readonly VideoMatrixResolution[]).map(
                      (res) => {
                        const baseUsd = mapToUse[res];
                        if (baseUsd === undefined) {
                          return (
                            <td
                              key={res}
                              className="px-3 py-2 text-right align-middle text-[var(--admin-muted)]"
                            >
                              {copy.na}
                            </td>
                          );
                        }
                        const breakdown = computeVideo10sBreakdown({
                          usdPerSecond: baseUsd,
                          krwPerUsd: activeFx,
                          isSunra: model.isSunra,
                          includeSunraFee,
                        });
                        const cellId = `${model.id}-${res}`;
                        const popoverOpen = activePopoverCell === cellId;
                        const popoverPos =
                          rowIndex >= matrix.videoModels.length - 2
                            ? 'bottom-full mb-1.5'
                            : 'top-full mt-1.5';
                        return (
                          <td key={res} className="px-3 py-2 text-right align-middle">
                            <div
                              className="relative inline-block"
                              onMouseEnter={() => setActivePopoverCell(cellId)}
                              onMouseLeave={() => setActivePopoverCell((prev) => (prev === cellId ? null : prev))}
                            >
                              <button
                                type="button"
                                data-pricing-cell={cellId}
                                aria-describedby={`popover-${cellId}`}
                                onFocus={() => setActivePopoverCell(cellId)}
                                onBlur={() => setActivePopoverCell((prev) => (prev === cellId ? null : prev))}
                                onClick={() => setActivePopoverCell((prev) => (prev === cellId ? null : cellId))}
                                className="rounded-[6px] px-1.5 py-0.5 font-medium text-[var(--admin-ink)] underline decoration-dotted decoration-[var(--admin-line-strong)] underline-offset-4 hover:bg-white hover:shadow-[var(--admin-ring)] focus-visible:outline-2 focus-visible:outline-[#09090b]"
                              >
                                {currency === 'krw'
                                  ? formatKrw(breakdown.perSecondKrw)
                                  : formatUsdRate(breakdown.perSecondUsd, 4)}
                              </button>
                              <div
                                id={`popover-${cellId}`}
                                role="tooltip"
                                data-pricing-10s-popover={cellId}
                                className={`pointer-events-none absolute right-0 ${popoverPos} z-30 w-[min(230px,calc(100vw-2rem))] rounded-[10px] border border-[var(--admin-line-strong)] bg-[#09090b] p-3 text-left text-[11.5px] text-white shadow-xl ${
                                  popoverOpen ? 'block' : 'hidden'
                                }`}
                              >
                                <div className="font-semibold text-white">
                                  {interpolate(copy.popover.title, { res })} ·{' '}
                                  {locale === 'ko' ? model.labelKo : model.label}
                                </div>
                                <dl className="mt-2 space-y-1 text-[11px] text-white/85">
                                  <div className="flex justify-between gap-2">
                                    <dt>{copy.popover.apiCost}</dt>
                                    <dd className="font-semibold tabular-nums text-white">
                                      ${breakdown.tenSecondUsd.toFixed(2)} ·{' '}
                                      {formatKrw(breakdown.tenSecondKrw)}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between gap-2">
                                    <dt>{copy.popover.breakEven10s}</dt>
                                    <dd className="tabular-nums text-white">
                                      {formatKrw(breakdown.breakEven10sKrw)}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between gap-2">
                                    <dt>{copy.popover.target10s}</dt>
                                    <dd className="font-semibold tabular-nums text-white">
                                      {formatKrw(breakdown.targetFloor10sKrw)}
                                    </dd>
                                  </div>
                                </dl>
                              </div>
                            </div>
                          </td>
                        );
                      },
                    )}
                    <td className="px-3 py-2 align-middle">
                      <StatusPill tone={model.referenceVideoDiscount ? 'done' : 'hold'}>
                        {model.referenceVideoDiscount ? copy.refYes : copy.refNo}
                      </StatusPill>
                    </td>
                    <td className="hidden px-3 py-2 align-middle text-[11.5px] text-[var(--admin-muted)] lg:table-cell">
                      {locale === 'ko' ? model.noteKo : model.noteEn}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Image Model Pricing Matrix */}
      <section className="rounded-[14px] bg-white shadow-[var(--admin-ring)]">
        <header className="border-b border-[var(--admin-line)] px-4 py-3.5 md:px-5">
          <h2 className="text-[14.5px] font-semibold text-[var(--admin-ink)]">
            {copy.imageSectionTitle}
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--admin-muted)]">{copy.imageSectionHint}</p>
        </header>
        <div className="overflow-x-auto px-2 pb-2 pt-1 md:px-3">
          <table
            data-pricing-image-table
            className="w-full border-collapse text-left text-[12.5px] tabular-nums"
          >
            <thead>
              <tr className="h-[34px] border-b border-[var(--admin-line)] text-[11px] font-semibold text-[var(--admin-muted)]">
                <th className="px-3 py-1.5">{copy.columns.model}</th>
                <th className="px-3 py-1.5">{copy.columns.source}</th>
                <th className="px-3 py-1.5">{copy.columns.quality}</th>
                <th className="px-3 py-1.5 text-right">{copy.columns.baseUsd}</th>
                <th className="px-3 py-1.5 text-right">{copy.columns.oneRefCost}</th>
                <th className="px-3 py-1.5 text-right">{copy.columns.breakEven}</th>
                <th className="px-3 py-1.5 text-right">{copy.columns.targetFloor}</th>
              </tr>
            </thead>
            <tbody>
              {matrix.imageModels.map((img) => {
                const breakdown = computeImageRenderBreakdown({
                  usdPerRender1Ref: img.usdPerRender1Ref,
                  krwPerUsd: activeFx,
                  isSunra: img.isSunra,
                  includeSunraFee,
                });
                return (
                  <tr
                    key={img.id}
                    className="h-[38px] border-b border-[var(--admin-line)] last:border-b-0 hover:bg-[var(--admin-canvas)]/70"
                  >
                    <td className="px-3 py-2 align-middle">
                      <div className="font-medium text-[var(--admin-ink)]">{img.label}</div>
                      <div className="font-mono text-[11px] text-[var(--admin-muted)]">
                        {img.id} · {img.modelId}
                      </div>
                    </td>
                    <td className="px-3 py-2 align-middle">
                      <span
                        data-pricing-source={img.source}
                        className="inline-flex items-center rounded-full border border-[var(--admin-line-strong)] bg-[var(--admin-canvas)] px-2 py-0.5 text-[11px] font-semibold text-[var(--admin-ink)]"
                      >
                        {img.source}
                      </span>
                    </td>
                    <td className="px-3 py-2 align-middle font-mono text-[11.5px] text-[var(--admin-body)]">
                      {img.quality}
                      {img.tierUsd1Ref ? ' (1K/1.5K/2K)' : ''}
                    </td>
                    <td className="px-3 py-2 text-right align-middle text-[var(--admin-body)]">
                      {formatUsdRate(img.baseUsdPerRender, 4)}
                    </td>
                    <td className="px-3 py-2 text-right align-middle font-medium text-[var(--admin-ink)]">
                      {currency === 'krw'
                        ? formatKrw(breakdown.perRenderKrw)
                        : formatUsdRate(breakdown.perRenderUsd, 4)}
                    </td>
                    <td className="px-3 py-2 text-right align-middle text-[var(--admin-body)]">
                      {formatKrw(breakdown.breakEvenKrw)}
                    </td>
                    <td className="px-3 py-2 text-right align-middle font-semibold text-[var(--admin-ink)]">
                      {formatKrw(breakdown.targetFloorKrw)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
