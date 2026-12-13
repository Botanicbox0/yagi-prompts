import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const OPENPENCIL_CLI_PKG = '@open-pencil/cli@0.18.0';

export interface OpenDocumentTab {
  id: string;
  name: string;
  path?: string;
  active?: boolean;
  current_page_id?: string;
  current_page_name?: string;
  pages?: Array<{ id: string; name: string }>;
}

let cachedCliScriptPath: string | null | undefined;

/**
 * Resolve the already-cached `@open-pencil/cli` entrypoint from npm's `_npx` cache when available
 * so repeated per-page CLI calls skip `npx` wrapper overhead, falling back cleanly to `npx`.
 */
export function resolveOpenPencilCliScript(): string | null {
  if (cachedCliScriptPath !== undefined) return cachedCliScriptPath;

  const localAppData = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local');
  const roots = [
    join(localAppData, 'npm-cache', '_npx'),
    join(homedir(), '.npm', '_npx'),
  ];

  for (const root of roots) {
    if (!existsSync(root)) continue;
    try {
      for (const bucket of readdirSync(root)) {
        const candidate = join(root, bucket, 'node_modules', '@open-pencil', 'cli', 'bin', 'openpencil.js');
        if (existsSync(candidate)) {
          cachedCliScriptPath = candidate;
          return candidate;
        }
      }
    } catch {
      // Ignore unreadable cache dirs
    }
  }

  cachedCliScriptPath = null;
  return null;
}

export function normalizeComparePath(filePath: string): string {
  const abs = resolve(filePath);
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

export function runOpenPencilSync(
  args: string[],
  options?: { input?: string; inheritStdio?: boolean },
): { status: number; stdout: string; stderr: string } {
  const cachedScript = resolveOpenPencilCliScript();
  const cmd = cachedScript ? process.execPath : 'npx';
  const fullArgs = cachedScript ? [cachedScript, ...args] : ['--yes', OPENPENCIL_CLI_PKG, ...args];

  const result = spawnSync(cmd, fullArgs, {
    input: options?.input,
    encoding: 'utf8',
    stdio: options?.inheritStdio ? 'inherit' : ['pipe', 'pipe', 'pipe'],
    shell: !cachedScript && process.platform === 'win32',
    maxBuffer: 128 * 1024 * 1024,
  });

  if (result.error) {
    throw result.error;
  }

  return {
    status: result.status ?? 1,
    stdout: typeof result.stdout === 'string' ? result.stdout : '',
    stderr: typeof result.stderr === 'string' ? result.stderr : '',
  };
}

export function listOpenDesktopDocuments(): OpenDocumentTab[] {
  const res = runOpenPencilSync(['documents', 'list', '--json']);
  if (res.status !== 0) return [];
  try {
    const parsed = JSON.parse(res.stdout) as unknown;
    return Array.isArray(parsed) ? (parsed as OpenDocumentTab[]) : [];
  } catch {
    return [];
  }
}

export function findOpenDesktopDocumentByPath(filePath: string): OpenDocumentTab | null {
  const target = normalizeComparePath(filePath);
  const docs = listOpenDesktopDocuments();
  return docs.find((doc) => doc.path && normalizeComparePath(doc.path) === target) ?? null;
}

export function findOpenPencilExecutable(): string | null {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local');
    const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
    const candidates = [
      join(localAppData, 'OpenPencil', 'OpenPencil.exe'),
      join(localAppData, 'Programs', 'OpenPencil', 'OpenPencil.exe'),
      join(localAppData, 'Programs', 'openpencil', 'OpenPencil.exe'),
      join(programFiles, 'OpenPencil', 'OpenPencil.exe'),
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }
    return null;
  }

  if (process.platform === 'darwin') {
    const macApp = '/Applications/OpenPencil.app/Contents/MacOS/OpenPencil';
    return existsSync(macApp) ? macApp : null;
  }

  return null;
}

export function saveLiveDesktopDocument(docId: string): boolean {
  const saveRes = runOpenPencilSync(['documents', 'save', '--document-id', docId]);
  if (saveRes.status !== 0) {
    console.warn('[atlas] Live tab updated in OpenPencil; press Ctrl+S in OpenPencil if not auto-saved to disk.');
    return false;
  }
  return true;
}

export async function openOrActivateDocumentInApp(filePath: string): Promise<OpenDocumentTab | null> {
  const absPath = resolve(filePath);
  const existing = findOpenDesktopDocumentByPath(absPath);
  if (existing) {
    const activateRes = runOpenPencilSync(['documents', 'activate', existing.id]);
    if (activateRes.status !== 0) {
      console.warn(`[atlas] Could not focus OpenPencil tab ${existing.id}: ${activateRes.stderr || activateRes.stdout}`);
    }
    return existing;
  }

  const exe = findOpenPencilExecutable();
  if (!exe) {
    throw new Error(
      'OpenPencil.exe could not be found in standard install directories.',
    );
  }

  const child = spawn(exe, [absPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();

  await new Promise((r) => setTimeout(r, 800));
  return findOpenDesktopDocumentByPath(absPath);
}
