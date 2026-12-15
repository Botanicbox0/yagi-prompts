import { describe, expect, it } from 'vitest';
import { asRole, createAppRole, freshDb } from '@/tests/helpers/pglite';

const U1 = '00000000-0000-4000-8000-00000000a001';
const U2 = '00000000-0000-4000-8000-00000000a002';

describe('freshDb() PGlite snapshot & in-worker pool isolation', () => {
  it('clears inserted rows across sequential checkouts while preserving default_policy baseline rows', async () => {
    const db1 = await freshDb();
    await db1.query('insert into auth.users (id) values ($1)', [U1]);
    await db1.query(
      `insert into profiles (id, email, locale, plan, is_admin) values ($1, 'u1@example.test', 'ko', 'free', false)`,
      [U1],
    );
    await db1.close();

    const db2 = await freshDb();
    try {
      const users = await db2.query<{ c: number }>('select count(*)::int as c from auth.users');
      const profiles = await db2.query<{ c: number }>('select count(*)::int as c from profiles');
      const defaults = await db2.query<{ c: number }>('select count(*)::int as c from public.default_policy');
      expect(users.rows[0]?.c).toBe(0);
      expect(profiles.rows[0]?.c).toBe(0);
      expect(defaults.rows[0]?.c).toBe(6);
    } finally {
      await db2.close();
    }
  });

  it('recovers cleanly when a test closes while inside an uncommitted or aborted transaction', async () => {
    const db1 = await freshDb();
    await db1.exec('begin;');
    await db1.query('insert into auth.users (id) values ($1)', [U1]);
    await db1.query('select * from nonexistent_table_for_abort_test').catch(() => {});
    await db1.close();

    const db2 = await freshDb();
    try {
      const res = await db2.query<{ c: number }>('select count(*)::int as c from auth.users');
      expect(res.rows[0]?.c).toBe(0);
    } finally {
      await db2.close();
    }
  });

  it('discards and replaces the pooled instance when DDL or roles are mutated', async () => {
    const db1 = await freshDb();
    const role = await createAppRole(db1, 'pool_test_role');
    await asRole(db1, role, async () => {
      const who = await db1.query<{ r: string }>('select current_user as r');
      expect(who.rows[0]?.r).toBe('pool_test_role');
    });
    await db1.close();

    const db2 = await freshDb();
    try {
      const roles = await db2.query<{ c: number }>(
        `select count(*)::int as c from pg_roles where rolname = 'pool_test_role'`,
      );
      expect(roles.rows[0]?.c).toBe(0);
    } finally {
      await db2.close();
    }
  });

  it('supports two concurrent freshDb() instances and idempotent double close()', async () => {
    const db1 = await freshDb();
    const db2 = await freshDb();
    try {
      await db1.query('insert into auth.users (id) values ($1)', [U1]);
      await db2.query('insert into auth.users (id) values ($1)', [U2]);

      const r1 = await db1.query<{ id: string }>('select id::text as id from auth.users');
      const r2 = await db2.query<{ id: string }>('select id::text as id from auth.users');
      expect(r1.rows.map((r) => r.id)).toEqual([U1]);
      expect(r2.rows.map((r) => r.id)).toEqual([U2]);

      await db1.close();
      await db1.close(); // idempotent double close must not break db2 or next checkout

      const db3 = await freshDb();
      try {
        await db3.query('insert into auth.users (id) values ($1)', [U1]);
        await db1.close(); // stale reference close must not touch db3
        const r3 = await db3.query<{ id: string }>('select id::text as id from auth.users');
        expect(r3.rows.map((r) => r.id)).toEqual([U1]);
      } finally {
        await db3.close();
      }
    } finally {
      await db2.close();
    }
  });
});
