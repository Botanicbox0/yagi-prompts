'use client';

import type { FormEvent } from 'react';
import { QcPurgeFailedButton } from '@/components/admin/qc-board-actions';
import { interpolate } from '@/lib/i18n/format';
import { ADMIN_PROMPTS_QC_PATH } from '@/lib/prompts/links';
import {
  QC_BOARD_LIVE_FILTERS,
  QC_BOARD_MEDIUM_FILTERS,
  QC_BOARD_ORIGIN_FILTERS,
  QC_BOARD_RESOLUTION_FILTERS,
  QC_BOARD_SORT_OPTIONS,
  QC_BOARD_VERDICT_FILTERS,
  qcBoardHref,
  type QcBoardFilter,
  type QcBoardLiveFilter,
  type QcBoardMediumFilter,
  type QcBoardOriginFilter,
  type QcBoardResolutionFilter,
  type QcBoardSortOption,
} from '@/lib/prompts/qc-types';

export interface QcFilterBarProps {
  filter: QcBoardFilter & {
    origin: QcBoardOriginFilter;
    medium: QcBoardMediumFilter;
    live: QcBoardLiveFilter;
    sort: QcBoardSortOption;
    includeFailed: boolean;
  };
  originCounts: { all: number; internal: number; maker: number };
  mediumTemplateCounts: { all: number; video: number; image: number };
  liveCounts: { all: number; live: number; unlisted: number };
  failedCount: number;
  failedRenderIds: string[];
  hasActiveFilters: boolean;
  copy: {
    originFilter: string;
    originFilters: Record<QcBoardOriginFilter, string>;
    mediumFilter: string;
    mediumFilters: Record<QcBoardMediumFilter, string>;
    liveFilter: string;
    liveFilters: Record<QcBoardLiveFilter, string>;
    verdictFilter: string;
    verdicts: Record<'all' | 'unreviewed' | 'pass' | 'fail' | 'hold', string>;
    resolutionFilter: string;
    resolutions: Record<QcBoardResolutionFilter, string>;
    sortFilter: string;
    sortOptions: Record<QcBoardSortOption, string>;
    searchPlaceholder: string;
    filterApply: string;
    filterReset: string;
    searchLabel: string;
    showFailedToggle: string;
    hideFailedToggle: string;
    hideFailedToggleEmpty: string;
    purgeFailedRuns: string;
    purgingFailedRuns: string;
    purgeFailedConfirm: string;
    purgeFailedError: string;
  };
}

/**
 * Clean SOTA filter bar for `/admin/prompts/qc`:
 * - Top row: Origin tabs (`전체 | 사내 템플릿 | 메이커 템플릿`), Medium tabs (`전체 | 영상 | 이미지`),
 *   Live split (`전체 | 라이브 | 미게시`), and failed-run toggle.
 * - Second row: Progressive-enhancement GET form for Verdict, Video Quality (hidden on image), Sort, and Search.
 */
