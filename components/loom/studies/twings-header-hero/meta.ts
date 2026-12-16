import type { LoomStudyMeta } from '@/lib/loom/types';
import { STUDY_FIXTURE } from './fixture';

export const STUDY_META: LoomStudyMeta = {
  slug: 'twings-header-hero',
  title: 'TWINGS 상단 네비게이션 & 메인 히어로 헤더 4시안 (Magnific 레퍼런스 + 대표 코멘트 반영)',
  screenId: 'consumer-home',
  targetFile: 'components/audience/creator-home.tsx',
  samplePath: '/ko',
  surface: 'consumer',
  theme: 'light',
  brief:
    'Magnific 수준의 로고 비율·좌측 정렬 네비게이션을 적용하고, 대표 핀 코멘트("다음 장면의 주인공은 나." 한 줄 타이틀 + 소형 브랜드 협업 서브카피)를 가장 감도 높게 표현하는 4가지 헤더·히어로 시안.',
  createdAt: '2026-12-16',
  status: 'selected',
  selectedVariant: 'A',
  selectedDesktopVariant: 'A',
  selectedMobileVariant: 'A',
  selectionNote:
    '대표 핀 반영: "다음 장면의 주인공은 나." 한 줄 타이틀 + 소형 서브카피 + Magnific 좌측 정렬 네비게이션',
  states: STUDY_FIXTURE.states,
  variants: [
    {
      id: 'A',
      label: 'Magnific Obsidian Stage',
      engine: 'gemini',
      thesis: '다크 풀블리드 시네마 히어로 + 우측 인터랙티브 기능 레일(클릭·호버 시 실제 영상 전환)',
      highlights: ['좌측 정렬 20px 로고·네비', '한 줄 타이틀 + 우측 라이브 레일', '셀카 1장 → 완성 장면 즉시 증명'],
    },
    {
      id: 'B',
      label: 'Paper White Cinema Split',
      engine: 'gemini',
      thesis: 'Consumer White 에디토리얼 분할 + 우측 3열 9:16 라이브 필름 & 셀카 PIP 토글',
      highlights: ['화이트 갤러리 첫인상 유지', '원본 셀카 PIP 비교 토글', '브랜드 협업 펄스 칩'],
    },
    {
      id: 'C',
      label: 'Centered Atelier Switcher',
      engine: 'claude',
      thesis: '중앙 집중형 한 줄 마스트헤드 + 4탭 포맷 스위처로 스크롤 없이 핵심 가치 체감',
      highlights: ['Magnific 서브페이지형 간결함', '내 사진 + 포맷 → 결과 3초 이해', '모바일 1열 최강 밸런스'],
    },
    {
      id: 'D',
      label: 'Dual-Track Bento Masthead',
      engine: 'astra-6.3',
      thesis: '개인 제작과 브랜드 캠페인 협업을 하나의 라이브 벤토 스테이지로 엮은 투트랙 헤더',
      highlights: ['제작 ↔ 브랜드 협업 즉시 전환', '실제 캠페인 원고료·실적 카드', '고밀도 매거진 감도'],
    },
  ],
};
