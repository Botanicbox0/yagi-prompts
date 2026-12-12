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

interface ShotsManifest {
  capturedAt?: string;
  shots?: string[];
  resolvedSamplePaths?: Record<string, string>;
}

interface ParsedArgs {
  outPath: string;
  screenId: string | null;
  openApp: boolean;
  headlessOnly: boolean;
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
  desktopJpegB64: string | null;
  mobileJpegB64: string | null;
}

interface SerializedPagePayload {
  pageKey: string;
  prefix: string;
  pageName: string;
  lanes: SerializedLanePayload[];
  cards: SerializedCardPayload[];
}

function parseArgs(argv: string[]): ParsedArgs {
  let outPath = DEFAULT_FIG_PATH;
  let screenId: string | null = null;
  let openApp = false;
  let headlessOnly = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--out' && argv[i + 1]) {
      outPath = resolve(argv[++i]!);
    } else if (arg === '--screen' && argv[i + 1]) {
      screenId = argv[++i]!;
    } else if (arg === '--open') {
      openApp = true;
    } else if (arg === '--headless-only') {
      headlessOnly = true;
    }
  }

  return { outPath, screenId, openApp, headlessOnly };
}

function readManifest(): ShotsManifest {
  if (!existsSync(MANIFEST_PATH)) return {};
  try {
    return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as ShotsManifest;
  } catch {
    return {};
  }
}

