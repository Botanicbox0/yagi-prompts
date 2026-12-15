import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { listLoomStudies } from '@/components/loom/registry';
import { LOOM_VARIANT_IDS, type LoomStudyMeta, type LoomVariantId } from '@/lib/loom/types';

export const LOOM_SHOTS_DIR = resolve('docs/design/loom-shots');
export const LOOM_SHARE_DIR = resolve('docs/design/loom-share');
export const LOOM_HTML_PATH = join(LOOM_SHARE_DIR, 'twings-loom.html');
export const LOOM_MANIFEST_PATH = join(LOOM_SHOTS_DIR, 'manifest.json');

export type LoomCapturePane = 'live' | LoomVariantId;
export type LoomCaptureViewport = 'desktop' | 'mobile';

export interface LoomCaptureOptions {
  baseUrl?: string | null;
  slugs?: string[] | null;
  force?: boolean;
  includeAllStates?: boolean;
}

export interface LoomShotManifest {
  capturedAt: string;
  studies: Record<string, string[]>;
}

export function loomShotFilename(
  slug: string,
  pane: LoomCapturePane,
  stateId: string,
  viewport: LoomCaptureViewport,
): string {
  const safeState = stateId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${slug}__${pane}__${safeState}__${viewport}.webp`;
}

function findBrowserExecutable(): string {
  const candidates: string[] = [];
  if (process.env.CHROME_BIN) candidates.push(process.env.CHROME_BIN);

  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const msPw = join(localAppData, 'ms-playwright');
    if (existsSync(msPw)) {
      const dirs = readdirSync(msPw)
        .filter((name) => name.startsWith('chromium-'))
        .sort()
        .reverse();
      for (const dir of dirs) {
        candidates.push(join(msPw, dir, 'chrome-win64', 'chrome.exe'));
        candidates.push(join(msPw, dir, 'chrome-win', 'chrome.exe'));
      }
    }
  }

  candidates.push(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  );

  const found = candidates.find((p) => p && existsSync(p));
  if (!found) {
    throw new Error('No Chromium/Chrome/Edge executable found. Set CHROME_BIN to your browser binary path.');
  }
  return found;
}

async function getFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        const port = addr.port;
        srv.close(() => resolvePort(port));
      } else {
        srv.close(() => reject(new Error('Failed to allocate port')));
      }
    });
  });
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function isLoomUrlReachable(baseUrl: string, timeoutMs = 900): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/loom`, { signal: controller.signal });
    return res.status === 200;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function studyLatestMtimeMs(slug: string): number {
  const dir = resolve('components/loom/studies', slug);
  if (!existsSync(dir)) return 0;
  let maxMtime = 0;
  for (const name of readdirSync(dir)) {
    try {
      const mtime = statSync(join(dir, name)).mtimeMs;
      if (mtime > maxMtime) maxMtime = mtime;
    } catch {
      // ignore
    }
  }
  return maxMtime;
}

function killProcessTree(proc: ChildProcess | null) {
  if (!proc || proc.killed || !proc.pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // ignore
  }
}

async function resolveOrStartServer(explicitBaseUrl?: string | null): Promise<{
  baseUrl: string;
  stop: () => void;
}> {
  if (explicitBaseUrl) {
    return { baseUrl: explicitBaseUrl.replace(/\/$/, ''), stop: () => {} };
  }
  for (const existing of ['http://127.0.0.1:3300', 'http://localhost:3000']) {
    if (await isLoomUrlReachable(existing, 700)) {
      return { baseUrl: existing, stop: () => {} };
    }
  }

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const hasBuilt = existsSync(resolve('.next/BUILD_ID'));
  const cmd = hasBuilt
    ? `npm run start:local -- -p ${port}`
    : `npx next dev -p ${port}`;

  console.log(`[loom:export] Booting temporary local server on ${baseUrl} (${hasBuilt ? 'start:local' : 'next dev'})...`);
  const server = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'sh',
    process.platform === 'win32' ? ['/c', cmd] : ['-c', cmd],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PLAYBOOK_MODE: 'local',
        TWINGS_LOOM: 'on',
        PORT: String(port),
        NEXT_PUBLIC_APP_URL: baseUrl,
      },
      stdio: 'ignore',
      windowsHide: true,
    },
  );

  for (let i = 0; i < 90; i++) {
    if (await isLoomUrlReachable(baseUrl, 1200)) {
      return { baseUrl, stop: () => killProcessTree(server) };
    }
    await sleep(600);
  }

  killProcessTree(server);
  throw new Error(`Temporary local server on ${baseUrl} failed to answer /loom within timeout.`);
}

