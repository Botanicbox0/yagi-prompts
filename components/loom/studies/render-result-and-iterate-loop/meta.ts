import type { LoomStudyMeta } from '@/lib/loom/types';
import { STUDY_FIXTURE } from './fixture';

export const STUDY_META: LoomStudyMeta = {
  slug: 'render-result-and-iterate-loop',
  title: '완성 결과 · 대화형 v2 재편집 · 템플릿 수익화 & 보관함 4시안 (/renders/[id] · /renders)',
  screenId: 'app-render-detail',
  targetFile: 'app/(app)/renders/[id]/page.tsx',
  samplePath: '/renders',
  surface: 'consumer',
  theme: 'light',
  brief:
    '결과 화면 하단을 차지하던 5개 불만 라디오 폼을 조용한 신고 드로어로 접고, 완성된 v1 영상을 보며 바로 "수정이 필요하신가요? Twing Studio에서 대화로 v2 다듬기"와 "템플릿으로 올려 수익 만들기"로 이어지는 핵심 리텐션 루프 + 검은 필러박스 없는 원본 비율 /renders 보관함 4시안.',
  createdAt: '2026-12-16',
  status: 'selected',
  selectedVariant: 'A',
  selectedDesktopVariant: 'A',
  selectedMobileVariant: 'A',
  selectionNote: "좋은데 이거 템플릿화에 대한 부분에서 hover했을때 어떤 방식으로 동작하는지를 더 잘 볼 수 있게 되면 좋을 것 같은데! 지금 완전 직관적이라 좋긴함! 완성 결과랑 수정까지 할 수 있는 부분. D안은 근데 3단계 생성 대기 화면이랑 푸쉬 알림 페이지가 보이지 않네. 이거 왜 이런거지?",
  states: STUDY_FIXTURE.states,
  variants: [
    {
      id: 'A',
      label: 'Clean Screening Room + Inline v2 Prompt + Maker Bridge',
      engine: 'gemini',
      thesis: '좌측 원본 비율 무여백 플레이어 + 우측 다운로드·공유 + "수정이 필요하신가요?" 인라인 v2 대화창 + 템플릿 공개 브리지 + 접히는 품질 신고',
      highlights: ['불만 폼 접기·v2 대화창 전면화', '결과물→템플릿 수익화 브리지', '9:16/16:9/4:5 원본 비율 보관함'],
    },
    {
      id: 'B',
      label: 'Obsidian Theater & Version History',
      engine: 'gemini',
      thesis: 'Twing Studio와 동일한 옵시디언 다크 시사실 무드로 v1/v2 버전 전환과 프로젝트 보관함을 하나의 창작 경험으로 통합',
      highlights: ['Twing Studio 다크 일체감', 'v1 ↔ v2 버전 타임라인 칩', '다크 잠재 블러 대기 화면'],
    },
    {
      id: 'C',
      label: 'Viral Share Card Preview & 1-Tap Remix',
      engine: 'claude',
      thesis: '친구가 링크를 열었을 때 보이는 공유 카드 미리보기("나도 만들기" 바이럴 루프)와 1탭 의상·고화질 리믹스 칩을 전면 배치',
      highlights: ['바이럴 공유 카드 실시간 미리보기', '1탭 의상 교체·1080p 업그레이드', '대기 중 추천 포맷 탐색 레일'],
    },
    {
      id: 'D',
      label: 'Living Project Workbench Sheet',
      engine: 'astra-6.3',
      thesis: '결과물 하나하나를 살아있는 프로젝트로 다루어 입력 얼굴·레퍼런스·사용 크레딧·대화형 수정 도크를 한 시트에 정리',
      highlights: ['입력 얼굴·의상 레퍼런스 추적', '프로젝트 단위 v2 대화 이어가기', '보관함 즉시 필터·호버 액션'],
    },
  ],
};
