/**
 * Local-only LOOM signed-in screen preview seam (`playbook_loom_persona` cookie).
 *
 * Kept in its own module separate from `lib/auth/dev-identity.ts` so existing
 * middleware test mocks of `dev-identity.ts` remain untouched.
 *
 * Three hard fences:
 *   1. `NODE_ENV !== 'production'` (dead-code-eliminated in `next build` / `sweep:anon` / Vercel)
 *   2. Both `TWINGS_LOOM === 'on'` AND `PLAYBOOK_MODE === 'local'` must be explicitly set
 *   3. Maps strictly to local PGlite fixture profile UUIDs (`member`/`brand` -> free fixture, `admin` -> admin fixture).
 */
export const LOOM_PERSONA_COOKIE = 'playbook_loom_persona';
export type LoomPersonaRole = 'anon' | 'member' | 'brand' | 'admin';

const LOOM_PERSONA_FIXTURE_IDS: Readonly<Record<Exclude<LoomPersonaRole, 'anon'>, string>> = {
  member: 'f0000000-0000-4000-8000-000000000001',
  brand: 'f0000000-0000-4000-8000-000000000001',
  admin: 'f0000000-0000-4000-8000-000000000003',
};

export function loomPersonaUserId(
  cookieValue: string | null | undefined,
  env?: NodeJS.ProcessEnv,
): string | null {
  const nodeEnv = env ? env.NODE_ENV : process.env.NODE_ENV;
  if (nodeEnv === 'production') return null;
  const loomEnv = env ? env.TWINGS_LOOM : process.env.TWINGS_LOOM;
  const modeEnv = env ? env.PLAYBOOK_MODE : process.env.PLAYBOOK_MODE;
  if (loomEnv?.trim().toLowerCase() !== 'on' || modeEnv?.trim().toLowerCase() !== 'local') {
    return null;
  }
  const role = cookieValue?.trim().toLowerCase();
  if (role === 'member' || role === 'brand' || role === 'admin') {
    return LOOM_PERSONA_FIXTURE_IDS[role];
  }
  return null;
}
