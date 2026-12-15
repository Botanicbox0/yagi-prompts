import type { LoomStudyMeta } from '@/lib/loom/types';

export const STUDY_META: LoomStudyMeta = {
  slug: 'twing-studio-composer',
  title: 'Twing Studio · 옵시디언 다크 AI 미디어 스튜디오 (HappyWan 기본 · A2UI · Recreate)',
  screenId: 'consumer-direct-studio',
  targetFile: 'components/freestyle/freestyle-studio.tsx',
  samplePath: '/ko/direct',
  surface: 'consumer',
  theme: 'dark',
  brief:
    '"Create Exceptional Quality, with Minimum Effort" 감도의 순수 블랙 AI 제작 스튜디오. 이미지/영상 선택(HappyWan 기본 · Seedance 2.5 선택), 만능 레퍼런스 첨부, A2UI 얼굴+의상 회색 마스킹 질문, 하단 Recreate / 내 프로젝트(v1→v2 대화 수정) 2탭, 조용한 하단 템플릿 수익화 연결 4시안.',
  createdAt: '2026-12-15T12:02:00Z',
  status: 'selected',
  selectedVariant: 'A',
  selectedDesktopVariant: 'A',
  selectedMobileVariant: 'A',
  selectionNote: "with Minimum Effort를 두 번째 줄로 내림. 이미지·영상 모두 AUTO(인물 최적 자동) 및 인물 표현 중심 설명이 포함된 수동 모델 선택, 컴포저 내 + Ref 타일과 Ratio·Resolution 팝오버(스크린샷 233530/233717 구조) 적용.",
  referenceImages: ["docs/design/loom-refs/twing-studio-composer-ref-1.png","docs/design/loom-refs/twing-studio-composer-ref-2.png"],
  states: [
    { id: 'empty', label: '초기 스튜디오 진입' },
    { id: 'a2ui-flow', label: '레퍼런스 첨부 + A2UI 의상 마스킹' },
    { id: 'v1-revise', label: 'v1 결과물 → v2 대화 수정' },
  ],
  variants: [
    {
      id: 'A',
      label: '시네마틱 센터 독 + 하단 Recreate 월',
      engine: 'gemini',
      thesis: '복잡한 우측 설정 기둥을 없애고 중앙 프롬프트 독 하나로 집중, 하단 2탭(Recreate / 내 프로젝트)으로 영감과 작업물을 순환.',
      highlights: ['옵시디언 #08080A 순수 다크', 'HappyWan 720p 기본 · Seedance 2.5 원클릭 전환', '수익화 안내는 생성 후 하단 한 줄로 절제'],
    },
    {
      id: 'B',
      label: '대화형 A2UI 프로젝트 스레드 (v1 → v2)',
      engine: 'gemini',
      thesis: '작업물 하나하나가 프로젝트가 되어, 영상 첨부 → 얼굴 선택 → 의상 자동 마스킹 → v1 생성 → v2 대화 수정을 타임라인으로 연결.',
      highlights: ['v1 결과물에서 바로 아쉬운 점 대화 수정', 'A2UI 단계별 선택 칩', '로컬 Claude·Codex MCP 연결 상태 배지'],
    },
    {
      id: 'C',
      label: '슈퍼컴퓨터 미니멀 커맨드 바',
      engine: 'gemini',
      thesis: '최소한의 UI 요소만 남긴 프롬프트 바에 영상·이미지·오디오·PDF 드롭 슬롯과 Recreate 카드를 초고밀도로 정렬.',
      highlights: ['초고속 진입 감도', '이미지(GPT 2.6 / Nano Banana 3) · 영상(HappyWan) 깔끔한 전환', '모바일 썸네일 카드 최적화'],
    },
    {
      id: 'D',
      label: '듀얼 스튜디오 (상단 생성 · 하단 Recreate & 수익화)',
      engine: 'gemini',
      thesis: '상단은 레퍼런스 칩 + 즉시 생성 캔버스, 하단은 커뮤니티 Recreate 쇼케이스와 완료 시 템플릿 공개 전환 바 배치.',
      highlights: ['커뮤니티 블로그 작품 원클릭 Recreate', '완성본 → 내 템플릿 공개 1클릭', '데스크톱 와이드 화면 활용 극대화'],
    },
  ],
};
