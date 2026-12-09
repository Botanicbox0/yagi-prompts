'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ADMIN_CHORD_SHORTCUTS, ADMIN_NAV_PATHS } from '@/lib/admin/workflow';

export interface CommandRouteItem {
  id: string;
  label: string;
  group: string;
  href: string;
  keywords?: string;
  shortcut?: string;
}

export interface CommandSearchTarget {
  id: 'renders' | 'payments' | 'users' | 'prompts' | 'inquiries';
  label: string;
  action: string;
  placeholder: string;
}

export interface CommandPaletteCopy {
  triggerLabel: string;
  shortcutHint: string;
  dialogLabel: string;
  searchPlaceholder: string;
  closeLabel: string;
  navHeading: string;
  lookupHeading: string;
  uuidHeading: string;
  emptyText: string;
  searchActionBadge: string;
  uuid: {
    renderDetail: string;
    promptDetail: string;
    orgDetail: string;
    searchRender: string;
    searchPayment: string;
    searchUser: string;
    searchPrompt: string;
  };
  shortcutsHeading: string;
  shortcutList: ReadonlyArray<{ keys: string; desc: string }>;
}

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_HEX_RX = /^[0-9a-f]{6,12}$/i;

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function fmtTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? '');
}

/**
 * Global Topbar Command Palette (`⌘K` / `Ctrl K`, `/` search focus, `g+key` chords, `?` help).
 * Mounted inside `header.admin-topbar` (outside `<main>` so SSR news snapshots stay immutable).
 */
