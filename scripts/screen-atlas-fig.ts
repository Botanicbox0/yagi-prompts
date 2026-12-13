import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import sharp from 'sharp';
import { SCREEN_ATLAS, type ScreenAtlasEntry } from '@/lib/design/screen-atlas';
import {
  ATLAS_FIG_GEOMETRY,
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

const SANDBOX_PAGE_KEY = 'sandbox';
const SANDBOX_PAGE_PREFIX = '✏️ 05 ·';
const SANDBOX_PAGE_NAME = '✏️ 05 · 내 수정 보드 (자유 작업)';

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
  for (const entry of SCREEN_ATLAS) {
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
    String(s || '').replace('🔒 ', '').replace('🔓 ', '').replace('✏️ ', '').trim();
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
    if (!SCREEN_ATLAS.some((entry) => entry.id === id)) {
      throw new Error(
        `Unknown screen id "${id}". Check docs/design/SCREEN_INVENTORY.md or lib/design/screen-atlas.ts.`,
      );
    }
  }

  const manifest = readManifest();
  const shotDimensions = await resolveShotDimensions(manifest);
  const buckets = getAtlasFigPages(SCREEN_ATLAS);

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
