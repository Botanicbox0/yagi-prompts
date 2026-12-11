import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pgPoolSettings } from '@/lib/db/connect-shared';
import { makePooledRunner, type PoolLike, type SqlRunner } from '@/lib/db/sql-runner';
import { listActiveQcSubjects, templateAutoQcSchemaReady, upsertQcSubject, type QcSubjectLook } from '@/lib/prompts/auto-qc';
import { getRenderStore } from '@/lib/renders/store';
import { getStorage } from '@/lib/storage';

/**
 * Seeds the three founder-approved standard frontal QC subject portraits into `template_qc_subjects`
 * (private `renders` store + 320px `public-content` WebP thumbnails for public multi-subject preview).
 *
 * Usage:
 *   npx tsx scripts/seed-qc-subjects.ts --env D:\dev\twings\.env.local [--dry-run]
 */

interface SubjectSeedSpec {
  slug: string;
  label: string;
  labelKo: string;
  look: QcSubjectLook;
  defaultPath: string;
  flagName: string;
  isDefault: boolean;
  allowPublicExample: boolean;
}

const DEFAULT_SUBJECT_SPECS: readonly SubjectSeedSpec[] = [
  {
    slug: 'female-kr',
    label: 'Standard Female (East Asian)',
    labelKo: '여성 기본 (한국/동아시아)',
    look: 'female',
    defaultPath: 'C:\\Users\\User\\Downloads\\hf_20260805_152433_92176061-e403-4881-8aa2-d1a7b75ed555.png',
    flagName: 'female-kr',
    isDefault: true,
    allowPublicExample: true,
  },
  {
    slug: 'female-global',
    label: 'Standard Female (Global)',
    labelKo: '여성 글로벌',
    look: 'female',
    defaultPath: 'C:\\Users\\User\\Downloads\\hf_20260625_013241_16e798c5-2fd4-4124-bc91-3cfc547a969c.png',
    flagName: 'female-global',
    isDefault: false,
    allowPublicExample: true,
  },
  {
    slug: 'male-global',
    label: 'Standard Male',
    labelKo: '남성 기본',
    look: 'male',
    defaultPath: 'C:\\Users\\User\\Downloads\\hf_20260222_145602_08b94a47-24fe-4736-b362-c9c5c76c6ec9.png',
    flagName: 'male-global',
    isDefault: true,
    allowPublicExample: true,
  },
];

function argValue(name: string): string | null {
  const argv = process.argv.slice(2);
  const idx = argv.indexOf(`--${name}`);
  if (idx === -1) return null;
  const val = argv[idx + 1];
  return val && !val.startsWith('--') ? val : null;
}

function loadEnvFile(filePath: string): void {
  const abs = resolve(filePath);
  if (!existsSync(abs)) {
    throw new Error(`env file not found: ${abs}`);
  }
  const raw = readFileSync(abs, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env) || !process.env[key]) {
      process.env[key] = val;
    }
  }
}

async function connectPostgres(connectionString: string): Promise<{ sql: SqlRunner; close: () => Promise<void> }> {
  const pg = await import('pg');
  const Pool = (pg as unknown as { default?: { Pool: typeof pg.Pool } }).default?.Pool ?? pg.Pool;
  const pool = new Pool({ connectionString, ...pgPoolSettings(process.env) });
  return {
    sql: makePooledRunner(pool as unknown as PoolLike),
    close: () => pool.end(),
  };
}

async function main(): Promise<void> {
  if (process.argv.includes('--help')) {
    console.log(
      'Usage: npx tsx scripts/seed-qc-subjects.ts --env <path-to-.env.local> [--dry-run]',
    );
    return;
  }

  const dryRun = process.argv.includes('--dry-run');
  const envFile = argValue('env');
  if (envFile) loadEnvFile(envFile);

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error('DATABASE_URL is required (pass --env D:\\dev\\twings\\.env.local).');
    process.exitCode = 1;
    return;
  }

  // Ensure cloud R2/Supabase storage is used when seeding live cloud subjects.
  if (!dryRun && (!process.env.PLAYBOOK_MODE || process.env.PLAYBOOK_MODE === 'local')) {
    process.env.PLAYBOOK_MODE = 'cloud';
  }

  const planned: Array<{ spec: SubjectSeedSpec; path: string; bytes: Uint8Array }> = [];
  for (const spec of DEFAULT_SUBJECT_SPECS) {
    const override = argValue(spec.flagName);
    const filePath = resolve(override || spec.defaultPath);
    if (!existsSync(filePath)) {
      throw new Error(`subject image not found for ${spec.slug}: ${filePath}`);
    }
    const bytes = new Uint8Array(await readFile(filePath));
    if (!bytes.byteLength) {
      throw new Error(`subject image is empty for ${spec.slug}: ${filePath}`);
    }
    planned.push({ spec, path: filePath, bytes });
  }

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          dryRun: true,
          subjects: planned.map((p) => ({
            slug: p.spec.slug,
            look: p.spec.look,
            isDefault: p.spec.isDefault,
            allowPublicExample: p.spec.allowPublicExample,
            path: p.path,
            bytes: p.bytes.byteLength,
          })),
        },
        null,
        2,
      ),
    );
    return;
  }

  const { sql, close } = await connectPostgres(databaseUrl);
  try {
    if (!(await templateAutoQcSchemaReady(sql))) {
      throw new Error('0241/0242 schema (template_qc_subjects) is not applied yet.');
    }

    const store = await getRenderStore();
    const storage = await getStorage();
    const results = [];

    for (const item of planned) {
      const saved = await upsertQcSubject(sql, store, storage, {
        slug: item.spec.slug,
        label: item.spec.label,
        labelKo: item.spec.labelKo,
        look: item.spec.look,
        bytes: item.bytes,
        isDefault: item.spec.isDefault,
        allowPublicExample: item.spec.allowPublicExample,
        active: true,
      });
      if (!saved.ok) {
        throw new Error(`failed to seed ${item.spec.slug}: ${saved.code}`);
      }
      results.push(saved.subject);
    }

    const allActive = await listActiveQcSubjects(sql);
    console.log(
      JSON.stringify(
        {
          ok: true,
          seededCount: results.length,
          activeCount: allActive.length,
          subjects: results,
        },
        null,
        2,
      ),
    );
  } finally {
    await close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
