import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import sharp from 'sharp';
import { ALL_ATLAS_CAPTURE_SCREENS, type ScreenAtlasEntry } from '@/lib/design/screen-atlas';
import {
  ATLAS_FIG_DESIGN_SYSTEM_PAGE,
  ATLAS_FIG_GEOMETRY,
  ATLAS_FIG_LOOM_PAGE,
  ATLAS_FIG_SANDBOX_PAGE,
  computeAtlasFigPageLayout,
  formatAtlasCardFrameName,
  getAtlasFigPages,
  type AtlasShotSize,
} from '@/lib/design/screen-atlas-fig-layout';
import {
  findOpenDesktopDocumentByPath,
  openOrActivateDocumentInApp,
  runOpenPencilSync,
  saveLiveDesktopDocument,
} from './openpencil-runner';

const DEFAULT_FIG_PATH = resolve('docs/design/atlas-share/twings-atlas.fig');
const SHOTS_DIR = resolve('docs/design/atlas-shots');
const MANIFEST_PATH = join(SHOTS_DIR, 'manifest.json');
const MAX_CARDS_PER_EVAL = 10;

interface ShotsManifest {
  capturedAt?: string;
  shots?: string[];
  resolvedSamplePaths?: Record<string, string>;
  shotDimensions?: Record<string, AtlasShotSize>;
}

const DESIGN_SYSTEM_PAGE_KEY = ATLAS_FIG_DESIGN_SYSTEM_PAGE.pageKey;
const DESIGN_SYSTEM_PAGE_PREFIX = ATLAS_FIG_DESIGN_SYSTEM_PAGE.prefix;
const DESIGN_SYSTEM_PAGE_NAME = ATLAS_FIG_DESIGN_SYSTEM_PAGE.labelKo;
const SANDBOX_PAGE_KEY = ATLAS_FIG_SANDBOX_PAGE.pageKey;
const SANDBOX_PAGE_PREFIX = ATLAS_FIG_SANDBOX_PAGE.prefix;
const SANDBOX_PAGE_NAME = ATLAS_FIG_SANDBOX_PAGE.labelKo;
const TOKENS_PATH = resolve('docs/design/tokens.json');

interface ParsedArgs {
  outPath: string;
  screenIds: string[] | null;
  forkScreenIds: string[] | null;
  openApp: boolean;
  headlessOnly: boolean;
  useJpg: boolean;
}

interface SerializedLanePayload {
  laneId: string;
  x: number;
  y: number;
  titleKo: string;
  summaryKo: string;
}

interface SerializedCardPayload {
  id: string;
  frameName: string;
  x: number;
  y: number;
  height: number;
  desktopHeight: number;
  mobileHeight: number;
  stepOrder: number;
  titleKo: string;
  routePattern: string;
  resolvedPath: string;
  file: string;
  domains: string;
  status: ScreenAtlasEntry['status'];
  flagName: string;
  authRole: ScreenAtlasEntry['authRole'];
  intentKo: string;
  primaryActionKo: string;
  desktopImageB64: string | null;
  mobileImageB64: string | null;
}

interface SerializedPagePayload {
  pageKey: string;
  prefix: string;
  pageName: string;
  pruneMissing?: boolean;
  allScreenIds?: string[];
  allLaneIds?: string[];
  lanes: SerializedLanePayload[];
  cards: SerializedCardPayload[];
}

function parseCsvScreenIds(raw: string): string[] {
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

function parseArgs(argv: string[]): ParsedArgs {
  let outPath = DEFAULT_FIG_PATH;
  let screenIds: string[] | null = null;
  let forkScreenIds: string[] | null = null;
  let openApp = false;
  let headlessOnly = false;
  let useJpg = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--out' && argv[i + 1]) {
      outPath = resolve(argv[++i]!);
    } else if (arg === '--screen' && argv[i + 1]) {
      const parsed = parseCsvScreenIds(argv[++i]!);
      if (parsed.length > 0) screenIds = parsed;
    } else if (arg === '--fork' && argv[i + 1]) {
      const parsed = parseCsvScreenIds(argv[++i]!);
      if (parsed.length > 0) forkScreenIds = parsed;
    } else if (arg === '--open') {
      openApp = true;
    } else if (arg === '--headless-only') {
      headlessOnly = true;
    } else if (arg === '--jpg') {
      useJpg = true;
    }
  }

  return { outPath, screenIds, forkScreenIds, openApp, headlessOnly, useJpg };
}

function readManifest(): ShotsManifest {
  if (!existsSync(MANIFEST_PATH)) return {};
  try {
    return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as ShotsManifest;
  } catch {
    return {};
  }
}

async function resolveShotDimensions(manifest: ShotsManifest): Promise<Record<string, AtlasShotSize>> {
  const dims: Record<string, AtlasShotSize> = { ...(manifest.shotDimensions ?? {}) };
  for (const entry of ALL_ATLAS_CAPTURE_SCREENS) {
    for (const suffix of ['desktop', 'mobile'] as const) {
      const filename = `${entry.id}-${suffix}.webp`;
      if (dims[filename]) continue;
      const fullPath = join(SHOTS_DIR, filename);
      if (!existsSync(fullPath)) continue;
      try {
        const meta = await sharp(fullPath).metadata();
        if (meta.width && meta.height) {
          dims[filename] = { width: meta.width, height: meta.height };
        }
      } catch {
        // Ignore unreadable image metadata
      }
    }
  }
  return dims;
}

async function encodeShotBase64(webpPath: string, useJpg: boolean): Promise<string | null> {
  if (!existsSync(webpPath)) return null;
  const pipeline = sharp(webpPath);
  const buf = useJpg
    ? await pipeline.jpeg({ quality: 94, chromaSubsampling: '4:4:4' }).toBuffer()
    : await pipeline.png({ compressionLevel: 9 }).toBuffer();
  return buf.toString('base64');
}

function bootstrapEmptyFig(outPath: string) {
  mkdirSync(dirname(outPath), { recursive: true });
  const seedHtml = join(os.tmpdir(), `twings-atlas-seed-${Date.now()}.html`);
  writeFileSync(
    seedHtml,
    '<!doctype html><html><head><title>TWINGS Screen Atlas</title></head><body><div id="seed" style="width:16px;height:16px"></div></body></html>',
    'utf8',
  );
  try {
    const res = runOpenPencilSync(['import', seedHtml, '-f', 'fig', '-o', outPath, '--no-icon-names']);
    if (res.status !== 0) {
      throw new Error(`Failed to bootstrap ${outPath}: ${res.stderr || res.stdout}`);
    }
  } finally {
    try {
      unlinkSync(seedHtml);
    } catch {
      // Ignore temp cleanup failure
    }
  }
}

