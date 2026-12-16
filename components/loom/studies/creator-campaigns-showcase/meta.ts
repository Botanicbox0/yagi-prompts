import type { LoomStudyMeta } from '@/lib/loom/types';
import { STUDY_FIXTURE } from './fixture';

export const STUDY_META: LoomStudyMeta = {
  slug: 'creator-campaigns-showcase',
  title: '크리에이터 캠페인 허브 (/ko/campaigns) — 내 사진 1장 브랜드 협업 쇼케이스 4시안',
  screenId: 'consumer-campaigns',
  targetFile: 'app/(marketing)/[locale]/campaigns/page.tsx',
  samplePath: '/ko/campaigns',
  surface: 'consumer',
  theme: 'light',
  brief:
    'Magnific Illusion의 즉각적 입력→변환 시각화와 Brandazine의 투명한 크리에이터 캠페인 브리프 구조를 결합해, /ko/campaigns에서 "내 사진 1장으로 배송·촬영 없이 멋진 브랜드 캠페인에 참여하고 정산받는다"는 작동 방식을 3초 만에 이해시키는 4시안.',
  createdAt: '2026-12-16',
  status: 'selected',
  selectedVariant: 'A',
  selectedDesktopVariant: 'A',
  selectedMobileVariant: 'A',
  selectionNote:
    'a안 좋다. 다만 yunseol얼굴을 넣고, 그리고 저 영상 만들기 위해 우리가 썼던 "C:\\Users\\User\\Downloads\\Image.png" 이 이미지로 변경해야함.그리고 아직 실제 live된 캠페인은 없어서 campaign은 알림 받는 기능만 켜놓으면 될듯. input얼굴에 실제 인플루언서 얼굴 넣으면 안됨. 그리고 택배 배송 대기, 스튜디오 촬영 0회 이런건 좀 빼줘. 미디어 적절하게 써줘. 전혀 관계없는 인물 사진이나 프레임 쓰지 말고. 사쿠란보 캠페인은 음악 홍보 캠페인이라고 하는게 좋을 듯 그리고.',
  states: STUDY_FIXTURE.states,
  variants: [
    {
      id: 'A',
      label: 'Illusion × Brandazine Hybrid',
      engine: 'gemini',
      thesis: '상단 [내 사진 + 브랜드 포맷 → 완성 릴스] 라이브 변환 스테이지 + 하단 투명 원고료·잔여 슬롯 카드',
      highlights: ['3초 만에 작동 방식 이해', '로그인 전 원고료·규격 공개', '모집 대기 시에도 예시 쇼케이스 유지'],
    },
    {
      id: 'B',
      label: 'Multi-Genre 9:16 Lookbook Wall',
      engine: 'gemini',
      thesis: '4개 장르 9:16 자동재생 룩북 벽으로 "내 사진으로 이런 캠페인까지 가능"을 시각으로 먼저 설득',
      highlights: ['셀카 칩 + 원고료 오버레이', '카드 클릭 시 인라인 참여 드로어', '모바일 2열 스캔 최적화'],
    },
    {
      id: 'C',
      label: 'Interactive 3-Step Walkthrough',
      engine: 'claude',
      thesis: 'Magnific Illusion형 3단계 클릭 스테이지 + 오픈 캠페인 vs 인플루언서 시딩 2트랙 레일',
      highlights: ['단계 클릭 시 우측 앱 화면 연동', '오픈 vs 3,000+ 시딩 명확 분리', 'AI 버추얼 멀티 계정 안내 내장'],
    },
    {
      id: 'D',
      label: 'Cinema Proof + Scannable Board',
      engine: 'astra-6.3',
      thesis: '다크 시네마 변환 히어로 + 허용 실적 스트립(영상 9편·200만 뷰+) + 필터형 캠페인 브리프 보드',
      highlights: ['실적 수치로 신뢰 즉시 확보', '카테고리 필터·시안 미리보기', '에디토리얼 매거진 밀도'],
    },
  ],
};
