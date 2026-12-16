export interface CommunityPostItem {
  id: string;
  authorHandle: string;
  authorName: string;
  authorAvatar: string;
  publishedAt: string;
  readMinutes: number;
  title: string;
  excerpt: string;
  bodyHighlight: string;
  coverSrc: string;
  videoSrc: string;
  linkedTemplateTitle: string;
  linkedTemplateMeta: string;
  category: string;
}

export const STUDY_FIXTURE = {
  communityHeading: '커뮤니티',
  communityLede: 'AI 크리에이티브들의 제작 노트와 실제 템플릿을 한곳에서 읽고, 마음에 드는 장면은 바로 내 얼굴로 만들어 보세요.',
  makers: [
    {
      handle: 'yunseolfromseoul',
      name: '윤설',
      avatar: '/reel/campaigns/yunseol-face-ref.jpg',
      role: '공식 버추얼 크리에이티브',
      worksLabel: '템플릿 6 · 제작 노트 3',
    },
    {
      handle: 'twings_studio',
      name: 'TWINGS 에디토리얼',
      avatar: '/reel/landing/look-feather.webp',
      role: '오리지널 포맷 디렉팅',
      worksLabel: '템플릿 12 · 가이드 4',
    },
  ],
  posts: [
    {
      id: 'post-runway',
      authorHandle: 'yunseolfromseoul',
      authorName: '윤설',
      authorAvatar: '/reel/campaigns/yunseol-face-ref.jpg',
      publishedAt: '2026. 12. 16.',
      readMinutes: 3,
      title: '기자 플래시와 현장음까지 살린 나이트 패션쇼 릴스 연출법',
      excerpt:
        '어두운 야간 조명에서도 얼굴 피부 톤이 무너지지 않게 정면 사진과 스웨이드 코르셋 착장 컷을 분리 입력한 실제 제작 과정을 공유합니다.',
      bodyHighlight:
        '핵심은 정면 얼굴 앵커를 고정한 상태에서 카메라 플래시 타이밍과 현장 기자 음성을 음악 없이 자연스럽게 섞는 것입니다. 내 영문 이름을 입력하면 기자가 그 이름으로 호명합니다.',
      coverSrc: '/reel/brands/house-runway-1080p.jpg',
      videoSrc: '/reel/brands/house-runway-1080p.mp4',
      linkedTemplateTitle: '나이트 패션쇼 셀럽 등장',
      linkedTemplateMeta: '비디오 · 9:16 · 11초',
      category: '제작 노트',
    },
    {
      id: 'post-sakuranbo',
      authorHandle: 'yunseolfromseoul',
      authorName: '윤설',
      authorAvatar: '/reel/campaigns/yunseol-face-ref.jpg',
      publishedAt: '2026. 12. 15.',
      readMinutes: 4,
      title: '화이트 픽셀 체리 룸에서 찍은 사쿠란보 음악 홍보 숏폼 분해',
      excerpt:
        '화이트 톤 배경 레퍼런스와 비트 싱크 컷 구성을 어떻게 설계해 얼굴 일관성과 댄스 리듬을 동시에 잡았는지 정리했습니다.',
      bodyHighlight:
        '배경 세트 레퍼런스를 먼저 고정하고 얼굴 정면 컷을 얹으면, 과한 조명 번짐 없이 깔끔한 K-팝 뮤직비디오 톤이 안정적으로 유지됩니다.',
      coverSrc: '/reel/campaigns/sakuranbo-yunseol.jpg',
      videoSrc: '/reel/campaigns/sakuranbo-yunseol.mp4',
      linkedTemplateTitle: '사쿠란보 음악 홍보 캠페인',
      linkedTemplateMeta: '음악 홍보 · 16:9 · 15초',
      category: '음악 · 챌린지',
    },
    {
      id: 'post-editorial',
      authorHandle: 'twings_studio',
      authorName: 'TWINGS 에디토리얼',
      authorAvatar: '/reel/landing/look-feather.webp',
      publishedAt: '2026. 12. 14.',
      readMinutes: 2,
      title: '2K 5컷 화보 세트에서 의상 질감과 시선 호흡 맞추는 3가지 팁',
      excerpt:
        'Seedream 5.5와 Nano Banana 3로 한 번에 5장 화보 세트를 뽑을 때 구도 중복을 피하고 매거진 결을 맞추는 기준을 공개합니다.',
      bodyHighlight:
        '전신 컷을 함께 등록해 두면 클로즈업 2컷과 전신 3컷 사이의 체형·스타일링 연결이 훨씬 매끄럽게 이어집니다.',
      coverSrc: '/reel/brands/studio-editorial-blue-1080p.jpg',
      videoSrc: '/reel/brands/studio-editorial-blue-1080p.mp4',
      linkedTemplateTitle: '프렌치 블루 에디토리얼 화보',
      linkedTemplateMeta: '화보 세트 · 4:5 · 5장',
      category: '화보 디렉팅',
    },
  ] satisfies CommunityPostItem[],
  homeClosing: {
    steps: [
      { num: '01', title: '포맷 고르기', body: '트렌드 릴스, 2K 화보, Twing Studio 중 원하는 장면을 선택합니다.' },
      { num: '02', title: '정면 사진 1장', body: '한 번 저장해 둔 내 정면 얼굴과 선택 전신 컷을 바로 불러옵니다.' },
      { num: '03', title: '완성 · v2 수정', body: '완성본을 저장·공유하거나 Twing Studio에서 대화로 v2를 다듬습니다.' },
    ],
    studioCard: {
      eyebrow: 'TWING STUDIO & MAKER',
      title: '원하는 레퍼런스로 직접 만들고, 내 템플릿으로 수익화하세요',
      body: '참고 영상·의상·오디오를 올려 AI 디렉터와 대화하며 장면을 만들고, 완성된 포맷은 클릭 몇 번으로 공개 템플릿과 제작 노트로 발행할 수 있습니다.',
      video: '/reel/landing/v7/film-runway.mp4',
      poster: '/reel/landing/v7/film-runway.jpg',
    },
    campaignCard: {
      eyebrow: 'BRAND COLLABORATION',
      title: '내 사진으로 참여하는 브랜드 AI 콘텐츠 협업',
      body: '뷰티·패션·음악 홍보 캠페인 포맷을 미리 살펴보고, 새 유료 캠페인이 열릴 때 가장 먼저 알림을 받으세요.',
      video: '/reel/campaigns/beauty-rose.mp4',
      poster: '/reel/campaigns/beauty-rose.jpg',
    },
  },
  states: [
    { id: 'community-feed', label: '1. 커뮤니티 허브 · 제작 노트 + 바로 만들기 (/ko/blog)' },
    { id: 'home-closing', label: '2. 개인 홈 하단 비주얼 마감 (/ko 갤러리 하단)' },
    { id: 'day1-seed', label: '3. 출시 첫날 (초기 글 적은 상태 밀도 유지)' },
  ],
} as const;
