import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveChangedScreenIds } from '@/lib/design/screen-atlas-diff';

const LAST_SYNCED_MAIN_PATH = resolve('docs/design/atlas-shots/last-synced-main.txt');

interface SyncChangedArgs {
  base: string | null;
  head: string;
  workingTree: boolean;
  dryRun: boolean;
  openApp: boolean;
  outPath: string | null;
}

function parseArgs(argv: string[]): SyncChangedArgs {
  let base: string | null = null;
  let head = 'HEAD';
  let workingTree = false;
  let dryRun = false;
  let openApp = false;
  let outPath: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--base' && argv[i + 1]) base = argv[++i]!;
    else if (arg === '--head' && argv[i + 1]) head = argv[++i]!;
    else if (arg === '--working-tree') workingTree = true;
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--open') openApp = true;
    else if (arg === '--out' && argv[i + 1]) outPath = argv[++i]!;
  }

  return { base, head, workingTree, dryRun, openApp, outPath };
}

function runGitLines(args: string[]): string[] {
  const res = spawnSync('git', args, { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${res.stderr || res.stdout}`);
  }
  return res.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function collectChangedFiles(opts: SyncChangedArgs): { label: string; files: string[] } {
  if (opts.base) {
    return {
      label: `${opts.base}..${opts.head}`,
      files: runGitLines(['diff', '--name-only', opts.base, opts.head]),
    };
  }

  if (opts.workingTree) {
    const statusLines = runGitLines(['status', '--porcelain']);
    const files = statusLines.map((line) => line.slice(3).trim().replace(/^"|"$/g, ''));
    return { label: 'working-tree', files };
  }

  const dirtyStatus = runGitLines(['status', '--porcelain']);
  if (dirtyStatus.length > 0) {
    const dirtyFiles = dirtyStatus.map((line) => line.slice(3).trim().replace(/^"|"$/g, ''));
    return { label: 'working-tree', files: dirtyFiles };
  }

  if (existsSync(LAST_SYNCED_MAIN_PATH)) {
    const lastSha = readFileSync(LAST_SYNCED_MAIN_PATH, 'utf8').trim();
    if (lastSha) {
      return {
        label: `${lastSha.slice(0, 8)}..${opts.head}`,
        files: runGitLines(['diff', '--name-only', lastSha, opts.head]),
      };
    }
  }

  return {
    label: `${opts.head}~1..${opts.head}`,
    files: runGitLines(['diff', '--name-only', `${opts.head}~1`, opts.head]),
  };
}

function runNpmStep(scriptName: string, extraArgs: string[]) {
  const args = ['run', scriptName];
  if (extraArgs.length > 0) args.push('--', ...extraArgs);
  console.log(`\n[atlas:sync:changed] Running npm ${args.join(' ')}...`);
  const res = spawnSync('npm', args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if ((res.status ?? 1) !== 0) {
    throw new Error(`npm run ${scriptName} exited with code ${res.status ?? 1}`);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { label, files } = collectChangedFiles(opts);
  const diff = resolveChangedScreenIds(files);

  console.log(`[atlas:sync:changed] Diff scope: ${label} (${files.length} changed files)`);
  if (diff.screenIds.length === 0) {
    console.log('[atlas:sync:changed] No visual Atlas screens affected. Nothing to capture.');
    return;
  }

  const incrementalMode = !diff.fullResync && diff.screenIds.length <= 24;
  console.log(
    `[atlas:sync:changed] Affected screens (${diff.screenIds.length}, mode=${incrementalMode ? 'incremental' : 'full'}):`,
  );
  for (const id of diff.screenIds.slice(0, 20)) {
    console.log(`  - ${id} (${(diff.reasons[id] ?? []).join(', ')})`);
  }
  if (diff.screenIds.length > 20) {
    console.log(`  ... +${diff.screenIds.length - 20} more`);
  }

  if (opts.dryRun) {
    console.log('[atlas:sync:changed] Dry run complete — no capture/sync executed.');
    return;
  }

  const csv = diff.screenIds.join(',');
  runNpmStep('atlas:capture', incrementalMode ? ['--screen', csv] : []);
  runNpmStep('atlas:export', []);

  const figArgs: string[] = [];
  if (incrementalMode) figArgs.push('--screen', csv);
  if (opts.outPath) figArgs.push('--out', opts.outPath);
  if (opts.openApp) figArgs.push('--open');
  runNpmStep('atlas:fig', figArgs);

  console.log(
    `\n[atlas:sync:changed] Done (${incrementalMode ? `${diff.screenIds.length} screens` : 'full atlas'} updated cleanly; Page 05 & comments preserved).`,
  );
}

try {
  main();
} catch (err) {
  console.error('[atlas:sync:changed] FAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
