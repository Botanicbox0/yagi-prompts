'use client';

import { useState } from 'react';

export interface QuickSearchTarget {
  id: string;
  label: string;
  action: string;
  placeholder: string;
}

export interface AdminQuickSearchProps {
  heading: string;
  targetLabel: string;
  findLabel: string;
  targets: QuickSearchTarget[];
}

/**
 * Unified 1-line quick lookup bar for `/admin` replacing the stacked 5-form grid.
 * Preserves native GET navigation (`action={active.action}?q=...`) so filtered URLs are shareable.
 */
export function AdminQuickSearch({
  heading,
  targetLabel,
  findLabel,
  targets,
}: AdminQuickSearchProps) {
  const [selectedId, setSelectedId] = useState<string>(() => targets[0]?.id ?? 'renders');
  const active = targets.find((item) => item.id === selectedId) ?? targets[0];
  if (!active) return null;

  return (
    <section
      className="admin-quick-search"
      data-admin-quick-search
      aria-label={heading}
    >
      <div
        role="group"
        aria-label={targetLabel}
        className="flex flex-wrap items-center gap-1"
      >
        {targets.map((item) => {
          const current = item.id === active.id;
          return (
            <button
              key={item.id}
              type="button"
              data-quick-target={item.id}
              aria-pressed={current}
              onClick={() => setSelectedId(item.id)}
              className={`min-h-[28px] rounded-full px-3 text-[12px] transition ${
                current
                  ? 'bg-[#ECECEF] font-semibold text-[#09090B] ring-1 ring-inset ring-[rgba(9,9,11,0.22)]'
                  : 'border border-[var(--admin-line)] bg-white font-medium text-[var(--admin-body)] hover:text-[var(--admin-ink)]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <form method="get" action={active.action} role="search">
        <input
          type="search"
          name="q"
          placeholder={active.placeholder}
          aria-label={active.placeholder}
        />
        <button type="submit" className="admin-btn">
          {findLabel}
        </button>
      </form>
    </section>
  );
}
