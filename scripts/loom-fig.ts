import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { listLoomStudies } from '@/components/loom/registry';
import { ATLAS_FIG_GEOMETRY, ATLAS_FIG_LOOM_PAGE } from '@/lib/design/screen-atlas-fig-layout';
import { LOOM_VARIANT_IDS, resolveLoomPicks, type LoomStudyMeta, type LoomVariantSpec } from '@/lib/loom/types';
import { captureLoomShots, LOOM_SHOTS_DIR, loomShotFilename } from './loom-export';
import {
  findOpenDesktopDocumentByPath,
  openOrActivateDocumentInApp,
  runOpenPencilSync,
  saveLiveDesktopDocument,
} from './openpencil-runner';

const DEFAULT_FIG_PATH = resolve('docs/design/atlas-share/twings-atlas.fig');

interface LoomFigCardPayload {
  cardKey: string;
  frameName: string;
  badgeText: string;
  isAstra: boolean;
  isLive: boolean;
  isSelected: boolean;
  titleKo: string;
  subtitleKo: string;
  thesisKo: string;
  desktopImageB64: string | null;
  mobileImageB64: string | null;
  desktopHeight: number;
  mobileHeight: number;
}

interface LoomFigStudyRow {
  slug: string;
  title: string;
  samplePath: string;
  brief: string;
  selectedVariant: string | null;
  cards: LoomFigCardPayload[];
}

async function encodeShotPngBase64(webpPath: string, useJpg = false): Promise<{ b64: string | null; height: number }> {
  if (!existsSync(webpPath)) return { b64: null, height: 960 };
  const img = sharp(webpPath);
  const meta = await img.metadata();
  const buf = useJpg ? await img.jpeg({ quality: 92 }).toBuffer() : await img.png({ compressionLevel: 6 }).toBuffer();
  const w = meta.width || 1440;
  const h = meta.height || 960;
  return { b64: buf.toString('base64'), height: Math.round((h / w) * 1000) / 1000 };
}

function bootstrapEmptyFig(figPath: string) {
  mkdirSync(dirname(figPath), { recursive: true });
  const res = runOpenPencilSync(['eval', figPath, '-w', '--code', 'return figma.root.children.length']);
  if (res.status !== 0 && !existsSync(figPath)) {
    throw new Error(`Failed to bootstrap ${figPath}: ${res.stderr || res.stdout}`);
  }
}