function buildPageSyncEvalScript(payload: SerializedPagePayload): string {
  const jsonPayload = JSON.stringify(payload);
  const geomJson = JSON.stringify({
    CARD_WIDTH: ATLAS_FIG_GEOMETRY.CARD_WIDTH,
    CARD_FOOTER_HEIGHT: ATLAS_FIG_GEOMETRY.CARD_FOOTER_HEIGHT,
    LANE_HEADER_WIDTH: ATLAS_FIG_GEOMETRY.LANE_HEADER_WIDTH,
    LANE_HEADER_HEIGHT: ATLAS_FIG_GEOMETRY.LANE_HEADER_HEIGHT,
    DESKTOP_X: ATLAS_FIG_GEOMETRY.DESKTOP_RECT.x,
    DESKTOP_Y: ATLAS_FIG_GEOMETRY.DESKTOP_RECT.y,
    DESKTOP_WIDTH: ATLAS_FIG_GEOMETRY.DESKTOP_RECT.width,
    MOBILE_X: ATLAS_FIG_GEOMETRY.MOBILE_RECT.x,
    MOBILE_Y: ATLAS_FIG_GEOMETRY.MOBILE_RECT.y,
    MOBILE_WIDTH: ATLAS_FIG_GEOMETRY.MOBILE_RECT.width,
  });

  // Starts with `return` so `@open-pencil/core` wrapEvalCode skips AST parsing for large payloads.
  return `return (async () => {
  const DATA = ${jsonPayload};
  const GEOM = ${geomJson};

  function decodeB64(b64) {
    if (typeof Buffer !== 'undefined') {
      const buf = Buffer.from(b64, 'base64');
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  await figma.loadFontAsync({ family: 'Inter', style: 'Regular' }).catch(() => {});
  let fontReg = { family: 'Pretendard', style: 'Regular' };
  let fontBold = { family: 'Pretendard', style: 'Bold' };
  try {
    await figma.loadFontAsync(fontReg);
    await figma.loadFontAsync(fontBold);
  } catch {
    try {
      fontReg = { family: 'Malgun Gothic', style: 'Regular' };
      fontBold = { family: 'Malgun Gothic', style: 'Bold' };
      await figma.loadFontAsync(fontReg);
      await figma.loadFontAsync(fontBold);
    } catch {
      fontReg = { family: 'Inter', style: 'Regular' };
      fontBold = { family: 'Inter', style: 'Bold' };
      await figma.loadFontAsync(fontReg);
      await figma.loadFontAsync(fontBold).catch(() => { fontBold = fontReg; });
    }
  }

  const stripIcon = (s) =>
    String(s || '').replace(/^(?:🔒|🔓|✏️|🎨|🗄️)\s*/u, '').trim();
  const cleanPrefix = stripIcon(DATA.prefix);
  const pages = figma.root.children;
  let page = pages.find((p) =>
    p.getPluginData('twingsPageKey') === DATA.pageKey ||
    (typeof p.name === 'string' &&
      (p.name.startsWith(DATA.prefix) || (cleanPrefix && stripIcon(p.name).startsWith(cleanPrefix))))
  );

  if (!page && pages.length === 1) {
    const first = pages[0];
    const hasNoManaged = !first.getPluginData('twingsPageKey');
    if (hasNoManaged && first.children.length <= 2) {
      const onlySmallSeed = first.children.every((n) => n.name === 'seed' || (n.width <= 32 && n.height <= 32));
      if (onlySmallSeed) {
        for (const ch of [...first.children]) ch.remove();
        page = first;
      }
    }
  }

  if (!page) {
    page = figma.createPage();
  }

  page.name = DATA.pageName;
  page.setPluginData('twingsPageKey', DATA.pageKey);
  if (typeof figma.setCurrentPageAsync === 'function') {
    await figma.setCurrentPageAsync(page);
  } else {
    figma.currentPage = page;
  }

  try {
    page.backgrounds = [{ type: 'SOLID', color: { r: 0.945, g: 0.949, b: 0.957 } }];
  } catch {}

  function addText(parent, x, y, value, size, font, color, wrapWidth) {
    const node = figma.createText();
    node.fontName = font;
    node.fontSize = size;
    if (wrapWidth) {
      node.textAutoResize = 'HEIGHT';
      node.resize(wrapWidth, 28);
    } else {
      node.textAutoResize = 'WIDTH_AND_HEIGHT';
    }
    node.characters = value || ' ';
    node.fills = [{ type: 'SOLID', color }];
    node.x = x;
    node.y = y;
    parent.appendChild(node);
    return node;
  }

  function clearChildren(frame) {
    for (const ch of [...frame.children]) ch.remove();
  }

  function findLane(laneId) {
    return page.children.find((n) => n.type === 'FRAME' && n.getPluginData('twingsLaneId') === laneId);
  }

  function findCard(screenId) {
    const tag = '[' + screenId + ']';
    return page.children.find(
      (n) =>
        n.type === 'FRAME' &&
        (n.getPluginData('twingsScreenId') === screenId ||
          (typeof n.name === 'string' && n.name.startsWith(tag))),
    );
  }

  if (DATA.pruneMissing) {
    const keepScreenIds = new Set(DATA.allScreenIds || []);
    const keepLaneIds = new Set(DATA.allLaneIds || []);
    for (const ch of [...page.children]) {
      if (ch.getPluginData('twingsManaged') !== '1') continue;
      const sid = ch.getPluginData('twingsScreenId');
      const lid = ch.getPluginData('twingsLaneId');
      if ((sid && !keepScreenIds.has(sid)) || (lid && !keepLaneIds.has(lid))) {
        try { ch.locked = false; } catch {}
        ch.remove();
      }
    }
  }

  for (const lane of DATA.lanes) {
    let hdr = findLane(lane.laneId);
    if (!hdr) {
      hdr = figma.createFrame();
    } else {
      try { hdr.locked = false; } catch {}
      clearChildren(hdr);
    }
    hdr.name = 'Lane · ' + lane.titleKo;
    hdr.x = lane.x;
    hdr.y = lane.y;
    hdr.resize(GEOM.LANE_HEADER_WIDTH, GEOM.LANE_HEADER_HEIGHT);
    hdr.fills = [{ type: 'SOLID', color: { r: 0.075, g: 0.082, b: 0.098 } }];
    hdr.strokes = [];
    hdr.cornerRadius = 16;
    hdr.clipsContent = true;
    hdr.setPluginData('twingsManaged', '1');
    hdr.setPluginData('twingsLaneId', lane.laneId);

    addText(hdr, 28, 14, lane.titleKo, 28, fontBold, { r: 0.957, g: 0.957, b: 0.965 }, 1860);
    addText(hdr, 28, 54, lane.summaryKo, 16, fontReg, { r: 0.612, g: 0.639, b: 0.686 }, 1860);
  }

  for (const item of DATA.cards) {
    let card = findCard(item.id);
    if (!card) {
      card = figma.createFrame();
    } else {
      try { card.locked = false; } catch {}
      clearChildren(card);
    }

    card.name = item.frameName;
    card.x = item.x;
    card.y = item.y;
    card.resize(GEOM.CARD_WIDTH, item.height);
    card.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
    card.strokes = [{ type: 'SOLID', color: { r: 0.878, g: 0.890, b: 0.910 } }];
    card.strokeWeight = 2;
    card.cornerRadius = 20;
    card.clipsContent = true;
    card.setPluginData('twingsManaged', '1');
    card.setPluginData('twingsScreenId', item.id);

    const statusStyle =
      item.status === 'live'
        ? {
            bg: { r: 0.886, g: 0.976, b: 0.922 },
            fg: { r: 0.071, g: 0.451, b: 0.220 },
            label: item.flagName ? 'LIVE · ' + item.flagName : 'LIVE',
          }
        : item.status === 'flag_off'
          ? {
              bg: { r: 0.996, g: 0.953, b: 0.780 },
              fg: { r: 0.573, g: 0.251, b: 0.055 },
              label: item.flagName ? 'FLAG OFF · ' + item.flagName : 'FLAG OFF',
            }
          : {
              bg: { r: 0.996, g: 0.886, b: 0.886 },
              fg: { r: 0.600, g: 0.106, b: 0.106 },
              label: 'LEGACY',
            };

    const pillW = Math.min(540, Math.max(100, statusStyle.label.length * 9 + 28));
    const statusPill = figma.createFrame();
    statusPill.name = 'Status';
    statusPill.x = 24;
    statusPill.y = 20;
    statusPill.resize(pillW, 28);
    statusPill.fills = [{ type: 'SOLID', color: statusStyle.bg }];
    statusPill.cornerRadius = 999;
    card.appendChild(statusPill);
    addText(statusPill, 12, 5, statusStyle.label, 13, fontBold, statusStyle.fg);

    const syncPillText = '🔒 main 원본 · 자동 동기화 (05에서 수정)';
    const syncPillW = 336;
    const syncPill = figma.createFrame();
    syncPill.name = 'OriginalLockHint';
    syncPill.x = GEOM.CARD_WIDTH - syncPillW - 148;
    syncPill.y = 20;
    syncPill.resize(syncPillW, 28);
    syncPill.fills = [{ type: 'SOLID', color: { r: 0.937, g: 0.965, b: 1 } }];
    syncPill.cornerRadius = 999;
    card.appendChild(syncPill);
    addText(syncPill, 12, 5, syncPillText, 12, fontBold, { r: 0.149, g: 0.388, b: 0.922 });

    const rolePill = figma.createFrame();
    rolePill.name = 'AuthRole';
    rolePill.x = GEOM.CARD_WIDTH - 136;
    rolePill.y = 20;
    rolePill.resize(112, 28);
    rolePill.fills = [{ type: 'SOLID', color: { r: 0.953, g: 0.957, b: 0.965 } }];
    rolePill.cornerRadius = 999;
    card.appendChild(rolePill);
    addText(rolePill, 12, 5, '#' + item.stepOrder + ' · ' + item.authRole, 13, fontBold, {
      r: 0.278,
      g: 0.310,
      b: 0.365,
    });

    addText(card, 24, 58, item.titleKo, 26, fontBold, { r: 0.067, g: 0.094, b: 0.153 }, 1872);
    addText(
      card,
      24,
      94,
      item.routePattern + '  ·  ' + item.file + '  ·  [' + item.domains + ']',
      14,
      fontReg,
      { r: 0.220, g: 0.459, b: 0.773 },
      1872,
    );
    addText(
      card,
      24,
      122,
      '의도: ' + item.intentKo + '  |  핵심 행동(CTA): ' + item.primaryActionKo,
      15,
      fontReg,
      { r: 0.278, g: 0.333, b: 0.412 },
      1872,
    );

    const dRect = figma.createRectangle();
    dRect.name = 'Desktop 1440px';
    dRect.x = GEOM.DESKTOP_X;
    dRect.y = GEOM.DESKTOP_Y;
    dRect.resize(GEOM.DESKTOP_WIDTH, item.desktopHeight);
    dRect.cornerRadius = 12;
    dRect.strokes = [{ type: 'SOLID', color: { r: 0.878, g: 0.890, b: 0.910 } }];
    dRect.strokeWeight = 1.5;
    if (item.desktopImageB64) {
      const img = figma.createImage(decodeB64(item.desktopImageB64));
      dRect.fills = [{ type: 'IMAGE', imageHash: img.hash, scaleMode: 'FILL' }];
    } else {
      dRect.fills = [{ type: 'SOLID', color: { r: 0.976, g: 0.980, b: 0.984 } }];
    }
    card.appendChild(dRect);
    if (!item.desktopImageB64) {
      addText(
        card,
        GEOM.DESKTOP_X + 40,
        GEOM.DESKTOP_Y + 380,
        'Desktop 미캡처 (동적 파라미터 또는 닫힌 플래그)',
        18,
        fontReg,
        { r: 0.420, g: 0.451, b: 0.502 },
        1360,
      );
    }

    const mRect = figma.createRectangle();
    mRect.name = 'Mobile 390px';
    mRect.x = GEOM.MOBILE_X;
    mRect.y = GEOM.MOBILE_Y;
    mRect.resize(GEOM.MOBILE_WIDTH, item.mobileHeight);
    mRect.cornerRadius = 18;
    mRect.strokes = [{ type: 'SOLID', color: { r: 0.878, g: 0.890, b: 0.910 } }];
    mRect.strokeWeight = 1.5;
    if (item.mobileImageB64) {
      const mImg = figma.createImage(decodeB64(item.mobileImageB64));
      mRect.fills = [{ type: 'IMAGE', imageHash: mImg.hash, scaleMode: 'FILL' }];
    } else {
      mRect.fills = [{ type: 'SOLID', color: { r: 0.976, g: 0.980, b: 0.984 } }];
    }
    card.appendChild(mRect);
    if (!item.mobileImageB64) {
      addText(
        card,
        GEOM.MOBILE_X + 24,
        GEOM.MOBILE_Y + 360,
        'Mobile 미캡처',
        16,
        fontReg,
        { r: 0.420, g: 0.451, b: 0.502 },
        340,
      );
    }

    const footerY = GEOM.DESKTOP_Y + Math.max(item.desktopHeight, item.mobileHeight) + 14;
    addText(
      card,
      GEOM.DESKTOP_X,
      footerY,
      'Desktop 1440px (1:1) · 샘플 경로: ' + item.resolvedPath,
      13,
      fontReg,
      { r: 0.420, g: 0.451, b: 0.502 },
      1440,
    );
    addText(card, GEOM.MOBILE_X, footerY, 'Mobile 390px (2x Retina)', 13, fontReg, {
      r: 0.420,
      g: 0.451,
      b: 0.502,
    });
  }

  // Lock all mirror lane headers & cards so 01~04 remain a protected main mirror.
  for (const child of page.children) {
    if (child.getPluginData('twingsManaged') === '1') {
      try {
        child.locked = true;
      } catch {}
    }
  }

  return { page: page.name, lanes: DATA.lanes.length, cards: DATA.cards.length };
})()`;
}

