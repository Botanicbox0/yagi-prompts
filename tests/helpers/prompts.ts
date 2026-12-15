import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { StorageDriver } from '@/lib/storage';
import { createLocalStorageDriver } from '@/lib/storage/local-driver';
import { FIXTURE_USERS } from '../../scripts/fixtures';
import { ensurePromptsSnapshot } from './pglite-snapshot';
import { freshDb, runner } from './pglite';

/**
 * A real Postgres with the §13 prompt fixtures in it, and nothing else.
 *
 * Boots from the pre-seeded snapshot built once per migration/seed hash (`ensurePromptsSnapshot`),
 * keeping the real migrations, the real `seedPrompts`, the real staging → public copy, and an
 * isolated local storage directory per test without re-running migrations or hashing fixture media
 * on every `beforeEach`.
 */

export interface PromptHarness {
  db: PGlite;
  sql: SqlRunner;
  storage: StorageDriver;
  root: string;
  close(): Promise<void>;
}

export async function promptHarness(): Promise<PromptHarness> {
  const { dbTar, storageDir } = await ensurePromptsSnapshot();
  const db = new PGlite({ loadDataDir: new Blob([dbTar]) });
  await db.waitReady;
  const sql = runner(db);
  const root = await mkdtemp(join(tmpdir(), 'playbook-prompts-'));
  await cp(storageDir, root, {
    recursive: true,
    filter: (src) => !src.endsWith('.ready'),
  });
  const storage = createLocalStorageDriver(root);

  return {
    db,
    sql,
    storage,
    root,
    async close() {
      await db.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

/** A bare harness with the migrations applied and no prompts at all. */
export async function emptyPromptHarness(): Promise<PromptHarness> {
  const db = await freshDb();
  const sql = runner(db);
  const root = await mkdtemp(join(tmpdir(), 'playbook-prompts-'));
  const storage = createLocalStorageDriver(root);

  for (const user of Object.values(FIXTURE_USERS)) {
    await sql.query('insert into auth.users (id) values ($1) on conflict (id) do nothing', [user.id]);
    await sql.query(
      `insert into profiles (id, email, display_name, locale, plan, is_admin)
       values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing`,
      [user.id, user.email, user.displayName, user.locale, user.plan, user.isAdmin],
    );
  }

  return {
    db,
    sql,
    storage,
    root,
    async close() {
      await db.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}
