import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { resolveChangedScreenIds } from '@/lib/design/screen-atlas-diff';

const SHOTS_DIR = resolve('docs/design/atlas-shots');
const MANIFEST_PATH = join(SHOTS_DIR, 'manifest.json');
const LAST_SYNCED_PATH = join(SHOTS_DIR, 'last-synced-main.txt');
const DEFAULT_FIG_PATH = resolve('docs/design/atlas-share/twings-atlas.fig');

interface WatchArgs {
  once: boolean;
  intervalSec: number;
  remote: string;
  branch: string;
  outPath: string;
  dryRun: boolean;
  recordCurrent: boolean;
}

function parseArgs(argv: string[]): WatchArgs {
  let once = false;
  let intervalSec = 60;
  let remote = 'origin';
  let branch = 'main';
  let outPath = DEFAULT_FIG_PATH;
  let dryRun = false;
  let recordCurrent = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--once') once = true;
    else if (arg === '--interval' && argv[i + 1]) {
      intervalSec = Math.max(10, Number(argv[++i]!) || 60);
    } else if (arg === '--remote' && argv[i + 1]) remote = argv[++i]!;
    else if (arg === '--branch' && argv[i + 1]) branch = argv[++i]!;
    else if (arg === '--out' && argv[i + 1]) outPath = resolve(argv[++i]!);
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--record-current') recordCurrent = true;
  }

  return { once, intervalSec, remote, branch, outPath, dryRun, recordCurrent };
}