export function AdminCommandPalette({
  routes,
  targets,
  copy,
}: {
  routes: CommandRouteItem[];
  targets: CommandSearchTarget[];
  copy: CommandPaletteCopy;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [triggerHint, setTriggerHint] = useState(copy.shortcutHint);
  const gChordRef = useRef<number>(0);

  useEffect(() => {
    setTriggerHint(copy.shortcutHint);
    if (typeof navigator !== 'undefined' && !/Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)) {
      setTriggerHint('Ctrl K');
    }
  }, [copy.shortcutHint]);

  const openDialog = (helpMode = false) => {
    setShowHelp(helpMode);
    setQuery('');
    setActiveIndex(0);
    setOpen(true);
    const dlg = dialogRef.current;
    if (dlg && !dlg.open) dlg.showModal();
    window.setTimeout(() => inputRef.current?.focus(), 20);
  };

  const closeDialog = () => {
    setOpen(false);
    setShowHelp(false);
    const dlg = dialogRef.current;
    if (dlg?.open) dlg.close();
  };

  const allowedHrefs = useMemo(() => new Set(routes.map((r) => r.href)), [routes]);

  useEffect(() => {
    const chordMap: Record<string, string> = {};
    for (const [letter, navKey] of Object.entries(ADMIN_CHORD_SHORTCUTS)) {
      const href = ADMIN_NAV_PATHS[navKey];
      if (allowedHrefs.has(href)) chordMap[letter] = href;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (open) closeDialog();
        else openDialog(false);
        return;
      }

      if (event.key === 'Escape' && open) {
        closeDialog();
        return;
      }

      if (open || isTypingTarget(event.target)) return;

      if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const searchInput = document.querySelector<HTMLInputElement>(
          '.admin-main input[type="search"], [data-admin-quick-search] input[type="search"]',
        );
        if (searchInput) {
          event.preventDefault();
          searchInput.focus();
          searchInput.select();
        }
        return;
      }

      if (event.key === '?' && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        openDialog(true);
        return;
      }

      const lower = event.key.toLowerCase();
      if (lower === 'g' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        gChordRef.current = Date.now();
        return;
      }

      if (!event.metaKey && !event.ctrlKey && !event.altKey && Date.now() - gChordRef.current < 900 && chordMap[lower]) {
        event.preventDefault();
        gChordRef.current = 0;
        window.location.assign(chordMap[lower]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [allowedHrefs, open]);

  const trimmed = query.trim();
  const qLower = trimmed.toLowerCase();

  const uuidDirectItems = useMemo(() => {
    if (!UUID_RX.test(trimmed) && !SHORT_HEX_RX.test(trimmed)) return [];
    const encoded = encodeURIComponent(trimmed);
    const items = [
      { id: 'uuid-render-search', label: fmtTemplate(copy.uuid.searchRender, { q: trimmed }), href: `/admin/renders?q=${encoded}` },
      { id: 'uuid-pay-search', label: fmtTemplate(copy.uuid.searchPayment, { q: trimmed }), href: `/admin/payments?q=${encoded}` },
      { id: 'uuid-user-search', label: fmtTemplate(copy.uuid.searchUser, { q: trimmed }), href: `/admin/users?q=${encoded}` },
      { id: 'uuid-prompt-search', label: fmtTemplate(copy.uuid.searchPrompt, { q: trimmed }), href: `/admin/prompts?q=${encoded}` },
    ];
    if (UUID_RX.test(trimmed)) {
      const short = trimmed.slice(0, 8);
      items.unshift(
        { id: 'uuid-render-direct', label: fmtTemplate(copy.uuid.renderDetail, { id: short }), href: `/admin/renders/${trimmed}` },
        { id: 'uuid-prompt-direct', label: fmtTemplate(copy.uuid.promptDetail, { id: short }), href: `/admin/prompts/${trimmed}` },
        { id: 'uuid-org-direct', label: fmtTemplate(copy.uuid.orgDetail, { id: short }), href: `/admin/brand-workspace/organizations/${trimmed}` },
      );
    }
    return items;
  }, [copy.uuid, trimmed]);

  const filteredRoutes = useMemo(() => {
    if (!qLower) return routes.slice(0, 12);
    return routes
      .filter((r) => {
        const hay = `${r.label} ${r.group} ${r.href} ${r.keywords ?? ''}`.toLowerCase();
        return hay.includes(qLower);
      })
      .slice(0, 14);
  }, [qLower, routes]);

  const lookupActions = useMemo(() => {
    if (!trimmed) return [];
    const encoded = encodeURIComponent(trimmed);
    return targets.map((t) => ({
      id: `lookup-${t.id}`,
      label: `${t.label}: "${trimmed}"`,
      href: `${t.action}?q=${encoded}`,
    }));
  }, [targets, trimmed]);

  const flatItems = useMemo(() => {
    if (showHelp) return [];
    return [
      ...uuidDirectItems.map((item) => ({ id: item.id, href: item.href })),
      ...filteredRoutes.map((route) => ({ id: route.id, href: route.href })),
      ...lookupActions.map((item) => ({ id: item.id, href: item.href })),
    ];
  }, [filteredRoutes, lookupActions, showHelp, uuidDirectItems]);

  const safeActiveIndex = flatItems.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), flatItems.length - 1);
  const activeItem = safeActiveIndex >= 0 ? flatItems[safeActiveIndex] : undefined;

  useEffect(() => {
    if (!open || !activeItem) return;
    document.getElementById(`cmd-opt-${activeItem.id}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeItem, open]);

  const flatOffsetForRoutes = uuidDirectItems.length;
  const flatOffsetForLookup = uuidDirectItems.length + filteredRoutes.length;

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (showHelp || flatItems.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatItems.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(flatItems.length - 1);
    } else if (event.key === 'Enter' && activeItem) {
      event.preventDefault();
      closeDialog();
      window.location.assign(activeItem.href);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => openDialog(false)}
        data-admin-command-trigger
        className="admin-cmd-trigger"
        aria-label={copy.dialogLabel}
      >
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
          <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <span>{copy.triggerLabel}</span>
        <kbd className="admin-cmd-kbd">{triggerHint}</kbd>
      </button>

      <dialog
        ref={dialogRef}
        className="admin-cmd-dialog"
        data-admin-command-palette
        aria-label={copy.dialogLabel}
        onClick={(e) => {
          if (e.target === dialogRef.current) closeDialog();
        }}
        onCancel={(e) => {
          e.preventDefault();
          closeDialog();
        }}
      >
        <div className="flex items-center gap-2 border-b border-[var(--admin-line)] px-4 py-2.5">
          <svg viewBox="0 0 16 16" width="15" height="15" className="shrink-0 text-[var(--admin-muted)]" aria-hidden="true">
            <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded={open && !showHelp}
            aria-controls="admin-cmd-listbox"
            aria-autocomplete="list"
            aria-activedescendant={activeItem ? `cmd-opt-${activeItem.id}` : undefined}
            value={query}
            onKeyDown={onInputKeyDown}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
              if (showHelp) setShowHelp(false);
            }}
            placeholder={copy.searchPlaceholder}
            aria-label={copy.searchPlaceholder}
            data-admin-command-input
            className="min-w-0 flex-1 bg-transparent py-1 text-[13.5px] text-[var(--admin-ink)] outline-none"
          />
          <button
            type="button"
            onClick={() => setShowHelp((prev) => !prev)}
            className="admin-btn"
            data-size="sm"
            data-variant="ghost"
            aria-label={copy.shortcutsHeading}
            aria-pressed={showHelp}
          >
            ?
          </button>
          <button
            type="button"
            onClick={closeDialog}
            aria-label={copy.closeLabel}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] text-[var(--admin-muted)] hover:bg-[var(--admin-wash)] hover:text-[var(--admin-ink)]"
          >
            ✕
          </button>
        </div>

        <div id="admin-cmd-listbox" role="listbox" aria-label={copy.navHeading} className="min-h-0 flex-1 overflow-y-auto p-3 space-y-4">
          {showHelp ? (
            <div>
              <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--admin-muted)]">
                {copy.shortcutsHeading}
              </p>
              <ul className="divide-y divide-[var(--admin-line)] rounded-[12px] border border-[var(--admin-line)] bg-[var(--admin-canvas)]">
                {copy.shortcutList.map((row) => (
                  <li key={row.keys} className="flex items-center justify-between gap-3 px-3 py-2 text-[12.5px]">
                    <span className="text-[var(--admin-body)]">{row.desc}</span>
                    <kbd className="admin-cmd-kbd">{row.keys}</kbd>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              {uuidDirectItems.length > 0 && (
                <div role="group" aria-labelledby="cmd-grp-uuid">
                  <p id="cmd-grp-uuid" role="presentation" className="px-2 pb-1.5 text-[11px] font-semibold text-[var(--admin-muted)]">
                    {copy.uuidHeading}
                  </p>
                  <ul role="presentation" className="space-y-0.5">
                    {uuidDirectItems.map((item, idx) => {
                      const isActive = idx === safeActiveIndex;
                      return (
                        <li key={item.id} role="presentation">
                          <a
                            id={`cmd-opt-${item.id}`}
                            role="option"
                            aria-selected={isActive}
                            data-active={isActive ? 'true' : undefined}
                            href={item.href}
                            onMouseEnter={() => setActiveIndex(idx)}
                            onClick={closeDialog}
                            className="admin-cmd-item flex items-center justify-between rounded-[8px] px-2.5 py-2 text-[13px] font-medium text-[var(--admin-ink)] hover:bg-[var(--admin-wash)]"
                          >
                            <span>{item.label}</span>
                            <span className="text-[11.5px] text-[var(--admin-muted)]">↵</span>
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <div role="group" aria-labelledby="cmd-grp-nav">
                <p id="cmd-grp-nav" role="presentation" className="px-2 pb-1.5 text-[11px] font-semibold text-[var(--admin-muted)]">
                  {copy.navHeading}
                </p>
                {filteredRoutes.length === 0 ? (
                  <p role="presentation" className="px-2.5 py-3 text-[12.5px] text-[var(--admin-muted)]">{copy.emptyText}</p>
                ) : (
                  <ul role="presentation" className="space-y-0.5">
                    {filteredRoutes.map((route, idx) => {
                      const flatIdx = flatOffsetForRoutes + idx;
                      const isActive = flatIdx === safeActiveIndex;
                      return (
                        <li key={route.id} role="presentation">
                          <a
                            id={`cmd-opt-${route.id}`}
                            role="option"
                            aria-selected={isActive}
                            data-active={isActive ? 'true' : undefined}
                            href={route.href}
                            onMouseEnter={() => setActiveIndex(flatIdx)}
                            onClick={closeDialog}
                            className="admin-cmd-item flex items-center justify-between gap-3 rounded-[8px] px-2.5 py-2 text-[13px] text-[var(--admin-ink)] hover:bg-[var(--admin-wash)]"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="truncate font-medium">{route.label}</span>
                              <span className="text-[11.5px] text-[var(--admin-muted)]">{route.group}</span>
                            </span>
                            <span className="flex items-center gap-2 shrink-0">
                              {route.shortcut && <kbd className="admin-cmd-kbd">{route.shortcut}</kbd>}
                              <span className="font-mono text-[11px] text-[var(--admin-muted)]">{route.href}</span>
                            </span>
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {lookupActions.length > 0 && (
                <div role="group" aria-labelledby="cmd-grp-lookup">
                  <p id="cmd-grp-lookup" role="presentation" className="px-2 pb-1.5 text-[11px] font-semibold text-[var(--admin-muted)]">
                    {copy.lookupHeading}
                  </p>
                  <ul role="presentation" className="space-y-0.5">
                    {lookupActions.map((item, idx) => {
                      const flatIdx = flatOffsetForLookup + idx;
                      const isActive = flatIdx === safeActiveIndex;
                      return (
                        <li key={item.id} role="presentation">
                          <a
                            id={`cmd-opt-${item.id}`}
                            role="option"
                            aria-selected={isActive}
                            data-active={isActive ? 'true' : undefined}
                            href={item.href}
                            onMouseEnter={() => setActiveIndex(flatIdx)}
                            onClick={closeDialog}
                            className="admin-cmd-item flex items-center justify-between rounded-[8px] px-2.5 py-2 text-[13px] text-[var(--admin-ink)] hover:bg-[var(--admin-wash)]"
                          >
                            <span>{item.label}</span>
                            <span className="text-[11.5px] text-[var(--admin-muted)]">{copy.searchActionBadge}</span>
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
