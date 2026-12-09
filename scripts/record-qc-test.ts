import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { makePooledRunner, type PoolLike, type SqlRunner } from '@/lib/db/sql-runner';
import { pgPoolSettings } from '@/lib/db/connect-shared';
import { recordExternalQcRunFromFiles } from '@/lib/prompts/qc-import';
import { QC_VERDICTS, type QcVerdict } from '@/lib/prompts/qc-versions';
import type { RenderSlot } from '@/lib/renders/cast-inputs';
import { getRenderStore } from '@/lib/renders/store';

/**
 * CLI tool for recording an already-generated external or chat-session QC test run into TWINGS
 * Production/Local DB + RenderStore so the exact inputs and outputs appear on `/admin/prompts/qc`,
 * `/admin/prompts/[id]`, and `/admin/prompts/[id]/inspect`.
 *
 * Usage:
 *   npx tsx scripts/record-qc-test.ts --env D:\dev\twings\.env.local \
 *     --template the-signature-piece \
 *     --input "C:\path\face.jpeg" \
 *     --output "C:\path\out.mp4" \
 *     --poster "C:\path\frame.jpg" \
 *     --resolution 480p --aspect 16:9 \
 *     --provider sunra --task-id "sunra:..." --cost-usd 0.2174 \
 *     --tester yagi@yagiworkshop.xyz --note "..."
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

async function resolveTesterId(sql: SqlRunner, email: string): Promise<string | null> {
  const { rows } = await sql.query<{ id: string }>(
    `select id from profiles where lower(email) = lower($1) limit 1`,
    [email.trim()],
  );
  if (rows[0]?.id) return rows[0].id;
  const { rows: adminRows } = await sql.query<{ id: string }>(
    `select id from profiles where is_admin = true order by created_at asc limit 1`,
  );
  return adminRows[0]?.id ?? null;
}

async function main(): Promise<void> {
  if (process.argv.includes('--help')) {
    console.log(
      'Usage: npx tsx scripts/record-qc-test.ts --template <slug|uuid> --input <file> --output <file> [--poster <jpg>] [--slot-look <img_path>] [--slot-prop <img_path>] [--slot-scene <img_path>] [--resolution 480p|720p|1080p] [--aspect 9:16|16:9|...] [--provider sunra] [--task-id <str>] [--cost-usd <num>] [--tester <email>] [--prompt-note <str>] [--verdict pass|fail|hold] [--note <str>] [--env <path>]',
    );
    return;
  }

  const envFile = argValue('env');
  if (envFile) loadEnvFile(envFile);

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error('DATABASE_URL is required (pass --env D:\\dev\\twings\\.env.local or set env).');
    process.exitCode = 1;
    return;
  }

  const template = argValue('template');
  const inputPath = argValue('input');
  const outputPath = argValue('output');
  if (!template || !inputPath || !outputPath) {
    console.error('--template, --input, and --output are required.');
    process.exitCode = 1;
    return;
  }

  const posterPath = argValue('poster');
  const slots: Array<{ slot: RenderSlot; path: string }> = [];
  const lookPath = argValue('slot-look');
  const propPath = argValue('slot-prop');
  const scenePath = argValue('slot-scene');
  if (lookPath) slots.push({ slot: 'look_ref', path: lookPath });
  if (propPath) slots.push({ slot: 'prop_ref', path: propPath });
  if (scenePath) slots.push({ slot: 'scene_ref', path: scenePath });

  const costStr = argValue('cost-usd');
  const costUsd = costStr !== null ? Number.parseFloat(costStr) : null;
  const verdictRaw = argValue('verdict');
  const verdict: QcVerdict | null =
    verdictRaw && (QC_VERDICTS as readonly string[]).includes(verdictRaw)
      ? (verdictRaw as QcVerdict)
      : null;

  const { sql, close } = await connectPostgres(databaseUrl);
  try {
    const testerEmail = argValue('tester') ?? 'yagi@yagiworkshop.xyz';
    const testerId = await resolveTesterId(sql, testerEmail);
    if (!testerId) {
      console.error(`No profile found for tester ${testerEmail}`);
      process.exitCode = 1;
      return;
    }

    const store = await getRenderStore();
    const outcome = await recordExternalQcRunFromFiles(
      { sql, store },
      {
        template,
        testerId,
        actorId: testerId,
        inputPath: resolve(inputPath),
        outputPath: resolve(outputPath),
        posterPath: posterPath ? resolve(posterPath) : null,
        slots,
        resolution: argValue('resolution'),
        aspect: argValue('aspect'),
        locale: 'ko',
        provider: argValue('provider') ?? 'sunra',
        providerTaskId: argValue('task-id'),
        costUsd: Number.isFinite(costUsd ?? Number.NaN) ? costUsd : null,
        promptNote: argValue('prompt-note'),
        verdict,
        note: argValue('note'),
      },
    );

    if (!outcome.ok) {
      console.error(JSON.stringify(outcome));
      process.exitCode = 1;
      return;
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          id: outcome.id,
          alreadyExists: outcome.alreadyExists,
          templateId: outcome.templateId,
          templateSlug: outcome.templateSlug,
          templateVersion: outcome.templateVersion,
          adminQcUrl: `https://admin.twings.app/admin/prompts/qc?q=${encodeURIComponent(outcome.templateSlug)}#qc-run-${outcome.id}`,
          templateUrl: `https://admin.twings.app/admin/prompts/${outcome.templateId}#template-qc-history`,
          inspectUrl: `https://admin.twings.app/admin/prompts/${outcome.templateId}/inspect`,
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
