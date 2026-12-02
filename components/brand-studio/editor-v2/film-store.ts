'use client';

import { composeStorageKey } from '@/lib/brand-studio/compose/timeline';

/**
 * Local browser mirror for the organization's film (`composeStorageKey(organizationId)` for the legacy/default
 * slot, or `<composeStorageKey(organizationId)>:<scopeId>` per server video project / brand project).
 *
 * Browser storage can be missing, full, or blocked, so every access is guarded inside try/catch
 * (tests/brand-studio/editor-v2/flag-gate.test.ts).
 */
export type FilmRead = { ok: true; text: string | null } | { ok: false };

export function filmStorageKey(organizationId: string, scopeId?: string | null): string {
  const base = composeStorageKey(organizationId);
  return scopeId && scopeId !== 'own' ? `${base}:${scopeId}` : base;
}

export function readFilmText(organizationId: string, scopeId?: string | null): FilmRead {
  try {
    return { ok: true, text: window.localStorage.getItem(filmStorageKey(organizationId, scopeId)) };
  } catch {
    return { ok: false };
  }
}

export function writeFilmText(organizationId: string, text: string, scopeId?: string | null): boolean {
  try {
    window.localStorage.setItem(filmStorageKey(organizationId, scopeId), text);
    return true;
  } catch {
    return false;
  }
}

/** Calls `onChange` with the new text when another tab writes this film slot. */
export function watchFilmText(organizationId: string, onChange: (text: string | null) => void, scopeId?: string | null): () => void {
  const key = filmStorageKey(organizationId, scopeId);
  const listener = (event: StorageEvent) => {
    try {
      if (event.key !== key || event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }
    onChange(event.newValue);
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}
