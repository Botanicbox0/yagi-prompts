import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import sharp from 'sharp';
import { BRAND_STORIES } from '@/lib/campaigns/brand-stories';
import { DEFAULT_LOCAL_SNAPSHOT } from '@/lib/db/connect-shared';
import {
  SCREEN_ATLAS,
  type ScreenAtlasEntry,
  type ScreenAuthRole,
  type ScreenSurface,
} from '@/lib/design/screen-atlas';
import { RUNTIME_MODE_ENV } from '@/lib/runtime-mode';
import { FIXTURE_USERS } from './fixtures';

const SHOTS_DIR = resolve('docs/design/atlas-shots');
const MANIFEST_PATH = join(SHOTS_DIR, 'manifest.json');

type ViewportChoice = 'desktop' | 'mobile';

interface CliOptions {
  baseUrl: string | null;
  role: ScreenAuthRole | 'all';
  surface: ScreenSurface | 'all';
  screenId: string | null;
  viewport: ViewportChoice | 'both';
  concurrency: number;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    baseUrl: null,
    role: 'all',
    surface: 'all',
    screenId: null,
    viewport: 'both',
    concurrency: 2,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--base-url' && argv[i + 1]) opts.baseUrl = argv[++i]!.replace(/\/$/, '');
    else if (arg === '--role' && argv[i + 1]) opts.role = argv[++i]! as CliOptions['role'];
    else if (arg === '--surface' && argv[i + 1]) opts.surface = argv[++i]! as CliOptions['surface'];
    else if (arg === '--screen' && argv[i + 1]) opts.screenId = argv[++i]!;
    else if (arg === '--viewport' && argv[i + 1]) opts.viewport = argv[++i]! as CliOptions['viewport'];
    else if (arg === '--concurrency' && argv[i + 1]) opts.concurrency = Math.max(1, Math.min(4, Number(argv[++i]!) || 2));
  }
  return opts;
}

function findBrowserExecutable(): string {
  const candidates: string[] = [];
  if (process.env.CHROME_BIN) candidates.push(process.env.CHROME_BIN);

  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const msPlaywright = join(localAppData, 'ms-playwright');
    if (existsSync(msPlaywright)) {
      const dirs = readdirSync(msPlaywright)
        .filter((name) => name.startsWith('chromium-'))
        .sort()
        .reverse();
      for (const dir of dirs) {
        candidates.push(join(msPlaywright, dir, 'chrome-win64', 'chrome.exe'));
        candidates.push(join(msPlaywright, dir, 'chrome-win', 'chrome.exe'));
      }
    }
  }

  candidates.push(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe',
    '/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  );

  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  throw new Error(
    'No Chromium/Chrome/Edge executable found. Set CHROME_BIN to your browser binary path.',
  );
}

async function getFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        const port = address.port;
        server.close(() => resolvePort(port));
      } else {
        server.close(() => reject(new Error('Failed to obtain free port')));
      }
    });
  });
}

async function queryScalar(
  db: PGlite,
  sql: string,
  params: unknown[] = [],
): Promise<string | null> {
  try {
    const res = await db.query<Record<string, unknown>>(sql, params as never[]);
    const row = res.rows[0];
    if (!row) return null;
    const firstVal = Object.values(row)[0];
    return typeof firstVal === 'string' && firstVal.trim() ? firstVal : null;
  } catch {
    return null;
  }
}

