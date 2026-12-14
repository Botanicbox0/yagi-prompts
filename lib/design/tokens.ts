import type { CSSProperties } from 'react';
import rawTokens from '@/docs/design/tokens.json';

export type DesignTheme = 'light' | 'dark';
export type DesignDensity = 'default' | 'compact';
export type ViewportPreset = 'desktop' | 'tablet' | 'mobile';

export const VIEWPORT_PRESETS: ReadonlyArray<{
  id: ViewportPreset;
  label: string;
  compactLabel: string;
  labelKo: string;
  width: number;
}> = [
  { id: 'desktop', label: 'Desktop (1440px)', compactLabel: '1440px', labelKo: '데스크톱 (1440px)', width: 1440 },
  { id: 'tablet', label: 'Tablet (768px)', compactLabel: '768px', labelKo: '태블릿 (768px)', width: 768 },
  { id: 'mobile', label: 'Mobile (390px)', compactLabel: '390px', labelKo: '모바일 (390px)', width: 390 },
];

export const TOKENS = rawTokens;

export interface ColorSwatchToken {
  group: 'neutral' | 'pink' | 'status';
  name: string;
  tokenPath: string;
  cssVar: string;
  hex: string;
  oklch: string;
  description: string;
}

export const PRIMITIVE_COLOR_SWATCHES: ReadonlyArray<ColorSwatchToken> = [
  ...Object.entries(rawTokens.primitive.color.neutral).map(([key, entry]) => ({
    group: 'neutral' as const,
    name: `neutral.${key}`,
    tokenPath: `primitive.color.neutral.${key}`,
    cssVar: `--ds-p-neutral-${key}`,
    hex: entry.$value,
    oklch: entry.$extensions.twings.oklch,
    description: entry.$description,
  })),
  ...Object.entries(rawTokens.primitive.color.pink).map(([key, entry]) => ({
    group: 'pink' as const,
    name: `pink.${key}`,
    tokenPath: `primitive.color.pink.${key}`,
    cssVar: `--ds-p-pink-${key}`,
    hex: entry.$value,
    oklch: entry.$extensions.twings.oklch,
    description: entry.$description,
  })),
  ...Object.entries(rawTokens.primitive.color.status).map(([key, entry]) => ({
    group: 'status' as const,
    name: `status.${key}`,
    tokenPath: `primitive.color.status.${key}`,
    cssVar: `--ds-p-status-${key}`,
    hex: entry.$value,
    oklch: entry.$extensions.twings.oklch,
    description: entry.$description,
  })),
];

export interface SemanticColorPair {
  role: string;
  tokenPath: string;
  cssVar: string;
  value: string;
  resolvedHex: string;
  oklch?: string;
}

export const SEMANTIC_TOKENS_LIGHT: ReadonlyArray<SemanticColorPair> = [
  { role: 'bg.canvas', tokenPath: 'semantic.light.bg.canvas', cssVar: '--ds-bg-canvas', value: '#FFFFFF', resolvedHex: '#FFFFFF', oklch: 'oklch(100.00% 0.0000 0.0)' },
  { role: 'bg.surface', tokenPath: 'semantic.light.bg.surface', cssVar: '--ds-bg-surface', value: '#F6F6F7', resolvedHex: '#F6F6F7', oklch: 'oklch(97.34% 0.0013 286.4)' },
  { role: 'bg.surfaceHover', tokenPath: 'semantic.light.bg.surfaceHover', cssVar: '--ds-bg-surface-hover', value: '#ECECEF', resolvedHex: '#ECECEF', oklch: 'oklch(94.39% 0.0040 286.3)' },
  { role: 'bg.glass', tokenPath: 'semantic.light.bg.glass', cssVar: '--ds-bg-glass', value: 'rgba(255, 255, 255, 0.94)', resolvedHex: '#FFFFFF' },
  { role: 'text.primary', tokenPath: 'semantic.light.text.primary', cssVar: '--ds-text-primary', value: '#09090B', resolvedHex: '#09090B', oklch: 'oklch(14.08% 0.0044 285.8)' },
  { role: 'text.body', tokenPath: 'semantic.light.text.body', cssVar: '--ds-text-body', value: '#3C3C44', resolvedHex: '#3C3C44', oklch: 'oklch(35.93% 0.0137 285.7)' },
  { role: 'text.muted (AA)', tokenPath: 'semantic.light.text.muted', cssVar: '--ds-text-muted', value: '#63636B', resolvedHex: '#63636B', oklch: 'oklch(50.25% 0.0126 285.9)' },
  { role: 'action.solid (UI)', tokenPath: 'semantic.light.action.solid', cssVar: '--ds-action-solid', value: '#09090B', resolvedHex: '#09090B', oklch: 'oklch(14.08% 0.0044 285.8)' },
  { role: 'accent.cta (Magic)', tokenPath: 'semantic.light.accent.cta', cssVar: '--ds-accent-cta', value: '#FF58AE', resolvedHex: '#FF58AE', oklch: 'oklch(70.75% 0.2169 352.3)' },
  { role: 'accent.ctaHover', tokenPath: 'semantic.light.accent.ctaHover', cssVar: '--ds-accent-cta-hover', value: '#FF389F', resolvedHex: '#FF389F', oklch: 'oklch(67.54% 0.2444 354.8)' },
  { role: 'accent.link', tokenPath: 'semantic.light.accent.link', cssVar: '--ds-accent-link', value: '#CC1573', resolvedHex: '#CC1573', oklch: 'oklch(55.54% 0.2172 357.8)' },
  { role: 'border.subtle', tokenPath: 'semantic.light.border.subtle', cssVar: '--ds-border-subtle', value: 'rgba(9, 9, 11, 0.08)', resolvedHex: '#ECECEE' },
];

