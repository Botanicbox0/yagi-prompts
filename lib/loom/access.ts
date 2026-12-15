import { resolveRuntimeMode, type EnvLike } from '@/lib/runtime-mode';

/**
 * TWINGS LOOM (`/loom`) — in-app 4-variant rapid frontend prototyping lab.
 *
 * Strictly isolated from production customers (`twings.app`, `brand.twings.app`, `admin.twings.app`):
 * - Hard-closed (HTTP 404) whenever `VERCEL_ENV === 'production'` or `TWINGS_LOOM === 'off'`.
 * - Open automatically in local dev (`NODE_ENV !== 'production'`), local runtime (`PLAYBOOK_MODE=local`),
 *   or Vercel Preview deployments (`VERCEL_ENV === 'preview'`), or when explicitly opted in via `TWINGS_LOOM=on`.
 */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function extractHostname(hostHeader: string | null | undefined): string | null {
  const raw = hostHeader?.trim().toLowerCase();
  if (!raw) return null;
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    return end === -1 ? null : raw.slice(0, end + 1);
  }
  const colonIdx = raw.indexOf(':');
  return colonIdx === -1 ? raw : raw.slice(0, colonIdx);
}

export function isLoomPath(pathname: string): boolean {
  return pathname === '/loom' || pathname.startsWith('/loom/');
}

export function isLoomApiPath(pathname: string): boolean {
  return pathname === '/api/loom' || pathname.startsWith('/api/loom/');
}

export function isLoomLabOpen(env: EnvLike = process.env): boolean {
  const override = env.TWINGS_LOOM?.trim().toLowerCase();
  if (override === 'off') return false;
  if (override === 'on') return true;
  if (env.VERCEL_ENV?.trim().toLowerCase() === 'production') return false;
  return (
    resolveRuntimeMode(env) === 'local' ||
    env.NODE_ENV !== 'production' ||
    env.VERCEL_ENV?.trim().toLowerCase() === 'preview'
  );
}

/**
 * Local desktop studio actions (creating studies, running Astra 6.3, exporting standalone HTML,
 * syncing OpenPencil `.fig`) are strictly restricted to the developer's loopback machine —
 * never enabled on any Vercel cloud deployment (production OR preview).
 */
export function isLoomLocalStudioAllowed(
  env: EnvLike = process.env,
  hostHeader?: string | null,
): boolean {
  if (!isLoomLabOpen(env)) return false;
  if (env.VERCEL?.trim() || env.VERCEL_ENV?.trim()) return false;
  if (hostHeader !== undefined) {
    const hostname = extractHostname(hostHeader);
    if (!hostname || !LOOPBACK_HOSTS.has(hostname)) return false;
  }
  return true;
}