async function resolveSeededTokens(): Promise<Record<string, string>> {
  const tokens: Record<string, string> = {};
  if (BRAND_STORIES[0]?.slug) {
    tokens.storySlug = BRAND_STORIES[0].slug;
  }

  const snapshotPath = resolve(process.env.PLAYBOOK_LOCAL_DB ?? DEFAULT_LOCAL_SNAPSHOT);
  if (!existsSync(snapshotPath)) return tokens;

  const bytes = await readFile(snapshotPath);
  const db = new PGlite({ loadDataDir: new Blob([new Uint8Array(bytes)]) });
  await db.waitReady;

  try {
    const promptId = await queryScalar(
      db,
      "select id from prompt_items where status = 'published' order by created_at asc limit 1",
    );
    if (promptId) tokens.promptId = promptId;

    const brandOrgId = await queryScalar(
      db,
      "select id from brand_organizations where name not ilike '%morphic%' order by created_at asc limit 1",
    );
    if (brandOrgId) tokens.brandOrgId = brandOrgId;

    const brandProjectId = await queryScalar(
      db,
      brandOrgId
        ? 'select id from brand_projects where organization_id = $1 order by created_at asc limit 1'
        : 'select id from brand_projects order by created_at asc limit 1',
      brandOrgId ? [brandOrgId] : [],
    );
    if (brandProjectId) tokens.brandProjectId = brandProjectId;

    const brandReportId = await queryScalar(
      db,
      brandProjectId
        ? 'select id from brand_project_reports where project_id = $1 order by created_at desc limit 1'
        : 'select id from brand_project_reports order by created_at desc limit 1',
      brandProjectId ? [brandProjectId] : [],
    );
    if (brandReportId) tokens.brandReportId = brandReportId;

    const campaignSlug = await queryScalar(
      db,
      'select slug from campaigns order by created_at asc limit 1',
    );
    if (campaignSlug) tokens.campaignSlug = campaignSlug;

    const campaignId = await queryScalar(
      db,
      'select id from campaigns order by created_at asc limit 1',
    );
    if (campaignId) tokens.campaignId = campaignId;

    const applicationId = await queryScalar(
      db,
      'select id from campaign_applications order by created_at asc limit 1',
    );
    if (applicationId) tokens.applicationId = applicationId;

    const usageCaseId = await queryScalar(
      db,
      'select id from brand_usage_cases order by created_at asc limit 1',
    );
    if (usageCaseId) tokens.usageCaseId = usageCaseId;

    const renderId = await queryScalar(
      db,
      'select id from render_jobs order by created_at desc limit 1',
    );
    if (renderId) tokens.renderId = renderId;

    const studioJobId = await queryScalar(
      db,
      'select id from brand_studio_jobs order by created_at desc limit 1',
    );
    if (studioJobId) tokens.studioJobId = studioJobId;

    const storyboardId = await queryScalar(
      db,
      'select id from brand_storyboards order by created_at desc limit 1',
    );
    if (storyboardId) tokens.storyboardId = storyboardId;

    const passCode = await queryScalar(
      db,
      'select code from brand_template_passes order by created_at desc limit 1',
    );
    if (passCode) tokens.passCode = passCode;

    const shareToken = await queryScalar(
      db,
      'select token from brand_room_share_links order by created_at desc limit 1',
    );
    if (shareToken) tokens.shareToken = shareToken;

    const postSlug = await queryScalar(
      db,
      'select slug from creator_posts order by created_at desc limit 1',
    );
    if (postSlug) tokens.postSlug = postSlug;

    const formatId = await queryScalar(
      db,
      'select id from platform_formats order by created_at desc limit 1',
    );
    if (formatId) tokens.formatId = formatId;
  } finally {
    await db.close();
  }

  return tokens;
}