export function QcFilterBar({
  filter,
  originCounts,
  mediumTemplateCounts,
  liveCounts,
  failedCount,
  failedRenderIds,
  hasActiveFilters,
  copy,
}: QcFilterBarProps) {
  const showResolutionSelect = filter.medium !== 'image';
  const showFailedControls = failedCount > 0 || filter.includeFailed;

  const handleSelectChange = (event: FormEvent<HTMLSelectElement>) => {
    event.currentTarget.form?.requestSubmit();
  };

  return (
    <div
      data-qc-filter-bar
      className="mt-4 flex flex-col gap-3 rounded-[14px] border border-[var(--admin-line)] bg-white p-3.5 shadow-[var(--admin-ring)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <nav className="admin-filters" data-qc-origin-tabs aria-label={copy.originFilter}>
            <ul>
              {QC_BOARD_ORIGIN_FILTERS.map((key) => (
                <li key={key}>
                  <a
                    href={qcBoardHref(filter, { origin: key })}
                    data-filter={`origin-${key}`}
                    aria-current={filter.origin === key ? 'true' : undefined}
                  >
                    {copy.originFilters[key]}
                    <span className="admin-filter-count">{originCounts[key]}</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <nav className="admin-filters" data-qc-medium-tabs aria-label={copy.mediumFilter}>
            <ul>
              {QC_BOARD_MEDIUM_FILTERS.map((key) => (
                <li key={key}>
                  <a
                    href={qcBoardHref(filter, { medium: key })}
                    data-filter={`medium-${key}`}
                    aria-current={filter.medium === key ? 'true' : undefined}
                  >
                    {copy.mediumFilters[key]}
                    <span className="admin-filter-count">{mediumTemplateCounts[key]}</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <nav className="admin-filters" data-qc-live-tabs aria-label={copy.liveFilter}>
            <ul>
              {QC_BOARD_LIVE_FILTERS.map((key) => (
                <li key={key}>
                  <a
                    href={qcBoardHref(filter, { live: key })}
                    data-filter={`live-${key}`}
                    aria-current={filter.live === key ? 'true' : undefined}
                  >
                    {copy.liveFilters[key]}
                    <span className="admin-filter-count">{liveCounts[key]}</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        {showFailedControls ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <a
              href={qcBoardHref(filter, { includeFailed: !filter.includeFailed })}
              data-qc-failed-toggle
              aria-pressed={filter.includeFailed ? 'true' : 'false'}
              data-size="sm"
              className={
                filter.includeFailed
                  ? 'admin-btn border-[var(--admin-ink)] bg-[var(--admin-wash)] font-medium text-[var(--admin-ink)]'
                  : 'admin-btn'
              }
            >
              {filter.includeFailed
                ? failedCount > 0
                  ? interpolate(copy.hideFailedToggle, { count: failedCount })
                  : copy.hideFailedToggleEmpty
                : interpolate(copy.showFailedToggle, { count: failedCount })}
            </a>
            {filter.includeFailed && failedRenderIds.length > 0 ? (
              <QcPurgeFailedButton
                renderIds={failedRenderIds}
                labels={{
                  purgeLabel: copy.purgeFailedRuns,
                  purgingLabel: copy.purgingFailedRuns,
                  confirm: copy.purgeFailedConfirm,
                  error: copy.purgeFailedError,
                }}
              />
            ) : null}
          </div>
        ) : null}
      </div>

      <form
        method="get"
        action={ADMIN_PROMPTS_QC_PATH}
        role="search"
        className="flex flex-wrap items-center gap-2 border-t border-[var(--admin-line)] pt-2.5"
      >
        {filter.origin !== 'all' ? <input type="hidden" name="origin" value={filter.origin} /> : null}
        {filter.medium !== 'all' ? <input type="hidden" name="medium" value={filter.medium} /> : null}
        {filter.live !== 'all' ? <input type="hidden" name="live" value={filter.live} /> : null}
        {filter.includeFailed ? <input type="hidden" name="failed" value="1" /> : null}

        <label className="flex items-center gap-1.5 text-[12px] text-[var(--admin-muted)]">
          <span className="shrink-0 font-medium">{copy.verdictFilter}</span>
          <select
            name="verdict"
            defaultValue={filter.verdict}
            onChange={handleSelectChange}
            className="h-9 rounded-[8px] border border-[var(--admin-line-strong)] bg-white px-2.5 text-[12.5px] text-[var(--admin-ink)]"
          >
            {QC_BOARD_VERDICT_FILTERS.map((key) => (
              <option key={key} value={key}>
                {copy.verdicts[key]}
              </option>
            ))}
          </select>
        </label>

        {showResolutionSelect ? (
          <label className="flex items-center gap-1.5 text-[12px] text-[var(--admin-muted)]">
            <span className="shrink-0 font-medium">{copy.resolutionFilter}</span>
            <select
              name="resolution"
              defaultValue={filter.resolution === 'image' ? 'all' : filter.resolution}
              onChange={handleSelectChange}
              className="h-9 rounded-[8px] border border-[var(--admin-line-strong)] bg-white px-2.5 text-[12.5px] text-[var(--admin-ink)]"
            >
              {QC_BOARD_RESOLUTION_FILTERS.map((key) => (
                <option key={key} value={key}>
                  {copy.resolutions[key]}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <label className="flex items-center gap-1.5 text-[12px] text-[var(--admin-muted)]">
          <span className="shrink-0 font-medium">{copy.sortFilter}</span>
          <select
            name="sort"
            defaultValue={filter.sort}
            onChange={handleSelectChange}
            className="h-9 rounded-[8px] border border-[var(--admin-line-strong)] bg-white px-2.5 text-[12.5px] text-[var(--admin-ink)]"
          >
            {QC_BOARD_SORT_OPTIONS.map((key) => (
              <option key={key} value={key}>
                {copy.sortOptions[key]}
              </option>
            ))}
          </select>
        </label>

        <div className="flex min-w-[220px] flex-1 items-center gap-1.5">
          <input
            type="search"
            name="q"
            defaultValue={filter.query}
            placeholder={copy.searchPlaceholder}
            aria-label={copy.searchLabel}
            className="h-9 min-w-0 flex-1 rounded-[8px] border border-[var(--admin-line-strong)] bg-white px-3 text-[12.5px] text-[var(--admin-ink)] placeholder:text-[var(--admin-muted)]"
          />
          <button type="submit" className="admin-btn min-h-[36px] px-3.5 text-[12.5px]">
            {copy.filterApply}
          </button>
          {hasActiveFilters ? (
            <a href={ADMIN_PROMPTS_QC_PATH} className="admin-btn min-h-[36px] px-3 text-[12.5px]">
              {copy.filterReset}
            </a>
          ) : null}
        </div>
      </form>
    </div>
  );
}