function buildSandboxEvalScript(forkCards: SerializedCardPayload[]): string {
  const payloadJson = JSON.stringify({
    pageKey: SANDBOX_PAGE_KEY,
    prefix: SANDBOX_PAGE_PREFIX,
    pageName: SANDBOX_PAGE_NAME,
    forkCards,
  });
  const geomJson = JSON.stringify({
    CARD_WIDTH: ATLAS_FIG_GEOMETRY.CARD_WIDTH,
    CARD_FOOTER_HEIGHT: ATLAS_FIG_GEOMETRY.CARD_FOOTER_HEIGHT,
    CARD_GAP_X: ATLAS_FIG_GEOMETRY.CARD_GAP_X,
    LANE_GAP_Y: ATLAS_FIG_GEOMETRY.LANE_GAP_Y,
    LANE_HEADER_WIDTH: ATLAS_FIG_GEOMETRY.LANE_HEADER_WIDTH,
    DESKTOP_X: ATLAS_FIG_GEOMETRY.DESKTOP_RECT.x,
    DESKTOP_Y: ATLAS_FIG_GEOMETRY.DESKTOP_RECT.y,
    DESKTOP_WIDTH: ATLAS_FIG_GEOMETRY.DESKTOP_RECT.width,
    MOBILE_X: ATLAS_FIG_GEOMETRY.MOBILE_RECT.x,
    MOBILE_Y: ATLAS_FIG_GEOMETRY.MOBILE_RECT.y,
    MOBILE_WIDTH: ATLAS_FIG_GEOMETRY.MOBILE_RECT.width,
  });

  return `return (async () => {
  const DATA = ${payloadJson};
  const GEOM = ${geomJson};

  function decodeB64(b64) {
    if (typeof Buffer !== 'undefined') {
      const buf = Buffer.from(b64, 'base64');
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  await figma.loadFontAsync({ family: 'Inter', style: 'Regular' }).catch(() => {});
  let fontReg = { family: 'Pretendard', style: 'Regular' };
  let fontBold = { family: 'Pretendard', style: 'Bold' };
  try {
    await figma.loadFontAsync(fontReg);
    await figma.loadFontAsync(fontBold);
  } catch {
    try {
      fontReg = { family: 'Malgun Gothic', style: 'Regular' };
      fontBold = { family: 'Malgun Gothic', style: 'Bold' };
      await figma.loadFontAsync(fontReg);
      await figma.loadFontAsync(fontBold);
    } catch {
      fontReg = { family: 'Inter', style: 'Regular' };
      fontBold = { family: 'Inter', style: 'Bold' };
      await figma.loadFontAsync(fontReg);
      await figma.loadFontAsync(fontBold).catch(() => { fontBold = fontReg; });
    }
  }

  const pages = figma.root.children;
  let page = pages.find((p) =>
    p.getPluginData('twingsPageKey') === DATA.pageKey ||
    (typeof p.name === 'string' && (p.name.startsWith(DATA.prefix) || p.name.startsWith('05 ·')))
  );
  if (!page) {
    page = figma.createPage();
  }
  page.name = DATA.pageName;
  page.setPluginData('twingsPageKey', DATA.pageKey);
  if (typeof figma.setCurrentPageAsync === 'function') {
    await figma.setCurrentPageAsync(page);
  } else {
    figma.currentPage = page;
  }
  try {
    page.backgrounds = [{ type: 'SOLID', color: { r: 0.965, g: 0.965, b: 0.969 } }];
  } catch {}

  function addText(parent, x, y, text, size, font, color, width) {
    const t = figma.createText();
    t.fontName = font;
    t.fontSize = size;
    t.fills = [{ type: 'SOLID', color }];
    if (width) {
      t.textAutoResize = 'HEIGHT';
      t.resize(width, Math.max(20, size * 1.4));
    }
    t.characters = text;
    t.x = x;
    t.y = y;
    parent.appendChild(t);
    return t;
  }

  let guideBanner = page.children.find(
    (n) => n.type === 'FRAME' && n.getPluginData('twingsSandboxGuide') === '1'
  );
  if (!guideBanner) {
    guideBanner = figma.createFrame();
    guideBanner.name = 'Sandbox Guide · 수정 보드 안내';
    guideBanner.x = 0;
    guideBanner.y = 0;
    guideBanner.resize(GEOM.LANE_HEADER_WIDTH, 136);
    guideBanner.cornerRadius = 16;
    guideBanner.fills = [{ type: 'SOLID', color: { r: 1, g: 0.988, b: 0.945 } }];
    guideBanner.strokes = [{ type: 'SOLID', color: { r: 0.961, g: 0.620, b: 0.043 } }];
    guideBanner.strokeWeight = 1.5;
    guideBanner.setPluginData('twingsSandboxGuide', '1');
    guideBanner.setPluginData('twingsSandbox', '1');
    guideBanner.locked = true;
    page.appendChild(guideBanner);
    addText(
      guideBanner,
      28,
      22,
      '✏️ 05 · 내 수정 보드 (자유 작업 공간)',
      24,
      fontBold,
      { r: 0.573, g: 0.251, b: 0.055 },
      GEOM.LANE_HEADER_WIDTH - 56,
    );
    addText(
      guideBanner,
      28,
      62,
      '01~04 페이지는 main과 자동 동기화되는 잠긴 원본입니다. 여기서 원하는 화면을 복제(npm run atlas:fig -- --fork <id>)해 자유롭게 수정하고 C 키로 코멘트를 남기세요.',
      16,
      fontReg,
      { r: 0.278, g: 0.333, b: 0.412 },
      GEOM.LANE_HEADER_WIDTH - 56,
    );
  }

  const existingForks = page.children.filter(
    (n) => n.type === 'FRAME' && n.getPluginData('twingsForkSourceId')
  );
  let slotIndex = existingForks.length;
  const cols = 4;
  const createdNames = [];

  for (const item of DATA.forkCards) {
    const sameCount = existingForks.filter(
      (n) => n.getPluginData('twingsForkSourceId') === item.id
    ).length;
    const suffix = sameCount > 0 ? ' (#' + (sameCount + 1) + ')' : '';
    const col = slotIndex % cols;
    const row = Math.floor(slotIndex / cols);
    const x = col * (GEOM.CARD_WIDTH + GEOM.CARD_GAP_X);
    const y = 176 + row * 2800;
    slotIndex += 1;

    const card = figma.createFrame();
    card.name = '[FORK:' + item.id + '] ' + item.titleKo + ' · ' + item.resolvedPath + suffix;
    card.x = x;
    card.y = y;
    card.resize(GEOM.CARD_WIDTH, item.height);
    card.cornerRadius = 18;
    card.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
    card.strokes = [{ type: 'SOLID', color: { r: 0.961, g: 0.620, b: 0.043 } }];
    card.strokeWeight = 2;
    card.locked = false;
    card.setPluginData('twingsSandbox', '1');
    card.setPluginData('twingsForkSourceId', item.id);
    page.appendChild(card);

    const headerBand = figma.createRectangle();
    headerBand.name = 'Header Bg';
    headerBand.x = 0;
    headerBand.y = 0;
    headerBand.resize(GEOM.CARD_WIDTH, 166);
    headerBand.fills = [{ type: 'SOLID', color: { r: 1, g: 0.988, b: 0.945 } }];
    card.appendChild(headerBand);

    addText(
      card,
      24,
      22,
      '[FORK ' + item.stepOrder + '] ' + item.titleKo + suffix,
      24,
      fontBold,
      { r: 0.035, g: 0.035, b: 0.043 },
      1380,
    );

    const sandboxPill = figma.createFrame();
    sandboxPill.name = 'Sandbox Badge';
    sandboxPill.x = GEOM.CARD_WIDTH - 24 - 360;
    sandboxPill.y = 20;
    sandboxPill.resize(360, 28);
    sandboxPill.cornerRadius = 999;
    sandboxPill.fills = [{ type: 'SOLID', color: { r: 0.996, g: 0.953, b: 0.780 } }];
    card.appendChild(sandboxPill);
    addText(
      sandboxPill,
      14,
      6,
      '✏️ 수정 보드 사본 · 자유 편집 가능 (main 미반영)',
      12,
      fontBold,
      { r: 0.573, g: 0.251, b: 0.055 },
    );

    addText(
      card,
      24,
      60,
      'ID: ' + item.id + '  |  라우트: ' + item.routePattern + '  |  파일: ' + item.file,
      14,
      fontReg,
      { r: 0.392, g: 0.455, b: 0.545 },
      1872,
    );
    addText(
      card,
      24,
      88,
      '의도: ' + item.intentKo + '  |  핵심 행동(CTA): ' + item.primaryActionKo,
      15,
      fontReg,
      { r: 0.278, g: 0.333, b: 0.412 },
      1872,
    );

    const dRect = figma.createRectangle();
    dRect.name = 'Desktop 1440px (Editable)';
    dRect.x = GEOM.DESKTOP_X;
    dRect.y = GEOM.DESKTOP_Y;
    dRect.resize(GEOM.DESKTOP_WIDTH, item.desktopHeight);
    dRect.cornerRadius = 12;
    dRect.strokes = [{ type: 'SOLID', color: { r: 0.878, g: 0.890, b: 0.910 } }];
    dRect.strokeWeight = 1.5;
    if (item.desktopImageB64) {
      const img = figma.createImage(decodeB64(item.desktopImageB64));
      dRect.fills = [{ type: 'IMAGE', imageHash: img.hash, scaleMode: 'FILL' }];
    } else {
      dRect.fills = [{ type: 'SOLID', color: { r: 0.976, g: 0.980, b: 0.984 } }];
    }
    card.appendChild(dRect);

    const mRect = figma.createRectangle();
    mRect.name = 'Mobile 390px (Editable)';
    mRect.x = GEOM.MOBILE_X;
    mRect.y = GEOM.MOBILE_Y;
    mRect.resize(GEOM.MOBILE_WIDTH, item.mobileHeight);
    mRect.cornerRadius = 18;
    mRect.strokes = [{ type: 'SOLID', color: { r: 0.878, g: 0.890, b: 0.910 } }];
    mRect.strokeWeight = 1.5;
    if (item.mobileImageB64) {
      const mImg = figma.createImage(decodeB64(item.mobileImageB64));
      mRect.fills = [{ type: 'IMAGE', imageHash: mImg.hash, scaleMode: 'FILL' }];
    } else {
      mRect.fills = [{ type: 'SOLID', color: { r: 0.976, g: 0.980, b: 0.984 } }];
    }
    card.appendChild(mRect);

    const footerY = GEOM.DESKTOP_Y + Math.max(item.desktopHeight, item.mobileHeight) + 14;
    addText(
      card,
      GEOM.DESKTOP_X,
      footerY,
      'Desktop 1440px (1:1) · 수정 보드 복제본 · ' + item.resolvedPath,
      13,
      fontReg,
      { r: 0.420, g: 0.451, b: 0.502 },
      1440,
    );
    addText(card, GEOM.MOBILE_X, footerY, 'Mobile 390px (2x Retina)', 13, fontReg, {
      r: 0.420,
      g: 0.451,
      b: 0.502,
    });

    createdNames.push(card.name);
  }

  return { page: page.name, forked: createdNames.length, names: createdNames };
})()`;
}