function substituteTokens(samplePath: string, tokens: Record<string, string>): string {
  return samplePath.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => tokens[key] ?? match);
}

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void }
  >();
  private listeners = new Map<string, Set<(params: Record<string, unknown>) => void>>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          id?: number;
          result?: unknown;
          error?: { message?: string };
          method?: string;
          params?: Record<string, unknown>;
        };
        if (typeof msg.id === 'number') {
          const entry = this.pending.get(msg.id);
          if (!entry) return;
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(msg.error.message ?? 'CDP error'));
          else entry.resolve(msg.result);
        } else if (msg.method) {
          const handlers = this.listeners.get(msg.method);
          if (handlers) {
            for (const fn of handlers) fn(msg.params ?? {});
          }
        }
      } catch {
        // Ignore malformed CDP message
      }
    });
  }

  static async connect(url: string): Promise<CdpClient> {
    const ws = new WebSocket(url);
    await new Promise<void>((resolveOpen, rejectOpen) => {
      const timer = setTimeout(() => rejectOpen(new Error(`CDP connect timeout: ${url}`)), 10000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolveOpen();
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        rejectOpen(new Error(`CDP connect error: ${url}`));
      });
    });
    return new CdpClient(ws);
  }

  send<T = Record<string, unknown>>(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs = 45000,
  ): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolveCall, rejectCall) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectCall(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolveCall(value as T);
        },
        reject: (err) => {
          clearTimeout(timer);
          rejectCall(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method: string, handler: (params: Record<string, unknown>) => void): () => void {
    let set = this.listeners.get(method);
    if (!set) {
      set = new Set();
      this.listeners.set(method, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  close() {
    for (const [, entry] of this.pending) {
      entry.reject(new Error('CDP closed'));
    }
    this.pending.clear();
    try {
      this.ws.close();
    } catch {
      // Ignore close errors
    }
  }
}

async function launchBrowser(executablePath: string): Promise<{
  proc: ChildProcess;
  cdpPort: number;
  userDataDir: string;
  browserCdp: CdpClient;
}> {
  const cdpPort = await getFreePort();
  const userDataDir = mkdtempSync(join(os.tmpdir(), 'twings-atlas-chrome-'));
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-renderer-backgrounding',
    '--mute-audio',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1440,900',
    ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    'about:blank',
  ];

  const proc = spawn(executablePath, args, { stdio: 'ignore' });
  const deadline = Date.now() + 15000;
  let wsUrl: string | null = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
      if (res.ok) {
        const json = (await res.json()) as { webSocketDebuggerUrl?: string };
        if (json.webSocketDebuggerUrl) {
          wsUrl = json.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      // Waiting for CDP port
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!wsUrl) {
    killProcessTree(proc);
    rmSync(userDataDir, { recursive: true, force: true });
    throw new Error(`Failed to connect to CDP on port ${cdpPort}`);
  }
  const browserCdp = await CdpClient.connect(wsUrl);
  return { proc, cdpPort, userDataDir, browserCdp };
}

function killProcessTree(proc: ChildProcess | null | undefined) {
  if (!proc || !proc.pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // Ignore kill errors
  }
}

async function startLocalDevServer(port: number, devIdentity: string | null): Promise<ChildProcess> {
  const nextBin = createRequire(import.meta.url).resolve('next/dist/bin/next');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    [RUNTIME_MODE_ENV]: 'local',
    NEXT_PUBLIC_APP_URL: `http://localhost:${port}`,
    BRAND_STUDIO_V2: 'on',
    BRAND_ROOMS: 'on',
    BRAND_CAMPAIGN_OPS: 'on',
    BRAND_SOUND_STUDIO: 'on',
    BRAND_STUDIO_EDITOR_V2: 'on',
    BRAND_NEWS: 'on',
    BRAND_USAGE_PAYMENTS: 'on',
    TWINGS_COUPLE_TEMPLATES: 'on',
    TWINGS_PET_TEMPLATES: 'on',
    TWINGS_MAKER_BLOG: 'on',
    TWINGS_CREATOR_APPLICATIONS: 'on',
    TWINGS_FORMAT_CREATORS: 'on',
    TWINGS_COMMUNITY: 'on',
    TWINGS_INFLUENCERS: 'on',
    CREATOR_SUBSCRIPTION_PUBLIC: 'on',
  };
  if (devIdentity) {
    env.PLAYBOOK_DEV_IDENTITY = devIdentity;
  } else {
    delete env.PLAYBOOK_DEV_IDENTITY;
  }

  const proc = spawn(process.execPath, [nextBin, 'dev', '-p', String(port)], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logs: string[] = [];
  proc.stdout?.on('data', (d) => logs.push(String(d)));
  proc.stderr?.on('data', (d) => logs.push(String(d)));

  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`next dev exited early (${proc.exitCode}):\n${logs.slice(-10).join('')}`);
    }
    try {
      const res = await fetch(`http://localhost:${port}/ko`, { redirect: 'manual' });
      if (res.status > 0 && res.status < 500) return proc;
    } catch {
      // Server booting
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  killProcessTree(proc);
  throw new Error(`Timed out waiting for local server on port ${port}`);
}

async function stopServer(proc: ChildProcess) {
  killProcessTree(proc);
  await new Promise((r) => setTimeout(r, 500));
}

async function captureScreenViewport(
  browserCdp: CdpClient,
  cdpPort: number,
  url: string,
  viewport: ViewportChoice,
  outPath: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const { targetId } = await browserCdp.send<{ targetId: string }>('Target.createTarget', {
    url: 'about:blank',
  });
  const pageCdp = await CdpClient.connect(`ws://127.0.0.1:${cdpPort}/devtools/page/${targetId}`);

  try {
    const width = viewport === 'desktop' ? 1440 : 390;
    const height = viewport === 'desktop' ? 900 : 844;
    const targetOutWidth = viewport === 'desktop' ? 720 : 390;

    await pageCdp.send('Page.enable');
    await pageCdp.send('Network.enable');
    await pageCdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: viewport === 'mobile',
    });

    let docStatus = 200;
    let mainFrameId: string | null = null;
    const unsubReq = pageCdp.on('Network.responseReceived', (params) => {
      if (params.type === 'Document') {
        const frameId = typeof params.frameId === 'string' ? params.frameId : null;
        if (!mainFrameId || frameId === mainFrameId) {
          const resp = params.response as { status?: number } | undefined;
          if (typeof resp?.status === 'number') docStatus = resp.status;
        }
      }
    });

    let loadResolve: (() => void) | null = null;
    const loadPromise = new Promise<void>((res) => {
      loadResolve = res;
    });
    const unsubLoad = pageCdp.on('Page.loadEventFired', () => {
      loadResolve?.();
    });

    const nav = await pageCdp.send<{ frameId?: string; errorText?: string }>(
      'Page.navigate',
      { url },
      90000,
    );
    mainFrameId = nav.frameId ?? null;
    if (nav.errorText) {
      unsubReq();
      unsubLoad();
      return { ok: false, reason: nav.errorText };
    }

    await Promise.race([
      loadPromise,
      new Promise<void>((res) => setTimeout(res, 15000)),
    ]);
    unsubReq();
    unsubLoad();

    await new Promise((res) => setTimeout(res, 800));

    if (docStatus >= 400) {
      return { ok: false, reason: `http-${docStatus}` };
    }

    const shot = await pageCdp.send<{ data: string }>('Page.captureScreenshot', {
      format: 'png',
    });
    const pngBuffer = Buffer.from(shot.data, 'base64');
    await sharp(pngBuffer)
      .resize({ width: targetOutWidth, withoutEnlargement: true })
      .webp({ quality: viewport === 'desktop' ? 76 : 74 })
      .toFile(outPath);

    return { ok: true };
  } finally {
    pageCdp.close();
    await browserCdp.send('Target.closeTarget', { targetId }).catch(() => {});
  }
}

