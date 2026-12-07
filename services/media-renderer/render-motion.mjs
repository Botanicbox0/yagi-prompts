import { execFile, spawn } from 'node:child_process';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Headless Chromium / HyperFrames HTML composition & animated GSAP rasterizer for Cloud Run.
 *
 * - Legacy static path (`renderHtmlOverlayPng`): captures one transparent overlay PNG via `--screenshot`.
 * - Animated HyperFrames path (`buildMotionPresetDocument` + `renderAnimatedMotionFrames`): renders
 *   deterministic frame-by-frame transparent PNGs (`frame_%04d.png`) across 1..6 Chromium CDP tabs
 *   seeking `window.__timelines[id].seek(t, false)` with zero external network fetches.
 */

export const CHROMIUM_BIN =
  process.env.CHROMIUM_BIN || process.env.CHROME_PATH || 'chromium';

export const MOTION_PRESET_IDS = ['kinetic_captions', 'stat_callout', 'brand_outro'];

const VENDOR_GSAP_PATH = fileURLToPath(new URL('./vendor/gsap.min.js', import.meta.url));

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeJsonEmbed(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function computeSafeInsets(width, height) {
  const w = Math.max(120, Math.round(width));
  const h = Math.max(120, Math.round(height));
  if (h > w) {
    return {
      left: Math.round((130 / 1080) * w),
      right: Math.round((130 / 1080) * w),
      top: Math.round((250 / 1920) * h),
      bottom: Math.round((480 / 1920) * h),
    };
  }
  return {
    left: Math.round(w * 0.06),
    right: Math.round(w * 0.06),
    top: Math.round(h * 0.08),
    bottom: Math.round(h * 0.1),
  };
}

export function buildMotionHtmlDocument({ html, width, height, subtitles = [] }) {
  const safeHtml = typeof html === 'string' && html.trim() ? html.trim() : '';
  if (/^\s*(?:<!doctype\s+html|<html[\s>])/i.test(safeHtml)) {
    return safeHtml;
  }
  const fallbackMarkup = subtitles
    .map(
      (s) =>
        `<div class="hf-line" style="margin:8px 0;font-weight:700;font-size:44px;line-height:1.25;letter-spacing:-0.02em;">${escapeHtml(s.text)}</div>`,
    )
    .join('');
  const safe = computeSafeInsets(width, height);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${width}px;
    height: ${height}px;
    background: transparent;
    overflow: hidden;
    font-family: 'Pretendard Variable', 'Pretendard', 'Noto Sans KR', 'Noto Sans CJK KR', system-ui, sans-serif;
    color: #F4F4F6;
  }
  .hf-safe {
    position: absolute;
    left: ${safe.left}px;
    right: ${safe.right}px;
    top: ${safe.top}px;
    bottom: ${safe.bottom}px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    text-align: center;
  }
</style>
</head>
<body>
  <div class="hf-safe">${safeHtml || fallbackMarkup}</div>
</body>
</html>`;
}

function normalizePresetLines(preset) {
  const rawLines = Array.isArray(preset?.lines) ? preset.lines : [];
  return rawLines.slice(0, 24).map((line) => {
    const startSec = Math.max(0, Number(line?.startSec ?? 0));
    const endSec = Math.max(startSec + 0.3, Number(line?.endSec ?? startSec + 2));
    const text = String(line?.text ?? '').trim().slice(0, 120);
    const words =
      Array.isArray(line?.words) && line.words.length > 0
        ? line.words.slice(0, 32).map((w) => ({
            text: String(w?.text ?? '').trim().slice(0, 40),
            startSec: Math.max(startSec, Number(w?.startSec ?? startSec)),
            endSec: Math.min(endSec, Math.max(Number(w?.startSec ?? startSec) + 0.04, Number(w?.endSec ?? endSec))),
          }))
        : text
            .split(/\s+/)
            .filter(Boolean)
            .map((tok, idx, arr) => {
              const step = (endSec - startSec) / Math.max(1, arr.length);
              return { text: tok, startSec: startSec + idx * step, endSec: startSec + (idx + 1) * step };
            });
    return { startSec, endSec, text, words };
  });
}

function normalizeStats(preset) {
  const raw = Array.isArray(preset?.stats) ? preset.stats.slice(0, 4) : [];
  return raw.map((item, idx) => ({
    label: escapeHtml(String(item?.label ?? '').trim().slice(0, 32)),
    value: Math.max(0, Number(item?.value ?? 0)),
    suffix: escapeHtml(String(item?.suffix ?? '').trim().slice(0, 16)),
    highlight: Boolean(item?.highlight ?? idx === 1),
  }));
}

/**
 * Builds a deterministic HyperFrames-contract HTML document animated via GSAP
 * for one of `MOTION_PRESET_IDS` (`kinetic_captions`, `stat_callout`, `brand_outro`).
 */
export function buildMotionPresetDocument(preset, options) {
  const kind = MOTION_PRESET_IDS.includes(preset?.kind) ? preset.kind : 'kinetic_captions';
  const width = Math.max(240, Math.round(Number(options?.width ?? 1080)));
  const height = Math.max(240, Math.round(Number(options?.height ?? 1920)));
  const durationSec = Math.max(0.5, Math.min(60, Number(options?.durationSec ?? 10)));
  const gsapSrc = escapeHtml(options?.gsapSrc || './vendor/gsap.min.js');
  const safe = computeSafeInsets(width, height);
  const safeW = Math.max(120, width - safe.left - safe.right);
  const scale = width / 1080;
  const wordFontPx = Math.max(18, Math.round(33 * scale));

  let bodyMarkup = '';
  let timelineScript = '';

  if (kind === 'kinetic_captions') {
    const kicker = escapeHtml(String(preset?.kicker ?? '').trim().slice(0, 40));
    const lines = normalizePresetLines(preset);
    bodyMarkup = `
      <section class="p1-wrap" id="p1-wrap">
        ${kicker ? `<div class="p1-kicker"><span class="p1-kicker-dot"></span><span>${kicker}</span></div>` : ''}
        <div class="p1-box" id="p1-box"></div>
      </section>`;
    timelineScript = `
      var LINES = ${safeJsonEmbed(lines)};
      var box = document.getElementById('p1-box');
      tl.fromTo('#p1-wrap', { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.3, ease: 'power3.out' }, 0.02);
      LINES.forEach(function (lineObj) {
        if (!lineObj.words || lineObj.words.length === 0) return;
        var rowEl = document.createElement('div');
        rowEl.className = 'p1-line';
        box.appendChild(rowEl);
        tl.fromTo(rowEl, { autoAlpha: 0, y: 10, maxHeight: 0 }, { autoAlpha: 1, y: 0, maxHeight: 260, duration: 0.22, ease: 'power2.out' }, lineObj.startSec);
        lineObj.words.forEach(function (w) {
          var span = document.createElement('span');
          span.className = 'p1-word';
          span.textContent = w.text;
          rowEl.appendChild(span);
          var wordDur = Math.max(0.14, w.endSec - w.startSec);
          tl.fromTo(
            span,
            { scale: 1, backgroundColor: 'rgba(255,255,255,0.05)', color: '#D1D5DB', borderColor: 'rgba(255,255,255,0)' },
            { scale: 1.07, backgroundColor: '#3875C5', color: '#FFFFFF', borderColor: 'rgba(96,165,250,0.9)', duration: 0.1, ease: 'back.out(2)' },
            w.startSec
          );
          tl.to(
            span,
            { scale: 1, backgroundColor: 'rgba(56,117,197,0.28)', color: '#F4F4F6', borderColor: 'rgba(96,165,250,0.35)', duration: 0.12, ease: 'power2.out' },
            w.startSec + Math.max(0.11, wordDur - 0.04)
          );
        });
        tl.to(rowEl, { autoAlpha: 0, maxHeight: 0, duration: 0.18, ease: 'power2.in' }, Math.min(${durationSec.toFixed(3)} - 0.05, lineObj.endSec));
      });`;
  } else if (kind === 'stat_callout') {
    const startSec = Math.max(0, Math.min(durationSec - 0.5, Number(preset?.startSec ?? 0)));
    const endSec = Math.max(startSec + 0.5, Math.min(durationSec, Number(preset?.endSec ?? durationSec)));
    const eyebrow = escapeHtml(String(preset?.eyebrow ?? '').trim().slice(0, 48));
    const headline = escapeHtml(String(preset?.headline ?? '').trim().slice(0, 80));
    const stats = normalizeStats(preset);
    const statTargets = stats.map((s) => s.value);
    bodyMarkup = `
      <section class="p2-wrap" id="p2-wrap">
        <div class="p2-card" id="p2-card">
          <div class="p2-topbar" id="p2-topbar"></div>
          <div class="p2-sheen" id="p2-sheen"></div>
          ${eyebrow ? `<div class="p2-eyebrow">${eyebrow}</div>` : ''}
          ${headline ? `<div class="p2-title">${headline}</div>` : ''}
          <div class="p2-stats" style="grid-template-columns: repeat(${Math.max(1, stats.length)}, minmax(0, 1fr));">
            ${stats
              .map(
                (st, idx) => `
              <div class="p2-stat-box${st.highlight ? ' is-hero' : ''}" id="p2-box-${idx}">
                <div class="p2-stat-label">${st.label}</div>
                <div class="p2-stat-val"><span id="p2-val-${idx}">0</span>${st.suffix}</div>
              </div>`,
              )
              .join('')}
          </div>
        </div>
      </section>`;
    timelineScript = `
      var TARGETS = ${safeJsonEmbed(statTargets)};
      var state = TARGETS.map(function () { return 0; });
      var goal = TARGETS.slice();
      tl.fromTo('#p2-wrap', { autoAlpha: 0, y: 32, scale: 0.96 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.42, ease: 'power3.out' }, ${startSec.toFixed(3)});
      tl.fromTo('#p2-topbar', { scaleX: 0 }, { scaleX: 1, duration: 0.65, ease: 'power3.out' }, ${(startSec + 0.08).toFixed(3)});
      tl.fromTo('.p2-stat-box', { y: 16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.35, stagger: 0.09, ease: 'power2.out' }, ${(startSec + 0.16).toFixed(3)});
      if (TARGETS.length > 0) {
        tl.to(state, {
          endArray: goal,
          duration: 1.25,
          ease: 'power2.out',
          onUpdate: function () {
            for (var i = 0; i < TARGETS.length; i += 1) {
              var el = document.getElementById('p2-val-' + i);
              if (el) el.textContent = String(Math.round(state[i]));
            }
          }
        }, ${(startSec + 0.25).toFixed(3)});
      }
      tl.fromTo('#p2-sheen', { x: 0 }, { x: ${Math.round(safeW * 1.6)}, duration: 1.4, ease: 'power2.inOut' }, ${(startSec + 0.85).toFixed(3)});
      tl.to('#p2-wrap', { autoAlpha: 0, y: -20, duration: 0.35, ease: 'power2.in' }, ${Math.max(startSec + 0.3, endSec - 0.38).toFixed(3)});`;
  } else {
    const startSec = Math.max(0, Math.min(durationSec - 0.5, Number(preset?.startSec ?? 0)));
    const endSec = Math.max(startSec + 0.5, Math.min(durationSec, Number(preset?.endSec ?? durationSec)));
    const title = escapeHtml(String(preset?.title ?? 'TWINGS STUDIO').trim().slice(0, 60));
    const subtitle = escapeHtml(String(preset?.subtitle ?? '').trim().slice(0, 100));
    bodyMarkup = `
      <section class="p3-wrap" id="p3-wrap">
        <div class="p3-panel">
          <svg class="p3-emblem" viewBox="0 0 112 112" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect id="logo-frame" x="10" y="10" width="92" height="92" rx="22" stroke="#27272A" stroke-width="4" pathLength="100" stroke-dasharray="100 120" stroke-dashoffset="110" />
            <path id="logo-wing-l" d="M26 36 L52 36 L44 76 L26 62 Z" stroke="#60A5FA" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" pathLength="100" stroke-dasharray="100 120" stroke-dashoffset="110" />
            <path id="logo-wing-r" d="M60 36 L86 36 L86 62 L68 76 Z" stroke="#F4F4F6" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" pathLength="100" stroke-dasharray="100 120" stroke-dashoffset="110" />
            <circle id="logo-core" cx="56" cy="56" r="5" fill="#3875C5" />
          </svg>
          <div class="p3-brand-mask"><div class="p3-brand" id="p3-brand">${title}</div></div>
          <div class="p3-rule" id="p3-rule"></div>
          ${subtitle ? `<div class="p3-sub" id="p3-sub">${subtitle}</div>` : ''}
        </div>
      </section>`;
    timelineScript = `
      tl.fromTo('#p3-wrap', { autoAlpha: 0, scale: 0.94 }, { autoAlpha: 1, scale: 1, duration: 0.4, ease: 'power3.out' }, ${startSec.toFixed(3)});
      tl.fromTo('#logo-frame', { strokeDashoffset: 110 }, { strokeDashoffset: 0, duration: 0.7, ease: 'power2.inOut' }, ${(startSec + 0.08).toFixed(3)});
      tl.fromTo('#logo-wing-l', { strokeDashoffset: 110 }, { strokeDashoffset: 0, duration: 0.6, ease: 'power2.out' }, ${(startSec + 0.3).toFixed(3)});
      tl.fromTo('#logo-wing-r', { strokeDashoffset: 110 }, { strokeDashoffset: 0, duration: 0.6, ease: 'power2.out' }, ${(startSec + 0.4).toFixed(3)});
      tl.fromTo('#logo-core', { scale: 0, transformOrigin: 'center center' }, { scale: 1, duration: 0.32, ease: 'back.out(2.2)' }, ${(startSec + 0.78).toFixed(3)});
      tl.fromTo('#p3-brand', { y: 48, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, ease: 'power3.out' }, ${(startSec + 0.62).toFixed(3)});
      tl.fromTo('#p3-rule', { scaleX: 0 }, { scaleX: 1, duration: 0.45, ease: 'power2.out' }, ${(startSec + 0.95).toFixed(3)});
      if (document.getElementById('p3-sub')) {
        tl.fromTo('#p3-sub', { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.42, ease: 'power2.out' }, ${(startSec + 1.12).toFixed(3)});
      }
      tl.to('#p3-wrap', { autoAlpha: 0, y: -12, duration: 0.38, ease: 'power2.in' }, ${Math.max(startSec + 0.5, endSec - 0.4).toFixed(3)});`;
  }

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${width}px;
    height: ${height}px;
    background: transparent;
    overflow: hidden;
    font-family: 'Pretendard Variable', 'Pretendard', 'Noto Sans KR', 'Noto Sans CJK KR', system-ui, sans-serif;
    color: #F4F4F6;
    -webkit-font-smoothing: antialiased;
  }
  #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; background: transparent; }
  .safe-stage {
    position: absolute;
    left: ${safe.left}px;
    top: ${safe.top}px;
    width: ${safeW}px;
    height: ${Math.max(120, height - safe.top - safe.bottom)}px;
    overflow: hidden;
  }
  .p1-wrap { position: absolute; left: 0; right: 0; bottom: ${Math.round(20 * scale)}px; display: flex; flex-direction: column; align-items: center; gap: ${Math.round(14 * scale)}px; opacity: 0; visibility: hidden; }
  .p1-kicker { display: inline-flex; align-items: center; gap: 8px; padding: 7px 16px; border-radius: 999px; background: rgba(11,12,14,0.82); border: 1px solid rgba(255,255,255,0.14); font-size: ${Math.max(13, Math.round(22 * scale))}px; font-weight: 600; color: #9CA3AF; }
  .p1-kicker-dot { width: 9px; height: 9px; border-radius: 50%; background: #60A5FA; }
  .p1-box { width: 100%; padding: ${Math.round(18 * scale)}px ${Math.round(16 * scale)}px; border-radius: ${Math.round(22 * scale)}px; background: rgba(11,12,14,0.84); border: 1px solid rgba(255,255,255,0.14); box-shadow: 0 20px 50px rgba(0,0,0,0.45); display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .p1-line { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 6px; padding: 6px 0; max-height: 0; opacity: 0; visibility: hidden; }
  .p1-word { display: inline-block; padding: ${Math.max(4, Math.round(6 * scale))}px ${Math.max(6, Math.round(10 * scale))}px; border-radius: ${Math.round(12 * scale)}px; font-size: ${wordFontPx}px; font-weight: 700; line-height: 1.2; letter-spacing: -0.025em; color: #D1D5DB; background: rgba(255,255,255,0.05); border: 1px solid transparent; }
  .p2-wrap { position: absolute; left: 0; right: 0; bottom: ${Math.round(48 * scale)}px; opacity: 0; visibility: hidden; }
  .p2-card { position: relative; width: 100%; padding: ${Math.round(36 * scale)}px; border-radius: ${Math.round(24 * scale)}px; background: rgba(19,21,25,0.90); border: 1px solid rgba(96,165,250,0.30); box-shadow: 0 28px 64px rgba(0,0,0,0.52); overflow: hidden; }
  .p2-topbar { position: absolute; left: 0; top: 0; width: 100%; height: 5px; background: linear-gradient(90deg, #3875C5 0%, #60A5FA 100%); transform-origin: left center; }
  .p2-sheen { position: absolute; top: -40%; left: -240px; width: 220px; height: 180%; background: linear-gradient(105deg, transparent 0%, rgba(96,165,250,0.22) 50%, transparent 100%); pointer-events: none; }
  .p2-eyebrow { font-size: ${Math.max(13, Math.round(22 * scale))}px; font-weight: 600; color: #60A5FA; margin-bottom: 10px; }
  .p2-title { font-size: ${Math.max(18, Math.round(36 * scale))}px; font-weight: 700; line-height: 1.28; letter-spacing: -0.025em; color: #F4F4F6; margin-bottom: ${Math.round(24 * scale)}px; }
  .p2-stats { display: grid; gap: ${Math.round(14 * scale)}px; }
  .p2-stat-box { padding: ${Math.round(20 * scale)}px ${Math.round(18 * scale)}px; border-radius: 16px; background: rgba(11,12,14,0.72); border: 1px solid #27272A; display: flex; flex-direction: column; gap: 6px; }
  .p2-stat-box.is-hero { border-color: rgba(56,117,197,0.65); background: rgba(56,117,197,0.14); }
  .p2-stat-label { font-size: ${Math.max(12, Math.round(20 * scale))}px; font-weight: 500; color: #9CA3AF; }
  .p2-stat-val { font-size: ${Math.max(18, Math.round(40 * scale))}px; font-weight: 800; letter-spacing: -0.03em; color: #F4F4F6; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .p2-stat-box.is-hero .p2-stat-val { color: #60A5FA; }
  .p3-wrap { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; align-items: center; opacity: 0; visibility: hidden; }
  .p3-panel { width: ${Math.round(safeW * 0.9)}px; padding: ${Math.round(48 * scale)}px ${Math.round(40 * scale)}px; border-radius: 26px; background: rgba(11,12,14,0.88); border: 1px solid rgba(255,255,255,0.14); box-shadow: 0 32px 72px rgba(0,0,0,0.56); display: flex; flex-direction: column; align-items: center; text-align: center; }
  .p3-emblem { width: ${Math.round(104 * scale)}px; height: ${Math.round(104 * scale)}px; margin-bottom: ${Math.round(22 * scale)}px; }
  .p3-brand-mask { overflow: hidden; margin-bottom: 12px; }
  .p3-brand { font-size: ${Math.max(22, Math.round(52 * scale))}px; font-weight: 800; letter-spacing: 0.08em; color: #F4F4F6; line-height: 1.1; }
  .p3-rule { width: ${Math.round(200 * scale)}px; height: 4px; border-radius: 999px; background: linear-gradient(90deg, #3875C5, #60A5FA); transform-origin: center center; margin-bottom: 16px; }
  .p3-sub { font-size: ${Math.max(14, Math.round(26 * scale))}px; font-weight: 500; color: #9CA3AF; letter-spacing: -0.015em; line-height: 1.4; }
</style>
</head>
<body>
  <div id="root" data-composition-id="twings-motion" data-start="0" data-duration="${durationSec}" data-width="${width}" data-height="${height}">
    <div class="safe-stage">${bodyMarkup}</div>
  </div>
  <script src="${gsapSrc}"></script>
  <script>
    (function () {
      window.__timelines = window.__timelines || {};
      var tl = gsap.timeline({ paused: true });
      ${timelineScript}
      tl.set({}, {}, ${durationSec.toFixed(3)});
      window.__timelines['twings-motion'] = tl;
    })();
  </script>
</body>
</html>`;
}

