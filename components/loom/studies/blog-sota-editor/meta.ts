import type { LoomStudyMeta } from '@/lib/loom/types';

export const STUDY_META: LoomStudyMeta = {
  slug: 'blog-sota-editor',
  title: 'SOTA 블로그 에디터 (Add Cover · 하단 AI/MCP 공저 챗 · 템플릿 바로 연결)',
  screenId: 'app-creator-post-editor',
  targetFile: 'components/creator-platform/post-editor.tsx',
  samplePath: '/creators/workspace',
  surface: 'consumer',
  theme: 'light',
  brief:
    'Substack·네이버 블로그 감도의 쾌적한 글쓰기 캔버스 + 큼직한 Add cover 드래그 업로드 + 기본 열림·숨김 가능한 하단 AI/MCP 공저 챗 + 독자가 글 하단에서 바로 만들어보는 템플릿 연결 카드 4시안.',
  createdAt: '2026-12-15T12:03:00Z',
  status: 'selected',
  selectedVariant: 'B',
  selectedDesktopVariant: 'B',
  selectedMobileVariant: 'B',
  selectionNote: "B안 확정 (상단 직관 미디어·블록 삽입 바 + Add cover + 하단 고정·접기 가능 AI/MCP 공저 도킹 챗 + 연결 템플릿 카드).",
  states: [
    { id: 'draft', label: '새 글 쓰기 (Add cover)' },
    { id: 'writing', label: '작성 중 + 템플릿 연결' },
  ],
  variants: [
    {
      id: 'A',
      label: 'Substack 화이트 + 플로팅 AI 바',
      engine: 'gemini',
      thesis: 'Substack 특유의 여백 중심 에디토리얼 캔버스에 큰 Add cover 영역과 하단 플로팅 MCP/AI 챗을 얹은 미니멀 구조.',
      highlights: ['큰 Add cover 드래그 존', '하단 AI 챗 기본 열림·1클릭 숨김', '글 끝 템플릿 바로 만들기 카드'],
    },
    {
      id: 'B',
      label: '네이버 스마트에디터 감도 + 도킹 챗',
      engine: 'gemini',
      thesis: '한국 크리에이터에게 익숙한 상단 직관 서식·미디어 삽입 바 + 하단 고정 AI 공저 도크 조합.',
      highlights: ['사진·영상·인용·구분선 1클릭 삽입', 'AI 초안·윤문·템플릿 연결 원클릭 칩', '한국어 가독성 최적화'],
    },
    {
      id: 'C',
      label: '집중형 풀캔버스 + 슬래시 블록',
      engine: 'gemini',
      thesis: '제목·커버·본문 외 모든 장식을 걷어내고 "/" 명령과 하단 컴팩트 AI 코파일럿 바만 남긴 몰입형 에디터.',
      highlights: ['불필요한 사이드바 제로', '드래그앤드롭 미디어 블록', '모바일·태블릿 글쓰기 최강'],
    },
    {
      id: 'D',
      label: '에디터 + 우측 독자 뷰 실시간 프리뷰',
      engine: 'gemini',
      thesis: '좌측 작성 캔버스와 우측 "독자가 보게 될 글 + 연결 템플릿 카드" 실시간 미리보기를 나란히 제공.',
      highlights: ['발행 전 완성도 즉시 확인', '템플릿 전환율 설계에 유리', '모바일에서는 탭 전환 자동 대응'],
    },
  ],
};
