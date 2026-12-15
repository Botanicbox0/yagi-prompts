'use client';

import { useState } from 'react';

interface TokenSwatch {
  name: string;
  hex: string;
  usage: string;
  surface: 'light' | 'dark' | 'accent';
}

const DESIGN_TOKENS: TokenSwatch[] = [
  { name: 'Paper White', hex: '#FFFFFF', usage: '개인 탐색 · 템플릿 상세 · 블로그 읽기 기본 배경', surface: 'light' },
  { name: 'Soft Stone', hex: '#F6F6F7', usage: '크레딧 카드 · 필터 칩 · 보조 서피스', surface: 'light' },
  { name: 'Ink Black', hex: '#09090B', usage: '주 헤드라인 · 고대비 텍스트 · 솔리드 버튼', surface: 'dark' },
  { name: 'Obsidian Base', hex: '#08080A', usage: 'Twing Studio · 내 프로필 · LOOM 워크벤치 배경', surface: 'dark' },
  { name: 'Obsidian Surface', hex: '#101013', usage: '다크 카드 · 프롬프트 컴포저 · 좌측 레일', surface: 'dark' },
  { name: 'Obsidian Elevated', hex: '#17171C', usage: '호버 상태 · 칩 · 보조 패널', surface: 'dark' },
  { name: 'TWINGS Pink', hex: '#FF58AE', usage: '개인 사이드 단일 주 CTA(만들기/확정) · 잉크는 #09090B', surface: 'accent' },
  { name: 'Brand Blue', hex: '#3875C5', usage: 'brand.twings.app 단일 브랜드 악센트 (텍스트 #3063A7)', surface: 'accent' },
];

interface ComponentSpecimen {
  id: string;
  name: string;
  importPath: string;
  jsx: string;
}

const COMPONENT_SPECIMENS: ComponentSpecimen[] = [
  {
    id: 'primary-cta',
    name: '개인 주 CTA 버튼 (Pink + Ink)',
    importPath: 'components/ui/button.tsx',
    jsx: `<button className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-bold text-[#09090B] hover:bg-[#FF389F]">내 얼굴로 만들기</button>`,
  },
  {
    id: 'credit-card',
    name: '템플릿 크레딧 런처 카드',
    importPath: 'components/prompts/make-launcher.tsx',
    jsx: `<div className="rounded-[20px] bg-[#F6F6F7] p-6"><p className="text-2xl font-bold text-[#09090B]">173크레딧</p><p className="mt-1 text-xs text-[#52525B]">11초 · 9:16 · 720p · 1080p</p></div>`,
  },
  {
    id: 'dark-composer',
    name: 'Twing Studio 옵시디언 프롬프트 독',
    importPath: 'components/freestyle/freestyle-studio.tsx',
    jsx: `<div className="rounded-2xl border border-white/[0.1] bg-[#101013] p-4 text-[#EFEFF1]">Create Exceptional Quality, with Minimum Effort</div>`,
  },
  {
    id: 'auto-mask-chip',
    name: '의상 얼굴 자동 마스킹 배지',
    importPath: 'lib/freestyle/fashion-mask.ts',
    jsx: `<span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-700">얼굴 감지됨 · 회색 마스킹 자동 적용</span>`,
  },
];

interface PillarAuditItem {
  pillar: string;
  finding: string;
  improvement: string;
  studySlug: string;
  studyTitle: string;
}