async function webpToJpegBase64(webpPath: string): Promise<string | null> {
  if (!existsSync(webpPath)) return null;
  const buf = await sharp(webpPath).jpeg({ quality: 82 }).toBuffer();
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
    CARD_HEIGHT: ATLAS_FIG_GEOMETRY.CARD_HEIGHT,
    LANE_HEADER_WIDTH: ATLAS_FIG_GEOMETRY.LANE_HEADER_WIDTH,
    LANE_HEADER_HEIGHT: ATLAS_FIG_GEOMETRY.LANE_HEADER_HEIGHT,
    DESKTOP_RECT: ATLAS_FIG_GEOMETRY.DESKTOP_RECT,
    MOBILE_RECT: ATLAS_FIG_GEOMETRY.MOBILE_RECT,
  });

  // Starts with `return` so `@open-pencil/core` wrapEvalCode bypasses AST parsing for large payloads.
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

  const pages = figma.root.children;
  let page = pages.find((p) =>
    p.getPluginData('twingsPageKey') === DATA.pageKey ||
    (DATA.prefix && typeof p.name === 'string' && p.name.startsWith(DATA.prefix))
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
    page.backgrounds = [{ type: 'SOLID', color: { r: 0.953, g: 0.957, b: 0.965 } }];
  } catch {}

  function addText(parent, x, y, value, size, font, color, wrapWidth) {
    const node = figma.createText();
    node.fontName = font;
    node.fontSize = size;
    if (wrapWidth) {
      node.textAutoResize = 'HEIGHT';
      node.resize(wrapWidth, 24);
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
      clearChildren(hdr);
    }
    hdr.name = 'Lane · ' + lane.titleKo;
    hdr.x = lane.x;
    hdr.y = lane.y;
    hdr.resize(GEOM.LANE_HEADER_WIDTH, GEOM.LANE_HEADER_HEIGHT);
    hdr.fills = [{ type: 'SOLID', color: { r: 0.075, g: 0.082, b: 0.098 } }];
    hdr.strokes = [];
    hdr.cornerRadius = 14;
    hdr.clipsContent = true;
    hdr.setPluginData('twingsManaged', '1');
    hdr.setPluginData('twingsLaneId', lane.laneId);

    addText(hdr, 24, 14, lane.titleKo, 22, fontBold, { r: 0.957, g: 0.957, b: 0.965 }, 1340);
    addText(hdr, 24, 48, lane.summaryKo, 13, fontReg, { r: 0.612, g: 0.639, b: 0.686 }, 1340);
  }

  for (const item of DATA.cards) {
    let card = findCard(item.id);
    if (!card) {
      card = figma.createFrame();
    } else {
      clearChildren(card);
    }

    card.name = item.frameName;
    card.x = item.x;
    card.y = item.y;
    card.resize(GEOM.CARD_WIDTH, GEOM.CARD_HEIGHT);
    card.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
    card.strokes = [{ type: 'SOLID', color: { r: 0.878, g: 0.890, b: 0.910 } }];
    card.strokeWeight = 1.5;
    card.cornerRadius = 16;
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

    const pillW = Math.min(460, Math.max(88, statusStyle.label.length * 8 + 24));
    const statusPill = figma.createFrame();
    statusPill.name = 'Status';
    statusPill.x = 24;
    statusPill.y = 18;
    statusPill.resize(pillW, 24);
    statusPill.fills = [{ type: 'SOLID', color: statusStyle.bg }];
    statusPill.cornerRadius = 999;
    card.appendChild(statusPill);
    addText(statusPill, 10, 4, statusStyle.label, 11, fontBold, statusStyle.fg);

    const rolePill = figma.createFrame();
    rolePill.name = 'AuthRole';
    rolePill.x = GEOM.CARD_WIDTH - 124;
    rolePill.y = 18;
    rolePill.resize(100, 24);
    rolePill.fills = [{ type: 'SOLID', color: { r: 0.953, g: 0.957, b: 0.965 } }];
    rolePill.cornerRadius = 999;
    card.appendChild(rolePill);
    addText(rolePill, 10, 4, '#' + item.stepOrder + ' · ' + item.authRole, 11, fontBold, {
      r: 0.278,
      g: 0.310,
      b: 0.365,
    });

    addText(card, 24, 48, item.titleKo, 20, fontBold, { r: 0.067, g: 0.094, b: 0.153 }, 932);
    addText(
      card,
      24,
      76,
      item.routePattern + '  ·  ' + item.file + '  ·  [' + item.domains + ']',
      12,
      fontReg,
      { r: 0.220, g: 0.459, b: 0.773 },
      932,
    );
    addText(
      card,
      24,
      98,
      '의도: ' + item.intentKo + ' | CTA: ' + item.primaryActionKo,
      12,
      fontReg,
      { r: 0.278, g: 0.333, b: 0.412 },
      932,
    );

    const dRect = figma.createRectangle();
    dRect.name = 'Desktop 1440px';
    dRect.x = GEOM.DESKTOP_RECT.x;
    dRect.y = GEOM.DESKTOP_RECT.y;
    dRect.resize(GEOM.DESKTOP_RECT.width, GEOM.DESKTOP_RECT.height);
    dRect.cornerRadius = 10;
    dRect.strokes = [{ type: 'SOLID', color: { r: 0.898, g: 0.906, b: 0.922 } }];
    dRect.strokeWeight = 1;
    if (item.desktopJpegB64) {
      const img = figma.createImage(decodeB64(item.desktopJpegB64));
      dRect.fills = [{ type: 'IMAGE', imageHash: img.hash, scaleMode: 'FIT' }];
    } else {
      dRect.fills = [{ type: 'SOLID', color: { r: 0.976, g: 0.980, b: 0.984 } }];
    }
    card.appendChild(dRect);
    if (!item.desktopJpegB64) {
      addText(
        card,
        GEOM.DESKTOP_RECT.x + 24,
        GEOM.DESKTOP_RECT.y + 195,
        'Desktop 미캡처 (동적 파라미터/인증 상태 확인 필요)',
        13,
        fontReg,
        { r: 0.420, g: 0.451, b: 0.502 },
        640,
      );
    }
    addText(
      card,
      24,
      604,
      'Desktop 1440px · 샘플: ' + item.resolvedPath,
      11,
      fontReg,
      { r: 0.420, g: 0.451, b: 0.502 },
      688,
    );

    const mRect = figma.createRectangle();
    mRect.name = 'Mobile 390px';
    mRect.x = GEOM.MOBILE_RECT.x;
    mRect.y = GEOM.MOBILE_RECT.y;
    mRect.resize(GEOM.MOBILE_RECT.width, GEOM.MOBILE_RECT.height);
    mRect.cornerRadius = 14;
    mRect.strokes = [{ type: 'SOLID', color: { r: 0.898, g: 0.906, b: 0.922 } }];
    mRect.strokeWeight = 1;
    if (item.mobileJpegB64) {
      const mImg = figma.createImage(decodeB64(item.mobileJpegB64));
      mRect.fills = [{ type: 'IMAGE', imageHash: mImg.hash, scaleMode: 'FIT' }];
    } else {
      mRect.fills = [{ type: 'SOLID', color: { r: 0.976, g: 0.980, b: 0.984 } }];
    }
    card.appendChild(mRect);
    if (!item.mobileJpegB64) {
      addText(
        card,
        GEOM.MOBILE_RECT.x + 20,
        GEOM.MOBILE_RECT.y + 218,
        'Mobile 미캡처',
        12,
        fontReg,
        { r: 0.420, g: 0.451, b: 0.502 },
        180,
      );
    }
    addText(card, GEOM.MOBILE_RECT.x, 646, 'Mobile 390px', 11, fontReg, {
      r: 0.420,
      g: 0.451,
      b: 0.502,
    });
  }

  return { page: page.name, lanes: DATA.lanes.length, cards: DATA.cards.length };
})()`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.screenId && !SCREEN_ATLAS.some((entry) => entry.id === opts.screenId)) {
    throw new Error(
      `Unknown screen id "${opts.screenId}". Check docs/design/SCREEN_INVENTORY.md or lib/design/screen-atlas.ts.`,
    );
  }

  const manifest = readManifest();
  const buckets = getAtlasFigPages(SCREEN_ATLAS);

  const payloads: SerializedPagePayload[] = [];
  for (const bucket of buckets) {
    const layout = computeAtlasFigPageLayout(
      bucket.entries,
      bucket.pageKey,
      bucket.pageName,
      bucket.prefix,
    );
    const matchingCards = opts.screenId
      ? layout.cards.filter((card) => card.entry.id === opts.screenId)
      : layout.cards;
    if (matchingCards.length === 0) continue;

    const matchingLaneIds = new Set(matchingCards.map((c) => c.laneId));
    const lanes: SerializedLanePayload[] = layout.lanes
      .filter((lanePlace) => !opts.screenId || matchingLaneIds.has(lanePlace.lane.id))
      .map((lanePlace) => ({
        laneId: lanePlace.lane.id,
        x: lanePlace.x,
        y: lanePlace.y,
        titleKo: `${lanePlace.lane.title.ko} (${lanePlace.cards.length})`,
        summaryKo: lanePlace.lane.summary.ko,
      }));

    const cards: SerializedCardPayload[] = [];
    for (const cardPlace of matchingCards) {
      const { entry } = cardPlace;
      const resolvedPath = manifest.resolvedSamplePaths?.[entry.id] ?? entry.samplePath;
      const desktopJpegB64 = await webpToJpegBase64(join(SHOTS_DIR, `${entry.id}-desktop.webp`));
      const mobileJpegB64 = await webpToJpegBase64(join(SHOTS_DIR, `${entry.id}-mobile.webp`));
      cards.push({
        id: entry.id,
        frameName: formatAtlasCardFrameName(entry, resolvedPath),
        x: cardPlace.x,
        y: cardPlace.y,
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
        desktopJpegB64,
        mobileJpegB64,
      });
    }

    payloads.push({
      pageKey: bucket.pageKey,
      prefix: bucket.prefix,
      pageName: bucket.pageName,
      lanes,
      cards,
    });
  }

  if (!existsSync(opts.outPath)) {
    console.log(`[atlas:fig] Bootstrapping ${opts.outPath}...`);
    bootstrapEmptyFig(opts.outPath);
  }

  const liveDoc = opts.headlessOnly ? null : findOpenDesktopDocumentByPath(opts.outPath);
  if (liveDoc) {
    console.log(`[atlas:fig] Syncing live OpenPencil tab "${liveDoc.name}" (${liveDoc.id})...`);
  } else {
    console.log(`[atlas:fig] Syncing headless file ${opts.outPath}...`);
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
    console.log(`  SYNC ${payload.pageName} — ${payload.cards.length} cards`);
  }

  if (liveDoc) {
    saveLiveDesktopDocument(liveDoc.id);
  }

  if (opts.openApp) {
    await openOrActivateDocumentInApp(opts.outPath);
    console.log(`[atlas:fig] Opened in OpenPencil Desktop: ${opts.outPath}`);
  }

  console.log(`[atlas:fig] Done: ${totalCards} cards synced -> ${opts.outPath}`);
}

main().catch((err) => {
  console.error('[atlas:fig] FAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