class SimpleCdpPage {
  private ws: WebSocket;
  private seq = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data)) as {
        id?: number;
        result?: unknown;
        error?: { message?: string };
      };
      if (msg.id && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message || 'CDP error'));
        else entry.resolve(msg.result);
      }
    });
  }

  send<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs = 20000): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((resolveRes, rejectRes) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          rejectRes(new Error(`CDP timeout on ${method}`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolveRes(v as T);
        },
        reject: (e) => {
          clearTimeout(timer);
          rejectRes(e);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function connectCdpWs(wsUrl: string): Promise<SimpleCdpPage> {
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((res, rej) => {
    ws.addEventListener('open', () => res(), { once: true });
    ws.addEventListener('error', () => rej(new Error(`CDP WebSocket failed: ${wsUrl}`)), { once: true });
  });
  return new SimpleCdpPage(ws);
}

async function openCdpSession(): Promise<{
  browserCdp: SimpleCdpPage;
  cdpPort: number;
  cleanup: () => Promise<void>;
}> {
  const cdpPort = await getFreePort();
  const userDataDir = mkdtempSync(join(os.tmpdir(), 'twings-loom-cdp-'));
  const chrome = spawn(
    findBrowserExecutable(),
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-renderer-backgrounding',
      '--mute-audio',
      '--disable-dev-shm-usage',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      '--window-size=1440,960',
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true },
  );

  let browserWsUrl: string | null = null;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
      if (res.ok) {
        const json = (await res.json()) as { webSocketDebuggerUrl?: string };
        if (json.webSocketDebuggerUrl) {
          browserWsUrl = json.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      // waiting for browser startup
    }
    await sleep(250);
  }
  if (!browserWsUrl) {
    killProcessTree(chrome);
    rmSync(userDataDir, { recursive: true, force: true });
    throw new Error('Failed to open Chrome DevTools browser session.');
  }

  const browserCdp = await connectCdpWs(browserWsUrl);

  return {
    browserCdp,
    cdpPort,
    cleanup: async () => {
      browserCdp.close();
      killProcessTree(chrome);
      await sleep(250);
      try {
        rmSync(userDataDir, { recursive: true, force: true });
      } catch {
        // ignore Windows handle release race
      }
    },
  };
}

async function capturePageToWebp(
  browserCdp: SimpleCdpPage,
  cdpPort: number,
  url: string,
  viewport: LoomCaptureViewport,
  outFile: string,
) {
  const { targetId } = await browserCdp.send<{ targetId: string }>('Target.createTarget', {
    url: 'about:blank',
  });
  const page = await connectCdpWs(`ws://127.0.0.1:${cdpPort}/devtools/page/${targetId}`);
  try {
    const width = viewport === 'mobile' ? 390 : 1440;
    const height = viewport === 'mobile' ? 844 : 960;
    const scaleFactor = viewport === 'mobile' ? 2 : 1.5;

    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: scaleFactor,
      mobile: viewport === 'mobile',
    });
    await page.send('Page.navigate', { url });
    await sleep(1400);
    await page
      .send(
        'Runtime.evaluate',
        {
          expression: `(async () => {
            if (document.fonts && document.fonts.ready) await document.fonts.ready;
            const imgs = Array.from(document.images || []);
            await Promise.all(imgs.map((img) => img.complete ? Promise.resolve() : new Promise((r) => { img.onload = r; img.onerror = r; setTimeout(r, 2500); })));
            return true;
          })()`,
          awaitPromise: true,
        },
        12000,
      )
      .catch(() => {});
    await sleep(200);

    const shot = await page.send<{ data: string }>(
      'Page.captureScreenshot',
      {
        format: 'png',
        fromSurface: true,
        clip: { x: 0, y: 0, width, height, scale: 1 },
      },
      30000,
    );
    const pngBuf = Buffer.from(shot.data, 'base64');
    await sharp(pngBuf).webp({ quality: 88, effort: 4 }).toFile(outFile);
  } finally {
    page.close();
    await browserCdp.send('Target.closeTarget', { targetId }).catch(() => {});
  }
}

