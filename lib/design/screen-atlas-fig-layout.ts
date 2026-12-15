import {
  SCREEN_ATLAS,
  groupScreensByFlow,
  type ScreenAtlasEntry,
  type ScreenFlowLane,
  type ScreenSurface,
} from './screen-atlas';

export type AtlasFigPageKey = 'consumer-public' | 'consumer-app' | 'brand' | 'admin' | 'legacy';
export type AtlasSurfaceTrack = 'all' | 'consumer' | 'brand' | 'admin';
export type CommentViewportHint = 'desktop' | 'mobile' | 'header' | 'canvas';
export type CommentMatchMethod = 'node_name' | 'bbox' | 'nearest' | 'unmatched';

export interface AtlasShotSize {
  width: number;
  height: number;
}

export const ATLAS_FIG_GEOMETRY = {
  CARD_WIDTH: 1920,
  CARD_HEADER_HEIGHT: 176,
  CARD_FOOTER_HEIGHT: 54,
  CARD_GAP_X: 320,
  LANE_GAP_Y: 360,
  LANE_HEADER_WIDTH: 1920,
  LANE_HEADER_HEIGHT: 92,
  LANE_HEADER_GAP_Y: 44,
  CARD_HEADER_MAX_Y: 176,
  DESKTOP_RECT: { x: 24, y: 184, width: 1440, defaultHeight: 900, minHeight: 900, maxHeight: 2800 },
  MOBILE_RECT: { x: 1506, y: 184, width: 390, defaultHeight: 844, minHeight: 844, maxHeight: 1900 },
  NEAREST_CARD_MAX_DISTANCE: 400,
} as const;

export interface AtlasFigPageSpec {
  pageKey: AtlasFigPageKey;
  prefix: string;
  legacyPrefix: string;
  labelKo: string;
  lockedMirror: boolean;
  matchesSurface: (surface: ScreenSurface) => boolean;
  matchesEntry?: (entry: ScreenAtlasEntry) => boolean;
}

export const ATLAS_FIG_DESIGN_SYSTEM_PAGE = {
  pageKey: 'design-system',
  prefix: '🎨 00 ·',
  labelKo: '🎨 00 · 디자인 시스템 (TWINGS v2.4)',
} as const;

export const ATLAS_FIG_SANDBOX_PAGE = {
  pageKey: 'sandbox',
  prefix: '✏️ 05 ·',
  labelKo: '✏️ 05 · 내 수정 보드 (자유 작업)',
} as const;

export const ATLAS_FIG_LOOM_PAGE = {
  pageKey: 'loom-lab',
  prefix: '🧪 07 ·',
  labelKo: '🧪 07 · LOOM 4시안 비교',
} as const;

export const ATLAS_FIG_PAGE_SPECS: readonly AtlasFigPageSpec[] = [
  {
    pageKey: 'consumer-public',
    prefix: '🔒 01 ·',
    legacyPrefix: '01 ·',
    labelKo: '🔒 01 · 개인 공개',
    lockedMirror: true,
    matchesSurface: (surface) => surface === 'consumer-public',
  },
  {
    pageKey: 'consumer-app',
    prefix: '🔒 02 ·',
    legacyPrefix: '02 ·',
    labelKo: '🔒 02 · 개인 앱',
    lockedMirror: true,
    matchesSurface: (surface) => surface === 'consumer-app',
  },
  {
    pageKey: 'brand',
    prefix: '🔒 03 ·',
    legacyPrefix: '03 ·',
    labelKo: '🔒 03 · 브랜드 스튜디오',
    lockedMirror: true,
    matchesSurface: (surface) => surface === 'brand' || surface === 'shared',
  },
  {
    pageKey: 'admin',
    prefix: '🔒 04 ·',
    legacyPrefix: '04 ·',
    labelKo: '🔒 04 · 어드민',
    lockedMirror: true,
    matchesSurface: (surface) => surface === 'admin',
  },
  {
    pageKey: 'legacy',
    prefix: '🗄️ 06 ·',
    legacyPrefix: '06 ·',
    labelKo: '🗄️ 06 · 레거시 · 닫힌 화면',
    lockedMirror: true,
    matchesSurface: () => true,
    matchesEntry: (entry) => entry.status === 'legacy',
  },
];

export interface AtlasFigPageBucket {
  pageKey: AtlasFigPageKey;
  prefix: string;
  pageName: string;
  entries: ScreenAtlasEntry[];
}

export interface AtlasFigCardPlacement {
  entry: ScreenAtlasEntry;
  laneId: string;
  colIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  desktopHeight: number;
  mobileHeight: number;
}