export async function renderHtmlOverlayPng({ workDir, html, width, height, subtitles }) {
  const htmlPath = join(workDir, 'motion.html');
  const pngPath = join(workDir, 'motion-overlay.png');
  const doc = buildMotionHtmlDocument({ html, width, height, subtitles });
  await writeFile(htmlPath, doc, 'utf8');

  const fileUrl = pathToFileURL(htmlPath).href;
  await execFileAsync(
    CHROMIUM_BIN,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--default-background-color=00000000',
      `--window-size=${width},${height}`,
      `--screenshot=${pngPath}`,
      fileUrl,
    ],
    { timeout: 45_000 },
  );
  return pngPath;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 9222;
      srv.close(() => resolve(port));
    });
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.ws = null;
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (e) => reject(e.error || new Error('cdp_ws_open_error')), { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      }
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function waitForCdpWs(port) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) {
        const data = await res.json();
        if (data.webSocketDebuggerUrl) return data.webSocketDebuggerUrl;
      }
    } catch {
      // retry until Chrome opens debugger port
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('chromium_cdp_timeout');
}

/**
 * Renders deterministic transparent PNG sequence (`motion_frames/frame_%04d.png`) for a GSAP/HyperFrames
 * HTML composition using parallel Headless Chromium CDP tabs. Zero external dependencies.
 */