function buildLoomPageEvalScript(rows: LoomFigStudyRow[]): string {
  const payloadJson = JSON.stringify({
    pageKey: ATLAS_FIG_LOOM_PAGE.pageKey,
    prefix: ATLAS_FIG_LOOM_PAGE.prefix,
    pageName: ATLAS_FIG_LOOM_PAGE.labelKo,
    rows,
  });

  const geomJson = JSON.stringify({
    CARD_WIDTH: ATLAS_FIG_GEOMETRY.CARD_WIDTH,
    CARD_GAP_X: 240,
    DESKTOP_X: ATLAS_FIG_GEOMETRY.DESKTOP_RECT.x,
    DESKTOP_Y: ATLAS_FIG_GEOMETRY.DESKTOP_RECT.y,
    DESKTOP_WIDTH: ATLAS_FIG_GEOMETRY.DESKTOP_RECT.width,
    MOBILE_X: ATLAS_FIG_GEOMETRY.MOBILE_RECT.x,
    MOBILE_Y: ATLAS_FIG_GEOMETRY.MOBILE_RECT.y,
    MOBILE_WIDTH: ATLAS_FIG_GEOMETRY.MOBILE_RECT.width,
    FOOTER_H: ATLAS_FIG_GEOMETRY.CARD_FOOTER_HEIGHT,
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

  if (typeof figma.loadAllPagesAsync === 'function') {
    await figma.loadAllPagesAsync();
  }

  let page = figma.root.children.find((p) =>
    p.getPluginData('twingsPageKey') === DATA.pageKey ||
    (typeof p.name === 'string' && p.name.startsWith(DATA.prefix))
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
    page.backgrounds = [{ type: 'SOLID', color: { r: 0.043, g: 0.043, b: 0.055 } }];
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

  // Remove previously synced managed LOOM nodes for the studies we are syncing (preserving any custom user shapes)
  const syncingSlugs = new Set(DATA.rows.map((r) => r.slug));
  for (const child of [...page.children]) {
    const managed = child.getPluginData('twingsLoomManaged') === '1';
    const childSlug = child.getPluginData('twingsLoomSlug');
    if (managed && (!childSlug || syncingSlugs.has(childSlug))) {
      try { child.locked = false; } catch {}
      try { child.remove(); } catch {}
    }
  }

  const guide = figma.createFrame();
  guide.name = 'TWINGS LOOM · 4시안 비교 보드 안내';
  guide.x = 0;
  guide.y = 0;
  guide.resize(GEOM.CARD_WIDTH * 2 + GEOM.CARD_GAP_X, 140);
  guide.cornerRadius = 18;
  guide.fills = [{ type: 'SOLID', color: { r: 0.063, g: 0.063, b: 0.075 } }];
  guide.strokes = [{ type: 'SOLID', color: { r: 1, g: 0.345, b: 0.682 } }];
  guide.strokeWeight = 2;
  guide.setPluginData('twingsLoomManaged', '1');
  guide.locked = true;
  page.appendChild(guide);

  addText(
    guide,
    28,
    24,
    '🧪 07 · TWINGS LOOM 4시안 비교 보드 (A · B · C + D GPT Astra 6.3)',
    26,
    fontBold,
    { r: 1, g: 1, b: 1 },
    3600,
  );
  addText(
    guide,
    28,
    68,
    '현재 라이브 화면(0)과 4개 프론트 시안을 1:1 Desktop(1440px) + Mobile(390px)로 나란히 비교하세요. 모든 시안 카드는 잠금 해제 상태이며 C 키로 핀 코멘트("D안 헤더 + A안 필터")를 남기면 바로 본선 승격에 반영됩니다.',
    16,
    fontReg,
    { r: 0.78, g: 0.78, b: 0.82 },
    3600,
  );

  let cursorY = 200;
  let totalCards = 0;

  for (const row of DATA.rows) {
    const rowHeader = figma.createFrame();
    rowHeader.name = '[LOOM-STUDY:' + row.slug + '] ' + row.title;
    rowHeader.x = 0;
    rowHeader.y = cursorY;
    rowHeader.resize(GEOM.CARD_WIDTH * 5 + GEOM.CARD_GAP_X * 4, 112);
    rowHeader.cornerRadius = 16;
    rowHeader.fills = [{ type: 'SOLID', color: { r: 0.086, g: 0.086, b: 0.106 } }];
    rowHeader.strokes = [{ type: 'SOLID', color: { r: 0.22, g: 0.22, b: 0.26 } }];
    rowHeader.strokeWeight = 1.5;
    rowHeader.setPluginData('twingsLoomManaged', '1');
    rowHeader.setPluginData('twingsLoomSlug', row.slug);
    page.appendChild(rowHeader);

    const statusTag = row.selectedVariant ? '  ·  확정: ' + row.selectedVariant + '안 ✓' : '  ·  4시안 비교 중';
    addText(
      rowHeader,
      28,
      20,
      row.title + '   (' + row.samplePath + ')' + statusTag,
      24,
      fontBold,
      { r: 1, g: 1, b: 1 },
      5400,
    );
    addText(
      rowHeader,
      28,
      62,
      '수정 의도: ' + row.brief,
      15,
      fontReg,
      { r: 0.69, g: 0.69, b: 0.74 },
      5400,
    );

    const cardsY = cursorY + 144;
    let maxCardH = 1220;

    for (let idx = 0; idx < row.cards.length; idx++) {
      const c = row.cards[idx];
      const cardX = idx * (GEOM.CARD_WIDTH + GEOM.CARD_GAP_X);
      const bodyH = Math.max(c.desktopHeight, c.mobileHeight);
      const cardH = GEOM.DESKTOP_Y + bodyH + GEOM.FOOTER_H;
      if (cardH > maxCardH) maxCardH = cardH;

      const card = figma.createFrame();
      card.name = c.frameName;
      card.x = cardX;
      card.y = cardsY;
      card.resize(GEOM.CARD_WIDTH, cardH);
      card.cornerRadius = 18;
      card.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
      const borderColor = c.isSelected
        ? { r: 0.063, g: 0.725, b: 0.506 }
        : c.isAstra
          ? { r: 1, g: 0.345, b: 0.682 }
          : c.isLive
            ? { r: 0.392, g: 0.455, b: 0.545 }
            : { r: 0.85, g: 0.85, b: 0.88 };
      card.strokes = [{ type: 'SOLID', color: borderColor }];
      card.strokeWeight = c.isSelected || c.isAstra ? 4 : 2;
      card.locked = false;
      card.setPluginData('twingsLoomManaged', '1');
      card.setPluginData('twingsLoomSlug', row.slug);
      card.setPluginData('twingsLoomCardKey', c.cardKey);
      page.appendChild(card);

      const head = figma.createRectangle();
      head.name = 'Header Bg';
      head.x = 0;
      head.y = 0;
      head.resize(GEOM.CARD_WIDTH, 166);
      head.fills = [{
        type: 'SOLID',
        color: c.isAstra
          ? { r: 1, g: 0.953, b: 0.976 }
          : c.isLive
            ? { r: 0.965, g: 0.969, b: 0.976 }
            : { r: 0.985, g: 0.985, b: 0.988 },
      }];
      card.appendChild(head);

      addText(card, 24, 22, c.titleKo, 24, fontBold, { r: 0.035, g: 0.035, b: 0.043 }, 1440);

      const pill = figma.createFrame();
      pill.name = 'Engine Badge';
      pill.x = GEOM.CARD_WIDTH - 24 - 280;
      pill.y = 20;
      pill.resize(280, 30);
      pill.cornerRadius = 999;
      pill.fills = [{
        type: 'SOLID',
        color: c.isSelected
          ? { r: 0.063, g: 0.725, b: 0.506 }
          : c.isAstra
            ? { r: 1, g: 0.345, b: 0.682 }
            : { r: 0.09, g: 0.09, b: 0.11 },
      }];
      card.appendChild(pill);
      addText(
        pill,
        16,
        7,
        c.badgeText,
        13,
        fontBold,
        c.isAstra || c.isSelected ? { r: 0.035, g: 0.035, b: 0.043 } : { r: 1, g: 1, b: 1 },
      );

      addText(card, 24, 62, c.subtitleKo, 14, fontReg, { r: 0.392, g: 0.455, b: 0.545 }, 1872);
      addText(card, 24, 92, c.thesisKo, 15, fontReg, { r: 0.18, g: 0.21, b: 0.26 }, 1872);

      const dRect = figma.createRectangle();
      dRect.name = 'Desktop 1440px';
      dRect.x = GEOM.DESKTOP_X;
      dRect.y = GEOM.DESKTOP_Y;
      dRect.resize(GEOM.DESKTOP_WIDTH, c.desktopHeight);
      dRect.cornerRadius = 12;
      dRect.strokes = [{ type: 'SOLID', color: { r: 0.878, g: 0.890, b: 0.910 } }];
      dRect.strokeWeight = 1.5;
      if (c.desktopImageB64) {
        const img = figma.createImage(decodeB64(c.desktopImageB64));
        dRect.fills = [{ type: 'IMAGE', imageHash: img.hash, scaleMode: 'FILL' }];
      } else {
        dRect.fills = [{ type: 'SOLID', color: { r: 0.96, g: 0.96, b: 0.97 } }];
      }
      card.appendChild(dRect);

      const mRect = figma.createRectangle();
      mRect.name = 'Mobile 390px';
      mRect.x = GEOM.MOBILE_X;
      mRect.y = GEOM.MOBILE_Y;
      mRect.resize(GEOM.MOBILE_WIDTH, c.mobileHeight);
      mRect.cornerRadius = 18;
      mRect.strokes = [{ type: 'SOLID', color: { r: 0.878, g: 0.890, b: 0.910 } }];
      mRect.strokeWeight = 1.5;
      if (c.mobileImageB64) {
        const mImg = figma.createImage(decodeB64(c.mobileImageB64));
        mRect.fills = [{ type: 'IMAGE', imageHash: mImg.hash, scaleMode: 'FILL' }];
      } else {
        mRect.fills = [{ type: 'SOLID', color: { r: 0.96, g: 0.96, b: 0.97 } }];
      }
      card.appendChild(mRect);

      const footerY = GEOM.DESKTOP_Y + bodyH + 14;
      addText(
        card,
        GEOM.DESKTOP_X,
        footerY,
        'Desktop 1440px (2x Retina) · TWINGS LOOM',
        13,
        fontReg,
        { r: 0.42, g: 0.45, b: 0.50 },
        1440,
      );
      addText(
        card,
        GEOM.MOBILE_X,
        footerY,
        'Mobile 390px (2x Retina)',
        13,
        fontReg,
        { r: 0.42, g: 0.45, b: 0.50 },
      );

      totalCards += 1;
    }

    cursorY = cardsY + maxCardH + 280;
  }

  return { page: page.name, studies: DATA.rows.length, cards: totalCards };
})()`;
}

async function buildStudyRow(study: LoomStudyMeta, useJpg: boolean): Promise<LoomFigStudyRow> {
  const defaultState = study.states[0]?.id ?? 'default';
  const cards: LoomFigCardPayload[] = [];

  const liveD = await encodeShotPngBase64(join(LOOM_SHOTS_DIR, loomShotFilename(study.slug, 'live', defaultState, 'desktop')), useJpg);
  const liveM = await encodeShotPngBase64(join(LOOM_SHOTS_DIR, loomShotFilename(study.slug, 'live', defaultState, 'mobile')), useJpg);
  cards.push({
    cardKey: `${study.slug}:live`,
    frameName: `[loom:${study.slug}:live] 0 · 현재 라이브 화면 · ${study.samplePath}`,
    badgeText: '0 · 현재 라이브 기준',
    isAstra: false,
    isLive: true,
    isSelected: false,
    titleKo: `0 · 현재 라이브 화면 (${study.samplePath})`,
    subtitleKo: `기준 파일: ${study.targetFile}`,
    thesisKo: '비교 기준이 되는 현재 프로덕션/로컬 화면입니다.',
    desktopImageB64: liveD.b64,
    mobileImageB64: liveM.b64,
    desktopHeight: Math.max(900, Math.round(1440 * liveD.height)),
    mobileHeight: Math.max(844, Math.round(390 * liveM.height)),
  });

  const picks = resolveLoomPicks(study);
  const variantById = new Map<string, LoomVariantSpec>(study.variants.map((v) => [v.id, v]));
  for (const id of LOOM_VARIANT_IDS) {
    const spec = variantById.get(id);
    if (!spec) continue;
    const isAstra = spec.engine === 'astra-6.3';
    const pickedDesktop = picks.desktop === id;
    const pickedMobile = picks.mobile === id;
    const isSelected = pickedDesktop || pickedMobile;
    const dShot = await encodeShotPngBase64(join(LOOM_SHOTS_DIR, loomShotFilename(study.slug, id, defaultState, 'desktop')), useJpg);
    const mShot = await encodeShotPngBase64(join(LOOM_SHOTS_DIR, loomShotFilename(study.slug, id, defaultState, 'mobile')), useJpg);
    const engineLabel = isAstra ? 'GPT Astra 6.3 · Ultra' : spec.engine === 'claude' ? 'Claude' : 'Gemini';
    const pickedPrefix =
      pickedDesktop && pickedMobile
        ? '✓ Desktop·Mobile 확정'
        : pickedDesktop
          ? '✓ Desktop 확정'
          : pickedMobile
            ? '✓ Mobile 확정'
            : null;
    cards.push({
      cardKey: `${study.slug}:${id}`,
      frameName: `[loom:${study.slug}:${id}] ${id} · ${spec.label} (${engineLabel})`,
      badgeText: pickedPrefix ? `${pickedPrefix} · ${engineLabel}` : engineLabel,
      isAstra,
      isLive: false,
      isSelected,
      titleKo: `${id}안 · ${spec.label}`,
      subtitleKo: `파일: components/loom/studies/${study.slug}/variant-${id.toLowerCase()}.tsx  |  포인트: ${spec.highlights.join(' · ')}`,
      thesisKo: spec.thesis,
      desktopImageB64: dShot.b64,
      mobileImageB64: mShot.b64,
      desktopHeight: Math.max(900, Math.round(1440 * dShot.height)),
      mobileHeight: Math.max(844, Math.round(390 * mShot.height)),
    });
  }

  return {
    slug: study.slug,
    title: study.title,
    samplePath: study.samplePath,
    brief: study.brief,
    selectedVariant:
      picks.desktop && picks.mobile && picks.desktop !== picks.mobile
        ? `Desktop ${picks.desktop} · Mobile ${picks.mobile}`
        : picks.desktop ?? picks.mobile ?? null,
    cards,
  };
}

export async function syncLoomToOpenPencil(opts: {
  figPath?: string;
  slugs?: string[] | null;
  baseUrl?: string | null;
  capture?: boolean;
  openApp?: boolean;
  headlessOnly?: boolean;
  useJpg?: boolean;
} = {}): Promise<{ figPath: string; studies: number; cards: number }> {
  const figPath = resolve(opts.figPath ?? DEFAULT_FIG_PATH);
  const allStudies = listLoomStudies();
  const slugSet = opts.slugs?.length ? new Set(opts.slugs) : null;
  const targetStudies = slugSet ? allStudies.filter((s) => slugSet.has(s.slug)) : allStudies;
  if (targetStudies.length === 0) {
    throw new Error('No matching LOOM studies found to sync to OpenPencil.');
  }

  await captureLoomShots({
    baseUrl: opts.baseUrl,
    slugs: targetStudies.map((s) => s.slug),
    force: Boolean(opts.capture),
    includeAllStates: false,
  });

  const rows: LoomFigStudyRow[] = [];
  for (const study of targetStudies) {
    rows.push(await buildStudyRow(study, Boolean(opts.useJpg)));
  }

  if (!existsSync(figPath)) {
    bootstrapEmptyFig(figPath);
  }

  const liveDoc = opts.headlessOnly ? null : findOpenDesktopDocumentByPath(figPath);
  const evalScript = buildLoomPageEvalScript(rows);
  const evalArgs = liveDoc
    ? ['eval', '--stdin', '--document-id', liveDoc.id]
    : ['eval', figPath, '-w', '--stdin'];

  console.log(
    liveDoc
      ? `[loom:fig] Syncing ${ATLAS_FIG_LOOM_PAGE.labelKo} into live OpenPencil tab "${liveDoc.name}"...`
      : `[loom:fig] Syncing ${ATLAS_FIG_LOOM_PAGE.labelKo} into ${figPath}...`,
  );

  const res = runOpenPencilSync(evalArgs, { input: evalScript });
  if (res.status !== 0) {
    throw new Error(`OpenPencil LOOM board sync failed: ${res.stderr || res.stdout}`);
  }

  if (liveDoc) {
    saveLiveDesktopDocument(liveDoc.id);
  }

  if (opts.openApp) {
    await openOrActivateDocumentInApp(figPath);
    console.log(`[loom:fig] Opened OpenPencil Desktop -> ${figPath}`);
  }

  const totalCards = rows.reduce((sum, r) => sum + r.cards.length, 0);
  console.log(`[loom:fig] Done: ${rows.length} studies (${totalCards} cards) synced to ${ATLAS_FIG_LOOM_PAGE.labelKo}`);
  return { figPath, studies: rows.length, cards: totalCards };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const argv = process.argv.slice(2);
  const getFlag = (name: string) => {
    const idx = argv.indexOf(name);
    return idx !== -1 && argv[idx + 1] ? argv[idx + 1]! : null;
  };
  const slugArg = getFlag('--slug');
  syncLoomToOpenPencil({
    figPath: getFlag('--out') ?? undefined,
    slugs: slugArg ? slugArg.split(',').map((s) => s.trim()).filter(Boolean) : null,
    baseUrl: getFlag('--base-url'),
    capture: argv.includes('--capture'),
    openApp: argv.includes('--open'),
    headlessOnly: argv.includes('--headless-only'),
    useJpg: argv.includes('--jpg'),
  }).catch((err) => {
    console.error('[loom:fig] FAILED:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