export interface AtlasFigLanePlacement {
  lane: ScreenFlowLane;
  x: number;
  y: number;
  width: number;
  height: number;
  cards: AtlasFigCardPlacement[];
}

export interface AtlasFigPageLayout {
  pageKey: AtlasFigPageKey;
  prefix: string;
  pageName: string;
  lanes: AtlasFigLanePlacement[];
  cards: AtlasFigCardPlacement[];
  totalWidth: number;
  totalHeight: number;
}

export interface OpenPencilCommentReply {
  id: string;
  author: string;
  text: string;
  createdAt?: string;
}

export interface OpenPencilCommentInput {
  id: string;
  text: string;
  author: string;
  createdAt?: string;
  resolved?: boolean;
  page?: string | { id?: string; name?: string } | null;
  node?: { id?: string; name?: string } | null;
  position?: { x: number; y: number } | null;
  x?: number;
  y?: number;
  replies?: OpenPencilCommentReply[];
}

export interface MatchedOpenPencilComment {
  comment: OpenPencilCommentInput;
  entry: ScreenAtlasEntry | null;
  pageKey: AtlasFigPageKey | null;
  matchMethod: CommentMatchMethod;
  viewportHint: CommentViewportHint;
}

export function getAtlasFigPages(
  entries: readonly ScreenAtlasEntry[] = SCREEN_ATLAS,
): AtlasFigPageBucket[] {
  return ATLAS_FIG_PAGE_SPECS.map((spec) => {
    const matched = entries.filter((entry) =>
      spec.matchesEntry
        ? spec.matchesEntry(entry)
        : entry.status !== 'legacy' && spec.matchesSurface(entry.surface),
    );
    return {
      pageKey: spec.pageKey,
      prefix: spec.prefix,
      pageName: `${spec.labelKo} (${matched.length})`,
      entries: matched,
    };
  });
}

export function formatAtlasCardFrameName(
  entry: Pick<ScreenAtlasEntry, 'id' | 'title' | 'samplePath'>,
  resolvedPath?: string,
): string {
  const pathText = resolvedPath ?? entry.samplePath;
  return `[${entry.id}] ${entry.title.ko} · ${pathText}`;
}

export function formatAtlasForkFrameName(
  entry: Pick<ScreenAtlasEntry, 'id' | 'title' | 'samplePath'>,
  resolvedPath?: string,
): string {
  const pathText = resolvedPath ?? entry.samplePath;
  return `[FORK:${entry.id}] ${entry.title.ko} · ${pathText}`;
}

export function parseScreenIdFromNodeName(name: string | null | undefined): string | null {
  if (!name) return null;
  const match = /^\[(?:FORK:)?([a-z0-9-]+)\]/.exec(name.trim());
  return match ? match[1]! : null;
}