function runGit(args: string[], cwd?: string): string {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

function createDirJunction(targetPath: string, linkPath: string): boolean {
  if (!existsSync(targetPath)) return false;
  mkdirSync(dirname(linkPath), { recursive: true });
  if (process.platform === 'win32') {
    const res = spawnSync('cmd', ['/c', 'mklink', '/J', linkPath, targetPath], {
      encoding: 'utf8',
    });
    if (res.status !== 0) {
      throw new Error(`Failed creating junction ${linkPath} -> ${targetPath}: ${res.stderr || res.stdout}`);
    }
    return true;
  }
  const res = spawnSync('ln', ['-s', targetPath, linkPath], { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`Failed creating symlink ${linkPath} -> ${targetPath}: ${res.stderr || res.stdout}`);
  }
  return true;
}

function removeJunctionSafe(linkPath: string) {
  if (!existsSync(linkPath)) return;
  if (process.platform === 'win32') {
    // Wait: rmdirSync on a Windows NTFS junction removes ONLY the junction entry without recursing into the target.
    rmdirSync(linkPath);
  } else {
    rmSync(linkPath, { recursive: false });
  }
}

function mergeManifests(targetPath: string, sourcePath: string) {
  if (!existsSync(sourcePath)) return;
  const incoming = JSON.parse(readFileSync(sourcePath, 'utf8')) as {
    capturedAt?: string;
    shots?: string[];
    resolvedSamplePaths?: Record<string, string>;
    shotDimensions?: Record<string, { width: number; height: number }>;
    captureWarnings?: Record<string, string>;
    skipped?: Array<{ id: string; reason: string }>;
  };

  if (!existsSync(targetPath)) {
    writeFileSync(targetPath, JSON.stringify(incoming, null, 2), 'utf8');
    return;
  }

  const base = JSON.parse(readFileSync(targetPath, 'utf8')) as typeof incoming;
  const shots = [...new Set([...(base.shots ?? []), ...(incoming.shots ?? [])])].sort();
  const merged = {
    capturedAt: incoming.capturedAt ?? base.capturedAt ?? null,
    shots,
    resolvedSamplePaths: {
      ...(base.resolvedSamplePaths ?? {}),
      ...(incoming.resolvedSamplePaths ?? {}),
    },
    shotDimensions: {
      ...(base.shotDimensions ?? {}),
      ...(incoming.shotDimensions ?? {}),
    },
    captureWarnings: {
      ...(base.captureWarnings ?? {}),
      ...(incoming.captureWarnings ?? {}),
    },
    skipped: incoming.skipped ?? base.skipped ?? [],
  };
  writeFileSync(targetPath, JSON.stringify(merged, null, 2), 'utf8');
}

function runNpmInDir(cwd: string, scriptName: string, extraArgs: string[]) {
  const args = ['run', scriptName];
  if (extraArgs.length > 0) args.push('--', ...extraArgs);
  console.log(`[atlas:watch-main] (${cwd}) npm ${args.join(' ')}`);
  const res = spawnSync('npm', args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if ((res.status ?? 1) !== 0) {
    throw new Error(`npm run ${scriptName} failed in ${cwd} with exit code ${res.status ?? 1}`);
  }
}

function syncOnce(opts: WatchArgs): void {
  const ref = `${opts.remote}/${opts.branch}`;
  runGit(['fetch', opts.remote, opts.branch, '--quiet']);
  const remoteSha = runGit(['rev-parse', ref]);

  if (opts.recordCurrent) {
    mkdirSync(SHOTS_DIR, { recursive: true });
    writeFileSync(LAST_SYNCED_PATH, `${remoteSha}\n`, 'utf8');
    console.log(`[atlas:watch-main] Recorded baseline ${ref} = ${remoteSha}`);
    return;
  }

  const lastSha = existsSync(LAST_SYNCED_PATH)
    ? readFileSync(LAST_SYNCED_PATH, 'utf8').trim()
    : '';

  if (lastSha === remoteSha) {
    console.log(
      `[atlas:watch-main] ${new Date().toLocaleTimeString()} — ${ref} unchanged (${remoteSha.slice(0, 8)}).`,
    );
    return;
  }

  console.log(
    `[atlas:watch-main] Detected ${ref} update: ${lastSha ? lastSha.slice(0, 8) : '(none)'} -> ${remoteSha.slice(0, 8)}`,
  );

  const changedFiles = lastSha
    ? runGit(['diff', '--name-only', lastSha, remoteSha])
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const diff = lastSha
    ? resolveChangedScreenIds(changedFiles)
    : { screenIds: [], fullResync: true, reasons: {}, ignoredFiles: [] };

  if (lastSha && diff.screenIds.length === 0) {
    console.log(
      `[atlas:watch-main] ${changedFiles.length} changed files matched 0 UI screens — updating marker only.`,
    );
    if (!opts.dryRun) {
      mkdirSync(SHOTS_DIR, { recursive: true });
      writeFileSync(LAST_SYNCED_PATH, `${remoteSha}\n`, 'utf8');
    }
    return;
  }

  const incremental = !diff.fullResync && diff.screenIds.length > 0 && diff.screenIds.length <= 24;
  console.log(
    `[atlas:watch-main] Sync mode: ${incremental ? `incremental (${diff.screenIds.join(', ')})` : 'full origin/main mirror'}`,
  );

  if (opts.dryRun) {
    console.log('[atlas:watch-main] Dry run — skipping worktree capture & .fig sync.');
    return;
  }

  const repoRoot = resolve('.');
  const tmpWorktree = join(os.tmpdir(), `twings-atlas-main-${Date.now()}`);
  const createdJunctions: string[] = [];

  try {
    runGit(['worktree', 'add', '--detach', tmpWorktree, remoteSha]);

    const junctions: Array<[string, string]> = [
      [join(repoRoot, 'node_modules'), join(tmpWorktree, 'node_modules')],
      [join(repoRoot, '.pglite'), join(tmpWorktree, '.pglite')],
      [join(repoRoot, 'public', 'vendor', 'face-1.1.0'), join(tmpWorktree, 'public', 'vendor', 'face-1.1.0')],
    ];
    for (const [src, dst] of junctions) {
      if (createDirJunction(src, dst)) {
        createdJunctions.push(dst);
      }
    }

    const csv = diff.screenIds.join(',');
    runNpmInDir(tmpWorktree, 'atlas:capture', incremental ? ['--screen', csv] : []);

    const tmpShotsDir = join(tmpWorktree, 'docs', 'design', 'atlas-shots');
    mkdirSync(SHOTS_DIR, { recursive: true });
    if (existsSync(tmpShotsDir)) {
      for (const name of readdirSync(tmpShotsDir)) {
        if (name.endsWith('.webp')) {
          copyFileSync(join(tmpShotsDir, name), join(SHOTS_DIR, name));
        }
      }
      mergeManifests(MANIFEST_PATH, join(tmpShotsDir, 'manifest.json'));
    }

    // Export HTML & sync locked mirror .fig from clean tmpWorktree code pointed at target .fig,
    // copying our merged SHOTS_DIR in first so full atlas stays complete.
    if (existsSync(SHOTS_DIR) && tmpShotsDir !== SHOTS_DIR) {
      for (const name of readdirSync(SHOTS_DIR)) {
        if (name.endsWith('.webp')) {
          const dst = join(tmpShotsDir, name);
          if (!existsSync(dst)) copyFileSync(join(SHOTS_DIR, name), dst);
        }
      }
      mergeManifests(join(tmpShotsDir, 'manifest.json'), MANIFEST_PATH);
    }

    runNpmInDir(tmpWorktree, 'atlas:fig', [
      '--out',
      opts.outPath,
      ...(incremental ? ['--screen', csv] : []),
    ]);
    runNpmInDir(repoRoot, 'atlas:export', []);

    writeFileSync(LAST_SYNCED_PATH, `${remoteSha}\n`, 'utf8');
    console.log(`[atlas:watch-main] Synced ${ref} (${remoteSha.slice(0, 8)}) -> ${opts.outPath}`);
  } finally {
    for (const j of createdJunctions.reverse()) {
      try {
        removeJunctionSafe(j);
      } catch (err) {
        console.warn(`[atlas:watch-main] Warning cleaning junction ${j}:`, err);
      }
    }
    if (!createdJunctions.some((j) => existsSync(j))) {
      try {
        runGit(['worktree', 'remove', '--force', tmpWorktree]);
      } catch {
        // Fallback cleanup only when junctions were confirmed unlinked
        rmSync(tmpWorktree, { recursive: true, force: true });
      }
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.once || opts.recordCurrent) {
    syncOnce(opts);
    return;
  }

  console.log(
    `[atlas:watch-main] Watching ${opts.remote}/${opts.branch} every ${opts.intervalSec}s -> ${opts.outPath}`,
  );
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      syncOnce(opts);
    } catch (err) {
      console.error('[atlas:watch-main] Tick error:', err instanceof Error ? err.message : err);
    }
    await new Promise((r) => setTimeout(r, opts.intervalSec * 1000));
  }
}

main().catch((err) => {
  console.error('[atlas:watch-main] FAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
