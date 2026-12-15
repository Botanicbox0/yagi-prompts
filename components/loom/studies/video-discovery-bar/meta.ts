import type { LoomStudyMeta } from '@/lib/loom/types';
import { STUDY_FIXTURE } from './fixture';

export const STUDY_META: LoomStudyMeta = {
  slug: 'video-discovery-bar',
  title: '영상 템플릿 탐색 바 · 카테고리 6종 시안 비교',
  screenId: 'consumer-video-catalog',
  targetFile: 'app/(marketing)/[locale]/video/page.tsx',
  samplePath: '/ko/video',
  surface: 'consumer',
  theme: 'light',
  brief:
    '초수 필터 대신 씨네마 / 커플 / 화보&뷰티 / 반려동물 / 유머 / 트렌드 6개 카테고리를 감도 높고 직관적으로 고르는 4가지 프론트 시안 비교.',
  createdAt: '2026-12-15',
  status: 'selected',
  selectedVariant: 'A',
  selectionNote: "A안",
  states: STUDY_FIXTURE.states,
  variants: [
    {
      id: 'A',
      label: 'Editorial Minimal',
      engine: 'gemini',
      thesis: '현재 SSOT 기반 — 연결형 세그먼트 트랙과 4:5 포트레이트 4열 벽으로 가장 조용하고 빠른 탐색',
      highlights: ['1줄 연결형 필터 트랙', '가격·엔진 숨김 유지', '즉각적인 카드 밀도'],
    },
    {
      id: 'B',
      label: 'Magazine Spotlight',
      engine: 'gemini',
      thesis: '상단 리드 스포트라이트 1편 + 언더라인 카테고리 내비로 매거진 첫인상 강화',
      highlights: ['첫 화면 시선 고정 리드 컷', '버튼 상자 없는 언더라인 카테고리', '모바일 1열 자연 전환'],
    },
    {
      id: 'C',
      label: 'Sticky Studio Rail',
      engine: 'claude',
      thesis: '좌측 슬림 카테고리 레일(실시간 건수 표시) + 우측 여백 넓은 작품 벽',
      highlights: ['스크롤해도 카테고리 즉시 전환', '카테고리별 건수 한눈에 파악', '긴 카탈로그 탐색 최적화'],
    },
    {
      id: 'D',
      label: 'Visual Mood Strip',
      engine: 'astra-6.3',
      thesis: '텍스트 칩 대신 썸네일이 붙은 비주얼 카테고리 스트립 + 클릭 즉시 퀵 프리뷰 드로어',
      highlights: ['글자 읽기 전에 무드로 즉시 인지', '페이지 이탈 없이 장면 퀵 프리뷰', 'Think outside the box 실험안'],
    },
  ],
};
