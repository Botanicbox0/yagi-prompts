import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pgPoolSettings } from '@/lib/db/connect-shared';
import { makePooledRunner, type PoolLike, type SqlRunner } from '@/lib/db/sql-runner';
import { getRenderStore } from '@/lib/renders/store';
import {
  listPromptReferences,
  replacePromptReferences,
  storeStudioReferenceBytes,
} from '@/lib/renders/studio-references';
import { BEAUTY_AD_TEMPLATE_ID } from '@/lib/renders/template-references';

/**
 * One-shot idempotent migration attaching the YAGI pink lip-gloss product reference image
 * (`public/templates/beauty-ad/yagi-lip-gloss.jpg`) to the live Beauty Ad template
 * (`4db3c5d0-2f36-4e05-b43f-4c7c25f86b6c`) via `studio_reference_assets` + `prompt_item_references`
 * (`role='product'`, `@image2`), replacing reliance on legacy static-file URL fallback.
 *
 * Usage:
 *   npx tsx scripts/migrate-beauty-ad-reference.ts --env D:\dev\twings\.env.local [--dry-run]
 */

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
      'Usage: npx tsx scripts/migrate-beauty-ad-reference.ts --env <path-to-.env.local> [--dry-run]',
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

  const assetPath = resolve(process.cwd(), 'public/templates/beauty-ad/yagi-lip-gloss.jpg');
  const rawBytes = await readFile(assetPath);
  if (!rawBytes.byteLength) {
    throw new Error(`beauty-ad reference image is empty: ${assetPath}`);
  }

  const { sql, close } = await connectPostgres(databaseUrl);
  try {
    const existing = await listPromptReferences(sql, BEAUTY_AD_TEMPLATE_ID);
    if (existing.length > 0) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            skipped: true,
            reason: 'already_attached',
            templateId: BEAUTY_AD_TEMPLATE_ID,
            references: existing.map((item) => ({
              position: item.position,
              assetId: item.assetId,
              role: item.role,
              mime: item.mime,
              label: item.label,
            })),
          },
          null,
          2,
        ),
      );
      return;
    }

    if (dryRun) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            dryRun: true,
            templateId: BEAUTY_AD_TEMPLATE_ID,
            assetPath,
            bytes: rawBytes.byteLength,
          },
          null,
          2,
        ),
      );
      return;
    }

    const { rows: adminRows } = await sql.query<{ id: string }>(
      `select id from profiles where is_admin = true order by created_at asc limit 1`,
    );
    const createdBy = adminRows[0]?.id ?? null;

    const store = await getRenderStore();
    const stored = await storeStudioReferenceBytes(sql, store, {
      bytes: new Uint8Array(rawBytes),
      role: 'product',
      label: 'YAGI 핑크 립글로스 제품 (고정 레퍼런스)',
      containsPerson: false,
      reusable: true,
      createdBy,
    });
    if (!stored.ok) {
      throw new Error(`storeStudioReferenceBytes failed: ${stored.code} ${stored.detail ?? ''}`);
    }

    await replacePromptReferences(sql, BEAUTY_AD_TEMPLATE_ID, [
      {
        assetId: stored.asset.id,
        role: 'product',
        mode: 'reference',
        usageNote: '@image2 YAGI lip-gloss product tube (closed & open states)',
      },
    ]);

    const attached = await listPromptReferences(sql, BEAUTY_AD_TEMPLATE_ID);
    console.log(
      JSON.stringify(
        {
          ok: true,
          skipped: false,
          templateId: BEAUTY_AD_TEMPLATE_ID,
          deduplicated: stored.deduplicated,
          assetId: stored.asset.id,
          mime: stored.asset.mime,
          bytes: stored.asset.bytes,
          attachedCount: attached.length,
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
