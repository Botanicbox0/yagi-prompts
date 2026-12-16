import type { LoomStudyMeta } from '@/lib/loom/types';
import { STUDY_FIXTURE } from './fixture';

export const STUDY_META: LoomStudyMeta = {
  slug: 'pricing-subscription-conversion',
  title: '월간 크레딧 구독 요금제 & 정기결제 체크아웃 4시안 (/ko/pricing → /billing/subscription)',
  screenId: 'consumer-pricing',
  targetFile: 'app/(marketing)/[locale]/pricing/page.tsx',
  samplePath: '/ko/pricing',
  surface: 'consumer',
  theme: 'light',
  brief:
    '단건 결제 상단 노출을 걷어내고 월간 통합 크레딧 구독을 중심에 세운 4가지 요금제·정기결제 경험. 스타터(4,900원 이미지 전용)를 하단 컴팩트 바로 내리는 안(A)과 과감히 폐기하고 3티어(크리에이터·프로·울트라)로 집중하는 안(B), 월 제작량 계산기 안(C), 옵시디언 시네마 멤버십 안(D)을 비교하며 상단 상태 탭으로 /billing/subscription 정기결제 동의·카드 등록 화면까지 함께 검증합니다.',
  createdAt: '2026-12-16',
  status: 'selected',
  selectedVariant: 'A',
  selectedDesktopVariant: 'A',
  selectedMobileVariant: 'A',
  selectionNote: "워딩은 좀 바꿔야겠다. A안 맘에 들긴 하는데, 가장 고품질의 AI 콘텐츠를 가장 쉽게 만들어보세요! 그리고 설명글에는 개인 콘텐츠부터 AI 화보, 반려동물과 커플 콘텐츠까지. Twings로 구독하고 손쉽게 만드세요!",
  states: STUDY_FIXTURE.states,
  variants: [
    {
      id: 'A',
      label: '3-Tier Flagship + Quiet Starter Bar',
      engine: 'gemini',
      thesis: '영상+이미지 통합 3티어(크리에이터·프로·울트라)를 3열 히어로로 집중하고 스타터(4,900원·최대 61장)는 하단 1줄 엔트리 바로 분리 + 2컬럼 토스 정기결제 체크아웃',
      highlights: ['구독 3티어 시각 집중', '스타터는 하단 1줄로 격리', '체크아웃 헤더·요약 카드 완비'],
    },
    {
      id: 'B',
      label: 'Pure 3-Plan Unified (Starter 폐기안)',
      engine: 'gemini',
      thesis: '이미지 전용 스타터 플랜을 아예 폐기해 "영상 불가" 마찰 문구를 0으로 없애고, 모든 플랜이 HappyWan 영상+2K 화보를 지원하는 순수 3티어 구성',
      highlights: ['스타터 폐기 시뮬레이션', '티어별 실제 결과 프리뷰 썸네일', '초간결 1카드 정기결제'],
    },
    {
      id: 'C',
      label: 'Interactive Volume & Unit-Cost Calculator',
      engine: 'claude',
      thesis: '한 달에 만들고 싶은 릴스 편수를 고르면 최적 플랜과 10초 720p 편당 체감 단가를 자동 계산해 주는 설득형 요금제',
      highlights: ['월 목표 편수 인터랙티브 추천', '편당 1,833~1,915원 투명 환산', '인라인 환불·해지 안심 스트립'],
    },
    {
      id: 'D',
      label: 'Obsidian Cinema Membership Stage',
      engine: 'astra-6.3',
      thesis: '새 메인 히어로·Twing Studio와 통일된 옵시디언 다크 캔버스 위에 9:16 라이브 리얼리티와 멤버십 티어를 올린 하이엔드 멤버십 뷰',
      highlights: ['옵시디언 다크 톤 일관성', '히어로 라이브 릴스 연동', '다크 글래스 토스 빌링 요약'],
    },
  ],
};