export const SEMANTIC_TOKENS_DARK: ReadonlyArray<SemanticColorPair> = [
  { role: 'bg.canvas', tokenPath: 'semantic.dark.bg.canvas', cssVar: '--ds-bg-canvas', value: '#08080A', resolvedHex: '#08080A', oklch: 'oklch(13.54% 0.0047 285.8)' },
  { role: 'bg.surface', tokenPath: 'semantic.dark.bg.surface', cssVar: '--ds-bg-surface', value: '#101013', resolvedHex: '#101013', oklch: 'oklch(17.44% 0.0061 285.7)' },
  { role: 'bg.elevated', tokenPath: 'semantic.dark.bg.elevated', cssVar: '--ds-bg-elevated', value: '#17171C', resolvedHex: '#17171C', oklch: 'oklch(20.69% 0.0098 285.5)' },
  { role: 'bg.wash', tokenPath: 'semantic.dark.bg.wash', cssVar: '--ds-bg-wash', value: 'rgba(255, 255, 255, 0.045)', resolvedHex: '#131315' },
  { role: 'text.primary', tokenPath: 'semantic.dark.text.primary', cssVar: '--ds-text-primary', value: '#EFEFF1', resolvedHex: '#EFEFF1', oklch: 'oklch(95.27% 0.0027 286.3)' },
  { role: 'text.body', tokenPath: 'semantic.dark.text.body', cssVar: '--ds-text-body', value: 'rgba(255, 255, 255, 0.82)', resolvedHex: '#D1D1D3' },
  { role: 'text.secondary', tokenPath: 'semantic.dark.text.secondary', cssVar: '--ds-text-secondary', value: 'rgba(255, 255, 255, 0.66)', resolvedHex: '#A9A9AB' },
  { role: 'text.muted (AA)', tokenPath: 'semantic.dark.text.muted', cssVar: '--ds-text-muted', value: 'rgba(255, 255, 255, 0.52)', resolvedHex: '#88888B' },
  { role: 'action.solid (UI)', tokenPath: 'semantic.dark.action.solid', cssVar: '--ds-action-solid', value: '#EFEFF1', resolvedHex: '#EFEFF1', oklch: 'oklch(95.27% 0.0027 286.3)' },
  { role: 'accent.cta (Magic)', tokenPath: 'semantic.dark.accent.cta', cssVar: '--ds-accent-cta', value: '#FF58AE', resolvedHex: '#FF58AE', oklch: 'oklch(70.75% 0.2169 352.3)' },
  { role: 'accent.link', tokenPath: 'semantic.dark.accent.link', cssVar: '--ds-accent-link', value: '#FF58AE', resolvedHex: '#FF58AE', oklch: 'oklch(70.75% 0.2169 352.3)' },
  { role: 'border.subtle', tokenPath: 'semantic.dark.border.subtle', cssVar: '--ds-border-subtle', value: 'rgba(255, 255, 255, 0.07)', resolvedHex: '#1B1B1E' },
];

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const norm = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  return [
    parseInt(norm.slice(0, 2), 16),
    parseInt(norm.slice(2, 4), 16),
    parseInt(norm.slice(4, 6), 16),
  ];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return (
    '#' +
    [r, g, b]
      .map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/** Resolves `#RRGGBB` or `rgba(r, g, b, a)` composited over a solid backdrop hex. */
export function resolveColorOver(color: string, backdropHex = '#FFFFFF'): string {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    return rgbToHex(parseHexRgb(trimmed));
  }
  const rgbaMatch = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/i.exec(trimmed);
  if (!rgbaMatch) return backdropHex;
  const fg: [number, number, number] = [Number(rgbaMatch[1]), Number(rgbaMatch[2]), Number(rgbaMatch[3])];
  const alpha = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
  const bg = parseHexRgb(backdropHex);
  return rgbToHex([
    fg[0] * alpha + bg[0] * (1 - alpha),
    fg[1] * alpha + bg[1] * (1 - alpha),
    fg[2] * alpha + bg[2] * (1 - alpha),
  ]);
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrastRatio(fgColor: string, bgColor: string, surfaceBase = '#08080A'): number {
  const bgHex = resolveColorOver(bgColor, surfaceBase);
  const fgHex = resolveColorOver(fgColor, bgHex);
  const [hi, lo] = [relativeLuminance(fgHex), relativeLuminance(bgHex)].sort((a, b) => b - a);
  return Number(((hi! + 0.05) / (lo! + 0.05)).toFixed(2));
}

export interface WcagAssessment {
  ratio: number;
  grade: 'AAA' | 'AA' | 'AA-Large' | 'FAIL';
  passesAA: boolean;
}

export function wcagAssess(fgColor: string, bgColor: string, surfaceBase = '#08080A'): WcagAssessment {
  const ratio = contrastRatio(fgColor, bgColor, surfaceBase);
  if (ratio >= 7.0) return { ratio, grade: 'AAA', passesAA: true };
  if (ratio >= 4.5) return { ratio, grade: 'AA', passesAA: true };
  if (ratio >= 3.0) return { ratio, grade: 'AA-Large', passesAA: false };
  return { ratio, grade: 'FAIL', passesAA: false };
}

export interface ContrastCheckSpec {
  id: string;
  label: string;
  labelKo: string;
  fg: string;
  fgLabel: string;
  bg: string;
  bgLabel: string;
  expectedPass: boolean;
  note?: string;
  noteKo?: string;
}

export const CONTRAST_MATRIX_LIGHT: ReadonlyArray<ContrastCheckSpec> = [
  { id: 'l-ink', label: 'Primary Ink on Canvas', labelKo: '기본 잉크 / 흰 바탕', fg: '#09090B', fgLabel: 'text.primary (#09090B)', bg: '#FFFFFF', bgLabel: 'bg.canvas (#FFFFFF)', expectedPass: true },
  { id: 'l-action-solid', label: 'Monochrome Action Ink on Solid', labelKo: '일반 확인 버튼 / 모노크롬 블랙', fg: '#FFFFFF', fgLabel: 'action.solidText (#FFFFFF)', bg: '#09090B', bgLabel: 'action.solid (#09090B)', expectedPass: true },
  { id: 'l-muted-canvas', label: 'Muted Ink on Canvas (v2.1)', labelKo: '보조 잉크 / 흰 바탕 (v2.1)', fg: '#63636B', fgLabel: 'text.muted (#63636B)', bg: '#FFFFFF', bgLabel: 'bg.canvas (#FFFFFF)', expectedPass: true },
  { id: 'l-muted-surface', label: 'Muted Ink on Surface (v2.1 AA)', labelKo: '보조 잉크 / 보조면 (v2.1 AA)', fg: '#63636B', fgLabel: 'text.muted (#63636B)', bg: '#F6F6F7', bgLabel: 'bg.surface (#F6F6F7)', expectedPass: true, note: '5.51:1 AA (replaces #71717A 4.40:1)', noteKo: '구형 #71717A(4.40:1) 교정 → 5.51:1 AA' },
  { id: 'l-pink-link', label: 'Pink Text Link on Canvas', labelKo: '핑크 텍스트 링크 / 흰 바탕', fg: '#CC1573', fgLabel: 'accent.link (#CC1573)', bg: '#FFFFFF', bgLabel: 'bg.canvas (#FFFFFF)', expectedPass: true },
  { id: 'l-cta', label: 'Magic CTA Ink on Magnific Pink', labelKo: '매직 CTA 텍스트 / 마그니픽 핑크', fg: '#09090B', fgLabel: 'accent.ctaText (#09090B)', bg: '#FF58AE', bgLabel: 'accent.cta (#FF58AE)', expectedPass: true },
  { id: 'l-cta-white-fail', label: 'FORBIDDEN: White Text on Pink', labelKo: '금지 조합: 흰 글자 / 마그니픽 핑크', fg: '#FFFFFF', fgLabel: '#FFFFFF', bg: '#FF58AE', bgLabel: '#FF58AE', expectedPass: false, note: 'Fails WCAG AA (2.89:1)', noteKo: '2.89:1 AA 미달 — 절대 금지' },
  { id: 'l-danger', label: 'Danger Ink on White', labelKo: '오류 텍스트 / 흰 바탕', fg: '#A3392F', fgLabel: 'status.danger (#A3392F)', bg: '#FFFFFF', bgLabel: 'bg.canvas (#FFFFFF)', expectedPass: true },
];

export const CONTRAST_MATRIX_DARK: ReadonlyArray<ContrastCheckSpec> = [
  { id: 'd-ink', label: 'Primary Ink on Obsidian', labelKo: '기본 잉크 / 옵시디언 블랙', fg: '#EFEFF1', fgLabel: 'text.primary (#EFEFF1)', bg: '#08080A', bgLabel: 'bg.canvas (#08080A)', expectedPass: true },
  { id: 'd-action-solid', label: 'Monochrome Action on Dark', labelKo: '일반 확인 버튼 / 모노크롬 화이트', fg: '#08080A', fgLabel: 'action.solidText (#08080A)', bg: '#EFEFF1', bgLabel: 'action.solid (#EFEFF1)', expectedPass: true },
  { id: 'd-body', label: 'Body Ink (82%) on Surface', labelKo: '본문 잉크(82%) / 다크 표면', fg: 'rgba(255, 255, 255, 0.82)', fgLabel: 'text.body (82%)', bg: '#101013', bgLabel: 'bg.surface (#101013)', expectedPass: true },
  { id: 'd-muted', label: 'Muted Ink (52%) on Elevated (v2.1)', labelKo: '최소 보조(52%) / 상승 패널 (v2.1)', fg: 'rgba(255, 255, 255, 0.52)', fgLabel: 'text.muted (52%)', bg: '#17171C', bgLabel: 'bg.elevated (#17171C)', expectedPass: true, note: '5.61:1 AA (replaces 0.42 fail)', noteKo: '구형 42%(4.02:1) 교정 → 5.61:1 AA' },
  { id: 'd-pink-link', label: 'Pink Focus/Link on Obsidian', labelKo: '핑크 링크·포커스 / 옵시디언', fg: '#FF58AE', fgLabel: 'accent.link (#FF58AE)', bg: '#08080A', bgLabel: 'bg.canvas (#08080A)', expectedPass: true },
  { id: 'd-cta', label: 'Magic CTA Ink on Magnific Pink', labelKo: '매직 CTA 텍스트 / 마그니픽 핑크', fg: '#09090B', fgLabel: 'accent.ctaText (#09090B)', bg: '#FF58AE', bgLabel: 'accent.cta (#FF58AE)', expectedPass: true },
  { id: 'd-danger', label: 'Danger Ink on Dark Surface', labelKo: '오류 텍스트 / 다크 표면', fg: '#F87171', fgLabel: 'status.danger (#F87171)', bg: '#101013', bgLabel: 'bg.surface (#101013)', expectedPass: true },
  { id: 'd-success', label: 'Success Ink on Dark Surface', labelKo: '성공 텍스트 / 다크 표면', fg: '#4ADE80', fgLabel: 'status.success (#4ADE80)', bg: '#101013', bgLabel: 'bg.surface (#101013)', expectedPass: true },
];

export const OPERATE_TOKENS = rawTokens.semantic.operate;

export const OPERATE_STATUS_MATRIX: ReadonlyArray<ContrastCheckSpec> = [
  {
    id: 'op-action',
    label: 'Operate Action Pill',
    labelKo: '운영 즉시처리 상태',
    fg: OPERATE_TOKENS.status.action.fg,
    fgLabel: `operate.status.action.fg (${OPERATE_TOKENS.status.action.fg})`,
    bg: OPERATE_TOKENS.status.action.bg,
    bgLabel: `operate.status.action.bg (${OPERATE_TOKENS.status.action.bg})`,
    expectedPass: true,
  },
  {
    id: 'op-progress',
    label: 'Operate Progress Pill',
    labelKo: '운영 진행 상태',
    fg: OPERATE_TOKENS.status.progress.fg,
    fgLabel: `operate.status.progress.fg (${OPERATE_TOKENS.status.progress.fg})`,
    bg: OPERATE_TOKENS.status.progress.bg,
    bgLabel: `operate.status.progress.bg (${OPERATE_TOKENS.status.progress.bg})`,
    expectedPass: true,
  },
  {
    id: 'op-done',
    label: 'Operate Done Pill',
    labelKo: '운영 완료 상태',
    fg: OPERATE_TOKENS.status.done.fg,
    fgLabel: `operate.status.done.fg (${OPERATE_TOKENS.status.done.fg})`,
    bg: OPERATE_TOKENS.status.done.bg,
    bgLabel: `operate.status.done.bg (${OPERATE_TOKENS.status.done.bg})`,
    expectedPass: true,
  },
  {
    id: 'op-warn',
    label: 'Operate Warning Pill',
    labelKo: '운영 경고·주의 상태',
    fg: OPERATE_TOKENS.status.warn.fg,
    fgLabel: `operate.status.warn.fg (${OPERATE_TOKENS.status.warn.fg})`,
    bg: OPERATE_TOKENS.status.warn.bg,
    bgLabel: `operate.status.warn.bg (${OPERATE_TOKENS.status.warn.bg})`,
    expectedPass: true,
  },
  {
    id: 'op-hold',
    label: 'Operate Neutral Hold Pill',
    labelKo: '운영 대기·메타 중립 상태',
    fg: OPERATE_TOKENS.status.hold.fg,
    fgLabel: `operate.status.hold.fg (${OPERATE_TOKENS.status.hold.fg})`,
    bg: OPERATE_TOKENS.status.hold.bg,
    bgLabel: `operate.status.hold.bg (${OPERATE_TOKENS.status.hold.bg})`,
    expectedPass: true,
  },
  {
    id: 'op-fail',
    label: 'Operate Fail Pill',
    labelKo: '운영 실패·거절 상태',
    fg: OPERATE_TOKENS.status.fail.fg,
    fgLabel: `operate.status.fail.fg (${OPERATE_TOKENS.status.fail.fg})`,
    bg: OPERATE_TOKENS.status.fail.bg,
    bgLabel: `operate.status.fail.bg (${OPERATE_TOKENS.status.fail.bg})`,
    expectedPass: true,
  },
  {
    id: 'op-muted',
    label: 'Operate Muted Ink on Stage',
    labelKo: '운영 보조 텍스트 / 스테이지',
    fg: rawTokens.primitive.color.neutral['500'].$value,
    fgLabel: `operate.ink.muted (${rawTokens.primitive.color.neutral['500'].$value})`,
    bg: rawTokens.primitive.color.neutral['0'].$value,
    bgLabel: `operate.surface.stage (${rawTokens.primitive.color.neutral['0'].$value})`,
    expectedPass: true,
  },
];

export interface UsageContractSpec {
  id:
    | 'button'
    | 'input'
    | 'card'
    | 'badge'
    | 'modal'
    | 'drawer'
    | 'tabs'
    | 'generative-loader'
    | 'face-anchor'
    | 'compare-slider'
    | 'duration-slider';
  name: string;
  source: string;
  summary: string;
  summaryKo: string;
  doRules: ReadonlyArray<string>;
  doRulesKo: ReadonlyArray<string>;
  dontRules: ReadonlyArray<string>;
  dontRulesKo: ReadonlyArray<string>;
  a11y: string;
}

export const COMPONENT_USAGE_CONTRACTS: ReadonlyArray<UsageContractSpec> = [
  {
    id: 'button',
    name: 'Button',
    source: '@/components/ui/button',
    summary: 'Splits Magic Pink (#FF58AE for AI creation/checkout only) from Monochrome Solid (#09090B/#EFEFF1 for Apply/Confirm/Save).',
    summaryKo: 'AI 생성/결제 전용 매직 핑크(#FF58AE)와 일반 확인·저장용 모노크롬 솔리드(#09090B/#EFEFF1)를 엄격히 분리한 버튼입니다.',
    doRules: [
      'Use `magic` (#FF58AE) strictly for 1 headline AI generation or checkout CTA per viewport.',
      'Use `primary` (monochrome #09090B / #EFEFF1) for Apply, Confirm, Save, and Close actions.',
    ],
    doRulesKo: [
      '뷰포트당 1회성 핵심 생성/결제("내 얼굴로 만들기", "AI 생성하기", "결제 후 제작")에만 `magic`(#FF58AE)을 쓰세요.',
      '"선택 적용", "확인", "저장" 등 일반 UI 확정은 모노크롬 `primary`(#09090B / #EFEFF1)를 사용하세요.',
    ],
    dontRules: [
      'Never color standard Confirm/Apply/Save buttons or toggles pink.',
      'Never put white text (#FFFFFF) on #FF58AE or stack two `magic` buttons together.',
    ],
    dontRulesKo: [
      '일반 UI 확인/적용/저장 버튼에 #FF58AE 핑크를 쓰지 마세요.',
      '#FF58AE 위 순백색(#FFFFFF) 글자와 매직 버튼 중복 배치를 금지합니다.',
    ],
    a11y: '44px min height (36px compact), 120ms tactile scale(0.985), 2px :focus-visible ring, aria-busy on loading.',
  },
  {
    id: 'input',
    name: 'Input & Textarea',
    source: '@/components/ui/input',
    summary: 'Bordered-on-surface form field with explicit label, helper copy, and AA error state.',
    summaryKo: '명시적 라벨, 안내 문구, WCAG AA 오류 상태를 갖춘 폼 입력 컴포넌트입니다.',
    doRules: ['Always provide a visible <label> and concise helper text.', 'Bind error descriptions with aria-describedby and aria-invalid.'],
    doRulesKo: ['항상 보이는 <label>과 간결한 도움말을 제공하세요.', '오류 시 aria-invalid와 aria-describedby를 연결하세요.'],
    dontRules: ['Never rely on placeholder text alone as a label.', 'Never nest opaque grey boxes inside frosted floating prompt docks.'],
    dontRulesKo: ['placeholder만으로 라벨을 대신하지 마세요.', '플로팅 글래스 독 내부에 불투명 회색 입력 박스를 중첩하지 마세요.'],
    a11y: '44px min height (36px compact), clear focus outline, visible error contrast >= 5.9:1.',
  },
  {
    id: 'card',
    name: 'Card',
    source: '@/components/ui/card',
    summary: 'Chromeless canvas separation in Light; obsidian 3-step depth + 1px hairline in Dark.',
    summaryKo: '화이트는 여백·면 대비, 다크는 명도 단차 + 1px 보더 + 상단 인셋으로 구획하며 Box-in-Box 3중 테두리를 피합니다.',
    doRules: ['Use `media` variant with strict aspect-ratio locking and no outer frame border.', 'Use scale(0.985) tactile press feedback on interactive tiles.'],
    doRulesKo: ['미디어 카드는 외곽선 없는 `media` variant와 aspect-ratio 잠금을 쓰세요.', '인터랙티브 카드는 scale(0.985) 미세 물리 피드백을 유지하세요.'],
    dontRules: ['Never wrap one preview inside 2–3 nested grey bordered boxes.', 'Never stack heavy black shadows on flat Light panels.'],
    dontRulesKo: ['카드 안에 또 회색 테두리 카드를 겹치는 Box-in-Box 중첩을 금지합니다.', '세로 인물(4:5·9:16) 미디어를 가로 박스에 잘라 넣지 마세요.'],
    a11y: 'Interactive cards provide keyboard focus ring; loading renders CLS-safe skeleton.',
  },
  {
    id: 'badge',
    name: 'Badge',
    source: '@/components/ui/badge',
    summary: 'Compact metadata & status indicator using tabular-nums and low-chroma semantic tones.',
    summaryKo: 'tabular-nums와 절제된 상태 색을 쓰는 메타·상태 배지입니다.',
    doRules: ['Use `media` variant (dark glass blur) over photography.', 'Use tabular-nums for ratios, counts, and durations.'],
    doRulesKo: ['이미지·영상 위에는 다크 글래스(media) 배지를 쓰세요.', '비율·건수·시간 배지는 tabular-nums를 유지하세요.'],
    dontRules: ['Never stack > 2 chips on one media tile.', 'Never show "AI 생성 표시" badges or fake "01 · HOT FILM" numbering.'],
    dontRulesKo: ['미디어 타일 하나에 칩을 3개 이상 겹치지 마세요.', '"AI 생성 표시" 배지나 "01 · HOT" 장식 넘버링을 금지합니다.'],
    a11y: 'Minimum 4.5:1 text contrast on both soft and media dark-glass surfaces.',
  },
  {
    id: 'modal',
    name: 'Modal',
    source: '@/components/ui/modal',
    summary: 'Native <dialog> centered overlay (bottom sheet on <640px mobile) with 40×40 touch close button.',
    summaryKo: '모바일 하단 시트와 데스크톱 중앙 패널을 지원하는 네이티브 <dialog> 모달입니다(닫기 터치 영역 40×40px).',
    doRules: ['Use `magic` pink only on payment/generation Modals; use monochrome `primary` on generic confirm dialogs.', 'Preserve overscroll-behavior: contain.'],
    doRulesKo: ['결제/생성 전환 모달 CTA만 `magic`, 일반 확인 모달 버튼은 모노크롬 `primary`를 쓰세요.', '배경 스크롤 전파 방지(overscroll-behavior: contain)와 40×40px 닫기 버튼을 유지하세요.'],
    dontRules: ['Never stack two modals simultaneously.', 'Never hide close actions below 40px touch target on mobile.'],
    dontRulesKo: ['모달 위에 또 다른 모달을 겹쳐 띄우지 마세요.', '공유 URL이 필요한 독립 콘텐츠는 모달이 아닌 페이지로 만드세요.'],
    a11y: 'Native focus trap, 40×40 close target, Esc & backdrop close, aria-labelledby.',
  },
  {
    id: 'drawer',
    name: 'Drawer',
    source: '@/components/ui/drawer',
    summary: 'Slide-over contextual inspector (right edge on desktop, bottom sheet on mobile) with 40×40 close frame.',
    summaryKo: '우측 보조 작업 패널 및 모바일 바텀 시트(SEED 40×40 터치 타겟 준수) 드로어입니다.',
    doRules: ['Use monochrome `primary` for drawer Confirm / Apply buttons.', 'Animate with 280ms --ease-symmetric.'],
    doRulesKo: ['"선택 적용", "확인" 등 드로어 저장 액션은 모노크롬 `primary`를 쓰세요.', '에셋 보관함·필터 등 사용자가 직접 연 도구에만 280ms --ease-symmetric으로 여세요.'],
    dontRules: ['Never pin an unsolicited chat/activity rail beside Brand workspace tabs.'],
    dontRulesKo: ['브랜드 작업공간 탭 옆에 요청 없는 활동·대화 우측 레일을 고정하지 마세요.'],
    a11y: '40×40 close frame, Esc key close, scrollable interior region, visible focus return.',
  },
  {
    id: 'tabs',
    name: 'Tabs',
    source: '@/components/ui/tabs',
    summary: 'Segmented pill tracks and editorial underline switchers for in-place view switching.',
    summaryKo: '동일 맥락 내 뷰 전환을 위한 세그먼트 알약 및 언더라인 탭입니다.',
    doRules: ['Use segmented variant for mode/fit/filter toggles.', 'Support Left/Right arrow keyboard navigation.'],
    doRulesKo: ['모드·맞춤·필터 전환에는 segmented 스타일을 쓰세요.', '좌우 방향키 키보드 탐색을 지원하세요.'],
    dontRules: ['Never use solid #FF58AE fills for active tabs (active tab is high-contrast monochrome ink/white).'],
    dontRulesKo: ['활성 탭 배경에 #FF58AE 핑크 채움을 쓰지 마세요(활성 탭은 무채색 잉크/화이트 반전).'],
    a11y: 'role="tablist" / role="tab", aria-selected, ArrowLeft/ArrowRight navigation.',
  },
  {
    id: 'generative-loader',
    name: 'GenerativeLoader',
    source: '@/components/ui/generative-loader',
    summary: 'AI generation wait experience using source thumbnail latent blur, diagonal shimmer pass, and deterministic stage steps.',
    summaryKo: '단순 회색 박스 대신 원본 썸네일 Latent Blur + 미세 스캔 스윕 + 단계(얼굴 매핑 → 영상 렌더링)를 노출하는 생성 대기 UI입니다.',
    doRules: ['Pair blurred source preview with concise stage labels (`얼굴 매핑` -> `장면 합성` -> `영상 렌더링`).', 'Lock exact aspect ratio to guarantee CLS = 0.'],
    doRulesKo: ['생성 중에는 원본 포맷/셀카 썸네일의 Latent Blur 위에 단계 배지를 표시해 대기 불안을 줄이세요.', '렌더 완료될 프레임과 동일한 aspect-ratio를 유지하세요.'],
    dontRules: ['Never spin infinite generic purple/rainbow AI gradients.', 'Never show fake percentage bars or internal job IDs to customers.'],
    dontRulesKo: ['AI 느낌의 보라·무지개 그라데이션이나 가짜 % 게이지를 쓰지 마세요.', '내부 워커/파이프라인 식별자를 단계 라벨에 노출하지 마세요.'],
    a11y: 'role="status" + aria-live="polite", reducedMotion disables sweep animation immediately.',
  },
  {
    id: 'face-anchor',
    name: 'FaceAnchorSlot',
    source: '@/components/ui/face-anchor-slot',
    summary: 'Standardized 3-state face upload slot: empty hairline guide, registered active #FF58AE ring, and hover/focus replace-remove actions.',
    summaryKo: 'TWINGS 핵심 패턴인 내 얼굴 업로드 슬롯 3상태(미등록 가이드 / 등록 완료 핑크 링 / 교체·삭제 호버) 규격입니다.',
    doRules: ['Lock portrait focal framing to `50% 15%` inside the circular slot.', 'Keep pink `#FF58AE` strictly as the active verification ring when a face is bound.'],
    doRulesKo: ['등록 완료 상태에서는 원형 프레임(`50% 15%`) 외곽의 `#FF58AE` 활성 링으로 연결 상태를 알리세요.', '호버 및 키보드 포커스 시 즉시 `교체 / 삭제` 버튼을 노출하세요.'],
    dontRules: ['Never stretch non-square selfies or bury replace/delete controls inside a deep settings menu.'],
    dontRulesKo: ['세로 사진을 찌그러뜨리거나 교체·삭제 동선을 별도 설정 페이지에 숨기지 마세요.'],
    a11y: 'Keyboard focus-within reveals Replace/Remove actions; minimum 44px upload hit target.',
  },
  {
    id: 'compare-slider',
    name: 'MediaCompareSlider',
    source: '@/components/ui/media-compare-slider',
    summary: 'Tactile interactive Before/After wipe slider for evaluating lighting, skin preservation, and template results.',
    summaryKo: '드래그와 방향키로 원본(Before)과 AI 결과(After)의 피부·조명 보존을 즉시 대조하는 비교 슬라이더입니다.',
    doRules: ['Lock identical aspect ratios on Before/After layers and use dark-glass corner labels.', 'Support pointer drag + ArrowLeft/ArrowRight keyboard control.'],
    doRulesKo: ['Before와 After 이미지의 비율과 크롭 기준을 정확히 일치시키세요.', '포인터 드래그와 키보드 좌우 방향키(`role="slider"`)를 동시에 지원하세요.'],
    dontRules: ['Never distort or scale one layer differently from the other.', 'Never place bright opaque bars that obscure facial skin inspection.'],
    dontRulesKo: ['비교 두 프레임에 서로 다른 확대 비율이나 필터를 걸지 마세요.', '핸들이 너무 두꺼워 얼굴 중앙 디테일을 가리지 않게 1.5px 헤어라인을 유지하세요.'],
    a11y: 'role="slider" with aria-valuemin=0, aria-valuemax=100, aria-valuenow, 40×40px touch handle.',
  },
  {
    id: 'duration-slider',
    name: 'DurationSlider',
    source: '@/components/ui/duration-slider',
    summary: 'Continuous scrubbable duration track with milestone dots, clickable ticks, and compact popover trigger using monochrome track + #FF58AE scrubber.',
    summaryKo: '포인터 드래그·클릭·눈금 스냅·키보드 방향키로 영상 길이(2–45초 등)를 1초 단위로 세밀하게 조절하는 슬라이더입니다.',
    doRules: ['Display the current value in bold tabular-nums above a 36px-tall rounded scrub track.', 'Provide clickable milestone ticks and popover chip mode for compact composer docks.'],
    doRulesKo: ['트랙 위 헤더에 현재 초수를 굵은 tabular-nums로 표시하세요.', '대표 길이 눈금 클릭 스냅과 컴포저용 팝오버 칩 모드를 함께 활용하세요.'],
    dontRules: ['Never use neon lime/green track fills or transition: all.', 'Never force discrete grid chips when a continuous model duration range exists.'],
    dontRulesKo: ['네온 연두/라임 트랙 색이나 transition: all을 쓰지 마세요.', '연속 초수 범위를 다수의 고정 버튼 그리드로만 나열하지 마세요.'],
    a11y: 'role="slider" with aria-valuemin, aria-valuemax, aria-valuenow, Arrow/Page/Home/End keyboard steps, and Escape dialog dismissal.',
  },
];

export interface AspectLabPreset {
  id: '21:9' | '16:9' | '4:3' | '1:1' | '4:5' | '9:16';
  cssAspect: string;
  label: string;
  labelKo: string;
  useCase: string;
  useCaseKo: string;
  imageA: string;
  imageB: string;
  video: string;
  poster: string;
  dimensionsLabel: string;
}

export const MEDIA_LAB_PRESETS: ReadonlyArray<AspectLabPreset> = [
  {
    id: '21:9',
    cssAspect: '21 / 9',
    label: '21:9 (Cinematic)',
    labelKo: '21:9 (시네마틱)',
    useCase: 'Hero cinema banner & dramatic widescreen stills',
    useCaseKo: '시네마틱 히어로 배너 및 와이드 컷',
    imageA: '/reel/landing/v7/hero.jpg',
    imageB: '/reel/landing/cut-beads.webp',
    video: '/reel/preview-brands/dark-hero-master.mp4',
    poster: '/reel/preview-brands/dark-hero-master.jpg',
    dimensionsLabel: '1920×1080 → 21:9 crop',
  },
  {
    id: '16:9',
    cssAspect: '16 / 9',
    label: '16:9 (Widescreen / YouTube)',
    labelKo: '16:9 (와이드/유튜브)',
    useCase: 'Brand showcase films & YouTube horizontal deliverables',
    useCaseKo: '브랜드 쇼릴 및 유튜브 가로 마스터',
    imageA: '/reel/preview-brands/directing-stage-relight.jpg',
    imageB: '/reel/preview-brands/master-rose-ad.jpg',
    video: '/reel/preview-brands/master-rose-ad.mp4',
    poster: '/reel/preview-brands/master-rose-ad.jpg',
    dimensionsLabel: '1280×720 native 16:9',
  },
  {
    id: '4:3',
    cssAspect: '4 / 3',
    label: '4:3 (Editorial Frame)',
    labelKo: '4:3 (에디토리얼)',
    useCase: 'Campaign story covers & editorial film plates',
    useCaseKo: '캠페인 커버 및 에디토리얼 룩북',
    imageA: '/reel/preview-brands/reel-aquarium-4x3.jpg',
    imageB: '/reel/brands/city-fashion.jpg',
    video: '/reel/preview-brands/reel-aquarium-4x3.mp4',
    poster: '/reel/preview-brands/reel-aquarium-4x3.jpg',
    dimensionsLabel: '960×720 native 4:3',
  },
  {
    id: '1:1',
    cssAspect: '1 / 1',
    label: '1:1 (Square)',
    labelKo: '1:1 (정방형)',
    useCase: 'Product packshots, local-fix zoom stage & carousel tiles',
    useCaseKo: '제품 컷, 부분 수정 확대 뷰, 피드 카드',
    imageA: '/reel/preview-brands/mosaic-product.jpg',
    imageB: '/reel/landing/c-garment-ours.webp',
    video: '/reel/preview-brands/reel-tutu-16x9.mp4',
    poster: '/reel/preview-brands/reel-tutu-16x9.jpg',
    dimensionsLabel: '1254×1254 native 1:1',
  },
  {
    id: '4:5',
    cssAspect: '4 / 5',
    label: '4:5 (Feed / Portrait)',
    labelKo: '4:5 (피드/포트레이트)',
    useCase: 'TWINGS catalog portrait grid & Instagram feed',
    useCaseKo: 'TWINGS 카탈로그 카드 및 피드 표준',
    imageA: '/reel/brands/slot-1-subject-editorial.jpg',
    imageB: '/reel/preview-brands/mosaic-studio.jpg',
    video: '/reel/campaigns/retro-phone-01.mp4',
    poster: '/reel/campaigns/retro-phone-01.jpg',
    dimensionsLabel: '928×1152 native 4:5',
  },
  {
    id: '9:16',
    cssAspect: '9 / 16',
    label: '9:16 (Reels / Shorts)',
    labelKo: '9:16 (릴스/쇼츠)',
    useCase: 'Full-height Reels, TikTok & mobile hero reels',
    useCaseKo: '세로 릴스·쇼츠·틱톡 전용 마스터',
    imageA: '/reel/brands/studio-editorial-blue-1080p.jpg',
    imageB: '/reel/brands/house-runway-1080p.jpg',
    video: '/reel/preview-brands/reel-rain-9x16.mp4',
    poster: '/reel/brands/studio-rain-editorial-1080p.jpg',
    dimensionsLabel: '1080×1920 native 9:16',
  },
];

export interface CompareLabPreset {
  id: 'relight-16x9' | 'skin-4x5';
  title: string;
  titleKo: string;
  aspectRatio: string;
  beforeSrc: string;
  afterSrc: string;
  beforeLabel: string;
  afterLabel: string;
}

export const COMPARE_LAB_PRESETS: ReadonlyArray<CompareLabPreset> = [
  {
    id: 'relight-16x9',
    title: 'Key Relighting & Face Identity Lock (16:9)',
    titleKo: '조명 리라이팅 · 인물 보존 대조 (16:9)',
    aspectRatio: '16 / 9',
    beforeSrc: '/reel/preview-brands/directing-stage-base.jpg',
    afterSrc: '/reel/preview-brands/directing-stage-relight.jpg',
    beforeLabel: '원본 스틸 (Before)',
    afterLabel: 'AI 디렉팅 결과 (After)',
  },
  {
    id: 'skin-4x5',
    title: 'Natural Skin Texture Lock (4:5)',
    titleKo: '피부 질감 · 원본 얼굴 매핑 대조 (4:5)',
    aspectRatio: '4 / 5',
    beforeSrc: '/reel/landing/c-skin-raw.webp',
    afterSrc: '/reel/landing/c-skin-ours.webp',
    beforeLabel: '보정 전 (Before)',
    afterLabel: '피부 보존 결과 (After)',
  },
];

function resolveTokenValue(raw: unknown, depth = 0): string {
  const str = typeof raw === 'object' && raw !== null && '$value' in raw
    ? String((raw as { $value: unknown }).$value)
    : String(raw ?? '');
  if (depth > 4) return str;
  const match = /^\{([^}]+)\}$/.exec(str.trim());
  if (!match) return str;
  let cur: unknown = rawTokens;
  for (const part of match[1]!.split('.')) {
    if (cur && typeof cur === 'object' && part in cur) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return str;
    }
  }
  return resolveTokenValue(cur, depth + 1);
}

