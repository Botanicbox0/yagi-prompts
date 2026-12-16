export interface HeroNavLinkItem {
  label: string;
  href: string;
  active?: boolean;
  isStudio?: boolean;
}

export interface HeroSceneItem {
  id: string;
  capability: string;
  tabLabel: string;
  title: string;
  tag: string;
  video: string;
  poster: string;
  selfie: string;
  creatorHandle: string;
  note: string;
  ctaLabel: string;
  mode: 'create' | 'campaign';
  rewardHint?: string;
}

export const STUDY_FIXTURE = {
  headline: '다음 장면의 주인공은 나.',
  subcopy:
    '고품질 AI 콘텐츠 제작이 쉬워집니다. Twings와 함께 만들고, 다양한 브랜드와 AI 콘텐츠 기반으로 협업하세요.',
  primaryCta: '내 사진으로 시작하기',
  secondaryCta: '브랜드 캠페인 보기',
  searchPlaceholder: '포맷 · 캠페인 검색',
  navLinks: [
    { label: '비디오', href: '/ko/video', active: true },
    { label: '이미지', href: '/ko/image' },
    { label: '캠페인', href: '/ko/campaigns' },
    { label: 'Twing Studio', href: '/ko/direct', isStudio: true },
    { label: '커뮤니티', href: '/ko/blog' },
    { label: '요금제', href: '/ko/pricing' },
  ] as readonly HeroNavLinkItem[],
  scenes: [
    {
      id: 'runway',
      capability: '트렌드 릴스 주인공 되기',
      tabLabel: '트렌드 비디오',
      title: '나이트 패션쇼 셀럽 등장',
      tag: '트렌드 릴스 · 9:16',
      video: '/reel/brands/house-runway-1080p.mp4',
      poster: '/reel/brands/house-runway-1080p.jpg',
      selfie: '/reel/campaigns/yunseol-face-ref.jpg',
      creatorHandle: '@yunseolfromseoul',
      note: '얼굴 사진 1장만 넣으면 카메라 워킹과 현장 사운드까지 내 버전으로 완성됩니다.',
      ctaLabel: '이 릴스 내 얼굴로 만들기',
      mode: 'create',
    },
    {
      id: 'challenge',
      capability: '음악 홍보 캠페인 참여하기',
      tabLabel: '음악 홍보',
      title: '사쿠란보 음악 홍보 캠페인',
      tag: '음악 홍보 캠페인 · 16:9',
      video: '/reel/campaigns/sakuranbo-yunseol.mp4',
      poster: '/reel/campaigns/sakuranbo-yunseol.jpg',
      selfie: '/reel/campaigns/yunseol-face-ref.jpg',
      creatorHandle: '@yunseolfromseoul',
      note: '음악 캠페인 콘셉트 무대에 내 얼굴을 자연스럽게 담아 홍보 숏폼을 완성할 수 있어요.',
      ctaLabel: '내 얼굴로 챌린지 만들기',
      mode: 'create',
    },
    {
      id: 'editorial',
      capability: '5컷 매거진 화보 찍기',
      tabLabel: '매거진 화보',
      title: '프렌치 블루 에디토리얼 화보',
      tag: '멀티샷 화보 · 4:5',
      video: '/reel/brands/studio-editorial-blue-1080p.mp4',
      poster: '/reel/brands/studio-editorial-blue-1080p.jpg',
      selfie: '/reel/campaigns/yunseol-face-ref.jpg',
      creatorHandle: '@yunseolfromseoul',
      note: '스튜디오 예약 없이 조명·질감·앵글이 통일된 고해상도 화보 세트를 한 번에 뽑습니다.',
      ctaLabel: '내 화보 세트 만들기',
      mode: 'create',
    },
    {
      id: 'campaign',
      capability: '브랜드 캠페인 협업하기',
      tabLabel: '브랜드 캠페인',
      title: '로즈 립글로스 뷰티 캠페인',
      tag: '브랜드 협업 예시 · 9:16',
      video: '/reel/campaigns/beauty-rose.mp4',
      poster: '/reel/campaigns/beauty-rose.jpg',
      selfie: '/reel/campaigns/yunseol-face-ref.jpg',
      creatorHandle: '@yunseolfromseoul',
      note: '내 사진 1장으로 브랜드 제품이 담긴 공식 캠페인 영상을 완성하고 협업에 참여할 수 있어요.',
      ctaLabel: '새 캠페인 오픈 알림 받기',
      mode: 'campaign',
      rewardHint: '협업 포맷 예시 · 오픈 알림 운영 중',
    },
    {
      id: 'studio',
      capability: 'Twing Studio에서 직접 연출',
      tabLabel: 'Twing Studio',
      title: '레퍼런스 기반 자유 연출',
      tag: 'Twing Studio · 자유 제작',
      video: '/reel/landing/entry-zip.mp4',
      poster: '/reel/landing/entry-zip.jpg',
      selfie: '/reel/campaigns/yunseol-face-ref.jpg',
      creatorHandle: '@yunseolfromseoul',
      note: '참고 영상·의상·오디오를 올리고 자연어로 대화하며 나만의 시네마틱 숏폼을 완성합니다.',
      ctaLabel: 'Twing Studio 열기',
      mode: 'create',
    },
  ] satisfies HeroSceneItem[],
  proofStrip: [
    '글로벌 AI 플랫폼 협업 검증',
    '캠페인 영상 9편',
    '누적 200만 뷰+',
    '파생 오가닉 콘텐츠 300건+',
  ],
  states: [
    { id: 'default', label: '로그아웃 기본' },
    { id: 'signed-in', label: '로그인 후 (토글 숨김)' },
    { id: 'campaign-focus', label: '브랜드 협업 장면 포커스' },
  ],
} as const;
