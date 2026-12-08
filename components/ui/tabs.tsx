'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import styles from './tokens.module.css';
import type { VisualForceState } from './button';

export interface TabItem {
  id: string;
  label: string;
  badge?: string;
  disabled?: boolean;
  forceState?: VisualForceState;
  content?: ReactNode;
}

export interface TabsProps {
  items: ReadonlyArray<TabItem>;
  value?: string;
  defaultValue?: string;
  onValueChange?: (id: string) => void;
  variant?: 'segmented' | 'underline';
  loading?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * Canonical TWINGS v2 Tabs primitive (`docs/design/DESIGN_SYSTEM.md` §4).
 * Full `role="tablist"` keyboard navigation; active state uses high-contrast monochrome inversion.
 */
export function Tabs({
  items,
  value,
  defaultValue,
  onValueChange,
  variant = 'segmented',
  loading = false,
  ariaLabel = 'Tabs',
  className,
}: TabsProps) {
  const baseId = useId();
  const [internal, setInternal] = useState(defaultValue ?? items[0]?.id ?? '');
  const activeId = value ?? internal;
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const select = (id: string) => {
    if (value === undefined) setInternal(id);
    onValueChange?.(id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const enabled = items
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => !item.disabled);
    if (enabled.length === 0) return;
    const currentPos = enabled.findIndex(({ item }) => item.id === activeId);
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const nextEntry = enabled[(currentPos + delta + enabled.length) % enabled.length];
    if (!nextEntry) return;
    event.preventDefault();
    select(nextEntry.item.id);
    tabRefs.current[nextEntry.idx]?.focus();
  };

  if (loading) {
    return (
      <div className={styles.tabsWrap} aria-busy="true">
        <div style={{ display: 'flex', gap: 8 }}>
          <span className={styles.skeleton} style={{ height: 34, width: 88, borderRadius: 9999 }} />
          <span className={styles.skeleton} style={{ height: 34, width: 96, borderRadius: 9999 }} />
          <span className={styles.skeleton} style={{ height: 34, width: 80, borderRadius: 9999 }} />
        </div>
      </div>
    );
  }

  const activeItem = items.find((item) => item.id === activeId) ?? items[0];

  return (
    <div className={[styles.tabsWrap, className].filter(Boolean).join(' ')}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        data-variant={variant}
        onKeyDown={onKeyDown}
        className={styles.tabList}
      >
        {items.map((item, idx) => {
          const selected = item.id === activeId;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={`${baseId}-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={item.content ? `${baseId}-panel-${item.id}` : undefined}
              tabIndex={selected ? 0 : -1}
              disabled={item.disabled}
              data-force-state={item.forceState === 'default' ? undefined : item.forceState}
              onClick={() => select(item.id)}
              className={styles.tabBtn}
            >
              <span>{item.label}</span>
              {item.badge && (
                <span style={{ opacity: 0.72, fontSize: '0.85em', fontVariantNumeric: 'tabular-nums' }}>
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {activeItem?.content !== undefined && (
        <div
          id={`${baseId}-panel-${activeItem.id}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${activeItem.id}`}
        >
          {activeItem.content}
        </div>
      )}
    </div>
  );
}