async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>) {
  let index = 0;
  async function next() {
    while (index < items.length) {
      const current = items[index++];
      if (current !== undefined) await worker(current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  mkdirSync(SHOTS_DIR, { recursive: true });
  await mkdir(SHOTS_DIR, { recursive: true });

  const tokens = await resolveSeededTokens();
  const resolvedSamplePaths: Record<string, string> = {};
  const skipped: Array<{ id: string; reason: string }> = [];
  const targets: Array<{ entry: ScreenAtlasEntry; path: string }> = [];

  for (const entry of SCREEN_ATLAS) {
    if (opts.surface !== 'all' && entry.surface !== opts.surface) continue;
    if (opts.role !== 'all' && entry.authRole !== opts.role) continue;
    if (opts.screenId && entry.id !== opts.screenId) continue;

    const resolved = substituteTokens(entry.samplePath, tokens);
    if (resolved.includes('{')) {
      skipped.push({ id: entry.id, reason: `unresolved-dynamic-id:${resolved}` });
      continue;
    }
    resolvedSamplePaths[entry.id] = resolved;
    targets.push({ entry, path: resolved });
  }

  const viewports: ViewportChoice[] =
    opts.viewport === 'both' ? ['desktop', 'mobile'] : [opts.viewport];

  const chromePath = findBrowserExecutable();
  const browser = await launchBrowser(chromePath);
  const capturedShots = new Set<string>();

  // Preserve any existing shots and sample paths when capturing a filtered subset
  const existingSamplePaths: Record<string, string> = {};
  try {
    const existingRaw = await readFile(MANIFEST_PATH, 'utf8');
    const existing = JSON.parse(existingRaw) as {
      shots?: string[];
      resolvedSamplePaths?: Record<string, string>;
    };
    for (const s of existing.shots ?? []) {
      if (existsSync(join(SHOTS_DIR, s))) capturedShots.add(s);
    }
    if (existing.resolvedSamplePaths) {
      Object.assign(existingSamplePaths, existing.resolvedSamplePaths);
    }
  } catch {
    // Fresh manifest
  }

  let activeServer: ChildProcess | null = null;
  try {
    const passes: Array<{
      label: string;
      devIdentity: string | null;
      items: Array<{ entry: ScreenAtlasEntry; path: string }>;
    }> = opts.baseUrl
      ? [{ label: 'external', devIdentity: null, items: targets }]
      : [
          {
            label: 'anon',
            devIdentity: null,
            items: targets.filter((t) => t.entry.authRole === 'anon'),
          },
          {
            label: 'member-brand',
            devIdentity: FIXTURE_USERS.free.id,
            items: targets.filter(
              (t) => t.entry.authRole === 'member' || t.entry.authRole === 'brand',
            ),
          },
          {
            label: 'admin',
            devIdentity: FIXTURE_USERS.admin.id,
            items: targets.filter((t) => t.entry.authRole === 'admin'),
          },
        ].filter((p) => p.items.length > 0);

    for (const pass of passes) {
      let baseUrl = opts.baseUrl;
      if (!baseUrl) {
        const port = await getFreePort();
        console.log(`\n[atlas:capture] Starting ${pass.label} server on http://localhost:${port} (${pass.items.length} screens)...`);
        activeServer = await startLocalDevServer(port, pass.devIdentity);
        baseUrl = `http://localhost:${port}`;
      }

      const jobs = pass.items.flatMap((item) =>
        viewports.map((vp) => ({ ...item, viewport: vp })),
      );

      await runPool(jobs, opts.concurrency, async (job) => {
        const filename = `${job.entry.id}-${job.viewport}.webp`;
        const outPath = join(SHOTS_DIR, filename);
        const result = await captureScreenViewport(
          browser.browserCdp,
          browser.cdpPort,
          `${baseUrl}${job.path}`,
          job.viewport,
          outPath,
        );
        if (result.ok) {
          capturedShots.add(filename);
          console.log(`  OK   ${filename}  (${job.path})`);
        } else {
          skipped.push({ id: `${job.entry.id}:${job.viewport}`, reason: result.reason });
          console.log(`  SKIP ${filename}  (${job.path}) — ${result.reason}`);
        }
      });

      if (activeServer) {
        await stopServer(activeServer);
        activeServer = null;
      }
    }
  } finally {
    if (activeServer) await stopServer(activeServer);
    browser.browserCdp.close();
    killProcessTree(browser.proc);
    await new Promise((r) => setTimeout(r, 300));
    try {
      rmSync(browser.userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // Windows Chrome Crashpad file locks occasionally linger briefly in %TEMP%
    }
  }

  const manifest = {
    capturedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    shots: [...capturedShots].sort(),
    resolvedSamplePaths: { ...existingSamplePaths, ...resolvedSamplePaths },
    skipped,
  };
  await writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(
    `\n[atlas:capture] Done: ${manifest.shots.length} WebP shots saved, ${skipped.length} skipped. Manifest: ${MANIFEST_PATH}`,
  );
}

main().catch((err) => {
  console.error('[atlas:capture] FAILED:', err);
  process.exitCode = 1;
});
