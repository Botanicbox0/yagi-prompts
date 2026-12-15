import 'server-only';
import type { SqlRunner } from '@/lib/db/sql-runner';

const FREE_FIXTURE_ID = 'f0000000-0000-4000-8000-000000000001';
const ADMIN_FIXTURE_ID = 'f0000000-0000-4000-8000-000000000003';

let seededOnce = false;

/**
 * Dev-only idempotent seed for local LOOM post-login preview (`TWINGS_LOOM=on` + `PLAYBOOK_MODE=local`).
 * Ensures the local fixture member has an approved `platform_creators` row so `/creators/workspace*`
 * and blog/format editors render their real logged-in UI inside LOOM without mutating production.
 */
export async function ensureLocalLoomPersonaRows(sql: SqlRunner): Promise<void> {
  if (process.env.NODE_ENV === 'production') return;
  if (process.env.TWINGS_LOOM?.trim().toLowerCase() !== 'on') return;
  if (process.env.PLAYBOOK_MODE?.trim().toLowerCase() !== 'local') return;
  if (seededOnce) return;
  seededOnce = true;
  try {
    await sql.query(
      `insert into platform_creators (
         user_id, active, approved_by, contract_version, handle, public_profile, display_name, headline
       ) values ($1, true, $2, 'v1', 'atlasmaker', true, 'Atlas Maker', 'Local LOOM studio preview')
       on conflict (user_id) do update set active = true`,
      [FREE_FIXTURE_ID, ADMIN_FIXTURE_ID],
    );
  } catch {
    // Non-fatal: table may not exist in older unit-test PGlite snapshots.
  }
}
