import { PGlite } from '@electric-sql/pglite';
import { makeSingleConnectionRunner, type SqlRunner } from '@/lib/db/sql-runner';
import { ensureCoreSnapshot } from './pglite-snapshot';

export { MIGRATIONS_DIR, coreMigrationFiles, glueMigrationFiles } from '@/lib/db/migrations';

interface PooledSlot {
  raw: PGlite;
  inUse: boolean;
  tainted: boolean;
}

let workerSlot: PooledSlot | null = null;

/**
 * Any DDL, role/grant change, or query touching the single migration-seeded table (`default_policy`)
 * marks the pooled instance as tainted so `close()` discards it instead of resetting in-place.
 */
const TAINT_SQL_RE =
  /\b(?:create|alter|drop|grant|revoke|comment\s+on|security\s+label|set\s+session\s+authorization|default_policy|pg_roles|pg_authid)\b/i;

/**
 * Truncates only tables in `public`/`auth` that actually contain rows, preserving the 6 baseline
 * rows seeded by core migrations in `public.default_policy` and resetting all sequences.
 */
const RESET_NON_EMPTY_TABLES_SQL = `
  do $$
  declare
    r record;
    targets text := '';
    has_row boolean;
  begin
    for r in
      select schemaname, tablename
      from pg_tables
      where schemaname in ('public', 'auth')
        and not (schemaname = 'public' and tablename = 'default_policy')
    loop
      execute format('select exists (select 1 from %I.%I limit 1)', r.schemaname, r.tablename) into has_row;
      if has_row then
        if targets <> '' then targets := targets || ', '; end if;
        targets := targets || format('%I.%I', r.schemaname, r.tablename);
      end if;
    end loop;
    if targets <> '' then
      execute 'truncate table ' || targets || ' restart identity cascade';
    end if;
  end
  $$;
`;

function createLeaseProxy(slot: PooledSlot): PGlite {
  let leaseClosed = false;

  return new Proxy(slot.raw, {
    get(target, prop) {
      if (prop === 'query') {
        return (text: string, params?: unknown[], options?: unknown) => {
          if (leaseClosed) throw new Error('PGlite instance already closed');
          if (typeof text === 'string' && TAINT_SQL_RE.test(text)) {
            slot.tainted = true;
          }
          return target.query(text, params as never, options as never);
        };
      }
      if (prop === 'exec') {
        return (sql: string, options?: unknown) => {
          if (leaseClosed) throw new Error('PGlite instance already closed');
          if (typeof sql === 'string' && TAINT_SQL_RE.test(sql)) {
            slot.tainted = true;
          }
          return target.exec(sql, options as never);
        };
      }
      if (prop === 'close') {
        return async () => {
          if (leaseClosed) return;
          leaseClosed = true;
          if (workerSlot !== slot || slot.tainted) {
            if (workerSlot === slot) workerSlot = null;
            slot.inUse = false;
            await target.close().catch(() => {});
            return;
          }
          try {
            await target.exec('rollback;').catch(() => {});
            await target.exec('discard temp;').catch(() => {});
            await target.exec('unlisten *;').catch(() => {});
            await target.exec('select pg_advisory_unlock_all();').catch(() => {});
            await target.exec('reset all; reset role;');
            await target.exec(RESET_NON_EMPTY_TABLES_SQL);
            const dp = await target.query<{ c: number }>(
              'select count(*)::int as c from public.default_policy',
            );
            if (dp.rows[0]?.c !== 6) {
              throw new Error('default_policy baseline row count drift');
            }
            slot.inUse = false;
          } catch {
            if (workerSlot === slot) workerSlot = null;
            slot.inUse = false;
            await target.close().catch(() => {});
          }
        };
      }
      const val = Reflect.get(target, prop, target);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
}

async function bootFromSnapshot(): Promise<PGlite> {
  const tarBytes = await ensureCoreSnapshot();
  const db = new PGlite({ loadDataDir: new Blob([tarBytes]) });
  await db.waitReady;
  return db;
}

/**
 * A fresh in-memory Postgres with the core migrations applied.
 *
 * Boots from the shared pre-migrated PGlite snapshot (`tests/helpers/pglite-snapshot.ts`) and
 * reuses one clean in-worker instance across sequential test cases via deterministic table
 * truncation and taint-triggered disposal on DDL/role changes.
 */
export async function freshDb(): Promise<PGlite> {
  if (workerSlot !== null && !workerSlot.inUse) {
    workerSlot.inUse = true;
    workerSlot.tainted = false;
    return createLeaseProxy(workerSlot);
  }
  if (workerSlot === null) {
    const raw = await bootFromSnapshot();
    const slot: PooledSlot = { raw, inUse: true, tainted: false };
    workerSlot = slot;
    return createLeaseProxy(slot);
  }
  // Concurrent second DB in the same worker while the pooled slot is checked out.
  return bootFromSnapshot();
}

/** Adapt PGlite to the driver-agnostic runner the seed script consumes. */
export function runner(db: PGlite): SqlRunner {
  // PGlite is single-connection, so BEGIN/COMMIT through `query` really are transactional — which
  // is what lets the §14.1 submit path's atomicity be tested here for real (M9).
  return makeSingleConnectionRunner(async <T = Record<string, unknown>>(
    text: string,
    params: unknown[] = [],
  ) => {
    const res = await db.query<T>(text, params as never[]);
    return { rows: res.rows as T[] };
  });
}

/** Create a non-superuser role that stands in for Supabase's `service_role`. */
export async function createAppRole(db: PGlite, name = 'app_service'): Promise<string> {
  await db.exec(`
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = '${name}') then
        create role ${name} nologin;
      end if;
    end
    $$;
    grant usage on schema public to ${name};
    grant select, insert, update, delete on all tables in schema public to ${name};
  `);
  return name;
}

/** Run `fn` with the session role switched — the publisher gate is a role check. */
export async function asRole<T>(db: PGlite, role: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${role};`);
  try {
    return await fn();
  } finally {
    await db.exec('reset role;');
  }
}

/** Assert that a statement is rejected, returning the error message for pattern checks. */
export async function expectReject(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error('expected the statement to be rejected, but it succeeded');
}
