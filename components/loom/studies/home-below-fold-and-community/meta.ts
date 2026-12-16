import type { LoomStudyMeta } from '@/lib/loom/types';
import { STUDY_FIXTURE } from './fixture';

export const STUDY_META: LoomStudyMeta = {
  slug: 'home-below-fold-and-community',
  title: '커뮤니티 허브(글+템플릿 직결) & 개인 홈 하단 비주얼 마감 4시안 (/ko/blog · /ko 하단)',
  screenId: 'consumer-maker-blog-feed',
  targetFile: 'app/(marketing)/[locale]/blog/page.tsx',
  samplePath: '/ko/blog',
  surface: 'consumer',
  theme: 'light',
  brief:
    '출시 첫날 글 수가 적어도 비어 보이지 않게 Substack형 제작 노트와 "이 글의 포맷 내 얼굴로 바로 만들기" 플레이어 카드를 결합한 /ko/blog 커뮤니티 허브 4시안 + /ko 갤러리 하단의 텍스트 박스 4연속 나열을 실제 영상 벤토로 압축한 하단 마감 구성.',
  createdAt: '2026-12-16',
  status: 'selected',
  selectedVariant: 'A',
  selectedDesktopVariant: 'A',
  selectedMobileVariant: 'B',
  selectionNote: "줄 구분 깔끔하게 잘 되었는지 점검 최종으로 해줘. 워딩도 gemma4에게 맥락 주고 추천받아서 가장 가시적이고 자연스러운 버전을 너가 선택해줘. gemma에게 여러 버전 받아봐 워딩",
  states: STUDY_FIXTURE.states,
  variants: [
    {
      id: 'A',
      label: 'Substack Stream × Linked Format Card + Visual Home Duo',
      engine: 'gemini',
      thesis: 'Substack형 2컬럼 글 피드 카드 하단에 연결된 템플릿 바로 만들기 바를 내장하고, 홈 하단 4개 텍스트 박스를 2개의 영상 벤토 카드로 압축',
      highlights: ['글 카드 내 템플릿 1클릭 연결', '홈 하단 텍스트 박스 4→2 영상화', '출시 첫날 빈 느낌 방지 설계'],
    },
    {
      id: 'B',
      label: 'Cosmos Magazine Grid × Ultra-Clean Home Closure',
      engine: 'gemini',
      thesis: '이미지와 자동재생 영상이 먼저 눈에 들어오는 2열 매거진 커뮤니티 그리드 + 홈 하단을 초미니멀 3단계 비주얼 스트립으로 정리',
      highlights: ['시각 중심 2열 매거진 그리드', '글과 템플릿 작품 자연 혼합', '홈 하단 군더더기 제로'],
    },
    {
      id: 'C',
      label: 'Inline Expandable Reader & Creator Flywheel',
      engine: 'claude',
      thesis: '피드 안에서 글을 바로 펼쳐 제작 팁과 연결 템플릿을 페이지 이탈 없이 체험하는 Substack+인라인 리더 + 창작 플라이휠 홈 하단',
      highlights: ['페이지 이동 없는 인라인 글 펼치기', '글 읽다 바로 내 얼굴 만들기', '제작→변형→공개 3단계 연결'],
    },
    {
      id: 'D',
      label: 'Monochrome Editorial Chronicle & Spotlight',
      engine: 'astra-6.3',
      thesis: '대표 제작 노트 영상 리드 헤드라인 + 크리에이티브 스포트라이트 + 다크/라이트 대비가 뚜렷한 하이엔드 에디토리얼 커뮤니티',
      highlights: ['피처드 리드 영상 헤드라인', '크리에이티브 스포트라이트 레일', '에디토리얼 매거진 밀도'],
    },
  ],
};