const UX_AUDIT_ITEMS: PillarAuditItem[] = [
  {
    pillar: '1. 템플릿 그대로 쓰기 + 내 방식 커스텀',
    finding: '일부 템플릿(fashion-show-arrival)에서 만드는 법이 Make 카드 위로 밀려나고, 의상/체형/호명 이름 커스텀 진입이 숨겨져 있음.',
    improvement: 'Make 카드 최상단 고정 + fashion-show-arrival HappyWan/호명 이름 반영 완료. 의상 자동 회색 마스킹·체형 요청 UI는 4시안 스터디 준비.',
    studySlug: 'template-customizer-make',
    studyTitle: '템플릿 커스텀 만들기 4시안 열기 →',
  },
  {
    pillar: '2. SOTA 블로그 글쓰기 & 템플릿 연동',
    finding: '기존 제작 노트 화면은 입력 폼 느낌이 강해 Substack·네이버 블로그 같은 글쓰기 몰입감과 하단 AI/MCP 공저 흐름이 부족함.',
    improvement: '큰 Add cover 드래그 영역 + 몰입형 에디터 + 하단 접히는 AI/MCP 챗 + 글 하단 템플릿 바로 만들기 카드 4시안 구성.',
    studySlug: 'blog-sota-editor',
    studyTitle: '블로그 에디터 4시안 열기 →',
  },
  {
    pillar: '3. Twing Studio 레퍼런스 기반 AI 제작',
    finding: '기존 스튜디오는 80% 수익 배너와 복잡한 우측 설정 기둥이 먼저 보여 전문 AI 미디어 제작 공간 감도가 떨어짐.',
    improvement: '옵시디언 다크 캔버스 + HappyWan 기본/Seedance 선택 + 만능 파일 첨부 + A2UI 의상 마스킹 분기 + 하단 Recreate/프로젝트 v1→v2 탭 4시안.',
    studySlug: 'twing-studio-composer',
    studyTitle: 'Twing Studio 4시안 열기 →',
  },
  {
    pillar: '4. 메이커 템플릿 초고속 등록 & 사후 QC',
    finding: '등록 단계의 설명 텍스트와 필드가 과다해 처음 올리는 메이커가 무엇부터 채워야 할지 망설이게 됨.',
    improvement: '좌측 미니멀 AI 챗(이미지/영상 질문·200MB 파일 첨부) + 우측 동일 규격 3카드(완성본·포스터·제목) + 즉시 공개 후 자동 QC 4시안.',
    studySlug: 'maker-fast-publish',
    studyTitle: '메이커 등록 4시안 열기 →',
  },
  {
    pillar: '5. LOOM 기반 전체 화면 QC & 코드 효율화',
    finding: 'OpenPencil은 정적 캡처라 컴포넌트 선택·복붙이 안 되고 225MB 동기화가 무거움.',
    improvement: 'LOOM에 146개 화면 라이브 뷰·DOM 컴포넌트 복붙·핀 코멘트·디자인 시스템을 통합하고, lint:fast AST 가드레일과 PGlite 풀링(<5분)으로 속도를 고정.',
    studySlug: 'video-discovery-bar',
    studyTitle: '탐색 바 4시안 스터디 보기 →',
  },
];

