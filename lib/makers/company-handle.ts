/**
 * Pure, client-safe helpers and shared wire types for internal company AI creative handles and names.
 * Zero server, Node, or database imports so `'use client'` pickers can share exact normalization rules.
 */

export const COMPANY_MAKER_HANDLE_RE = /^[a-z0-9_]{3,20}$/;
export const COMPANY_MAKER_DISPLAY_NAME_MAX = 40;
export const COMPANY_MAKER_HEADLINE_MAX = 80;
export const COMPANY_MAKER_BIO_MAX = 200;

export interface CompanyMakerOption {
  userId: string;
  handle: string;
  displayName: string | null;
  headline: string | null;
  bio: string | null;
  publicProfile: boolean;
}

/** Trims `@` and lowercases; returns the handle only if it matches `^[a-z0-9_]{3,20}$`. */
export function normalizeCompanyMakerHandle(raw: string): string | null {
  const cleaned = raw.trim().replace(/^@+/, '').toLowerCase();
  return COMPANY_MAKER_HANDLE_RE.test(cleaned) ? cleaned : null;
}

/**
 * Best-effort `@handle` suggestion from a display name (e.g. `"ai.creative bakery"` -> `"ai_creative_bakery"`).
 * Returns `""` when fewer than 3 ASCII `[a-z0-9_]` characters remain so the UI can prompt for a custom handle.
 */
export function suggestCompanyMakerHandle(displayName: string): string {
  const normalized = displayName
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20)
    .replace(/_+$/g, '');
  return COMPANY_MAKER_HANDLE_RE.test(normalized) ? normalized : '';
}
