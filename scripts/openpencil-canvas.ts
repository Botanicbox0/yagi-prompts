import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SCREEN_ATLAS } from '@/lib/design/screen-atlas';
import { openOrActivateDocumentInApp, runOpenPencilSync } from './openpencil-runner';

const CANVAS_DIR = resolve('docs/design/canvas');
const SHOTS_MANIFEST = resolve('docs/design/atlas-shots/manifest.json');

function printHelp() {
  console.log(`TWINGS OpenPencil Canvas Bridge (Git-first design workspace)

Usage:
  npm run canvas -- list
  npm run canvas -- pull <screen-id> [--base-url http://localhost:3000] [--format both|fig|json] [--open]
  npm run canvas -- open <screen-id>
  npm run canvas -- selection
  npm run canvas -- tree <file-or-screen-id>
  npm run canvas -- lint <file-or-screen-id>
  npm run canvas -- info <file-or-screen-id>
  npm run canvas -- find <file-or-screen-id> [extra openpencil args...]

Examples:
  npm run canvas -- pull consumer-home --open
  npm run canvas -- pull consumer-template-detail --base-url http://localhost:3000 --format json
  npm run canvas -- selection
  npm run canvas -- tree consumer-home
  npm run canvas -- lint docs/design/canvas/consumer-home.fig
`);
}

function runOpenPencil(args: string[]): number {
  const res = runOpenPencilSync(args, { inheritStdio: true });
  return res.status;
}

function resolveCanvasFile(input: string): string {
  if (existsSync(resolve(input))) return resolve(input);
  const jsonCandidate = join(CANVAS_DIR, `${input}.op.json`);
  if (existsSync(jsonCandidate)) return jsonCandidate;
  const figCandidate = join(CANVAS_DIR, `${input}.fig`);
  if (existsSync(figCandidate)) return figCandidate;
  const penCandidate = join(CANVAS_DIR, `${input}.pen`);
  if (existsSync(penCandidate)) return penCandidate;
  return resolve(input);
}

function resolveScreenPath(screenId: string): { path: string; title: string } {
  const entry = SCREEN_ATLAS.find((item) => item.id === screenId);
  if (!entry) {
    throw new Error(
      `Unknown screen id "${screenId}". Check docs/design/SCREEN_INVENTORY.md or /admin/screen-atlas.`,
    );
  }
  let resolvedPath = entry.samplePath;
  if (existsSync(SHOTS_MANIFEST)) {
    try {
      const manifest = JSON.parse(readFileSync(SHOTS_MANIFEST, 'utf8')) as {
        resolvedSamplePaths?: Record<string, string>;
      };
      if (manifest.resolvedSamplePaths?.[screenId]) {
        resolvedPath = manifest.resolvedSamplePaths[screenId]!;
      }
    } catch {
      // Fallback to entry.samplePath
    }
  }
  return { path: resolvedPath, title: entry.title.ko };
}

