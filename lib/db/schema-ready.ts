import { sqlCacheRoot, type SqlRunner } from './sql-runner';

/**
 * A catalog probe ("has this migration landed?") whose POSITIVE answer is asked once per database.
 *
 * Several domains guard every entry point with `select to_regclass('public.x') is not null`, so a
 * request that goes through five of them paid five round trips to learn what the first one already
 * said, on every request for the life of the process. Tables do not disappear from a running
 * database, so `true` is kept; `false` never is, which is what lets a migration applied while the
 * process lives take effect on the very next call.
 *
 * Keyed by `sqlCacheRoot`: a pool and every transaction pinned from it share one answer, and
 * separate PGlite databases in the test suite keep separate ones (the same rule as
 * `lib/brands/billing/schema-guard.ts`).
 */
export function oncePerDatabase(
  probe: (sql: SqlRunner) => Promise<boolean>,
): (sql: SqlRunner) => Promise<boolean> {
  const ready = new WeakSet<object>();
  return async (sql) => {
    const root = sqlCacheRoot(sql);
    if (ready.has(root)) return true;
    const ok = await probe(sql);
    if (ok) ready.add(root);
    return ok;
  };
}