export function SystemEfficiencyPanel() {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      setCopiedId(null);
    }
  };

  return (
    <section data-loom-system-efficiency className="space-y-6">
      {/* Code Efficiency Scorecard (referencing db41ca8b PR #516/#518/#520) */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#101013] p-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-emerald-400">
              SYSTEM EFFICIENCY & AST GUARDRAILS (PR #516 · #518 · #520)
            </p>
            <h2 className="mt-1 text-lg font-bold text-white">코드 효율성 · 자동 검증 가드레일 현황</h2>
          </div>
          <code className="rounded-full border border-white/[0.1] bg-[#08080A] px-3 py-1 font-mono text-[11px] text-[#D4D4D8]">
            npm run lint:fast
          </code>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#08080A] p-4">
            <p className="text-[11px] text-[#A1A1AA]">전체 Vitest 스위트 속도</p>
            <p className="mt-1 text-2xl font-bold text-emerald-300">4분 54초</p>
            <p className="mt-1 text-[11px] text-[#71717A]">PGlite 스냅샷 풀링 적용 (기존 16분 21초 → 70% 단축)</p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-[#08080A] p-4">
            <p className="text-[11px] text-[#A1A1AA]">정적 가드레일 검사</p>
            <p className="mt-1 text-2xl font-bold text-white">&lt; 3초</p>
            <p className="mt-1 text-[11px] text-[#71717A]">AST 기반 내부 용어·구 팔레트·비밀키·표면 경계 자동 차단</p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-[#08080A] p-4">
            <p className="text-[11px] text-[#A1A1AA]">운영 프로덕션 번들 영향</p>
            <p className="mt-1 text-2xl font-bold text-[#FF8DC7]">0 KB</p>
            <p className="mt-1 text-[11px] text-[#71717A]">/loom 라우트·API는 운영 환경에서 404 격리 (고객 번들 무유입)</p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-[#08080A] p-4">
            <p className="text-[11px] text-[#A1A1AA]">GitHub CI 게이트</p>
            <p className="mt-1 text-2xl font-bold text-sky-300">11 / 11</p>
            <p className="mt-1 text-[11px] text-[#71717A]">타입·정적 가드레일·단위테스트·로컬 빌드·익명 스윕 자동 통과</p>
          </div>
        </div>
      </div>

      {/* Proactive 5-Pillar UX Audit linked to 4-variant LOOM Studies */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#101013] p-6">
        <div className="mb-4">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#FF58AE]">
            PROACTIVE UX AUDIT · 5 FOUNDER PILLARS
          </p>
          <h2 className="mt-1 text-lg font-bold text-white">핵심 5대 제품 축 UX 진단 & 바로 고르는 4시안 연결</h2>
        </div>
        <div className="space-y-2.5">
          {UX_AUDIT_ITEMS.map((item) => (
            <div
              key={item.pillar}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#08080A] p-4"
            >
              <div className="max-w-3xl space-y-1">
                <h3 className="text-sm font-bold text-white">{item.pillar}</h3>
                <p className="text-xs text-[#A1A1AA]">
                  <strong className="text-rose-300">아쉬운 점:</strong> {item.finding}
                </p>
                <p className="text-xs text-[#D4D4D8]">
                  <strong className="text-emerald-300">개선 조치:</strong> {item.improvement}
                </p>
              </div>
              <a
                href={`/loom/${item.studySlug}`}
                className="shrink-0 rounded-full border border-[#FF58AE]/50 bg-[#FF58AE]/15 px-4 py-2 text-xs font-bold text-[#FFD4EB] hover:bg-[#FF58AE] hover:text-[#09090B]"
              >
                {item.studyTitle}
              </a>
            </div>
          ))}
        </div>
      </div>

      {/* Interactive Design System v2.4 Tokens & Copyable Components (Replaces OpenPencil DS Board) */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/[0.08] bg-[#101013] p-6">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">DESIGN SYSTEM v2.4 · TOKENS</p>
          <h3 className="mt-1 text-base font-bold text-white">색상 토큰 (클릭해 HEX 바로 복사)</h3>
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {DESIGN_TOKENS.map((swatch) => (
              <button
                key={swatch.name}
                type="button"
                onClick={() => void copy(swatch.name, swatch.hex)}
                className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#08080A] p-3 text-left transition-colors hover:border-[#FF58AE]/60"
              >
                <span
                  className="h-9 w-9 shrink-0 rounded-lg border border-white/15"
                  style={{ backgroundColor: swatch.hex }}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2 text-xs font-bold text-white">
                    <span className="truncate">{swatch.name}</span>
                    <span className="font-mono text-[10px] text-[#FF8DC7]">
                      {copiedId === swatch.name ? '복사됨 ✓' : swatch.hex}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] text-[#A1A1AA]">{swatch.usage}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-[#101013] p-6">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">LIVE COMPONENTS · 1-CLICK COPY</p>
          <h3 className="mt-1 text-base font-bold text-white">실제 코드 컴포넌트 (JSX 복붙)</h3>
          <div className="mt-4 space-y-2.5">
            {COMPONENT_SPECIMENS.map((spec) => (
              <div key={spec.id} className="rounded-xl border border-white/[0.08] bg-[#08080A] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-white">{spec.name}</p>
                    <p className="font-mono text-[10px] text-[#71717A]">{spec.importPath}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copy(spec.id, spec.jsx)}
                    className="rounded-full bg-white px-3 py-1 text-[10px] font-bold text-[#09090B] hover:bg-zinc-200"
                  >
                    {copiedId === spec.id ? '복사됨 ✓' : 'JSX 복사'}
                  </button>
                </div>
                <pre className="mt-2 overflow-x-auto rounded-lg bg-[#101013] p-2 font-mono text-[10px] text-[#D4D4D8]">
                  {spec.jsx}
                </pre>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