function buildDesignSystemEvalScript(
  desktopB64: string | null,
  mobileB64: string | null,
  desktopHeight: number,
  mobileHeight: number,
): string {
  const rawTokens = JSON.parse(readFileSync(TOKENS_PATH, 'utf8')) as {
    primitive?: {
      color?: {
        neutral?: Record<string, { $value?: string; $description?: string }>;
        pink?: Record<string, { $value?: string; $description?: string }>;
      };
    };
    semantic?: {
      operate?: {
        status?: Record<string, { fg?: string; bg?: string; dot?: string }>;
      };
    };
  };

  const neutralRaw = rawTokens.primitive?.color?.neutral ?? {};
  const neutralKeys = ['0', '50', '100', '200', '300', '400', '500', '600', '700', '800', '850', '900', '950', 'inkLight', 'inkDark'];
  const neutrals = neutralKeys
    .filter((k) => neutralRaw[k]?.$value)
    .map((k) => ({ name: k, hex: neutralRaw[k]!.$value! }));

  const pinkRaw = rawTokens.primitive?.color?.pink ?? {};
  const pinkKeys = ['100', '300', '500', '600', '700', '800', '900'];
  const pinks = pinkKeys
    .filter((k) => pinkRaw[k]?.$value)
    .map((k) => ({ name: `pink.${k}`, hex: pinkRaw[k]!.$value! }));

  const operateStatus = rawTokens.semantic?.operate?.status ?? {};
  const statuses = Object.entries(operateStatus).map(([name, val]) => ({
    name,
    fg: val.fg ?? '#09090B',
    bg: val.bg ?? '#F6F6F7',
  }));

  const payloadJson = JSON.stringify({
    pageKey: DESIGN_SYSTEM_PAGE_KEY,
    prefix: DESIGN_SYSTEM_PAGE_PREFIX,
    pageName: DESIGN_SYSTEM_PAGE_NAME,
    neutrals,
    pinks,
    statuses,
    forbidden: [
      { hex: '#3875C5', note: 'Gen 1 French Blue · 금지' },
      { hex: '#3063A7', note: 'Gen 1 Blue Text · 금지' },
      { hex: '#0033FF', note: 'Gen 2 Studio v4 · 금지' },
      { hex: '#ED1E1E', note: 'Legacy YAGI Red · 금지' },
      { hex: '#FAD204', note: 'Legacy YAGI Gold · 금지' },
      { hex: '#71717A', note: 'Sub-AA Grey · #63636B 대체' },
    ],
    typeRamp: [
      { label: 'Display · 52px / 700 / LH 1.08 / -0.035em', size: 42, sample: '내 얼굴로 트렌드 포맷의 주인공' },
      { label: 'Heading · 28px / 650 / LH 1.18 / -0.028em', size: 26, sample: '인기 템플릿과 5장 화보 에디션' },
      { label: 'Subheading · 18px / 600 / LH 1.28', size: 18, sample: 'Twing Studio · Obsidian v2.4' },
      { label: 'Body · 15px / 400 / LH 1.58', size: 15, sample: '정면 사진 한 장으로 영상과 화보를 만듭니다.' },
      { label: 'Label · 13px / 600 · Meta · 12px / 500 +0.01em', size: 13, sample: '480p Draft · 720p HD · 1080p Final · tab-nums' },
    ],
    radii: [
      { name: 'xs', px: 6 },
      { name: 'sm', px: 10 },
      { name: 'md', px: 14 },
      { name: 'lg', px: 20 },
      { name: 'xl', px: 28 },
      { name: 'pill', px: 99 },
    ],
    primitives: [
      'Button (magic #FF58AE / primary #09090B | #EFEFF1)',
      'Input · Textarea (44px default / 36px operate)',
      'Card (surface · elevated · 20px chromeless media)',
      'Badge (max 2 overlay chips / status tones)',
      'Modal (<dialog>, 40x40px close hit frame)',
      'Drawer (right panel / mobile bottom sheet)',
      'Tabs (role=tablist, monochrome active)',
      'GenerativeLoader (latent blur + 2200ms scan)',
      'FaceAnchorSlot (50% 15% crop + active ring)',
      'MediaCompareSlider (40x40px handle, Before/After)',
    ],
    desktopImageB64: desktopB64,
    mobileImageB64: mobileB64,
    desktopHeight,
    mobileHeight,
  });

  return `return (async () => {
  const DATA = ${payloadJson};

  function decodeB64(b64) {
    if (typeof Buffer !== 'undefined') {
      const buf = Buffer.from(b64, 'base64');
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  function hexRgb(hex) {
    const clean = String(hex || '#09090B').replace('#', '');
    const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
    return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
  }

  function inkFor(hex) {
    const c = hexRgb(hex);
    const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    return lum > 0.52 ? { r: 0.035, g: 0.035, b: 0.043 } : { r: 0.937, g: 0.937, b: 0.945 };
  }

  await figma.loadFontAsync({ family: 'Inter', style: 'Regular' }).catch(() => {});
  let fontReg = { family: 'Pretendard', style: 'Regular' };
  let fontBold = { family: 'Pretendard', style: 'Bold' };
  try {
    await figma.loadFontAsync(fontReg);
    await figma.loadFontAsync(fontBold);
  } catch {
    try {
      fontReg = { family: 'Malgun Gothic', style: 'Regular' };
      fontBold = { family: 'Malgun Gothic', style: 'Bold' };
      await figma.loadFontAsync(fontReg);
      await figma.loadFontAsync(fontBold);
    } catch {
      fontReg = { family: 'Inter', style: 'Regular' };
      fontBold = { family: 'Inter', style: 'Bold' };
      await figma.loadFontAsync(fontReg);
      await figma.loadFontAsync(fontBold).catch(() => { fontBold = fontReg; });
    }
  }

  const pages = figma.root.children;
  let page = pages.find((p) =>
    p.getPluginData('twingsPageKey') === DATA.pageKey ||
    (typeof p.name === 'string' && (p.name.startsWith(DATA.prefix) || p.name.startsWith('00 ·')))
  );
  if (!page) page = figma.createPage();
  page.name = DATA.pageName;
  page.setPluginData('twingsPageKey', DATA.pageKey);
  if (typeof figma.setCurrentPageAsync === 'function') {
    await figma.setCurrentPageAsync(page);
  } else {
    figma.currentPage = page;
  }
  try { page.backgrounds = [{ type: 'SOLID', color: { r: 0.965, g: 0.965, b: 0.969 } }]; } catch {}

  for (const ch of [...page.children]) {
    try { ch.locked = false; } catch {}
    ch.remove();
  }

  function addText(parent, x, y, value, size, font, color, wrapWidth) {
    const node = figma.createText();
    node.fontName = font;
    node.fontSize = size;
    if (wrapWidth) {
      node.textAutoResize = 'HEIGHT';
      node.resize(wrapWidth, Math.max(20, size * 1.4));
    } else {
      node.textAutoResize = 'WIDTH_AND_HEIGHT';
    }
    node.characters = value || ' ';
    node.fills = [{ type: 'SOLID', color }];
    node.x = x;
    node.y = y;
    parent.appendChild(node);
    return node;
  }

  function makeBoard(key, name, x, y, w, h, bgRgb) {
    const f = figma.createFrame();
    f.name = name;
    f.x = x;
    f.y = y;
    f.resize(w, h);
    f.cornerRadius = 20;
    f.fills = [{ type: 'SOLID', color: bgRgb }];
    f.strokes = [{ type: 'SOLID', color: { r: 0.878, g: 0.890, b: 0.910 } }];
    f.strokeWeight = 1.5;
    f.clipsContent = true;
    f.setPluginData('twingsManaged', '1');
    f.setPluginData('twingsDesignBoard', key);
    page.appendChild(f);
    return f;
  }

  const inkDark = { r: 0.035, g: 0.035, b: 0.043 };
  const inkLight = { r: 0.937, g: 0.937, b: 0.945 };
  const mutedLight = { r: 0.388, g: 0.388, b: 0.420 };
  const mutedDark = { r: 0.620, g: 0.620, b: 0.660 };
  const pinkRgb = hexRgb('#FF58AE');

  // Board 1: 3-Surface Architecture
  const b1 = makeBoard('surfaces', '01 · 3-Surface Architecture & Obsidian v2.4', 0, 0, 1920, 440, { r: 0.031, g: 0.031, b: 0.039 });
  addText(b1, 36, 28, 'TWINGS Design System v2.1–v2.4 · Tokens Single Source (docs/design/tokens.json)', 26, fontBold, inkLight, 1848);
  addText(b1, 36, 68, 'Magic Pink (#FF58AE + #09090B ink) <= 5% / 뷰포트당 최대 1개 CTA · 금지 색상 영구 차단 · 120ms tactile scale(0.985)', 15, fontReg, mutedDark, 1848);

  const surfaceCards = [
    {
      title: 'Consumer TWINGS · twings.app',
      sub: 'Paper White UI (#FFFFFF) · 44px controls · 20px media radius',
      body: '발견·상품 결정·커뮤니티·블로그 읽기는 순백 갤러리 캔버스.\\nTwing Studio(/direct)와 프로필(/account, /makers)은 Obsidian v2.4 다크.',
      bg: hexRgb('#FFFFFF'), fg: inkDark, subFg: mutedLight,
    },
    {
      title: 'Brand TWINGS · brand.twings.app',
      sub: 'Obsidian Dark (#08080A -> #101013 -> #17171C) · Specular Selection',
      body: '브랜드 에셋 허브, 스튜디오, 프로젝트 룸, 캠페인 운영 전용 다크 UI.\\n순수 #000000/#FFFFFF 금지 · 1px 0.07 헤어라인 · #FF58AE 승인/제작 CTA 한정.',
      bg: hexRgb('#101013'), fg: inkLight, subFg: mutedDark,
    },
    {
      title: 'Admin TWINGS · admin.twings.app',
      sub: 'Operate Compact White (#F6F6F7 / #FFFFFF) · 36px controls · 38px rows',
      body: '고밀도 운영 대기열·검수 테이블. #09090B 모노크롬 단일 CTA.\\n/admin/design-system 프리뷰 밖에서는 #FF58AE 및 블루 노출 금지.',
      bg: hexRgb('#F6F6F7'), fg: inkDark, subFg: mutedLight,
    },
  ];
  surfaceCards.forEach((sc, i) => {
    const card = figma.createFrame();
    card.name = sc.title;
    card.x = 36 + i * 620;
    card.y = 122;
    card.resize(596, 274);
    card.cornerRadius = 16;
    card.fills = [{ type: 'SOLID', color: sc.bg }];
    card.strokes = [{ type: 'SOLID', color: { r: 0.25, g: 0.25, b: 0.29 } }];
    card.strokeWeight = 1;
    b1.appendChild(card);
    addText(card, 24, 24, sc.title, 20, fontBold, sc.fg, 548);
    addText(card, 24, 58, sc.sub, 13, fontBold, pinkRgb, 548);
    addText(card, 24, 96, sc.body, 15, fontReg, sc.subFg, 548);
    const pill = figma.createFrame();
    pill.x = 24;
    pill.y = 204;
    pill.resize(220, 44);
    pill.cornerRadius = 99;
    pill.fills = [{ type: 'SOLID', color: i === 2 ? inkDark : pinkRgb }];
    card.appendChild(pill);
    addText(pill, 22, 13, i === 2 ? 'Operate Primary CTA' : 'Magic Action CTA', 14, fontBold, i === 2 ? inkLight : inkDark);
  });

  // Board 2: Color Palette & Prohibitions
  const b2 = makeBoard('colors', '02 · Colors, Status Tones & Prohibitions', 0, 480, 1920, 620, { r: 1, g: 1, b: 1 });
  addText(b2, 36, 28, 'Neutral Depth Ramp (Light & Obsidian) + Magnific Pink Scale + Operate Status', 22, fontBold, inkDark, 1848);

  DATA.neutrals.forEach((sw, idx) => {
    const col = idx % 8;
    const row = Math.floor(idx / 8);
    const x = 36 + col * 232;
    const y = 76 + row * 94;
    const box = figma.createFrame();
    box.x = x;
    box.y = y;
    box.resize(216, 78);
    box.cornerRadius = 12;
    box.fills = [{ type: 'SOLID', color: hexRgb(sw.hex) }];
    box.strokes = [{ type: 'SOLID', color: { r: 0.85, g: 0.85, b: 0.88 } }];
    box.strokeWeight = 1;
    b2.appendChild(box);
    const tc = inkFor(sw.hex);
    addText(box, 14, 14, 'neutral.' + sw.name, 14, fontBold, tc);
    addText(box, 14, 42, sw.hex, 13, fontReg, tc);
  });

  addText(b2, 36, 284, 'Magnific Pink Scale & Magic CTA Polarity (Max 1 / Viewport · #09090B Ink Only)', 18, fontBold, inkDark, 1848);
  DATA.pinks.forEach((pk, idx) => {
    const box = figma.createFrame();
    box.x = 36 + idx * 266;
    box.y = 320;
    box.resize(248, 76);
    box.cornerRadius = 12;
    box.fills = [{ type: 'SOLID', color: hexRgb(pk.hex) }];
    b2.appendChild(box);
    const tc = inkFor(pk.hex);
    addText(box, 14, 14, pk.name, 14, fontBold, tc);
    addText(box, 14, 42, pk.hex, 13, fontReg, tc);
  });

  addText(b2, 36, 424, 'Admin Operate Status Tones & Permanently Banned Legacy Tokens', 18, fontBold, inkDark, 1848);
  DATA.statuses.forEach((st, idx) => {
    const pill = figma.createFrame();
    pill.x = 36 + idx * 204;
    pill.y = 462;
    pill.resize(188, 42);
    pill.cornerRadius = 99;
    pill.fills = [{ type: 'SOLID', color: hexRgb(st.bg) }];
    pill.strokes = [{ type: 'SOLID', color: { r: 0.88, g: 0.88, b: 0.90 } }];
    pill.strokeWeight = 1;
    b2.appendChild(pill);
    addText(pill, 18, 12, '● ' + st.name + ' · ' + st.fg, 13, fontBold, hexRgb(st.fg));
  });

  DATA.forbidden.forEach((fb, idx) => {
    const tag = figma.createFrame();
    tag.x = 36 + idx * 308;
    tag.y = 526;
    tag.resize(292, 62);
    tag.cornerRadius = 12;
    tag.fills = [{ type: 'SOLID', color: { r: 0.996, g: 0.949, b: 0.949 } }];
    tag.strokes = [{ type: 'SOLID', color: { r: 0.94, g: 0.72, b: 0.72 } }];
    tag.strokeWeight = 1;
    b2.appendChild(tag);
    const dot = figma.createRectangle();
    dot.x = 14;
    dot.y = 15;
    dot.resize(32, 32);
    dot.cornerRadius = 8;
    dot.fills = [{ type: 'SOLID', color: hexRgb(fb.hex) }];
    tag.appendChild(dot);
    addText(tag, 56, 12, '✕ ' + fb.hex, 14, fontBold, { r: 0.639, g: 0.224, b: 0.184 });
    addText(tag, 56, 34, fb.note, 12, fontReg, { r: 0.388, g: 0.388, b: 0.420 });
  });

  // Board 3: Type, Radii, Motion & 10 UI Primitives
  const b3 = makeBoard('primitives', '03 · Typography, Concentric Radii, Motion & 10 UI Primitives', 0, 1140, 1920, 620, { r: 1, g: 1, b: 1 });
  addText(b3, 36, 28, 'Editorial Typography Ramp & Motion Physics (Expo-out [0.16, 1, 0.3, 1] · No transition-all)', 22, fontBold, inkDark, 1848);
  let ty = 78;
  for (const t of DATA.typeRamp) {
    addText(b3, 36, ty, t.sample, t.size, t.size >= 18 ? fontBold : fontReg, inkDark, 680);
    addText(b3, 740, ty + Math.max(0, (t.size - 13) / 2), t.label, 13, fontReg, mutedLight, 440);
    ty += t.size + 30;
  }

  addText(b3, 1220, 78, 'Concentric Radii & 10 Canonical Primitives (components/ui/*)', 18, fontBold, inkDark, 660);
  DATA.radii.forEach((rad, idx) => {
    const rBox = figma.createFrame();
    rBox.x = 1220 + idx * 110;
    rBox.y = 114;
    rBox.resize(96, 62);
    rBox.cornerRadius = rad.px;
    rBox.fills = [{ type: 'SOLID', color: hexRgb('#F6F6F7') }];
    rBox.strokes = [{ type: 'SOLID', color: inkDark }];
    rBox.strokeWeight = 1.5;
    b3.appendChild(rBox);
    addText(rBox, 16, 20, rad.name + ' ' + rad.px, 12, fontBold, inkDark);
  });

  DATA.primitives.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const chip = figma.createFrame();
    chip.x = 1220 + col * 336;
    chip.y = 200 + row * 72;
    chip.resize(322, 58);
    chip.cornerRadius = 12;
    chip.fills = [{ type: 'SOLID', color: hexRgb('#FAFAFB') }];
    chip.strokes = [{ type: 'SOLID', color: { r: 0.878, g: 0.890, b: 0.910 } }];
    chip.strokeWeight = 1;
    b3.appendChild(chip);
    addText(chip, 14, 18, item, 13, fontBold, inkDark, 294);
  });

  // Board 4: Live /admin/design-system Reference Captures
  const refHeight = 140 + Math.max(DATA.desktopHeight, DATA.mobileHeight);
  const b4 = makeBoard('live-qa', '04 · Live Visual QA (/admin/design-system)', 0, 1800, 1920, refHeight, { r: 1, g: 1, b: 1 });
  addText(b4, 36, 28, 'Live Visual Governance Board (/admin/design-system) — 1:1 Desktop 1440px & Mobile 390px', 22, fontBold, inkDark, 1848);

  const dRect = figma.createRectangle();
  dRect.name = 'Admin Design System · Desktop 1440px';
  dRect.x = 24;
  dRect.y = 96;
  dRect.resize(1440, DATA.desktopHeight);
  dRect.cornerRadius = 12;
  dRect.strokes = [{ type: 'SOLID', color: { r: 0.878, g: 0.890, b: 0.910 } }];
  dRect.strokeWeight = 1.5;
  if (DATA.desktopImageB64) {
    const img = figma.createImage(decodeB64(DATA.desktopImageB64));
    dRect.fills = [{ type: 'IMAGE', imageHash: img.hash, scaleMode: 'FILL' }];
  } else {
    dRect.fills = [{ type: 'SOLID', color: hexRgb('#F6F6F7') }];
  }
  b4.appendChild(dRect);

  const mRect = figma.createRectangle();
  mRect.name = 'Admin Design System · Mobile 390px';
  mRect.x = 1506;
  mRect.y = 96;
  mRect.resize(390, DATA.mobileHeight);
  mRect.cornerRadius = 18;
  mRect.strokes = [{ type: 'SOLID', color: { r: 0.878, g: 0.890, b: 0.910 } }];
  mRect.strokeWeight = 1.5;
  if (DATA.mobileImageB64) {
    const mImg = figma.createImage(decodeB64(DATA.mobileImageB64));
    mRect.fills = [{ type: 'IMAGE', imageHash: mImg.hash, scaleMode: 'FILL' }];
  } else {
    mRect.fills = [{ type: 'SOLID', color: hexRgb('#F6F6F7') }];
  }
  b4.appendChild(mRect);

  for (const child of page.children) {
    if (child.getPluginData('twingsManaged') === '1') {
      try { child.locked = true; } catch {}
    }
  }

  return { page: page.name, boards: page.children.length };
})()`;
}

