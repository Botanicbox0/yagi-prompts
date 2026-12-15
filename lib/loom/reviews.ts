import type { ReviewVerdict, ScreenAtlasEntry } from '@/lib/design/screen-atlas';

export type LoomViewportKind = 'desktop' | 'mobile';

export interface LoomPinComment {
  id: string;
  author: string;
  text: string;
  selector: string;
  elementText: string;
  tagName: string;
  styleSummary?: string;
  xPercent: number;
  yPercent: number;
  viewport: LoomViewportKind;
  resolved: boolean;
  createdAt: string;
}

export interface LoomScreenReview {
  verdict: ReviewVerdict;
  note: string;
  updatedAt: string;
  pins: LoomPinComment[];
}

export interface LoomReviewsStoreData {
  schema: 'twings.loom.reviews.v1';
  updatedAt: string;
  screens: Record<string, LoomScreenReview>;
}

export const EMPTY_LOOM_REVIEWS_STORE: LoomReviewsStoreData = {
  schema: 'twings.loom.reviews.v1',
  updatedAt: new Date(0).toISOString(),
  screens: {},
};

const VALID_VERDICTS = new Set<ReviewVerdict>([
  'unreviewed',
  'approved',
  'needs_edit',
  'merge_or_drop',
]);

export function sanitizeVerdict(raw: unknown): ReviewVerdict {
  if (typeof raw === 'string' && VALID_VERDICTS.has(raw as ReviewVerdict)) {
    return raw as ReviewVerdict;
  }
  return 'unreviewed';
}

export function normalizeReviewsStore(raw: unknown): LoomReviewsStoreData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      schema: 'twings.loom.reviews.v1',
      updatedAt: new Date().toISOString(),
      screens: {},
    };
  }
  const obj = raw as Record<string, unknown>;
  const rawScreens =
    obj.screens && typeof obj.screens === 'object' && !Array.isArray(obj.screens)
      ? (obj.screens as Record<string, unknown>)
      : {};
  const screens: Record<string, LoomScreenReview> = {};
  for (const [screenId, entry] of Object.entries(rawScreens)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const rawPins = Array.isArray(item.pins) ? item.pins : [];
    const pins: LoomPinComment[] = rawPins
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object' && !Array.isArray(p)))
      .map((p) => ({
        id: typeof p.id === 'string' && p.id ? p.id : `pin-${Math.random().toString(36).slice(2, 8)}`,
        author: typeof p.author === 'string' && p.author.trim() ? p.author.trim() : '대표',
        text: typeof p.text === 'string' ? p.text.trim() : '',
        selector: typeof p.selector === 'string' ? p.selector.trim() : '',
        elementText: typeof p.elementText === 'string' ? p.elementText.trim().slice(0, 180) : '',
        tagName: typeof p.tagName === 'string' ? p.tagName.toLowerCase() : 'div',
        styleSummary: typeof p.styleSummary === 'string' ? p.styleSummary.trim() : undefined,
        xPercent: typeof p.xPercent === 'number' && Number.isFinite(p.xPercent) ? Math.max(0, Math.min(100, p.xPercent)) : 50,
        yPercent: typeof p.yPercent === 'number' && Number.isFinite(p.yPercent) ? Math.max(0, Math.min(100, p.yPercent)) : 50,
        viewport: (p.viewport === 'mobile' ? 'mobile' : 'desktop') as LoomViewportKind,
        resolved: p.resolved === true,
        createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
      }))
      .filter((p) => p.text.length > 0);
    screens[screenId] = {
      verdict: sanitizeVerdict(item.verdict),
      note: typeof item.note === 'string' ? item.note : '',
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
      pins,
    };
  }
  return {
    schema: 'twings.loom.reviews.v1',
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    screens,
  };
}

export function buildLoomRepairBriefMarkdown(args: {
  entries: readonly ScreenAtlasEntry[];
  store: LoomReviewsStoreData;
  onlyScreenId?: string;
}): string {
  const byId = new Map(args.entries.map((entry) => [entry.id, entry]));
  const lines: string[] = [
    '# TWINGS LOOM · AI 화면 수정 지시서',
    '',
    `생성 시각: ${new Date().toISOString()}`,
    '',
  ];

  let count = 0;
  for (const [screenId, review] of Object.entries(args.store.screens)) {
    if (args.onlyScreenId && screenId !== args.onlyScreenId) continue;
    const openPins = review.pins.filter((p) => !p.resolved);
    const actionable =
      review.verdict === 'needs_edit' ||
      review.verdict === 'merge_or_drop' ||
      review.note.trim().length > 0 ||
      openPins.length > 0;
    if (!actionable) continue;
    const screen = byId.get(screenId);
    if (!screen) continue;
    count++;
    lines.push(`## ${count}. [${screen.id}] ${screen.title.ko} (\`${screen.routePattern}\`)`);
    lines.push(`- 파일: \`${screen.file}\``);
    lines.push(`- 샘플 경로: \`${screen.samplePath}\``);
    lines.push(`- 판정: \`${review.verdict}\``);
    if (review.note.trim()) {
      lines.push(`- 전체 메모: ${review.note.trim()}`);
    }
    if (openPins.length > 0) {
      lines.push('- 컴포넌트 핀 코멘트:');
      openPins.forEach((pin, idx) => {
        const elInfo = pin.selector ? `\`${pin.selector}\`` : `<${pin.tagName}>`;
        const textPreview = pin.elementText ? ` ("${pin.elementText.slice(0, 60)}")` : '';
        lines.push(
          `  ${idx + 1}. [${pin.viewport.toUpperCase()} · ${pin.author}] ${elInfo}${textPreview}: ${pin.text}`,
        );
      });
    }
    lines.push('');
  }

  if (count === 0) {
    lines.push('(현재 수정 요청 또는 미해결 핀 코멘트가 없습니다. 화면에서 요소를 클릭해 핀 코멘트를 남기거나 `수정 필요`로 표시해 주세요.)');
  } else {
    lines.push('---');
    lines.push('지시: 위 화면의 실제 코드를 수정하고, 변경이 큰 화면은 `npm run loom -- new <slug> --screen <screenId>`로 4시안 비교 후 확정해 주세요.');
  }

  return lines.join('\n');
}

export function buildAsideQaPrompt(screen: ScreenAtlasEntry, baseUrl = 'https://twings.app'): string {
  const fullUrl = `${baseUrl.replace(/\/$/, '')}${screen.samplePath}`;
  return [
    `[Aside 라이브 브라우저 QA 요청]`,
    `화면: ${screen.title.ko} (${screen.id})`,
    `URL: ${fullUrl}`,
    `소스 파일: ${screen.file}`,
    `의도: ${screen.intent.ko}`,
    `핵심 행동(CTA): ${screen.primaryAction.ko}`,
    '',
    '체크리스트:',
    '1. 실제 로그인/로그아웃 상태에서 Desktop(1440px)과 Mobile(390px) 렌더링·오버플로우·깨진 이미지 확인',
    '2. 핵심 CTA 클릭 시 모달/시트/네비게이션이 의도대로 연결되는지 실제 동작 검증',
    '3. 콘솔 에러·4xx/5xx 네트워크 응답·불필요한 내부 용어 노출 여부 보고',
  ].join('\n');
}