export function matchesSurfaceTrack(
  surface: ScreenSurface,
  track: AtlasSurfaceTrack,
): boolean {
  if (track === 'all') return true;
  if (track === 'consumer') return surface === 'consumer-public' || surface === 'consumer-app';
  if (track === 'brand') return surface === 'brand' || surface === 'shared';
  return surface === 'admin';
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function computeAtlasFigPageLayout(
  entries: readonly ScreenAtlasEntry[],
  pageKey: AtlasFigPageKey,
  pageName: string,
  prefix = '',
  shotDimensions?: Record<string, AtlasShotSize>,
): AtlasFigPageLayout {
  const flowGroups = groupScreensByFlow(entries);
  const lanes: AtlasFigLanePlacement[] = [];
  const cards: AtlasFigCardPlacement[] = [];

  let cursorY = 0;
  let maxX: number = ATLAS_FIG_GEOMETRY.LANE_HEADER_WIDTH;

  for (const group of flowGroups) {
    const laneY = cursorY;
    const cardsY =
      laneY + ATLAS_FIG_GEOMETRY.LANE_HEADER_HEIGHT + ATLAS_FIG_GEOMETRY.LANE_HEADER_GAP_Y;

    let laneMaxCardHeight = 0;
    const laneCards: AtlasFigCardPlacement[] = group.screens.map((entry, colIndex) => {
      const x = colIndex * (ATLAS_FIG_GEOMETRY.CARD_WIDTH + ATLAS_FIG_GEOMETRY.CARD_GAP_X);
      const cardRight = x + ATLAS_FIG_GEOMETRY.CARD_WIDTH;
      if (cardRight > maxX) maxX = cardRight;

      const dDim = shotDimensions?.[`${entry.id}-desktop.webp`];
      const desktopHeight =
        dDim && dDim.width > 0 && dDim.height > 0
          ? clampInt(
              ATLAS_FIG_GEOMETRY.DESKTOP_RECT.width * (dDim.height / dDim.width),
              ATLAS_FIG_GEOMETRY.DESKTOP_RECT.minHeight,
              ATLAS_FIG_GEOMETRY.DESKTOP_RECT.maxHeight,
            )
          : ATLAS_FIG_GEOMETRY.DESKTOP_RECT.defaultHeight;

      const mDim = shotDimensions?.[`${entry.id}-mobile.webp`];
      const mobileHeight =
        mDim && mDim.width > 0 && mDim.height > 0
          ? clampInt(
              ATLAS_FIG_GEOMETRY.MOBILE_RECT.width * (mDim.height / mDim.width),
              ATLAS_FIG_GEOMETRY.MOBILE_RECT.minHeight,
              ATLAS_FIG_GEOMETRY.MOBILE_RECT.maxHeight,
            )
          : ATLAS_FIG_GEOMETRY.MOBILE_RECT.defaultHeight;

      const cardHeight =
        ATLAS_FIG_GEOMETRY.DESKTOP_RECT.y +
        Math.max(desktopHeight, mobileHeight) +
        ATLAS_FIG_GEOMETRY.CARD_FOOTER_HEIGHT;

      if (cardHeight > laneMaxCardHeight) laneMaxCardHeight = cardHeight;

      const card: AtlasFigCardPlacement = {
        entry,
        laneId: group.lane.id,
        colIndex,
        x,
        y: cardsY,
        width: ATLAS_FIG_GEOMETRY.CARD_WIDTH,
        height: cardHeight,
        desktopHeight,
        mobileHeight,
      };
      cards.push(card);
      return card;
    });

    lanes.push({
      lane: group.lane,
      x: 0,
      y: laneY,
      width: ATLAS_FIG_GEOMETRY.LANE_HEADER_WIDTH,
      height: ATLAS_FIG_GEOMETRY.LANE_HEADER_HEIGHT,
      cards: laneCards,
    });

    cursorY = cardsY + laneMaxCardHeight + ATLAS_FIG_GEOMETRY.LANE_GAP_Y;
  }

  const totalHeight =
    lanes.length > 0 ? Math.max(0, cursorY - ATLAS_FIG_GEOMETRY.LANE_GAP_Y) : 0;

  return {
    pageKey,
    prefix,
    pageName,
    lanes,
    cards,
    totalWidth: lanes.length > 0 ? maxX : 0,
    totalHeight,
  };
}

export function computeAllAtlasFigLayouts(
  entries: readonly ScreenAtlasEntry[] = SCREEN_ATLAS,
  shotDimensions?: Record<string, AtlasShotSize>,
): AtlasFigPageLayout[] {
  return getAtlasFigPages(entries).map((bucket) =>
    computeAtlasFigPageLayout(
      bucket.entries,
      bucket.pageKey,
      bucket.pageName,
      bucket.prefix,
      shotDimensions,
    ),
  );
}

function extractPoint(comment: OpenPencilCommentInput): { x: number; y: number } | null {
  if (
    comment.position &&
    typeof comment.position.x === 'number' &&
    typeof comment.position.y === 'number'
  ) {
    return { x: comment.position.x, y: comment.position.y };
  }
  if (typeof comment.x === 'number' && typeof comment.y === 'number') {
    return { x: comment.x, y: comment.y };
  }
  return null;
}

function extractPageLabel(comment: OpenPencilCommentInput): string {
  if (typeof comment.page === 'string') return comment.page.trim();
  if (comment.page && typeof comment.page === 'object') {
    return (comment.page.name ?? comment.page.id ?? '').trim();
  }
  return '';
}

function inferViewportHint(relX: number, relY: number): CommentViewportHint {
  if (relY < ATLAS_FIG_GEOMETRY.CARD_HEADER_MAX_Y) return 'header';
  if (relX < ATLAS_FIG_GEOMETRY.DESKTOP_RECT.x + ATLAS_FIG_GEOMETRY.DESKTOP_RECT.width + 21) {
    return 'desktop';
  }
  return 'mobile';
}

function distanceToBox(
  px: number,
  py: number,
  box: Pick<AtlasFigCardPlacement, 'x' | 'y' | 'width' | 'height'>,
): number {
  const dx = px < box.x ? box.x - px : px > box.x + box.width ? px - (box.x + box.width) : 0;
  const dy =
    py < box.y ? box.y - py : py > box.y + box.height ? py - (box.y + box.height) : 0;
  return Math.hypot(dx, dy);
}

function stripBoardStatusPrefix(label: string): string {
  return label.replace(/^(?:🔒|🔓|✏️|🎨|🗄️)\s*/u, '').trim();
}

function findCandidateLayouts(
  pageLabel: string,
  layouts: readonly AtlasFigPageLayout[],
): readonly AtlasFigPageLayout[] {
  if (!pageLabel) return layouts;
  const normalizedLabel = stripBoardStatusPrefix(pageLabel);
  const matched = layouts.filter((layout) => {
    const normalizedPrefix = stripBoardStatusPrefix(layout.prefix);
    return (
      layout.pageName === pageLabel ||
      layout.pageKey === pageLabel ||
      (layout.prefix && pageLabel.startsWith(layout.prefix)) ||
      (normalizedPrefix.length > 0 && normalizedLabel.startsWith(normalizedPrefix))
    );
  });
  return matched;
}

export function matchCommentToScreen(
  comment: OpenPencilCommentInput,
  layouts: readonly AtlasFigPageLayout[],
): MatchedOpenPencilComment {
  const pos = extractPoint(comment);
  const parsedId = parseScreenIdFromNodeName(comment.node?.name);

  if (parsedId) {
    for (const layout of layouts) {
      const card = layout.cards.find((item) => item.entry.id === parsedId);
      if (card) {
        let viewportHint: CommentViewportHint = 'canvas';
        if (pos) {
          const relX = pos.x - card.x;
          const relY = pos.y - card.y;
          if (relX >= 0 && relX <= card.width && relY >= 0 && relY <= card.height) {
            viewportHint = inferViewportHint(relX, relY);
          }
        }
        return {
          comment,
          entry: card.entry,
          pageKey: layout.pageKey,
          matchMethod: 'node_name',
          viewportHint,
        };
      }
    }
  }

  const pageLabel = extractPageLabel(comment);
  const candidateLayouts = findCandidateLayouts(pageLabel, layouts);
  const inferredPageKey = candidateLayouts.length === 1 ? candidateLayouts[0]!.pageKey : null;

  if (!pos || candidateLayouts.length === 0) {
    return {
      comment,
      entry: null,
      pageKey: inferredPageKey,
      matchMethod: 'unmatched',
      viewportHint: 'canvas',
    };
  }

  // Exact containment check first
  for (const layout of candidateLayouts) {
    for (const card of layout.cards) {
      const relX = pos.x - card.x;
      const relY = pos.y - card.y;
      if (relX >= 0 && relX <= card.width && relY >= 0 && relY <= card.height) {
        return {
          comment,
          entry: card.entry,
          pageKey: layout.pageKey,
          matchMethod: 'bbox',
          viewportHint: inferViewportHint(relX, relY),
        };
      }
    }
  }

  // Fallback to closest card within threshold on the same page
  let bestCard: AtlasFigCardPlacement | null = null;
  let bestLayout: AtlasFigPageLayout | null = null;
  let bestDist = Infinity;

  for (const layout of candidateLayouts) {
    for (const card of layout.cards) {
      const dist = distanceToBox(pos.x, pos.y, card);
      if (dist < bestDist) {
        bestDist = dist;
        bestCard = card;
        bestLayout = layout;
      }
    }
  }

  if (bestCard && bestLayout && bestDist <= ATLAS_FIG_GEOMETRY.NEAREST_CARD_MAX_DISTANCE) {
    return {
      comment,
      entry: bestCard.entry,
      pageKey: bestLayout.pageKey,
      matchMethod: 'nearest',
      viewportHint: 'canvas',
    };
  }

  return {
    comment,
    entry: null,
    pageKey: inferredPageKey,
    matchMethod: 'unmatched',
    viewportHint: 'canvas',
  };
}

export function buildOpenPencilCommentsBriefMarkdown(
  matchedComments: readonly MatchedOpenPencilComment[],
  options?: { figPath?: string; includeResolved?: boolean; surfaceTrack?: AtlasSurfaceTrack },
): string {
  const includeResolved = options?.includeResolved ?? false;
  const surfaceTrack = options?.surfaceTrack ?? 'all';
  const visible = matchedComments.filter((item) => {
    if (!includeResolved && item.comment.resolved) return false;
    if (surfaceTrack !== 'all') {
      if (item.entry) return matchesSurfaceTrack(item.entry.surface, surfaceTrack);
      if (item.pageKey) {
        if (surfaceTrack === 'consumer') {
          return item.pageKey === 'consumer-public' || item.pageKey === 'consumer-app';
        }
        return item.pageKey === surfaceTrack;
      }
      return false;
    }
    return true;
  });

  const figPath = options?.figPath ?? 'docs/design/atlas-share/twings-atlas.fig';
  const trackLabel =
    surfaceTrack === 'all' ? '전체' : `${surfaceTrack} 전용`;
  const lines: string[] = [
    '# TWINGS OpenPencil 코멘트 작업 지시서 (Claude · Codex · Antigravity 공용)',
    '',
    `- 대상 캔버스: \`${figPath}\` · 범위: \`${trackLabel}\` · ${includeResolved ? '전체' : '미해결'} 코멘트 ${visible.length}건`,
    '',
  ];

  if (visible.length === 0) {
    lines.push('현재 미해결 OpenPencil 코멘트가 없습니다.', '');
    return lines.join('\n');
  }

  const byScreen = new Map<
    string,
    { entry: ScreenAtlasEntry; items: MatchedOpenPencilComment[] }
  >();
  const unmatched: MatchedOpenPencilComment[] = [];

  for (const item of visible) {
    if (!item.entry) {
      unmatched.push(item);
      continue;
    }
    const existing = byScreen.get(item.entry.id);
    if (existing) existing.items.push(item);
    else byScreen.set(item.entry.id, { entry: item.entry, items: [item] });
  }

  for (const { entry, items } of byScreen.values()) {
    lines.push(`## ${entry.title.ko} (\`${entry.routePattern}\`)`);
    lines.push(
      `- **Screen ID**: \`${entry.id}\` | **Surface**: \`${entry.surface}\` | **Status**: \`${entry.status}\`${entry.flagName ? ` (\`${entry.flagName}\`)` : ''}`,
    );
    lines.push(`- **File**: \`${entry.file}\``);
    lines.push(`- **Domains**: ${entry.domains.map((d) => `\`lib/${d}\``).join(', ')}`);
    lines.push(`- **Intent**: ${entry.intent.ko}`);
    lines.push(`- **Primary CTA**: ${entry.primaryAction.ko}`);
    lines.push('');

    for (const item of items) {
      const c = item.comment;
      const stateTag = c.resolved ? ' [RESOLVED]' : '';
      lines.push(
        `- **Comment \`${c.id}\`**${stateTag} (${c.author || 'Founder'} · 위치: \`${item.viewportHint}\` / 매칭: \`${item.matchMethod}\`):`,
      );
      lines.push(`  > ${c.text.replace(/\r?\n/g, '\n  > ')}`);
      for (const reply of c.replies ?? []) {
        lines.push(`  - 답글 (${reply.author}): ${reply.text}`);
      }
      lines.push(
        `  - 완료 처리: \`npm run atlas:comments -- --resolve ${c.id} --reply "반영 완료"\``,
      );
    }

    lines.push(`- 코드 반영 후 화면 재동기화: \`npm run atlas:sync -- --screen ${entry.id}\``);
    lines.push('');
  }

  if (unmatched.length > 0) {
    lines.push('## 화면 카드 바깥 코멘트 (Unmatched Canvas Comments)', '');
    for (const item of unmatched) {
      const c = item.comment;
      const pos = extractPoint(c);
      lines.push(
        `- **Comment \`${c.id}\`** (${c.author || 'Founder'} · page: \`${extractPageLabel(c) || 'unknown'}\` · pos: \`${pos ? `${Math.round(pos.x)},${Math.round(pos.y)}` : 'n/a'}\`): ${c.text}`,
      );
      lines.push(`  - 완료 처리: \`npm run atlas:comments -- --resolve ${c.id} --reply "확인 완료"\``);
    }
    lines.push('');
  }

  lines.push(
    '## 에이전트 실행 루프',
    '1. `🔒 01~04` 페이지는 `main` 원본 미러(잠금)이며, 자유 수정 실험은 `✏️ 05 · 내 수정 보드` (`npm run atlas:fig -- --fork <screen-id>`)에서 진행합니다.',
    '2. 각 화면의 `File`과 `Domains` 범위에서만 수정한다 (`npm run check:boundaries` 준수).',
    '3. 구조 변경이 필요하면 `npm run canvas -- pull <screen-id> --open`으로 벡터 레이어를 열어 함께 수정한다.',
    '4. 수정 후 `npm run atlas:sync -- --screen <screen-id>`로 캔버스 스크린샷을 제자리 갱신하고 `--resolve <id>`로 코멘트를 닫는다.',
  );

  return lines.join('\n');
}