function buildPageOrderEvalScript(): string {
  const desired = [
    { key: DESIGN_SYSTEM_PAGE_KEY, prefix: '🎨 00' },
    { key: 'consumer-public', prefix: '🔒 01' },
    { key: 'consumer-app', prefix: '🔒 02' },
    { key: 'brand', prefix: '🔒 03' },
    { key: 'admin', prefix: '🔒 04' },
    { key: SANDBOX_PAGE_KEY, prefix: '✏️ 05' },
    { key: 'legacy', prefix: '🗄️ 06' },
    { key: ATLAS_FIG_LOOM_PAGE.pageKey, prefix: '🧪 07' },
  ];
  return `return (async () => {
  if (typeof figma.loadAllPagesAsync === 'function') {
    await figma.loadAllPagesAsync();
  }
  const ORDER = ${JSON.stringify(desired)};
  let nextIdx = 0;
  for (const item of ORDER) {
    const target = figma.root.children.find(
      (p) =>
        p.getPluginData('twingsPageKey') === item.key ||
        (typeof p.name === 'string' && p.name.startsWith(item.prefix)),
    );
    if (!target) continue;
    try {
      if (typeof figma.root.insertChild === 'function') {
        figma.root.insertChild(nextIdx, target);
      } else {
        figma.root.appendChild(target);
      }
      nextIdx++;
    } catch {}
  }
  if (figma.root.children[0] && typeof figma.setCurrentPageAsync === 'function') {
    await figma.setCurrentPageAsync(figma.root.children[0]);
  }
  return figma.root.children.map((p) => p.name);
})()`;
}

