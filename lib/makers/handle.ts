/**
 * A maker's public handle: the one rule the browser (the session observer in the site nav) and the server
 * (profile writes, public routes) both apply.
 *
 * It lives apart from `./profile` because the nav ships to every page: `profile` holds the settings reads and
 * writes and their schema probes, and none of that belongs in a browser bundle for the sake of one pure check.
 */
export const MAKER_HANDLE_PATTERN = /^[a-z0-9_]{3,20}$/;

/** `@Jun_01 ` → `jun_01`. Anything outside 3–20 lowercase letters, digits and underscores is null. */
export function makerHandleOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const handle = value.trim().replace(/^@/, '').toLowerCase();
  return MAKER_HANDLE_PATTERN.test(handle) ? handle : null;
}
