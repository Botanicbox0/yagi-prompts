import type { LoomStudyMeta } from '@/lib/loom/types';

export const STUDY_META: LoomStudyMeta = {
  slug: 'template-customizer-make',
  title: '템플릿 만들기 · 내 스타일 커스텀 (의상 자동 마스킹 · 체형 · 호명 이름)',
  screenId: 'consumer-template-detail',
  targetFile: 'components/twings/studio.tsx',
  samplePath: '/ko/t/sakuranbo-pixel-cherry-cube',
  surface: 'consumer',
  theme: 'light',
  brief:
    '템플릿을 원클릭 그대로 만들거나, 의상 사진 교체(타인 얼굴 자동 회색 마스킹)·오디오 첨부·자연어 체형 요청("키 170cm 글래머러스하게")·기자 호명 이름 입력을 자연스럽게 얹는 4가지 만들기 UI 비교.',
  createdAt: '2026-12-15T12:04:00Z',
  status: 'selected',
  selectedVariant: 'A',
  selectedDesktopVariant: 'A',
  selectedMobileVariant: 'A',
  selectionNote: "Desktop·Mobile 모두 A안(좌측/상단 자동재생 영상+초 단위 자유 구간 이동 시크바, 우측/하단 인라인 커스텀 카드). 체형·분위기 간단 요청을 추가 수정 요청 (선택)으로 변경, 우측 ! 호버 툴팁(과도한 수정 경고·AI 길이 조정 안내), 챗형 레퍼런스 파일/이미지/영상 첨부, AI 예상 길이·최종 크레딧 안내(모바일 확인 알림 포함).",
  states: [
    { id: 'as-is', label: '기본 원클릭' },
    { id: 'custom-outfit', label: '의상 교체(회색 마스킹)' },
    { id: 'custom-full', label: '의상·체형·호명 풀커스텀' },
  ],
  variants: [
    {
      id: 'A',
      label: '인라인 아코디언 커스텀',
      engine: 'gemini',
      thesis: '기본 크레딧·만들기 CTA를 1순위로 유지하고, 원할 때만 "내 스타일로 바꾸기" 서랍을 펼치는 최소 마찰 구조.',
      highlights: ['원클릭 사용자 방해 제로', '의상 업로드 시 회색 얼굴 마스킹 자동 표시', '모바일 1열 최적화'],
    },
    {
      id: 'B',
      label: '2탭 모드 스위치',
      engine: 'gemini',
      thesis: '"그대로 만들기"와 "내 방식 변형"을 상단 세그먼트 탭으로 명확히 분리해 커스텀 가능성을 첫 화면에서 바로 인지.',
      highlights: ['커스텀 기능 발견성 극대화', '원본 의상 → 마스킹된 내 의상 1:1 비교', '체형·오디오·호명 이름 깔끔한 스택'],
    },
    {
      id: 'C',
      label: '대화형 A2UI 칩 빌더',
      engine: 'gemini',
      thesis: '복잡한 폼 대신 "의상 바꾸기 · 체형 요청 · 오디오 · 호명 이름" 칩을 누르면 필요한 카드만 순서대로 열리는 대화형 흐름.',
      highlights: ['입력 부담 최소화', '선택한 옵션만 간결하게 표시', 'Twing Studio와 동일한 A2UI 문법'],
    },
    {
      id: 'D',
      label: '에디토리얼 스플릿 카드',
      engine: 'gemini',
      thesis: '좌측 9:16 릴스 포스터와 우측 비주얼 슬롯 타일(얼굴 · 마스킹 의상 · 사운드 · 요청)을 매거진 감도로 배치.',
      highlights: ['프리미엄 패션 매거진 감도', '슬롯별 교체 상태 한눈에 확인', '크레딧 변동 실시간 안내'],
    },
  ],
};