async function buildCardPayload(
  cardPlace: ReturnType<typeof computeAtlasFigPageLayout>['cards'][number],
  manifest: ReturnType<typeof readManifest>,
  useJpg: boolean,
): Promise<SerializedCardPayload> {
  const { entry } = cardPlace;
  const resolvedPath = manifest.resolvedSamplePaths?.[entry.id] ?? entry.samplePath;
  const desktopImageB64 = await encodeShotBase64(
    join(SHOTS_DIR, `${entry.id}-desktop.webp`),
    useJpg,
  );
  const mobileImageB64 = await encodeShotBase64(
    join(SHOTS_DIR, `${entry.id}-mobile.webp`),
    useJpg,
  );
  return {
    id: entry.id,
    frameName: formatAtlasCardFrameName(entry, resolvedPath),
    x: cardPlace.x,
    y: cardPlace.y,
    height: cardPlace.height,
    desktopHeight: cardPlace.desktopHeight,
    mobileHeight: cardPlace.mobileHeight,
    stepOrder: entry.stepOrder,
    titleKo: entry.title.ko,
    routePattern: entry.routePattern,
    resolvedPath,
    file: entry.file,
    domains: entry.domains.join(', '),
    status: entry.status,
    flagName: entry.flagName ?? '',
    authRole: entry.authRole,
    intentKo: entry.intent.ko,
    primaryActionKo: entry.primaryAction.ko,
    desktopImageB64,
    mobileImageB64,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  for (const id of [...(opts.screenIds ?? []), ...(opts.forkScreenIds ?? [])]) {
    if (!ALL_ATLAS_CAPTURE_SCREENS.some((entry) => entry.id === id)) {
      throw new Error(
        `Unknown screen id "${id}". Check docs/design/SCREEN_INVENTORY.md or lib/design/screen-atlas.ts.`,
      );
    }
  }

  const manifest = readManifest();
  const shotDimensions = await resolveShotDimensions(manifest);
  const buckets = getAtlasFigPages(ALL_ATLAS_CAPTURE_SCREENS);

  const payloads: SerializedPagePayload[] = [];
  const forkPayloads: SerializedCardPayload[] = [];
  const screenFilter = opts.screenIds ? new Set(opts.screenIds) : null;
  const forkFilter = opts.forkScreenIds ? new Set(opts.forkScreenIds) : null;

  for (const bucket of buckets) {
    const layout = computeAtlasFigPageLayout(
      bucket.entries,
      bucket.pageKey,
      bucket.pageName,
      bucket.prefix,
      shotDimensions,
    );

    if (forkFilter) {
      for (const cardPlace of layout.cards) {
        if (forkFilter.has(cardPlace.entry.id)) {
          forkPayloads.push(await buildCardPayload(cardPlace, manifest, opts.useJpg));
        }
      }
      continue;
    }

    const matchingCards = screenFilter
      ? layout.cards.filter((card) => screenFilter.has(card.entry.id))
      : layout.cards;
    if (matchingCards.length === 0) continue;

    const matchingLaneIds = new Set(matchingCards.map((c) => c.laneId));
    const lanes: SerializedLanePayload[] = layout.lanes
      .filter((lanePlace) => !screenFilter || matchingLaneIds.has(lanePlace.lane.id))
      .map((lanePlace) => ({
        laneId: lanePlace.lane.id,
        x: lanePlace.x,
        y: lanePlace.y,
        titleKo: `${lanePlace.lane.title.ko} (${lanePlace.cards.length})`,
        summaryKo: lanePlace.lane.summary.ko,
      }));

    for (let start = 0; start < matchingCards.length; start += MAX_CARDS_PER_EVAL) {
      const slice = matchingCards.slice(start, start + MAX_CARDS_PER_EVAL);
      const cards: SerializedCardPayload[] = [];
      for (const cardPlace of slice) {
        cards.push(await buildCardPayload(cardPlace, manifest, opts.useJpg));
      }

      payloads.push({
        pageKey: bucket.pageKey,
        prefix: bucket.prefix,
        pageName: bucket.pageName,
        pruneMissing: !screenFilter && start + MAX_CARDS_PER_EVAL >= matchingCards.length,
        allScreenIds: layout.cards.map((c) => c.entry.id),
        allLaneIds: layout.lanes.map((l) => l.lane.id),
        lanes: start === 0 ? lanes : [],
        cards,
      });
    }
  }

  if (!existsSync(opts.outPath)) {
    console.log(`[atlas:fig] Bootstrapping ${opts.outPath}...`);
    bootstrapEmptyFig(opts.outPath);
  }

  const liveDoc = opts.headlessOnly ? null : findOpenDesktopDocumentByPath(opts.outPath);
  if (liveDoc) {
    console.log(`[atlas:fig] Syncing live OpenPencil tab "${liveDoc.name}" (${liveDoc.id})...`);
  } else {
    console.log(
      `[atlas:fig] Syncing headless file ${opts.outPath} (${opts.useJpg ? 'HQ JPEG' : 'Lossless PNG'})...`,
    );
  }

  let totalCards = 0;
  for (const payload of payloads) {
    const script = buildPageSyncEvalScript(payload);
    const evalArgs = liveDoc
      ? ['eval', '--stdin', '--document-id', liveDoc.id]
      : ['eval', opts.outPath, '-w', '--stdin'];
    const res = runOpenPencilSync(evalArgs, { input: script });
    if (res.status !== 0) {
      throw new Error(
        `openpencil eval failed for page "${payload.pageName}": ${res.stderr || res.stdout}`,
      );
    }
    totalCards += payload.cards.length;
    console.log(`  SYNC ${payload.pageName} — +${payload.cards.length} cards`);
  }

  const syncDesignSystem =
    !forkFilter && (!screenFilter || screenFilter.has('admin-design-system'));
  if (syncDesignSystem) {
    const dKey = 'admin-design-system-desktop.webp';
    const mKey = 'admin-design-system-mobile.webp';
    const dDim = shotDimensions[dKey];
    const mDim = shotDimensions[mKey];
    const dHeight =
      dDim && dDim.width > 0 && dDim.height > 0
        ? Math.max(900, Math.min(2800, Math.round(1440 * (dDim.height / dDim.width))))
        : 900;
    const mHeight =
      mDim && mDim.width > 0 && mDim.height > 0
        ? Math.max(844, Math.min(1900, Math.round(390 * (mDim.height / mDim.width))))
        : 844;
    const dB64 = await encodeShotBase64(join(SHOTS_DIR, dKey), opts.useJpg);
    const mB64 = await encodeShotBase64(join(SHOTS_DIR, mKey), opts.useJpg);
    const dsScript = buildDesignSystemEvalScript(dB64, mB64, dHeight, mHeight);
    const dsArgs = liveDoc
      ? ['eval', '--stdin', '--document-id', liveDoc.id]
      : ['eval', opts.outPath, '-w', '--stdin'];
    const dsRes = runOpenPencilSync(dsArgs, { input: dsScript });
    if (dsRes.status !== 0) {
      throw new Error(`openpencil eval failed for design system page: ${dsRes.stderr || dsRes.stdout}`);
    }
    console.log(`  SYNC ${DESIGN_SYSTEM_PAGE_NAME} — tokens + 10 primitives + live QA`);
  }

  const sandboxScript = buildSandboxEvalScript(forkPayloads);
  const sandboxEvalArgs = liveDoc
    ? ['eval', '--stdin', '--document-id', liveDoc.id]
    : ['eval', opts.outPath, '-w', '--stdin'];
  const sandboxRes = runOpenPencilSync(sandboxEvalArgs, { input: sandboxScript });
  if (sandboxRes.status !== 0) {
    throw new Error(
      `openpencil eval failed for sandbox board: ${sandboxRes.stderr || sandboxRes.stdout}`,
    );
  }
  if (forkPayloads.length > 0) {
    console.log(`  FORK ${SANDBOX_PAGE_NAME} — +${forkPayloads.length} unlocked cards`);
  } else {
    console.log(`  KEEP ${SANDBOX_PAGE_NAME} — editable sandbox ready`);
  }

  const orderArgs = liveDoc
    ? ['eval', '--stdin', '--document-id', liveDoc.id]
    : ['eval', opts.outPath, '-w', '--stdin'];
  runOpenPencilSync(orderArgs, { input: buildPageOrderEvalScript() });

  if (liveDoc) {
    saveLiveDesktopDocument(liveDoc.id);
  }

  if (opts.openApp) {
    await openOrActivateDocumentInApp(opts.outPath);
    console.log(`[atlas:fig] Opened in OpenPencil Desktop: ${opts.outPath}`);
  }

  console.log(
    `[atlas:fig] Done: ${forkPayloads.length > 0 ? `${forkPayloads.length} forked` : `${totalCards} locked mirror cards`} -> ${opts.outPath}`,
  );
}

main().catch((err) => {
  console.error('[atlas:fig] FAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