export async function captureLoomShots(opts: LoomCaptureOptions = {}): Promise<LoomShotManifest> {
  mkdirSync(LOOM_SHOTS_DIR, { recursive: true });
  const allStudies = listLoomStudies();
  const slugSet = opts.slugs?.length ? new Set(opts.slugs) : null;
  const targetStudies = slugSet ? allStudies.filter((s) => slugSet.has(s.slug)) : allStudies;
  const includeAllStates = opts.includeAllStates ?? true;

  type Job = {
    study: LoomStudyMeta;
    pane: LoomCapturePane;
    stateId: string;
    viewport: LoomCaptureViewport;
    urlPath: string;
    file: string;
    outPath: string;
  };

  const jobs: Job[] = [];
  const studyFilesMap: Record<string, string[]> = {};

  for (const study of targetStudies) {
    const studyMtime = studyLatestMtimeMs(study.slug);
    const defaultState = study.states[0]?.id ?? 'default';
    const statesToCapture = includeAllStates ? study.states.map((s) => s.id) : [defaultState];
    const filesForStudy: string[] = [];

    for (const viewport of ['desktop', 'mobile'] as const) {
      const liveFile = loomShotFilename(study.slug, 'live', defaultState, viewport);
      filesForStudy.push(liveFile);
      const liveOut = join(LOOM_SHOTS_DIR, liveFile);
      const liveFresh = !opts.force && existsSync(liveOut) && statSync(liveOut).mtimeMs >= studyMtime;
      if (!liveFresh) {
        jobs.push({
          study,
          pane: 'live',
          stateId: defaultState,
          viewport,
          urlPath: study.samplePath,
          file: liveFile,
          outPath: liveOut,
        });
      }

      for (const variant of LOOM_VARIANT_IDS) {
        for (const stateId of statesToCapture) {
          const file = loomShotFilename(study.slug, variant, stateId, viewport);
          filesForStudy.push(file);
          const outPath = join(LOOM_SHOTS_DIR, file);
          const fresh = !opts.force && existsSync(outPath) && statSync(outPath).mtimeMs >= studyMtime;
          if (!fresh) {
            jobs.push({
              study,
              pane: variant,
              stateId,
              viewport,
              urlPath: `/loom/${study.slug}/frame/${variant}?state=${encodeURIComponent(stateId)}`,
              file,
              outPath,
            });
          }
        }
      }
    }

    studyFilesMap[study.slug] = filesForStudy;
  }

  if (jobs.length > 0) {
    const server = await resolveOrStartServer(opts.baseUrl);
    const cdp = await openCdpSession();
    try {
      console.log(`[loom:export] Capturing ${jobs.length} Retina (2x) shots from ${server.baseUrl}...`);
      for (const job of jobs) {
        const fullUrl = `${server.baseUrl}${job.urlPath}`;
        await capturePageToWebp(cdp.browserCdp, cdp.cdpPort, fullUrl, job.viewport, job.outPath);
        console.log(`  SHOT ${job.file}`);
      }
    } finally {
      await cdp.cleanup();
      server.stop();
    }
  } else {
    console.log('[loom:export] All LOOM Retina shots are up-to-date.');
  }

  const manifest: LoomShotManifest = {
    capturedAt: new Date().toISOString(),
    studies: studyFilesMap,
  };
  writeFileSync(LOOM_MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}

function escapeJsonForScript(data: unknown): string {
  return JSON.stringify(data).replaceAll('</script', '<\\/script').replaceAll('<', '\\u003c');
}

function buildStandaloneLoomHtml(
  studies: readonly LoomStudyMeta[],
  shotDataUrls: Record<string, string>,
): string {
  const payload = {
    generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    studies,
    shots: shotDataUrls,
  };

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>TWINGS LOOM — 오프라인 4시안 스튜디오</title>
<style>
  :root {
    --bg: #08080A;
    --surface: #101013;
    --panel: #17171C;
    --ink: #EFEFF1;
    --muted: #A1A1AA;
    --dim: #71717A;
    --line: rgba(255,255,255,0.09);
    --pink: #FF58AE;
    --pink-hover: #FF389F;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: var(--bg); color: var(--ink); font-family: Pretendard, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; -webkit-font-smoothing: antialiased; }
  button, input, select { font: inherit; color: inherit; }
  button { cursor: pointer; border: 0; background: transparent; }
  header { position: sticky; top: 0; z-index: 40; border-bottom: 1px solid var(--line); background: rgba(8,8,10,0.94); backdrop-filter: blur(12px); }
  .bar { max-width: 1680px; margin: 0 auto; padding: 10px 20px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
  .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .badge { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--pink); background: rgba(255,88,174,0.14); padding: 4px 10px; border-radius: 999px; font-weight: 700; }
  .study-select { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 7px 12px; font-size: 13px; font-weight: 600; color: #fff; min-width: 240px; }
  .route-chip { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; color: var(--muted); background: rgba(255,255,255,0.06); padding: 4px 8px; border-radius: 6px; }
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .seg { display: inline-flex; background: var(--panel); padding: 4px; border-radius: 12px; gap: 2px; }
  .seg button { min-height: 32px; padding: 0 12px; border-radius: 8px; font-size: 12px; font-weight: 600; color: var(--muted); transition: 120ms; }
  .seg button:hover { color: #fff; }
  .seg button.active { background: #fff; color: #09090B; }
  .seg.state button.active { background: #27272A; color: #fff; }
  .subbar { border-bottom: 1px solid rgba(255,255,255,0.06); background: var(--surface); }
  .subbar-inner { max-width: 1680px; margin: 0 auto; padding: 9px 20px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; color: var(--muted); }
  .subbar strong { color: #fff; margin-right: 8px; }
  .pillar-bar { border-bottom: 1px solid rgba(255,255,255,0.06); background: #0C0C10; }
  .pillar-inner { max-width: 1680px; margin: 0 auto; padding: 8px 20px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; font-size: 11px; color: var(--muted); }
  .pillar-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .pillar-chip { border: 1px solid rgba(255,255,255,0.1); background: var(--panel); padding: 3px 9px; border-radius: 999px; font-size: 11px; color: #E4E4E7; }
  .pillar-chip b { color: var(--pink); }
  .hints { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; color: var(--dim); }
  main { max-width: 1680px; margin: 0 auto; padding: 20px 20px 110px; }
  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
  @media (max-width: 1024px) { .grid-2 { grid-template-columns: 1fr; } }
  .card { border: 1px solid var(--line); border-radius: 18px; background: var(--surface); overflow: hidden; transition: border-color 120ms; }
  .card.picked { border-color: var(--pink); box-shadow: 0 0 0 1px var(--pink); }
  .card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--line); }
  .card-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .circle { width: 24px; height: 24px; border-radius: 999px; background: #fff; color: #09090B; font-size: 12px; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .card-title { font-size: 14px; font-weight: 700; color: #fff; margin: 0; }
  .eng { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: rgba(255,255,255,0.08); color: #D4D4D8; }
  .eng.astra { background: rgba(255,88,174,0.18); color: var(--pink); }
  .sel-pill { font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 999px; }
  .sel-pill.both { background: var(--pink); color: #09090B; }
  .sel-pill.desk { background: #fff; color: #09090B; }
  .sel-pill.mob { background: rgba(255,88,174,0.16); color: #FFD4EB; border: 1px solid rgba(255,88,174,0.65); }
  .card.picked-other { border-color: rgba(255,255,255,0.34); }
  .slot-wrap { display: inline-flex; align-items: center; gap: 6px; }
  .slot-lbl { font-size: 11px; font-weight: 700; color: #A1A1AA; }
  .thesis { font-size: 12px; color: var(--muted); margin: 4px 0 0; }
  .card-actions { display: flex; align-items: center; gap: 8px; }
  .btn-ghost { min-height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.14); font-size: 12px; font-weight: 500; color: #E4E4E7; }
  .btn-ghost:hover { border-color: rgba(255,255,255,0.36); }
  .btn-pick { min-height: 32px; padding: 0 14px; border-radius: 999px; font-size: 12px; font-weight: 700; background: #fff; color: #09090B; }
  .btn-pick.picked { background: var(--pink); color: #09090B; }
  .shot-wrap { background: #141418; display: flex; justify-content: center; align-items: flex-start; overflow: auto; }
  .shot-wrap.desktop img { width: 100%; height: auto; display: block; background: #fff; }
  .shot-wrap.mobile { padding: 18px 12px; }
  .shot-wrap.mobile img { width: min(390px, 100%); height: auto; display: block; border-radius: 22px; border: 1px solid rgba(255,255,255,0.12); background: #fff; }
  .missing { padding: 72px 24px; text-align: center; color: var(--dim); font-size: 13px; }
  .single-tabs { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; background: var(--surface); border: 1px solid var(--line); border-radius: 16px; padding: 10px 14px; margin-bottom: 14px; }
  .pill-row { display: flex; flex-wrap: wrap; gap: 6px; }
  .pill { min-height: 34px; padding: 0 14px; border-radius: 999px; font-size: 12px; font-weight: 600; background: rgba(255,255,255,0.06); color: var(--muted); }
  .pill.active { background: #fff; color: #09090B; }
  .pill.astra-active { background: var(--pink); color: #09090B; }
  .meta-tags { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 14px; font-size: 12px; color: var(--muted); }
  .tag { border: 1px solid rgba(255,255,255,0.1); border-radius: 999px; padding: 3px 10px; font-size: 11px; }
  footer { position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; border-top: 1px solid rgba(255,255,255,0.1); background: rgba(8,8,10,0.96); backdrop-filter: blur(12px); }
  .foot-inner { max-width: 1680px; margin: 0 auto; padding: 12px 20px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
  .foot-left { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; flex: 1; min-width: 260px; }
  .note-input { flex: 1; min-width: 240px; min-height: 36px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.14); background: var(--panel); padding: 0 16px; font-size: 12px; color: #fff; outline: none; }
  .note-input:focus { border-color: var(--pink); }
  .btn-cta { min-height: 38px; padding: 0 20px; border-radius: 999px; background: var(--pink); color: #09090B; font-size: 12px; font-weight: 700; }
  .btn-cta:hover { background: var(--pink-hover); }
  .btn-cta:disabled { opacity: 0.4; cursor: not-allowed; }
</style>
</head>
<body>
<header>
  <div class="bar">
    <div class="brand">
      <span class="badge">TWINGS LOOM · Offline HTML</span>
      <select id="studySelect" class="study-select" aria-label="스터디 선택"></select>
      <span id="routeChip" class="route-chip"></span>
    </div>
    <div class="controls">
      <div class="seg" id="modeGroup">
        <button type="button" data-mode="grid" class="active">4시안 한눈에</button>
        <button type="button" data-mode="split">2시안 비교</button>
        <button type="button" data-mode="single">단독 1:1</button>
      </div>
      <div class="seg" id="vpGroup">
        <button type="button" data-vp="desktop" class="active">Desktop</button>
        <button type="button" data-vp="mobile">Mobile</button>
      </div>
      <div class="seg state" id="stateGroup"></div>
    </div>
  </div>
</header>
<div class="subbar">
  <div class="subbar-inner">
    <div><strong>수정 의도</strong><span id="briefText"></span></div>
    <div class="hints">Desktop / Mobile 각각 따로 선택 가능 · 단축키: G(4시안) · S(2시안) · 0(현재) · 1~4(A~D) · M(모바일)</div>
  </div>
</div>
<div class="pillar-bar">
  <div class="pillar-inner">
    <div class="pillar-chips">
      <span class="pillar-chip"><b>AI 엔진</b> HappyWan 720p 기본 · Seedance 2.5(20,000자) · GPT Image 2.6 · Nano Banana 3</span>
      <span class="pillar-chip"><b>커스텀 안전</b> 의상 사진 타인 얼굴 #808080 자동 회색 마스킹</span>
      <span class="pillar-chip"><b>라이브 QC</b> 로컬 앱(127.0.0.1:3300/loom)에서 146개 화면 DOM 요소 복붙 · 핀 코멘트 지원</span>
    </div>
    <span id="studyCountChip"></span>
  </div>
</div>
<main id="stage"></main>
<footer>
  <div class="foot-inner">
    <div class="foot-left">
      <div class="slot-wrap"><span class="slot-lbl">Desktop</span><div class="seg" id="pickDesktopGroup"></div></div>
      <div class="slot-wrap"><span class="slot-lbl">Mobile</span><div class="seg" id="pickMobileGroup"></div></div>
      <input id="noteInput" class="note-input" type="text" placeholder="믹스/수정 메모 (선택): 예) 헤더 간격만 살짝 좁히기" />
    </div>
    <button id="copyBtn" class="btn-cta" type="button" disabled>확정 지시 복사</button>
  </div>
</footer>
<script id="loom-data" type="application/json">${escapeJsonForScript(payload)}</script>
<script>
(() => {
  const DATA = JSON.parse(document.getElementById('loom-data').textContent);
  const ENGINE_LABEL = { gemini: 'Gemini', claude: 'Claude', 'astra-6.3': 'GPT Astra 6.3' };
  function initialPicks(study) {
    return {
      desktop: (study && (study.selectedDesktopVariant || study.selectedVariant)) || null,
      mobile: (study && (study.selectedMobileVariant || study.selectedVariant)) || null,
    };
  }
  const init0 = initialPicks(DATA.studies[0]);
  const state = {
    studyIdx: 0,
    mode: 'grid',
    vp: 'desktop',
    uiState: DATA.studies[0]?.states?.[0]?.id || 'default',
    splitLeft: 'live',
    splitRight: 'D',
    singlePane: 'A',
    pickedDesktop: init0.desktop,
    pickedMobile: init0.mobile,
    note: DATA.studies[0]?.selectionNote || '',
  };

  const studySelect = document.getElementById('studySelect');
  const routeChip = document.getElementById('routeChip');
  const briefText = document.getElementById('briefText');
  const stateGroup = document.getElementById('stateGroup');
  const pickDesktopGroup = document.getElementById('pickDesktopGroup');
  const pickMobileGroup = document.getElementById('pickMobileGroup');
  const noteInput = document.getElementById('noteInput');
  const copyBtn = document.getElementById('copyBtn');
  const stage = document.getElementById('stage');

  function currentStudy() { return DATA.studies[state.studyIdx] || DATA.studies[0]; }
  function vpLabel() { return state.vp === 'desktop' ? 'Desktop' : 'Mobile'; }
  function isPickedActive(id) { return state.vp === 'desktop' ? state.pickedDesktop === id : state.pickedMobile === id; }
  function isPickedOther(id) { return state.vp === 'desktop' ? state.pickedMobile === id : state.pickedDesktop === id; }
  function pickFor(id, targetVp) {
    const vp = targetVp || state.vp;
    if (vp === 'desktop') {
      state.pickedDesktop = id;
      if (!state.pickedMobile) state.pickedMobile = id;
    } else {
      state.pickedMobile = id;
      if (!state.pickedDesktop) state.pickedDesktop = id;
    }
    render();
  }
  function selectionPillHtml(id) {
    const d = state.pickedDesktop === id;
    const m = state.pickedMobile === id;
    if (d && m) return '<span class="sel-pill both">Desktop · Mobile ✓</span>';
    if (d) return '<span class="sel-pill desk">Desktop ✓</span>';
    if (m) return '<span class="sel-pill mob">Mobile ✓</span>';
    return '';
  }
  function shotKey(study, pane, uiState, vp) {
    const fallbackState = study.states?.[0]?.id || 'default';
    const st = pane === 'live' ? fallbackState : uiState;
    const safe = String(st).replace(/[^a-zA-Z0-9_-]/g, '_');
    return study.slug + '__' + pane + '__' + safe + '__' + vp + '.webp';
  }
  function shotHtml(study, pane, alt) {
    const src = DATA.shots[shotKey(study, pane, state.uiState, state.vp)];
    if (!src) return '<div class="missing">캡처 이미지를 찾을 수 없습니다.</div>';
    return '<div class="shot-wrap ' + state.vp + '"><img src="' + src + '" alt="' + alt + '" loading="eager" /></div>';
  }
  function esc(str) {
    return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function renderHeader() {
    const study = currentStudy();
    studySelect.innerHTML = DATA.studies.map((s, i) => '<option value="' + i + '"' + (i === state.studyIdx ? ' selected' : '') + '>' + esc(s.title) + '</option>').join('');
    routeChip.textContent = study.samplePath;
    briefText.textContent = study.brief;

    document.querySelectorAll('#modeGroup button').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.mode));
    document.querySelectorAll('#vpGroup button').forEach((b) => {
      b.classList.toggle('active', b.dataset.vp === state.vp);
      if (b.dataset.vp === 'desktop') b.textContent = 'Desktop' + (state.pickedDesktop ? ' · ' + state.pickedDesktop : '');
      if (b.dataset.vp === 'mobile') b.textContent = 'Mobile' + (state.pickedMobile ? ' · ' + state.pickedMobile : '');
    });

    stateGroup.innerHTML = (study.states || []).map((st) =>
      '<button type="button" data-st="' + esc(st.id) + '" class="' + (state.uiState === st.id ? 'active' : '') + '">' + esc(st.label) + '</button>'
    ).join('');
    stateGroup.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { state.uiState = b.dataset.st; render(); }));

    pickDesktopGroup.innerHTML = ['A','B','C','D'].map((id) =>
      '<button type="button" data-pick-d="' + id + '" class="' + (state.pickedDesktop === id ? 'active' : '') + '">' + (id === 'D' ? 'D·Astra' : id) + '</button>'
    ).join('');
    pickDesktopGroup.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => pickFor(b.dataset.pickD, 'desktop')));

    pickMobileGroup.innerHTML = ['A','B','C','D'].map((id) =>
      '<button type="button" data-pick-m="' + id + '" style="' + (state.pickedMobile === id ? 'background:#FF58AE;color:#09090B;' : '') + '">' + (id === 'D' ? 'D·Astra' : id) + '</button>'
    ).join('');
    pickMobileGroup.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => pickFor(b.dataset.pickM, 'mobile')));

    noteInput.value = state.note;
    copyBtn.disabled = !(state.pickedDesktop || state.pickedMobile);
  }

  function renderStage() {
    const study = currentStudy();
    const labelVp = vpLabel();
    if (state.mode === 'grid') {
      stage.innerHTML = '<div class="grid-2">' + study.variants.map((v) => {
        const pickedActive = isPickedActive(v.id);
        const pickedOther = isPickedOther(v.id);
        const cardCls = 'card' + (pickedActive ? ' picked' : pickedOther ? ' picked-other' : '');
        return '<section class="' + cardCls + '">' +
          '<div class="card-head"><div><div class="card-title-row"><span class="circle">' + v.id + '</span><h2 class="card-title">' + esc(v.label) + '</h2><span class="eng' + (v.engine === 'astra-6.3' ? ' astra' : '') + '">' + esc(ENGINE_LABEL[v.engine] || v.engine) + '</span>' + selectionPillHtml(v.id) + '</div><p class="thesis">' + esc(v.thesis) + '</p></div>' +
          '<div class="card-actions"><button type="button" class="btn-ghost" data-zoom="' + v.id + '">1:1 크게</button><button type="button" class="btn-pick' + (pickedActive ? ' picked' : '') + '" data-choose="' + v.id + '">' + (pickedActive ? labelVp + ' 선택됨 ✓' : labelVp + ' 선택') + '</button></div></div>' +
          shotHtml(study, v.id, esc(v.id + ' ' + v.label)) + '</section>';
      }).join('') + '</div>';
      stage.querySelectorAll('[data-zoom]').forEach((b) => b.addEventListener('click', () => { state.singlePane = b.dataset.zoom; state.mode = 'single'; render(); }));
      stage.querySelectorAll('[data-choose]').forEach((b) => b.addEventListener('click', () => pickFor(b.dataset.choose)));
      return;
    }

    if (state.mode === 'split') {
      const sides = [['left', state.splitLeft], ['right', state.splitRight]];
      stage.innerHTML = '<div class="grid-2">' + sides.map(([side, choice]) => {
        const btns = ['live','A','B','C','D'].map((opt) =>
          '<button type="button" class="pill' + (choice === opt ? ' active' : '') + '" data-side="' + side + '" data-opt="' + opt + '">' + (opt === 'live' ? '현재 화면' : opt === 'D' ? 'D · Astra' : opt) + '</button>'
        ).join('');
        const active = choice !== 'live' && isPickedActive(choice);
        const rightAct = choice === 'live'
          ? '<span class="route-chip">' + esc(study.samplePath) + '</span>'
          : '<div class="card-actions">' + selectionPillHtml(choice) + '<button type="button" class="btn-pick' + (active ? ' picked' : '') + '" data-choose="' + choice + '">' + (active ? labelVp + ' 선택됨 ✓' : labelVp + ' ' + choice + '안 선택') + '</button></div>';
        return '<section class="card"><div class="card-head"><div class="pill-row">' + btns + '</div>' + rightAct + '</div>' + shotHtml(study, choice, esc(choice)) + '</section>';
      }).join('') + '</div>';
      stage.querySelectorAll('[data-side]').forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.side === 'left') state.splitLeft = b.dataset.opt;
        else state.splitRight = b.dataset.opt;
        render();
      }));
      stage.querySelectorAll('[data-choose]').forEach((b) => b.addEventListener('click', () => pickFor(b.dataset.choose)));
      return;
    }

    const activeSpec = study.variants.find((v) => v.id === state.singlePane);
    const tabs = '<button type="button" class="pill' + (state.singlePane === 'live' ? ' active' : '') + '" data-tab="live">0 · 현재 라이브 화면</button>' +
      study.variants.map((v, idx) =>
        '<button type="button" class="pill' + (state.singlePane === v.id ? (v.engine === 'astra-6.3' ? ' astra-active' : ' active') : '') + '" data-tab="' + v.id + '">' + (idx + 1) + ' · ' + v.id + ' (' + esc(v.label) + ')' + (v.engine === 'astra-6.3' ? ' · Astra 6.3' : '') + '</button>'
      ).join('');
    const singleActive = state.singlePane !== 'live' && isPickedActive(state.singlePane);
    const pickRight = state.singlePane !== 'live'
      ? '<div class="card-actions">' + selectionPillHtml(state.singlePane) + '<button type="button" class="btn-pick' + (singleActive ? ' picked' : '') + '" data-choose="' + state.singlePane + '">' + (singleActive ? labelVp + ' ' + state.singlePane + '안 선택됨 ✓' : labelVp + ' ' + state.singlePane + '안으로 선택') + '</button></div>'
      : '';
    const metaRow = activeSpec
      ? '<div class="meta-tags"><strong style="color:#fff">' + esc(activeSpec.thesis) + '</strong>' + (activeSpec.highlights || []).map((h) => '<span class="tag">' + esc(h) + '</span>').join('') + '</div>'
      : '';
    stage.innerHTML = '<div class="single-tabs"><div class="pill-row">' + tabs + '</div>' + pickRight + '</div>' + metaRow + '<section class="card">' + shotHtml(study, state.singlePane, esc(state.singlePane)) + '</section>';
    stage.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { state.singlePane = b.dataset.tab; render(); }));
    stage.querySelectorAll('[data-choose]').forEach((b) => b.addEventListener('click', () => pickFor(b.dataset.choose)));
  }

  function render() { renderHeader(); renderStage(); }

  studySelect.addEventListener('change', () => {
    state.studyIdx = Number(studySelect.value) || 0;
    const s = currentStudy();
    const p = initialPicks(s);
    state.uiState = s.states?.[0]?.id || 'default';
    state.pickedDesktop = p.desktop;
    state.pickedMobile = p.mobile;
    state.note = s.selectionNote || '';
    render();
  });
  document.querySelectorAll('#modeGroup button').forEach((b) => b.addEventListener('click', () => { state.mode = b.dataset.mode; render(); }));
  document.querySelectorAll('#vpGroup button').forEach((b) => b.addEventListener('click', () => { state.vp = b.dataset.vp; render(); }));
  noteInput.addEventListener('input', () => { state.note = noteInput.value; });

  copyBtn.addEventListener('click', async () => {
    const study = currentStudy();
    const d = state.pickedDesktop || state.pickedMobile;
    const m = state.pickedMobile || state.pickedDesktop;
    if (!d || !m) return;
    const pickSeg = d === m ? ('pick=' + d) : ('desktop=' + d + ' mobile=' + m);
    const text = '[LOOM 확정] study=' + study.slug + ' ' + pickSeg + ' target=' + study.targetFile + (state.note.trim() ? ' note="' + state.note.trim() + '"' : '');
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {}
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
    }
    copyBtn.textContent = ok ? '확정 지시 복사됨 ✓ (채팅에 붙여넣기)' : text;
    setTimeout(() => { copyBtn.textContent = '확정 지시 복사'; }, 2400);
  });

  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'g') { state.mode = 'grid'; render(); }
    else if (k === 's') { state.mode = 'split'; render(); }
    else if (k === 'm') { state.vp = state.vp === 'desktop' ? 'mobile' : 'desktop'; render(); }
    else if (k === '0') { state.mode = 'single'; state.singlePane = 'live'; render(); }
    else if (k === '1') { state.mode = 'single'; state.singlePane = 'A'; render(); }
    else if (k === '2') { state.mode = 'single'; state.singlePane = 'B'; render(); }
    else if (k === '3') { state.mode = 'single'; state.singlePane = 'C'; render(); }
    else if (k === '4') { state.mode = 'single'; state.singlePane = 'D'; render(); }
  });

  render();
})();
</script>
</body>
</html>`;
}

export async function exportStandaloneLoomHtml(opts: LoomCaptureOptions & { open?: boolean } = {}): Promise<string> {
  const manifest = await captureLoomShots({ ...opts, includeAllStates: true });
  const studies = listLoomStudies();
  const shotDataUrls: Record<string, string> = {};

  for (const files of Object.values(manifest.studies)) {
    for (const file of files) {
      const full = join(LOOM_SHOTS_DIR, file);
      if (existsSync(full)) {
        shotDataUrls[file] = `data:image/webp;base64,${readFileSync(full).toString('base64')}`;
      }
    }
  }

  mkdirSync(LOOM_SHARE_DIR, { recursive: true });
  const html = buildStandaloneLoomHtml(studies, shotDataUrls);
  writeFileSync(LOOM_HTML_PATH, html, 'utf8');
  console.log(
    `[loom:export] Wrote standalone offline HTML (${studies.length} studies, ${Object.keys(shotDataUrls).length} embedded 2x WebP shots) -> ${LOOM_HTML_PATH}`,
  );

  if (opts.open) {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/c', 'start', '""', LOOM_HTML_PATH], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [LOOM_HTML_PATH], { detached: true, stdio: 'ignore' }).unref();
    }
  }

  return LOOM_HTML_PATH;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const argv = process.argv.slice(2);
  const idxBase = argv.indexOf('--base-url');
  const baseUrl = idxBase !== -1 ? argv[idxBase + 1] ?? null : null;
  const idxSlug = argv.indexOf('--slug');
  const slugs = idxSlug !== -1 && argv[idxSlug + 1] ? argv[idxSlug + 1]!.split(',').map((s) => s.trim()).filter(Boolean) : null;
  const force = argv.includes('--force');
  const open = argv.includes('--open');

  exportStandaloneLoomHtml({ baseUrl, slugs, force, open }).catch((err) => {
    console.error('[loom:export] FAILED:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