export function getThemeCssVars(theme: DesignTheme, density: DesignDensity = 'default'): CSSProperties {
  const s = rawTokens.semantic[theme];
  const d = rawTokens.semantic.density[density];
  const m = rawTokens.primitive.motion;
  const r = rawTokens.primitive.radius;
  const v = resolveTokenValue;
  const vars: Record<string, string> = {
    '--ds-bg-canvas': v(s.bg.canvas),
    '--ds-bg-surface': v(s.bg.surface),
    '--ds-bg-surface-hover': v(theme === 'light' ? rawTokens.semantic.light.bg.surfaceHover : rawTokens.semantic.dark.bg.washHover),
    '--ds-bg-elevated': v(s.bg.elevated),
    '--ds-bg-wash': v(theme === 'dark' ? rawTokens.semantic.dark.bg.wash : rawTokens.semantic.light.bg.surface),
    '--ds-bg-glass': v(s.bg.glass),
    '--ds-text-primary': v(s.text.primary),
    '--ds-text-body': v(s.text.body),
    '--ds-text-secondary': v(s.text.secondary),
    '--ds-text-muted': v(s.text.muted),
    '--ds-text-inverse': v(s.text.inverse),
    '--ds-border-subtle': v(s.border.subtle),
    '--ds-border-hover': v(s.border.hover),
    '--ds-border-strong': v(theme === 'light' ? rawTokens.semantic.light.border.strong : rawTokens.semantic.dark.border.hover),
    '--ds-action-solid': v(s.action.solid),
    '--ds-action-solid-hover': v(s.action.solidHover),
    '--ds-action-solid-text': v(s.action.solidText),
    '--ds-accent-cta': v(s.accent.cta),
    '--ds-accent-cta-hover': v(s.accent.ctaHover),
    '--ds-accent-cta-active': v(s.accent.ctaActive),
    '--ds-accent-cta-text': v(s.accent.ctaText),
    '--ds-accent-link': v(s.accent.link),
    '--ds-accent-soft': v(s.accent.soft),
    '--ds-accent-soft-text': v(s.accent.softText),
    '--ds-accent-focus': v(s.accent.focusRing),
    '--ds-status-danger': v(s.status.danger),
    '--ds-status-danger-soft': v(s.status.dangerSoft),
    '--ds-status-warning': v(s.status.warning),
    '--ds-status-warning-soft': v(s.status.warningSoft),
    '--ds-status-success': v(s.status.success),
    '--ds-status-success-soft': v(s.status.successSoft),
    '--ds-elev-sm': v(s.elevation.sm),
    '--ds-elev-md': v(s.elevation.md),
    '--ds-elev-float': v(s.elevation.float),
    '--ds-inset-top': v(s.elevation.insetTop),
    '--ds-media-scrim': v(s.media.scrim),
    '--ds-media-foot-shade': v(s.media.footShade),
    '--ds-media-scrim-eased': v(s.media.scrimEased),
    '--ds-media-chip-bg': v(s.media.chipBg),
    '--ds-media-chip-ink': v(s.media.chipInk),
    '--ds-radius-xs': r.xs.$value,
    '--ds-radius-sm': r.sm.$value,
    '--ds-radius-md': r.md.$value,
    '--ds-radius-lg': r.lg.$value,
    '--ds-radius-xl': r.xl.$value,
    '--ds-radius-pill': r.pill.$value,
    '--ds-dur-press': m.duration.press.$value,
    '--ds-dur-fast': m.duration.fast.$value,
    '--ds-dur-base': m.duration.base.$value,
    '--ds-dur-slow': m.duration.slow.$value,
    '--ds-dur-scan': m.duration.scan.$value,
    '--ds-ease-editorial': `cubic-bezier(${m.easing.editorial.$value.join(', ')})`,
    '--ds-ease-tactile': `cubic-bezier(${m.easing.tactile.$value.join(', ')})`,
    '--ds-ease-symmetric': `cubic-bezier(${m.easing.symmetric.$value.join(', ')})`,
    '--ds-ctrl-sm': d.controlHeightSm,
    '--ds-ctrl-md': d.controlHeightMd,
    '--ds-ctrl-lg': d.controlHeightLg,
    '--ds-card-pad': d.cardPadding,
    '--ds-table-row-h': d.tableRowHeight,
    '--ds-table-cell-pad': d.tableCellPadding,
    '--ds-section-gap': d.sectionGap,
  };
  return vars as CSSProperties;
}