async function handlePull(args: string[]) {
  const screenId = args[0];
  if (!screenId || screenId.startsWith('--')) {
    throw new Error('Missing <screen-id>. Example: npm run canvas -- pull consumer-home');
  }

  let baseUrl = 'http://localhost:3000';
  let format: 'both' | 'fig' | 'json' = 'both';
  let openApp = false;
  for (let i = 1; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--base-url' && args[i + 1]) baseUrl = args[++i]!.replace(/\/$/, '');
    else if (a === '--format' && args[i + 1]) {
      const f = args[++i]!;
      if (f === 'fig' || f === 'json' || f === 'both') format = f;
    } else if (a === '--open') {
      openApp = true;
    }
  }

  const { path, title } = resolveScreenPath(screenId);
  if (path.includes('{')) {
    throw new Error(
      `Screen "${screenId}" still has dynamic placeholder "${path}". Run "npm run atlas:capture" first or pass a concrete route.`,
    );
  }

  const targetUrl = `${baseUrl}${path}`;
  try {
    const probe = await fetch(targetUrl, { redirect: 'follow' });
    if (!probe.ok) {
      console.warn(`[canvas] Warning: ${targetUrl} returned HTTP ${probe.status}`);
    }
  } catch {
    throw new Error(
      `Cannot reach ${targetUrl}. Start a local server first (e.g. "npm run dev" or "npm run dev:admin") or pass --base-url <url>.`,
    );
  }

  mkdirSync(CANVAS_DIR, { recursive: true });
  const formats: Array<{ fmt: 'fig' | 'json'; ext: string }> =
    format === 'both'
      ? [
          { fmt: 'fig', ext: 'fig' },
          { fmt: 'json', ext: 'op.json' },
        ]
      : [{ fmt: format, ext: format === 'json' ? 'op.json' : 'fig' }];

  for (const { fmt, ext } of formats) {
    const outPath = join(CANVAS_DIR, `${screenId}.${ext}`);
    console.log(`[canvas] Pulling ${screenId} (${title}) -> ${outPath} [${fmt}]`);
    const code = runOpenPencil([
      'import',
      targetUrl,
      '-f',
      fmt,
      '-o',
      outPath,
      '--variables',
      '--no-icon-names',
    ]);
    if (code !== 0) {
      process.exitCode = code;
      return;
    }
  }

  if (openApp) {
    const figPath = join(CANVAS_DIR, `${screenId}.fig`);
    if (!existsSync(figPath)) {
      throw new Error(`--open requires a .fig file, but ${figPath} was not created (--format ${format}).`);
    }
    await openOrActivateDocumentInApp(figPath);
    console.log(`[canvas] Opened in OpenPencil Desktop: ${figPath}`);
  }
}

function handleList() {
  mkdirSync(CANVAS_DIR, { recursive: true });
  const files = readdirSync(CANVAS_DIR)
    .filter((f) => f.endsWith('.fig') || f.endsWith('.pen') || f.endsWith('.json'))
    .sort();
  if (files.length === 0) {
    console.log('No canvas files in docs/design/canvas/ yet. Pull one with: npm run canvas -- pull consumer-home');
    return;
  }
  console.log('Canvas files in docs/design/canvas/:');
  for (const f of files) console.log(`  - docs/design/canvas/${f}`);
}

async function main() {
  const [sub, ...rest] = process.argv.slice(2);
  if (!sub || sub === '--help' || sub === '-h') {
    printHelp();
    return;
  }
  if (sub === 'list') {
    handleList();
    return;
  }
  if (sub === 'pull') {
    await handlePull(rest);
    return;
  }
  if (sub === 'open') {
    const targetArg = rest[0];
    if (!targetArg) {
      throw new Error('Usage: npm run canvas -- open <screen-id-or-fig-path>');
    }
    const resolved = existsSync(resolve(targetArg))
      ? resolve(targetArg)
      : join(CANVAS_DIR, `${targetArg}.fig`);
    if (!existsSync(resolved)) {
      throw new Error(`Canvas file not found: ${resolved}. Run "npm run canvas -- pull ${targetArg}" first.`);
    }
    await openOrActivateDocumentInApp(resolved);
    console.log(`[canvas] Opened in OpenPencil Desktop: ${resolved}`);
    return;
  }
  if (sub === 'selection') {
    process.exitCode = runOpenPencil(['selection', '--json', ...rest]);
    return;
  }
  if (['tree', 'lint', 'info', 'find', 'query', 'tokens', 'export'].includes(sub)) {
    const targetArg = rest[0];
    if (!targetArg) {
      throw new Error(`Usage: npm run canvas -- ${sub} <file-or-screen-id>`);
    }
    const resolvedFile = resolveCanvasFile(targetArg);
    process.exitCode = runOpenPencil([sub, resolvedFile, ...rest.slice(1)]);
    return;
  }
  throw new Error(`Unknown subcommand "${sub}". Run "npm run canvas -- --help".`);
}

main().catch((err) => {
  console.error('[canvas] ERROR:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
