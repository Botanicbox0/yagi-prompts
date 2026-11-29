import type { SqlRunner } from '@/lib/db/sql-runner';

const readyRunners = new WeakSet<object>();

/**
 * Runtime schema readiness probe for Campaign Ops v2 (migrations 0212/0213).
 * Never caches a negative result so migrations or test DBs applied afterwards take effect immediately.
 */
export async function campaignOpsV2Ready(sql: SqlRunner): Promise<boolean> {
  if (readyRunners.has(sql as unknown as object)) return true;
  try {
    const { rows } = await sql.query<{ ready: boolean }>(
      `select (
         to_regclass('public.campaign_post_snapshots') is not null
         and to_regclass('public.brand_template_passes') is not null
         and to_regclass('public.brand_template_contracts') is not null
         and to_regclass('public.brand_template_seat_usages') is not null
         and to_regclass('public.brand_meeting_bookings') is not null
         and to_regclass('public.studio_meeting_availability') is not null
         and exists (
           select 1 from information_schema.columns
            where table_schema = 'public'
              and table_name = 'campaigns'
              and column_name = 'campaign_mode'
         )
       ) as ready`,
    );
    const ready = rows[0]?.ready === true;
    if (ready) readyRunners.add(sql as unknown as object);
    return ready;
  } catch {
    return false;
  }
}
