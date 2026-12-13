import { spawnSync } from 'node:child_process';

interface SyncArgs {
  screenId: string | null;
  openApp: boolean;
  outPath: string | null;
}

function parseArgs(argv: string[]): SyncArgs {
  let screenId: string | null = null;
  let openApp = false;
  let outPath: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--screen' && argv[i + 1]) screenId = argv[++i]!;
    else if (arg === '--open') openApp = true;
    else if (arg === '--out' && argv[i + 1]) outPath = argv[++i]!;
  }

  return { screenId, openApp, outPath };
}

function runNpmStep(scriptName: string, extraArgs: string[]) {
  const args = ['run', scriptName];
  if (extraArgs.length > 0) args.push('--', ...extraArgs);

  console.log(`\n[atlas:sync] Running npm ${args.join(' ')}...`);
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

  const captureArgs = opts.screenId ? ['--screen', opts.screenId] : [];
  runNpmStep('atlas:capture', captureArgs);

  runNpmStep('atlas:export', []);

  const figArgs: string[] = [];
  if (opts.screenId) figArgs.push('--screen', opts.screenId);
  if (opts.outPath) figArgs.push('--out', opts.outPath);
  if (opts.openApp) figArgs.push('--open');
  runNpmStep('atlas:fig', figArgs);

  console.log('\n[atlas:sync] Completed capture -> export -> OpenPencil .fig in-place sync.');
}

try {
  main();
} catch (err) {
  console.error('[atlas:sync] FAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
