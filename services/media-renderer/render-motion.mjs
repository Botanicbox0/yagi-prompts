import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Headless Chromium / HyperFrames HTML composition rasterizer for Cloud Run.
 *
 * When a template or Brand Studio timeline specifies custom HTML motion typography
 * (`motionTemplateHtml` / `htmlComposition`) or `renderer === 'hyperframes'`, this module
 * renders a transparent 1080x1920 overlay card via headless Chromium (`--headless=new --screenshot`)
 * that `render-ffmpeg.mjs` composites onto the OLED `#000000` master.
 */

export const CHROMIUM_BIN =
  process.env.CHROMIUM_BIN || process.env.CHROME_PATH || 'chromium';

export function buildMotionHtmlDocument({ html, width, height, subtitles = [] }) {
  const safeHtml = typeof html === 'string' && html.trim() ? html.trim() : '';
  const fallbackMarkup = subtitles
    .map(
      (s) =>
        `<div class="hf-line" style="margin:8px 0;font-weight:700;font-size:44px;line-height:1.25;letter-spacing:-0.02em;">${escapeHtml(s.text)}</div>`,
    )
    .join('');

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
    font-family: 'Noto Sans KR', 'Pretendard', system-ui, -apple-system, sans-serif;
    color: #F4F4F6;
  }
  .hf-safe {
    position: absolute;
    left: ${width < height ? Math.round((130 / 1080) * width) : Math.round(width * 0.06)}px;
    right: ${width < height ? Math.round((130 / 1080) * width) : Math.round(width * 0.06)}px;
    top: ${width < height ? Math.round((250 / 1920) * height) : Math.round(height * 0.08)}px;
    bottom: ${width < height ? Math.round((480 / 1920) * height) : Math.round(height * 0.1)}px;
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

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function renderHtmlOverlayPng({ workDir, html, width, height, subtitles }) {
  const htmlPath = join(workDir, 'motion.html');
  const pngPath = join(workDir, 'motion-overlay.png');
  const doc = buildMotionHtmlDocument({ html, width, height, subtitles });
  await writeFile(htmlPath, doc, 'utf8');

  const fileUrl = `file://${htmlPath.replace(/\\/g, '/')}`;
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
