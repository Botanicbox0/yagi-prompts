import { tossKeyKind } from '@/lib/flags';

/**
 * Freestyle Studio runtime gates.
 * Kept isolated from `lib/flags.ts` to avoid merge conflicts with active subscription work.
 */
export function freestyleStudioOpen(env: Record<string, string | undefined> = process.env): boolean {
  return env.TWINGS_FREESTYLE_STUDIO?.trim().toLowerCase() !== 'off';
}

export function freestyleCreditPacksOpen(env: Record<string, string | undefined> = process.env): boolean {
  if (env.TWINGS_FREESTYLE_CREDIT_PACKS?.trim().toLowerCase() === 'off') return false;
  if (env.VERCEL_ENV === 'production') {
    return tossKeyKind(env) === 'live';
  }
  return true;
}
