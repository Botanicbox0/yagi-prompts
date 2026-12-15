export interface StudyVideoCard {
  slug: string;
  title: string;
  category: 'cinema' | 'couple' | 'editorial-beauty' | 'pet' | 'humor' | 'trend';
  categoryLabel: string;
  duration: string;
  aspect: '9:16' | '4:5' | '16:9';
  isNew?: boolean;
  authorHandle?: string;
  poster: string;
}

export const STUDY_FIXTURE = {
  heading: '영상 템플릿',
  tabs: { video: '비디오', image: '이미지' },
  allLabel: '전체',
  newLabel: '새로 나온 것',
  countPattern: '{count}개 템플릿',
  resetLabel: '필터 초기화',
  emptyText: '이 조건에 맞는 템플릿이 아직 없어요.',
  tryCta: '이 장면으로 만들기',
  previewBadge: '시안 체험',
  categories: [
    { id: 'cinema', label: '씨네마', thumb: '/reel/brands/production-paris.jpg' },
    { id: 'couple', label: '커플', thumb: '/reel/campaigns/highteen.jpg' },
    { id: 'editorial-beauty', label: '화보&뷰티', thumb: '/reel/campaigns/beauty-rose.jpg' },
    { id: 'pet', label: '반려동물', thumb: '/reel/brands/tea-editorial.jpg' },
    { id: 'humor', label: '유머', thumb: '/reel/campaigns/retro-phone-01.jpg' },
    { id: 'trend', label: '트렌드', thumb: '/reel/brands/y2k-flip-phone.jpg' },
  ] as const,
  states: [
    { id: 'default', label: '기본 탐색' },
    { id: 'filtered', label: '카테고리 선택됨' },
    { id: 'empty', label: '결과 없음' },
  ] as const,
  cards: [
    {
      slug: 'city-fashion-montage',
      title: '시티 패션 몽타주',
      category: 'editorial-beauty',
      categoryLabel: '화보&뷰티',
      duration: '12초',
      aspect: '9:16',
      isNew: true,
      poster: '/reel/brands/city-fashion.jpg',
    },
    {
      slug: 'house-runway-arrival',
      title: '런웨이 프론트로 도착',
      category: 'editorial-beauty',
      categoryLabel: '화보&뷰티',
      duration: '10초',
      aspect: '9:16',
      isNew: true,
      authorHandle: 'hana',
      poster: '/reel/brands/house-runway-1080p.jpg',
    },
    {
      slug: 'paris-rain-cinema',
      title: '파리 야간 레인 필름',
      category: 'cinema',
      categoryLabel: '씨네마',
      duration: '15초',
      aspect: '16:9',
      isNew: true,
      poster: '/reel/brands/production-paris.jpg',
    },
    {
      slug: 'beauty-rose-closeup',
      title: '로즈 글로우 뷰티 필름',
      category: 'editorial-beauty',
      categoryLabel: '화보&뷰티',
      duration: '10초',
      aspect: '4:5',
      poster: '/reel/campaigns/beauty-rose.jpg',
    },
    {
      slug: 'y2k-flip-phone-signal',
      title: 'Y2K 플립폰 시그널',
      category: 'trend',
      categoryLabel: '트렌드',
      duration: '10초',
      aspect: '9:16',
      isNew: true,
      authorHandle: 'jun',
      poster: '/reel/brands/y2k-flip-phone.jpg',
    },
    {
      slug: 'tea-house-quiet-film',
      title: '고요한 티하우스 오후',
      category: 'cinema',
      categoryLabel: '씨네마',
      duration: '12초',
      aspect: '4:5',
      poster: '/reel/brands/tea-editorial.jpg',
    },
    {
      slug: 'highteen-campus-duo',
      title: '하이틴 캠퍼스 커플 릴',
      category: 'couple',
      categoryLabel: '커플',
      duration: '10초',
      aspect: '9:16',
      poster: '/reel/campaigns/highteen.jpg',
    },
    {
      slug: 'retro-phone-twist',
      title: '90년대 공중전화 반전 컷',
      category: 'humor',
      categoryLabel: '유머',
      duration: '10초',
      aspect: '9:16',
      authorHandle: 'minseo',
      poster: '/reel/campaigns/retro-phone-01.jpg',
    },
  ] satisfies readonly StudyVideoCard[],
} as const;
