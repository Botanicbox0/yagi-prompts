import { resolveRuntimeMode, type EnvLike } from '@/lib/runtime-mode';

/**
 * TWINGS LOOM (`/loom`) — in-app 4-variant rapid frontend prototyping lab.
 *
 * Strictly isolated from production customers (`twings.app`, `brand.twings.app`, `admin.twings.app`):
 * - Hard-closed (HTTP 404) whenever `VERCEL_ENV === 'production'` or `TWINGS_LOOM === 'off'`.
 * - Open automatically in local dev (`NODE_ENV !== 'production'`), local runtime (`PLAYBOOK_MODE=local`),
 *   or Vercel Preview deployments (`VERCEL_ENV === 'preview'`), or when explicitly opted in via `TWINGS_LOOM=on`.
 */
export function isLoomPath(pathname: string): boolean {
  return pathname === '/loom' || pathname.startsWith('/loom/');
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
