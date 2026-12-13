'use client';

import { useMemo, useState } from 'react';

export interface QcBatchRunnerTemplateItem {
  id: string;
  slug: string;
  title: string;
  medium: 'video' | 'image';
  status: string;
  currentVersion: number;
  isUntested: boolean;
  estimatedQcUsd: number | null;
  estimatedQcKrw: number | null;
  completedSubjectSlugs: string[];
  autoSubjectSlug: string | null;
}

export interface QcBatchSubjectOption {
  id: string;
  slug: string;
  label: string;
  labelKo: string;
  look: 'female' | 'male';
}

export interface QcBatchRunnerProps {
  items: QcBatchRunnerTemplateItem[];
  subjects: QcBatchSubjectOption[];
  locale: 'ko' | 'en';
  maxItems?: number;
  labels: {
    heading: string;
    selectUntested: string;
    clearSelection: string;
    selectedSummary: string;
    estimateUnknown: string;
    subjectAutoLabel: string;
    duplicateWarning: string;
    duplicateConfirm: string;
    submitCta: string;
  };
}

/**
 * Interactive batch QC selector on `/admin/prompts/qc` with checkbox caps (max 10),
 * pre-run USD/KRW estimated total cost preview, and duplicate `(promptId, version, subject)` confirmation.
 */
export function QcBatchRunner({
  items,
  subjects,
  locale,
  maxItems = 10,
  labels,
}: QcBatchRunnerProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [subjectSlug, setSubjectSlug] = useState<string>('');
  const [confirmDuplicates, setConfirmDuplicates] = useState(false);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedItems = useMemo(
    () => items.filter((item) => selectedSet.has(item.id)),
    [items, selectedSet],
  );

  const { totalUsd, totalKrw, hasUnknownCost, duplicateCount } = useMemo(() => {
    let usd = 0;
    let krw = 0;
    let unknown = false;
    let dups = 0;
    for (const item of selectedItems) {
      if (item.estimatedQcUsd === null || item.estimatedQcKrw === null) {
        unknown = true;
      } else {
        usd += item.estimatedQcUsd;
        krw += item.estimatedQcKrw;
      }
      const resolvedSub = subjectSlug || item.autoSubjectSlug;
      if (resolvedSub && item.completedSubjectSlugs.includes(resolvedSub)) {
        dups += 1;
      }
    }
    return { totalUsd: usd, totalKrw: krw, hasUnknownCost: unknown, duplicateCount: dups };
  }, [selectedItems, subjectSlug]);

  const untestedIds = useMemo(
    () => items.filter((i) => i.isUntested).slice(0, maxItems).map((i) => i.id),
    [items, maxItems],
  );

  if (items.length === 0 || subjects.length === 0) return null;

  const toggleItem = (id: string) => {
    setConfirmDuplicates(false);
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= maxItems) return prev;
      return [...prev, id];
    });
  };

  const selectUntested = () => {
    setConfirmDuplicates(false);
    if (untestedIds.length > 0) {
      setSelectedIds(untestedIds);
    }
  };

  const usdText = `$${totalUsd.toFixed(2)}`;
  const krwText = `₩${totalKrw.toLocaleString(locale === 'ko' ? 'ko-KR' : 'en-US')}`;
  const baseUnknown = labels.estimateUnknown
    .replace('{count}', String(selectedItems.length))
    .replace('{max}', String(maxItems));
  const summaryText = hasUnknownCost
    ? totalUsd > 0
      ? `${baseUnknown} (${usdText} / ${krwText}+)`
      : baseUnknown
    : labels.selectedSummary
        .replace('{count}', String(selectedItems.length))
        .replace('{max}', String(maxItems))
        .replace('{usd}', usdText)
        .replace('{krw}', krwText);

  const canSubmit = selectedItems.length > 0 && (duplicateCount === 0 || confirmDuplicates);

  return (
    <section
      data-qc-batch-bar
      className="rounded-[14px] border border-[var(--admin-line)] bg-white p-3.5 shadow-[var(--admin-ring)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[13.5px] font-semibold text-[var(--admin-ink)]">{labels.heading}</h2>
          <span
            data-qc-batch-cost
            className="font-mono text-[12px] text-[var(--admin-body)] tabular-nums"
          >
            {summaryText}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-qc-batch-select-untested
            disabled={untestedIds.length === 0}
            onClick={selectUntested}
            data-size="sm"
            className="admin-btn disabled:opacity-45"
          >
            {labels.selectUntested}
          </button>
          {selectedItems.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setSelectedIds([]);
                setConfirmDuplicates(false);
              }}
              data-size="sm"
              data-variant="ghost"
              className="admin-btn"
            >
              {labels.clearSelection}
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto py-0.5">
        {items.map((item) => {
          const checked = selectedSet.has(item.id);
          const disabled = !checked && selectedIds.length >= maxItems;
          return (
            <label
              key={item.id}
              data-qc-batch-item={item.slug}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-2 py-1 text-[11.5px] transition ${
                checked
                  ? 'border-[var(--admin-ink)] bg-[var(--admin-ink)] text-white'
                  : disabled
                    ? 'border-[var(--admin-line)] bg-[var(--admin-canvas)] text-[var(--admin-muted)] opacity-55'
                    : 'border-[var(--admin-line)] bg-[var(--admin-canvas)] text-[var(--admin-ink)] hover:border-[var(--admin-line-strong)]'
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={() => toggleItem(item.id)}
                className="h-3.5 w-3.5"
                style={{ accentColor: '#09090b' }}
              />
              <span className="max-w-[160px] truncate font-medium">{item.title}</span>
              <span className="font-mono text-[10.5px] opacity-80 tabular-nums">
                {item.estimatedQcUsd !== null ? `$${item.estimatedQcUsd.toFixed(2)}` : '—'}
              </span>
            </label>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--admin-line)] pt-2.5">
        <input type="hidden" name="promptIds" value={selectedIds.join(',')} />
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            name="subjectSlug"
            value={subjectSlug}
            onChange={(e) => {
              setSubjectSlug(e.target.value);
              setConfirmDuplicates(false);
            }}
            aria-label={labels.subjectAutoLabel}
            className="h-8 rounded-[8px] border border-[var(--admin-line-strong)] bg-white px-2 text-[12px] text-[var(--admin-body)]"
          >
            <option value="">{labels.subjectAutoLabel}</option>
            {subjects.map((sub) => (
              <option key={sub.id} value={sub.slug}>
                {locale === 'ko' ? sub.labelKo : sub.label}
              </option>
            ))}
          </select>

          {duplicateCount > 0 ? (
            <label
              data-qc-batch-dup-confirm
              className="flex items-center gap-1.5 rounded-[8px] border border-[var(--op-warn-line,var(--admin-line-strong))] bg-[var(--admin-canvas)] px-2.5 py-1 text-[11.5px] text-[var(--admin-ink)]"
            >
              <input
                type="checkbox"
                name="confirmDuplicates"
                value="true"
                checked={confirmDuplicates}
                onChange={(e) => setConfirmDuplicates(e.target.checked)}
                className="h-3.5 w-3.5"
                style={{ accentColor: '#09090b' }}
              />
              <span>
                {labels.duplicateWarning.replace('{count}', String(duplicateCount))} —{' '}
                {labels.duplicateConfirm}
              </span>
            </label>
          ) : null}
        </div>

        <button
          type="submit"
          data-qc-batch-submit
          disabled={!canSubmit}
          data-size="sm"
          className="admin-btn admin-btn-primary disabled:opacity-45"
        >
          {labels.submitCta.replace('{count}', String(selectedItems.length))}
        </button>
      </div>
    </section>
  );
}
