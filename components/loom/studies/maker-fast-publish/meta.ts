import type { LoomStudyMeta } from '@/lib/loom/types';

export const STUDY_META: LoomStudyMeta = {
  slug: 'maker-fast-publish',
  title: '메이커 템플릿 초고속 등록 · 즉시 공개 (미니멀 챗 + 우측 3등분 카드)',
  screenId: 'app-creator-format-editor',
  targetFile: 'components/creator-platform/format-editor.tsx',
  samplePath: '/creators/workspace',
  surface: 'consumer',
  theme: 'light',
  brief:
    '복잡한 텍스트와 폼을 걷어낸 화이트 UI 메이커 등록 경험. 좌측은 "어떤 템플릿을 만들고 싶으신가요? [이미지] [영상]"으로 시작하는 만능 파일 첨부 AI 챗(영상 200MB·오디오·PDF·DOCX, GPT Image 2.6 & Nano Banana 3 의상 기본), 우측은 동일 규격 3카드(완성본 영상 · 메인 포스터 · 제목)와 즉시 공개(사후 자동 QC) 4시안.',
  createdAt: '2026-12-15T12:01:00Z',
  status: 'selected',
  selectedVariant: 'A',
  selectedDesktopVariant: 'A',
  selectedMobileVariant: 'A',
  selectionNote: "하단을 AI와 대화하며 템플릿을 정밀하게 구성하는 챗 경험으로 강화. 우측 제목 상단에 타겟 성별(여성/남성/둘 다) 3택 배치. 클라우드 엔진 샘플 생성→완성본 등록 및 Twing Studio 불러오기 연결.",
  states: [
    { id: 'start', label: '첫 진입 (이미지/영상 질문)' },
    { id: 'ready', label: '챗 구성 완료 + 즉시 공개 준비' },
  ],
  variants: [
    {
      id: 'A',
      label: '좌측 미니멀 챗 + 우측 동일 규격 3카드',
      engine: 'gemini',
      thesis: '대표 스케치에 가장 충실한 2컬럼 화이트 레이아웃: 챗 위 장식을 비우고 우측에 완성본·포스터·제목 3카드만 같은 크기로 정렬.',
      highlights: ['불필요한 설명 텍스트 90% 제거', '영상 200MB·오디오·PDF·DOCX 전부 첨부', '즉시 공개 · 사후 자동 QC 안내'],
    },
    {
      id: 'B',
      label: '챗 중심 단일 캔버스 + 상단 3슬롯 바',
      engine: 'gemini',
      thesis: '대화로 워크플로우를 만들며 완성본·포스터·제목이 상단 3칸 슬롯에 실시간으로 채워지는 초경량 흐름.',
      highlights: ['챗에서 만든 결과물을 완성본 슬롯으로 1클릭 전송', '모바일·태블릿에서 스크롤 최소', '첫 화면 집중도 최고'],
    },
    {
      id: 'C',
      label: 'A2UI 단계 카드 + 우측 스토어 라이브 프리뷰',
      engine: 'gemini',
      thesis: '챗 안에서 이미지/영상 · 의상(Nano Banana 3) · 엔진(HappyWan)을 버튼으로 고르고 우측에서 실제 고객 카드를 바로 확인.',
      highlights: ['프롬프트 없이도 레퍼런스만으로 템플릿화', '실제 스토어 카드 모양 실시간 프리뷰', '자동 QC 통과 조건 자동 체크'],
    },
    {
      id: 'D',
      label: '블로그·레퍼런스 원클릭 임포트 + 3타일 도크',
      engine: 'gemini',
      thesis: '내 블로그 글이나 기존 Twing Studio 작업물을 1클릭으로 불러와 3개 타일만 채우고 30초 만에 수익화 공개.',
      highlights: ['블로그 ↔ 템플릿 양방향 즉시 연결', '동일 크기 3타일 직관 업로드', '공개 후 사후 자동 QC 실패 시에만 자동 비공개'],
    },
  ],
};