export const NEGATIVE_CONSTRAINTS: ReadonlyArray<{
  id: string;
  rule: string;
  ruleKo: string;
  bad: string;
  good: string;
}> = [
  {
    id: 'chromeless-diet',
    rule: 'Chromeless Media-First & Zero Box-in-Box Nesting',
    ruleKo: '크롬리스 미디어 중심 · 3중 박스(Box-in-Box) 중첩 금지',
    bad: 'Outer bordered card -> Section card -> Bordered preview box',
    good: 'Zero card chrome on media + breathing room & hairline dividers',
  },
  {
    id: 'pink-magic-only',
    rule: 'Pink (#FF58AE) Exclusively on Magic Creation/Checkout Actions',
    ruleKo: '핑크(#FF58AE)는 매직 생성/결제 액션과 Face-Anchor 링에만 독점 배치',
    bad: 'Pink Confirm, Apply, Save, Toggle, or Filter buttons',
    good: '#09090B/#EFEFF1 Monochrome for UI Confirm; #FF58AE only for Magic Actions',
  },
  {
    id: 'no-glow',
    rule: 'Zero Colored Shadows or Neon Glow',
    ruleKo: '외곽 네온 글로우 · 유색 그림자 금지',
    bad: 'box-shadow: 0 4px 14px rgba(255, 88, 174, 0.39)',
    good: 'box-shadow: none + hover #FF389F solid shift + tactile scale(0.985)',
  },
  {
    id: 'cta-contrast',
    rule: 'Never Place #FFFFFF Text on #FF58AE',
    ruleKo: '#FF58AE 위 순백색(#FFFFFF) 글자 금지',
    bad: '#FFFFFF on #FF58AE (2.89:1 WCAG FAIL)',
    good: '#09090B on #FF58AE (6.88:1 WCAG AA)',
  },
  {
    id: 'pink-budget',
    rule: 'Pink Area <= 5% & Max 1 Magic CTA/Viewport',
    ruleKo: '핑크 5% 상한 · 뷰포트당 매직 CTA 1개 제한',
    bad: 'Pink KPI numbers, eyebrows, badges, and 3 CTAs',
    good: 'Neutral #EFEFF1/#09090B UI chrome; pink only on 1 Magic CTA + focus',
  },
  {
    id: 'dark-purity',
    rule: 'No Pure #000000 Canvas or #FFFFFF Body in Dark Mode',
    ruleKo: '다크모드 순수 블랙(#000000) · 순백(#FFFFFF) 본문 금지',
    bad: 'background: #000000; color: #FFFFFF',
    good: 'Canvas #08080A -> #101013 -> #17171C, Ink #EFEFF1',
  },
  {
    id: 'aa-muted',
    rule: 'AA-Calibrated Muted Neutrals (v2.1)',
    ruleKo: 'AA 기준 미달 회색(#71717A / white 42%) 금지',
    bad: '#71717A on #F4F4F5 (4.40:1) · white/42% (4.02:1)',
    good: '#63636B (5.51:1 on #F6F6F7) · white/52% (5.61:1)',
  },
  {
    id: 'no-transition-all',
    rule: 'No `transition: all` & Strict 120 / 160 / 280 / 520ms',
    ruleKo: 'transition: all 금지 · 120 / 160 / 280 / 520ms만 허용',
    bad: 'transition: all 350ms ease',
    good: 'transform 120ms tactile (0.985) + color/border 160/280/520ms expo-out',
  },
  {
    id: 'no-legacy-chrome',
    rule: 'No Legacy Blue/Red Drift in New UI Chrome',
    ruleKo: '신규 UI 크롬에 구형 블루·빨강·파스텔 블루 금지',
    bad: '#0033FF, #3875C5, #E8EFF7, #ED1E1E, #0000EE',
    good: 'tokens.json v2.1 Monochrome + #FF58AE Magic CTA only',
  },
  {
    id: 'no-ai-slop',
    rule: 'No Emojis, Circled Numerals, or Internal Jargon',
    ruleKo: '장식 이모지·원문자·내부 용어(Slack, RECIPE V2) 금지',
    bad: '01 · HOT FILM · Slack 알림 · AI 생성 표시',
    good: 'Clean Pretendard copy · 5초 · 4:5 · tabular-nums',
  },
];