export async function renderAnimatedMotionFrames({
  workDir,
  html,
  compositionId = 'twings-motion',
  width,
  height,
  durationSec,
  fps = 30,
  workers = 4,
}) {
  const safeWorkers = Math.max(1, Math.min(6, Math.floor(workers || 4)));
  const safeFps = fps === 24 ? 24 : 30;
  const totalFrames = Math.max(1, Math.min(1800, Math.round(durationSec * safeFps)));
  const vendorDir = join(workDir, 'vendor');
  const framesDir = join(workDir, 'motion_frames');
  const profileDir = join(workDir, 'cdp_profile');
  await mkdir(vendorDir, { recursive: true });
  await mkdir(framesDir, { recursive: true });
  await mkdir(profileDir, { recursive: true });
  await copyFile(VENDOR_GSAP_PATH, join(vendorDir, 'gsap.min.js'));

  const htmlPath = join(workDir, 'motion.html');
  await writeFile(htmlPath, html, 'utf8');
  const fileUrl = pathToFileURL(htmlPath).href;

  const port = await getFreePort();
  const chromeProc = spawn(
    CHROMIUM_BIN,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      `--window-size=${width},${height}`,
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true },
  );

  let client;
  try {
    const wsUrl = await waitForCdpWs(port);
    client = new CdpClient(wsUrl);
    await client.connect();

    const safeCompId = JSON.stringify(String(compositionId || 'twings-motion'));
    const sessions = [];
    for (let i = 0; i < safeWorkers; i += 1) {
      const { targetId } = await client.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
      await client.send('Page.enable', {}, sessionId);
      await client.send('Runtime.enable', {}, sessionId);
      await client.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
      await client.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } }, sessionId);
      await client.send('Page.navigate', { url: fileUrl }, sessionId);
      let ready = false;
      for (let t = 0; t < 60; t += 1) {
        const ev = await client.send(
          'Runtime.evaluate',
          {
            expression: `Boolean(window.__timelines && (window.__timelines[${safeCompId}] || Object.values(window.__timelines)[0])) && document.readyState === "complete"`,
            returnByValue: true,
          },
          sessionId,
        );
        if (ev?.result?.value === true) {
          ready = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      if (!ready) {
        throw new Error('missing_hyperframes_timeline');
      }
      await client.send(
        'Runtime.evaluate',
        { expression: 'document.fonts ? document.fonts.ready.then(() => true) : true', awaitPromise: true },
        sessionId,
      );
      sessions.push(sessionId);
    }

    let nextFrame = 0;
    await Promise.all(
      sessions.map(async (sessionId) => {
        while (true) {
          const frameIdx = nextFrame++;
          if (frameIdx >= totalFrames) break;
          const sec = frameIdx / safeFps;
          await client.send(
            'Runtime.evaluate',
            {
              expression: `(window.__timelines[${safeCompId}] || Object.values(window.__timelines)[0]).seek(${sec.toFixed(4)}, false); void document.body.offsetHeight;`,
              returnByValue: true,
            },
            sessionId,
          );
          const shot = await client.send('Page.captureScreenshot', { format: 'png', omitBackground: true }, sessionId);
          await writeFile(join(framesDir, `frame_${String(frameIdx).padStart(4, '0')}.png`), Buffer.from(shot.data, 'base64'));
        }
      }),
    );

    return {
      framesPattern: join(framesDir, 'frame_%04d.png'),
      fps: safeFps,
      totalFrames,
    };
  } finally {
    client?.close();
    try {
      chromeProc.kill();
    } catch {
      // ignore
    }
    await rm(profileDir, { recursive: true, force: true }).catch(() => {});
  }
}
