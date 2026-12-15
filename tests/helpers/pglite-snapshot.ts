import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { applyCoreMigrations, coreMigrationFiles, readMigration } from '../../lib/db/migrations';
import { makeSingleConnectionRunner } from '../../lib/db/sql-runner';
import { createLocalStorageDriver } from '../../lib/storage/local-driver';
import { FIXTURE_USERS } from '../../scripts/fixtures';
import { seedPrompts } from '../../scripts/seed';

export const AUTH_STUB_SQL = `
  create schema if not exists auth;
  create table if not exists auth.users (id uuid primary key);
`;

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CACHE_DIR = resolve(REPO_ROOT, '.pglite', 'vitest-cache');

let cachedCoreHash: string | null = null;
let cachedPromptsHash: string | null = null;
let coreBytesPromise: Promise<Uint8Array<ArrayBuffer>> | null = null;
let promptsSnapshotPromise: Promise<{ dbTar: Uint8Array<ArrayBuffer>; storageDir: string }> | null = null;

function asArrayBufferBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

function pgliteVersion(): string {
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
    devDependencies?: Record<string, string>;
    dependencies?: Record<string, string>;
  };
  return pkg.devDependencies?.['@electric-sql/pglite'] ?? pkg.dependencies?.['@electric-sql/pglite'] ?? 'unknown';
}

export function coreSnapshotHash(): string {
  if (cachedCoreHash) return cachedCoreHash;
  const h = createHash('sha256');
  h.update('pglite-core-v1\n');
  h.update(pgliteVersion());
  h.update('\n');
  h.update(AUTH_STUB_SQL);
  for (const file of coreMigrationFiles()) {
    h.update(`\n-- ${file}\n`);
    h.update(readMigration(file));
  }
  cachedCoreHash = h.digest('hex').slice(0, 16);
  return cachedCoreHash;
}

export function promptsSnapshotHash(): string {
  if (cachedPromptsHash) return cachedPromptsHash;
  const h = createHash('sha256');
  h.update('pglite-prompts-v1\n');
  h.update(coreSnapshotHash());
  for (const rel of ['scripts/fixtures.ts', 'scripts/seed.ts']) {
    h.update(`\n-- ${rel}\n`);
    h.update(readFileSync(join(REPO_ROOT, rel), 'utf8'));
  }
  cachedPromptsHash = h.digest('hex').slice(0, 16);
  return cachedPromptsHash;
}

async function atomicWriteFile(target: string, bytes: Uint8Array): Promise<void> {
  await mkdir(CACHE_DIR, { recursive: true });
  const tmp = join(CACHE_DIR, `.tmp-${process.pid}-${randomUUID()}.tar`);
  await writeFile(tmp, bytes);
  try {
    await rename(tmp, target);
  } catch {
    await rm(tmp, { force: true }).catch(() => {});
    if (!existsSync(target)) throw new Error(`Failed to materialize snapshot at ${target}`);
  }
}

export function ensureCoreSnapshot(): Promise<Uint8Array<ArrayBuffer>> {
  coreBytesPromise ??= (async () => {
    const hash = coreSnapshotHash();
    const target = join(CACHE_DIR, `core-${hash}.tar`);
    if (existsSync(target)) {
      return asArrayBufferBytes(await readFile(target));
    }

    const db = new PGlite();
    try {
      await db.exec(AUTH_STUB_SQL);
      await applyCoreMigrations(db);
      const dump = await db.dumpDataDir('none');
      const bytes = new Uint8Array(await dump.arrayBuffer());
      await atomicWriteFile(target, bytes);
      return bytes;
    } finally {
      await db.close();
    }
  })().catch((err) => {
    coreBytesPromise = null;
    throw err;
  });
  return coreBytesPromise;
}

export function ensurePromptsSnapshot(): Promise<{ dbTar: Uint8Array<ArrayBuffer>; storageDir: string }> {
  promptsSnapshotPromise ??= (async () => {
    const hash = promptsSnapshotHash();
    const tarTarget = join(CACHE_DIR, `prompts-${hash}.tar`);
    const storageDir = join(CACHE_DIR, `prompts-storage-${hash}`);
    const readyFlag = join(storageDir, '.ready');

    if (existsSync(tarTarget) && existsSync(readyFlag)) {
      return {
        dbTar: asArrayBufferBytes(await readFile(tarTarget)),
        storageDir,
      };
    }

    await mkdir(CACHE_DIR, { recursive: true });
    const coreBytes = await ensureCoreSnapshot();
    const db = new PGlite({ loadDataDir: new Blob([coreBytes]) });
    await db.waitReady;

    const tmpStorage = join(CACHE_DIR, `.tmp-prompts-storage-${process.pid}-${randomUUID()}`);
    await mkdir(tmpStorage, { recursive: true });

    try {
      const sql = makeSingleConnectionRunner(async <T = Record<string, unknown>>(
        text: string,
        params: unknown[] = [],
      ) => {
        const res = await db.query<T>(text, params as never[]);
        return { rows: res.rows as T[] };
      });
      const storage = createLocalStorageDriver(tmpStorage);

      for (const user of Object.values(FIXTURE_USERS)) {
        await sql.query('insert into auth.users (id) values ($1) on conflict (id) do nothing', [user.id]);
        await sql.query(
          `insert into profiles (id, email, display_name, locale, plan, is_admin)
           values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing`,
          [user.id, user.email, user.displayName, user.locale, user.plan, user.isAdmin],
        );
      }

      await seedPrompts({ sql, storage });
      await writeFile(join(tmpStorage, '.ready'), hash, 'utf8');

      const dump = await db.dumpDataDir('none');
      const dbTar = new Uint8Array(await dump.arrayBuffer());

      if (!existsSync(readyFlag)) {
        try {
          if (existsSync(storageDir)) {
            await rm(storageDir, { recursive: true, force: true }).catch(() => {});
          }
          await rename(tmpStorage, storageDir);
        } catch {
          await rm(tmpStorage, { recursive: true, force: true }).catch(() => {});
        }
      } else {
        await rm(tmpStorage, { recursive: true, force: true }).catch(() => {});
      }

      if (!existsSync(tarTarget)) {
        await atomicWriteFile(tarTarget, dbTar);
      }

      return {
        dbTar: existsSync(tarTarget) ? asArrayBufferBytes(await readFile(tarTarget)) : dbTar,
        storageDir,
      };
    } catch (err) {
      await rm(tmpStorage, { recursive: true, force: true }).catch(() => {});
      throw err;
    } finally {
      await db.close();
    }
  })().catch((err) => {
    promptsSnapshotPromise = null;
    throw err;
  });
  return promptsSnapshotPromise;
}

export async function pruneStaleVitestSnapshots(): Promise<void> {
  if (!existsSync(CACHE_DIR)) return;
  const keepCore = `core-${coreSnapshotHash()}.tar`;
  const keepPromptsTar = `prompts-${promptsSnapshotHash()}.tar`;
  const keepPromptsDir = `prompts-storage-${promptsSnapshotHash()}`;
  const cutoffMs = Date.now() - 5 * 60_000;

  for (const name of await readdir(CACHE_DIR)) {
    if (name === keepCore || name === keepPromptsTar || name === keepPromptsDir) continue;
    const full = join(CACHE_DIR, name);
    try {
      if (name.startsWith('.tmp-')) {
        const info = await stat(full);
        if (info.mtimeMs > cutoffMs) continue;
      }
      await rm(full, { recursive: true, force: true });
    } catch {
      // Ignore concurrent cleanup races.
    }
  }
}
