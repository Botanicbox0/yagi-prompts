import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import {
  ALL_ATLAS_CAPTURE_SCREENS,
  SCREEN_ATLAS,
  SCREEN_FLOW_LANES,
  atlasSummaryCounts,
  groupScreensByFlow,
  type ScreenAtlasEntry,
} from '@/lib/design/screen-atlas';

const SHOTS_DIR = resolve('docs/design/atlas-shots');
const INVENTORY_MD_PATH = resolve('docs/design/SCREEN_INVENTORY.md');
const SHARE_HTML_PATH = resolve('docs/design/atlas-share/twings-screen-atlas.html');

interface ManifestFile {
  capturedAt?: string | null;
  shots?: string[];
  resolvedSamplePaths?: Record<string, string>;
}

function escapeCell(value: string): string {
  return value.replaceAll('|', '\\|').replaceAll('\n', ' ').trim();
}

function buildMarkdownInventory(manifest: ManifestFile): string {
  const counts = atlasSummaryCounts(SCREEN_ATLAS);
  const grouped = groupScreensByFlow(SCREEN_ATLAS);

  const lines: string[] = [
    '# TWINGS Web Screen Inventory (Single Source Snapshot)',
    '',
    '> Auto-generated from `lib/design/screen-atlas.ts` via `npm run atlas:export`. Do not edit by hand.',
    `> Live Governance UI: \`admin.twings.app/screen-atlas\` (\`/admin/screen-atlas\`) | Team Share Bundle: \`docs/design/atlas-share/twings-screen-atlas.html\``,
    '',
    '## Summary',
    '',
    `- **Total screens**: ${counts.total}`,
    `- **By surface**: \`consumer-public\` ${counts.bySurface['consumer-public']} · \`consumer-app\` ${counts.bySurface['consumer-app']} · \`brand\` ${counts.bySurface.brand} · \`shared\` ${counts.bySurface.shared} · \`admin\` ${counts.bySurface.admin}`,
    `- **By status**: \`live\` ${counts.byStatus.live} · \`flag_off\` ${counts.byStatus.flag_off} · \`legacy\` ${counts.byStatus.legacy}`,
    `- **Captured WebP shots**: ${manifest.shots?.length ?? 0}${manifest.capturedAt ? ` (captured ${manifest.capturedAt})` : ''}`,
    '',
  ];

  for (const { lane, screens } of grouped) {
    lines.push(`## ${lane.title.ko} (\`${lane.surface}\`, ${screens.length})`);
    lines.push('');
    lines.push(lane.summary.ko);
    lines.push('');
    lines.push('| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const s of screens) {
      const statusLabel = s.flagName ? `\`${s.status}\` (\`${s.flagName}\`)` : `\`${s.status}\``;
      const domains = s.domains.map((d) => `\`${d}\``).join(', ');
      lines.push(
        `| ${s.stepOrder} | \`${s.id}\` | \`${escapeCell(s.routePattern)}\` | ${escapeCell(s.title.ko)} | ${statusLabel} | ${escapeCell(s.intent.ko)} | ${escapeCell(s.primaryAction.ko)} | \`${s.file}\` | ${domains} |`,
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

function escapeJsonForScriptTag(data: unknown): string {
  return JSON.stringify(data).replaceAll('</script', '<\\/script').replaceAll('<', '\\u003c');
}

function buildStandaloneHtml(
  manifest: ManifestFile,
  shotDataUrls: Record<string, string>,
): string {
  const payload = {
    generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    capturedAt: manifest.capturedAt ?? null,
    lanes: SCREEN_FLOW_LANES,
    screens: ALL_ATLAS_CAPTURE_SCREENS as readonly ScreenAtlasEntry[],
    resolvedSamplePaths: manifest.resolvedSamplePaths ?? {},
    shotDataUrls,
  };

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>TWINGS Web Screen Atlas — Offline Team Review Board</title>
<style>
  :root {
    --canvas: #f6f6f7;
    --paper: #ffffff;
    --wash: #ececef;
    --ink: #09090b;
    --muted: #63636b;
    --line: rgba(9, 9, 11, 0.1);
    --ok-fg: #136c3f;
    --ok-bg: #ecf7f0;
    --warn-fg: #8a4b06;
    --warn-bg: #fff5e8;
    --fail-fg: #a3392f;
    --fail-bg: #fdeeed;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--canvas);
    color: var(--ink);
    font-family: 'Pretendard Variable', Pretendard, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    word-break: keep-all;
  }
  .header {
    position: sticky;
    top: 0;
    z-index: 30;
    background: rgba(255, 255, 255, 0.96);
    backdrop-filter: blur(14px);
    border-bottom: 1px solid var(--line);
    padding: 12px 20px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 14px;
  }
  .title-wrap {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  h1 {
    margin: 0;
    font-size: 19px;
    letter-spacing: -0.02em;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    min-height: 22px;
    padding: 0 9px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    background: var(--canvas);
    border: 1px solid var(--line);
    color: var(--muted);
  }
  .btn {
    min-height: 32px;
    padding: 0 12px;
    border-radius: 8px;
    border: 1px solid rgba(9, 9, 11, 0.16);
    background: var(--paper);
    color: var(--ink);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .btn-primary {
    background: var(--ink);
    border-color: var(--ink);
    color: #ffffff;
  }
  .seg {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 2px;
    padding: 3px;
    border-radius: 9px;
    background: var(--canvas);
    border: 1px solid var(--line);
  }
  .seg button {
    min-height: 26px;
    padding: 0 9px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .seg button[aria-pressed="true"] {
    background: var(--paper);
    color: var(--ink);
    box-shadow: 0 1px 2px rgba(9, 9, 11, 0.08), inset 0 0 0 1px rgba(9, 9, 11, 0.12);
  }
  input[type="search"] {
    min-height: 32px;
    min-width: 240px;
    padding: 0 10px;
    border-radius: 8px;
    border: 1px solid rgba(9, 9, 11, 0.16);
    font-size: 12.5px;
  }
  .main {
    padding: 18px 20px 64px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .lane {
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .lane-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: baseline;
    gap: 6px 12px;
    border-bottom: 1px solid var(--line);
    padding-bottom: 10px;
  }
  .lane-head h2 { margin: 0; font-size: 15px; }
  .lane-head p { margin: 0; font-size: 12px; color: var(--muted); }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(var(--card-w, 280px), 1fr));
    gap: 12px;
  }
  .card {
    background: var(--canvas);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 11px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .card[data-verdict="needs_edit"] { border-color: rgba(138, 75, 6, 0.5); background: #fffcf7; }
  .card[data-verdict="merge_or_drop"] { border-color: rgba(163, 57, 47, 0.5); background: #fff9f9; }
  .card[data-verdict="approved"] { border-color: rgba(19, 108, 63, 0.4); }
  .shot-btn {
    display: block;
    width: 100%;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 9px;
    overflow: hidden;
    background: var(--paper);
    cursor: pointer;
  }
  .shot-frame {
    width: 100%;
    aspect-ratio: 16 / 10;
    background: var(--wash);
    overflow: hidden;
  }
  .shot-frame.mobile {
    aspect-ratio: 9 / 14;
    max-height: 280px;
  }
  .shot-frame img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    display: block;
  }
  .wire {
    height: 100%;
    padding: 10px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    text-align: left;
    font-size: 11px;
    background: #ffffff;
    color: #09090b;
  }
  .wire.brand { background: #08080a; color: #efeff1; }
  .wire.admin { background: #f6f6f7; color: #09090b; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--muted); word-break: break-all; }
  .badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 10.5px;
    font-weight: 700;
  }
  .badge.live { background: var(--ok-bg); color: var(--ok-fg); }
  .badge.flag_off { background: var(--warn-bg); color: var(--warn-fg); }
  .badge.legacy { background: var(--fail-bg); color: var(--fail-fg); }
  .verdict-row {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 4px;
    margin-top: auto;
    padding-top: 6px;
    border-top: 1px solid var(--line);
  }
  .verdict-row button {
    min-height: 25px;
    padding: 0 3px;
    border-radius: 6px;
    border: 1px solid var(--line);
    background: var(--paper);
    color: var(--muted);
    font-size: 10px;
    font-weight: 600;
    cursor: pointer;
  }
  .verdict-row button[aria-pressed="true"] {
    background: var(--ink);
    border-color: var(--ink);
    color: #ffffff;
  }
  dialog {
    width: min(760px, 94vw);
    max-height: 88vh;
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 18px;
  }
  dialog::backdrop { background: rgba(9, 9, 11, 0.55); }
  textarea {
    width: 100%;
    min-height: 88px;
    padding: 8px 10px;
    border-radius: 8px;
    border: 1px solid rgba(9, 9, 11, 0.16);
    font-family: inherit;
  }
</style>
</head>
<body>
<header class="header">
  <div class="row">
    <div class="title-wrap">
      <h1>TWINGS Web Screen Atlas (팀 공유용)</h1>
      <span id="countPill" class="pill"></span>
      <span id="shotPill" class="pill"></span>
      <span id="toast" class="pill" style="display:none; color:#09090b;"></span>
    </div>
    <div class="row">
      <button id="copyBriefBtn" class="btn btn-primary" type="button">AI 작업 지시서 복사 (Claude · Codex)</button>
      <button id="exportJsonBtn" class="btn" type="button">리뷰 JSON 저장</button>
      <button id="importJsonBtn" class="btn" type="button">리뷰 JSON 불러오기</button>
      <input id="importFile" type="file" accept=".json,application/json" style="display:none" />
    </div>
  </div>
  <div class="row">
    <div class="seg" id="surfaceSeg"></div>
    <div class="seg" id="statusSeg"></div>
    <input id="searchInput" type="search" placeholder="경로, 화면명, 기획 의도, 파일, 도메인 검색..." />
    <div class="seg" id="viewportSeg"></div>
    <div class="seg" id="zoomSeg"></div>
  </div>
</header>
<main id="main" class="main"></main>
<dialog id="detailDialog">
  <div id="detailContent"></div>
</dialog>
<script id="atlas-data" type="application/json">${escapeJsonForScriptTag(payload)}</script>
<script>
(() => {
  const DATA = JSON.parse(document.getElementById('atlas-data').textContent);
  const STORAGE_KEY = 'twings.screenAtlas.shareReviews.v1';
  const VERDICTS = [
    ['unreviewed', '미검토'],
    ['approved', '의도 일치'],
    ['needs_edit', '수정 필요'],
    ['merge_or_drop', '통합·폐기'],
  ];
  const STATUS_LABEL = { live: '운영 중', flag_off: '플래그 대기', legacy: '레거시' };
  let state = { surface: 'all', status: 'all', viewport: 'desktop', zoom: 80, query: '', reviews: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) state.reviews = saved;
  } catch {}

  const saveReviews = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.reviews)); } catch {}
  };
  const showToast = (msg) => {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.style.display = 'inline-flex';
    setTimeout(() => { el.style.display = 'none'; }, 2400);
  };
  const esc = (s) => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

  const matchSurface = (s) => state.surface === 'all' ? true : state.surface === 'brand' ? (s === 'brand' || s === 'shared') : s === state.surface;

  const renderControls = () => {
    const surfaces = [
      ['all', '전체'],
      ['consumer-public', '개인 공개'],
      ['consumer-app', '개인 로그인'],
      ['brand', '브랜드'],
      ['admin', '어드민'],
    ];
    document.getElementById('surfaceSeg').innerHTML = surfaces.map(([k, l]) =>
      '<button type="button" aria-pressed="' + (state.surface === k) + '" data-k="' + k + '">' + l + '</button>'
    ).join('');
    document.getElementById('surfaceSeg').querySelectorAll('button').forEach((b) => b.onclick = () => { state.surface = b.dataset.k; render(); });

    const statuses = [
      ['all', '전체 상태'],
      ['live', '운영 중'],
      ['flag_off', '플래그 대기'],
      ['legacy', '레거시'],
      ['flagged', '수정·정리 체크'],
    ];
    document.getElementById('statusSeg').innerHTML = statuses.map(([k, l]) =>
      '<button type="button" aria-pressed="' + (state.status === k) + '" data-k="' + k + '">' + l + '</button>'
    ).join('');
    document.getElementById('statusSeg').querySelectorAll('button').forEach((b) => b.onclick = () => { state.status = b.dataset.k; render(); });

    document.getElementById('viewportSeg').innerHTML = [['desktop', '데스크톱 1440'], ['mobile', '모바일 390']].map(([k, l]) =>
      '<button type="button" aria-pressed="' + (state.viewport === k) + '" data-k="' + k + '">' + l + '</button>'
    ).join('');
    document.getElementById('viewportSeg').querySelectorAll('button').forEach((b) => b.onclick = () => { state.viewport = b.dataset.k; render(); });

    document.getElementById('zoomSeg').innerHTML = [60, 80, 100].map((z) =>
      '<button type="button" aria-pressed="' + (state.zoom === z) + '" data-z="' + z + '">' + z + '%</button>'
    ).join('');
    document.getElementById('zoomSeg').querySelectorAll('button').forEach((b) => b.onclick = () => { state.zoom = Number(b.dataset.z); render(); });
  };

  const setVerdict = (id, verdict) => {
    const prev = state.reviews[id] || {};
    state.reviews[id] = { verdict, note: prev.note || '', updatedAt: new Date().toISOString() };
    saveReviews();
    render();
  };

  const openDetail = (id) => {
    const s = DATA.screens.find((x) => x.id === id);
    if (!s) return;
    const rev = state.reviews[id] || { verdict: 'unreviewed', note: '' };
    const shotKey = s.id + '-' + state.viewport + '.webp';
    const shotUrl = DATA.shotDataUrls[shotKey];
    const dlg = document.getElementById('detailDialog');
    document.getElementById('detailContent').innerHTML =
      '<div class="row" style="margin-bottom:10px"><strong>' + esc(s.title.ko) + ' (' + esc(s.routePattern) + ')</strong><button type="button" class="btn" id="closeDlg">닫기</button></div>' +
      (shotUrl ? '<img src="' + shotUrl + '" style="width:100%;max-height:360px;object-fit:contain;background:#ececef;border-radius:10px;margin-bottom:12px" />' : '') +
      '<p style="font-size:13px;margin:4px 0"><b>기획 의도:</b> ' + esc(s.intent.ko) + '</p>' +
      '<p style="font-size:13px;margin:4px 0"><b>핵심 행동:</b> ' + esc(s.primaryAction.ko) + '</p>' +
      '<p class="mono" style="margin:6px 0">파일: ' + esc(s.file) + ' | 도메인: ' + esc(s.domains.join(', ')) + '</p>' +
      '<p class="mono" style="margin:6px 0">OpenPencil: npm run canvas -- pull ' + esc(s.id) + '</p>' +
      '<div style="margin-top:10px"><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px">검수 메모</label><textarea id="dlgNote">' + esc(rev.note || '') + '</textarea></div>';
    document.getElementById('closeDlg').onclick = () => dlg.close();
    document.getElementById('dlgNote').oninput = (e) => {
      const prev = state.reviews[id] || { verdict: 'unreviewed' };
      state.reviews[id] = { verdict: prev.verdict || 'unreviewed', note: e.target.value, updatedAt: new Date().toISOString() };
      saveReviews();
    };
    dlg.showModal();
  };

  const render = () => {
    renderControls();
    const q = state.query.trim().toLowerCase();
    const filtered = DATA.screens.filter((s) => {
      if (!matchSurface(s.surface)) return false;
      const v = (state.reviews[s.id] && state.reviews[s.id].verdict) || 'unreviewed';
      if (state.status === 'flagged') {
        if (v !== 'needs_edit' && v !== 'merge_or_drop') return false;
      } else if (state.status !== 'all' && s.status !== state.status) return false;
      if (!q) return true;
      return [s.id, s.routePattern, s.file, s.title.ko, s.title.en, s.intent.ko, s.primaryAction.ko, s.domains.join(' ')].join(' ').toLowerCase().includes(q);
    });

    document.getElementById('countPill').textContent = filtered.length + ' / ' + DATA.screens.length + '개 화면';
    document.getElementById('shotPill').textContent = '임베드 캡처 ' + Object.keys(DATA.shotDataUrls).length + '장';

    const cardWidth = state.viewport === 'desktop'
      ? (state.zoom === 60 ? 230 : state.zoom === 80 ? 290 : 350)
      : (state.zoom === 60 ? 185 : state.zoom === 80 ? 225 : 265);

    const byLane = new Map();
    for (const s of filtered) {
      if (!byLane.has(s.flowId)) byLane.set(s.flowId, []);
      byLane.get(s.flowId).push(s);
    }

    const html = DATA.lanes.filter((l) => byLane.has(l.id)).map((lane) => {
      const items = byLane.get(lane.id).sort((a, b) => a.stepOrder - b.stepOrder);
      const cards = items.map((s) => {
        const rev = (state.reviews[s.id] && state.reviews[s.id].verdict) || 'unreviewed';
        const shotKey = s.id + '-' + state.viewport + '.webp';
        const shot = DATA.shotDataUrls[shotKey];
        const frameClass = state.viewport === 'mobile' ? 'shot-frame mobile' : 'shot-frame';
        const wireClass = s.surface === 'brand' ? 'wire brand' : s.surface === 'admin' ? 'wire admin' : 'wire';
        return '<article class="card" data-verdict="' + rev + '">' +
          '<div class="row" style="gap:4px"><span class="mono">' + s.stepOrder + '단계</span><div><span class="badge ' + s.status + '">' + STATUS_LABEL[s.status] + '</span></div></div>' +
          '<button type="button" class="shot-btn" data-open="' + esc(s.id) + '"><div class="' + frameClass + '">' +
          (shot ? '<img src="' + shot + '" loading="lazy" alt="' + esc(s.title.ko) + '" />' : '<div class="' + wireClass + '"><span class="mono">' + esc(s.surface) + '</span><b>' + esc(s.routePattern) + '</b><span>' + esc(s.primaryAction.ko) + '</span></div>') +
          '</div></button>' +
          '<strong style="font-size:13px;cursor:pointer" data-open="' + esc(s.id) + '">' + esc(s.title.ko) + '</strong>' +
          '<span class="mono">' + esc(s.routePattern) + '</span>' +
          '<p style="margin:0;font-size:12px;color:#3c3c44">' + esc(s.intent.ko) + '</p>' +
          '<div style="font-size:11.5px;color:#505058"><b>핵심:</b> ' + esc(s.primaryAction.ko) + '</div>' +
          '<div class="verdict-row">' + VERDICTS.map(([vk, vl]) => '<button type="button" data-vid="' + esc(s.id) + '" data-v="' + vk + '" aria-pressed="' + (rev === vk) + '">' + vl + '</button>').join('') + '</div>' +
          '</article>';
      }).join('');
      return '<section class="lane"><div class="lane-head"><div><h2>' + esc(lane.title.ko) + '</h2><p>' + esc(lane.summary.ko) + '</p></div><span class="pill">' + items.length + '</span></div><div class="grid" style="--card-w:' + cardWidth + 'px">' + cards + '</div></section>';
    }).join('');

    const main = document.getElementById('main');
    main.innerHTML = html || '<div class="lane">조건에 맞는 화면이 없습니다.</div>';
    main.querySelectorAll('[data-open]').forEach((el) => el.onclick = () => openDetail(el.dataset.open));
    main.querySelectorAll('[data-vid]').forEach((el) => el.onclick = () => setVerdict(el.dataset.vid, el.dataset.v));
  };

  document.getElementById('searchInput').oninput = (e) => { state.query = e.target.value; render(); };
  document.getElementById('exportJsonBtn').onclick = () => {
    const blob = new Blob([JSON.stringify({ schema: 'twings.screen-atlas.reviews.v1', exportedAt: new Date().toISOString(), reviews: state.reviews }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'twings-screen-reviews.json';
    a.click();
  };
  document.getElementById('importJsonBtn').onclick = () => document.getElementById('importFile').click();
  document.getElementById('importFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      const inc = parsed.reviews || parsed;
      Object.assign(state.reviews, inc);
      saveReviews();
      render();
      showToast('리뷰 JSON 불러오기 완료');
    } catch { showToast('JSON 파싱 오류'); }
  };
  document.getElementById('copyBriefBtn').onclick = async () => {
    const edits = DATA.screens.filter((s) => state.reviews[s.id] && state.reviews[s.id].verdict === 'needs_edit');
    const drops = DATA.screens.filter((s) => state.reviews[s.id] && state.reviews[s.id].verdict === 'merge_or_drop');
    const lines = ['# TWINGS 화면 검수 지시서 (Claude · Codex · Antigravity)', ''];
    const add = (h, arr) => {
      lines.push('## ' + h, '');
      if (!arr.length) { lines.push('- 해당 없음', ''); return; }
      for (const s of arr) {
        const r = state.reviews[s.id] || {};
        lines.push('### ' + s.title.ko + ' (' + s.routePattern + ')');
        lines.push('- File: \`' + s.file + '\` | Domains: ' + s.domains.join(', '));
        lines.push('- Note: ' + (r.note || '(메모 없음)'));
        lines.push('- OpenPencil: \`npm run canvas -- pull ' + s.id + '\`', '');
      }
    };
    add('수정 필요', edits);
    add('통합·폐기 검토', drops);
    try { await navigator.clipboard.writeText(lines.join('\\n')); showToast('AI 지시서 복사됨'); } catch { showToast('클립보드 복사 실패'); }
  };

  render();
})();
</script>
</body>
</html>`;
}

async function main() {
  let manifest: ManifestFile = { capturedAt: null, shots: [], resolvedSamplePaths: {} };
  const manifestPath = join(SHOTS_DIR, 'manifest.json');
  if (existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as ManifestFile;
    } catch {
      // Ignore malformed manifest
    }
  }

  const shotDataUrls: Record<string, string> = {};
  for (const filename of manifest.shots ?? []) {
    const full = join(SHOTS_DIR, filename);
    if (!existsSync(full)) continue;
    const raw = await readFile(full);
    const optimized = await sharp(raw)
      .resize({ width: 1080, withoutEnlargement: true })
      .webp({ quality: 86 })
      .toBuffer();
    shotDataUrls[filename] = `data:image/webp;base64,${optimized.toString('base64')}`;
  }

  const markdown = buildMarkdownInventory(manifest);
  await writeFile(INVENTORY_MD_PATH, markdown, 'utf8');

  await mkdir(resolve('docs/design/atlas-share'), { recursive: true });
  const html = buildStandaloneHtml(manifest, shotDataUrls);
  await writeFile(SHARE_HTML_PATH, html, 'utf8');

  console.log(
    `[atlas:export] Wrote:\n  - ${INVENTORY_MD_PATH} (${SCREEN_ATLAS.length} screens)\n  - ${SHARE_HTML_PATH} (${Object.keys(shotDataUrls).length} embedded WebP shots)`,
  );
}

main().catch((err) => {
  console.error('[atlas:export] FAILED:', err);
  process.exitCode = 1;
});
