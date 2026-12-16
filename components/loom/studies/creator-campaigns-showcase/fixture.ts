export interface CampaignShowcaseItem {
  id: string;
  title: string;
  brandCategory: string;
  genreLabel: string;
  formatLabel: string;
  rewardLabel: string;
  slotsLabel: string;
  deadlineLabel: string;
  track: 'seeding' | 'open';
  trackBadge: string;
  virtualFriendly: boolean;
  creatorSelfie: string;
  creatorName: string;
  productRef: string;
  productLabel: string;
  outputVideo: string;
  outputPoster: string;
  deliverableSummary: string;
  hashtags: readonly string[];
  howItWorksNote: string;
}

export const STUDY_FIXTURE = {
  eyebrow: 'TWINGS CREATOR CAMPAIGNS',
  heading: '사진 한 장으로 참여하는 브랜드 캠페인',
  subheading:
    '제품 배송이나 스튜디오 촬영 없이, 내 정면 사진 1장으로 브랜드의 공식 릴스·화보를 완성해 게시하고 원고료를 정산받으세요.',
  moatBadges: [
    '택배 배송 대기 0일',
    '스튜디오 촬영 0회',
    '정면 사진 1장으로 즉시 시안 완성',
    '실사 · AI 버추얼 인플루언서 모두 참여',
  ],
  trackRecord: {
    clientLabel: '글로벌 AI 플랫폼 협업 실적',
    metrics: [
      { value: '영상 9편', label: '캠페인 공식 릴스' },
      { value: '200만 뷰+', label: '누적 조회수' },
      { value: '300건+', label: '파생 오가닉 콘텐츠' },
    ],
  },
  steps: [
    {
      id: 'choose',
      stepLabel: 'STEP 1',
      title: '원고료와 포맷을 보고 캠페인 선택',
      summary:
        '로그인 전에도 원고료, 제출 규격(9:16 릴스 / 4:5 화보), 잔여 자리, 마감일을 투명하게 확인하고 바로 지원합니다.',
      highlightMetric: '원고료 · 마감일 · 규격 100% 사전 공개',
    },
    {
      id: 'generate',
      stepLabel: 'STEP 2',
      title: '배송 없이 내 사진 1장으로 브랜드 영상 완성',
      summary:
        '선정되면 브랜드가 고정한 카메라 워킹·제품·무드 안에 내 얼굴(또는 내 버추얼 페르소나)이 자연스럽게 담긴 시안이 완성됩니다.',
      highlightMetric: '촬영·편집 부담 0 · 720p/1080p 자동 생성',
    },
    {
      id: 'payout',
      stepLabel: 'STEP 3',
      title: '내 인스타그램에 게시하고 현금 정산',
      summary:
        '완성된 릴스를 연결된 인스타그램 계정에 필수 해시태그와 함께 업로드하고 URL을 제출하면 검수 후 원고료가 지급됩니다.',
      highlightMetric: '멀티 인스타·버추얼 계정 등록 지원',
    },
  ],
  campaigns: [
    {
      id: 'beauty-seeding',
      title: '로즈 글로우 세럼 릴스 시딩',
      brandCategory: '뷰티 · 스킨케어',
      genreLabel: '뷰티 스킨케어',
      formatLabel: '9:16 릴스 · 10초',
      rewardLabel: '건당 180,000원',
      slotsLabel: '모집 15명 · 잔여 6자리',
      deadlineLabel: 'D-5',
      track: 'seeding',
      trackBadge: '3,000+ 인플루언서 시딩',
      virtualFriendly: true,
      creatorSelfie: '/reel/viral/someones-x-01-ref.jpg',
      creatorName: '실사 · 뷰티 크리에이터',
      productRef: '/reel/brands/swap-product-luxury-bottle.jpg',
      productLabel: '로즈 글로우 세럼 보틀',
      outputVideo: '/reel/campaigns/beauty-rose.mp4',
      outputPoster: '/reel/campaigns/beauty-rose.jpg',
      deliverableSummary: '인스타그램 릴스 1편 게시 · 30일 유지',
      hashtags: ['#브랜드협찬', '#스킨케어릴스', '#TWINGS'],
      howItWorksNote: '피부 질감과 자연광 클로즈업 톤을 유지하면서 내 얼굴과 브랜드 보틀이 한 장면에 어우러집니다.',
    },
    {
      id: 'fashion-lookbook',
      title: '나이트 런웨이 캡슐 룩북',
      brandCategory: '패션 · 어패럴',
      genreLabel: '패션 런웨이',
      formatLabel: '9:16 릴스 · 12초',
      rewardLabel: '건당 250,000원',
      slotsLabel: '모집 10명 · 잔여 3자리',
      deadlineLabel: 'D-3',
      track: 'seeding',
      trackBadge: '3,000+ 인플루언서 시딩',
      virtualFriendly: true,
      creatorSelfie: '/reel/studio-demo/reference-selfie.jpeg',
      creatorName: '패션 · 에디토리얼 모델',
      productRef: '/reel/brands/slot-3-pose-lowangle-lookbook.jpg',
      productLabel: '캡슐 아우터 & 런웨이 조명',
      outputVideo: '/reel/brands/house-runway-1080p.mp4',
      outputPoster: '/reel/brands/house-runway-1080p.jpg',
      deliverableSummary: '인스타그램 릴스 1편 + 스토리 태그 1회',
      hashtags: ['#런웨이룩북', '#패션릴스', '#TWINGS'],
      howItWorksNote: '의상 발송이나 피팅 없이 내 정면 사진만으로 하이패션 런웨이 입장 컷을 완성합니다.',
    },
    {
      id: 'viral-challenge',
      title: '사쿠란보 픽셀 체리 오픈 챌린지',
      brandCategory: '트렌드 · 챌린지',
      genreLabel: '오픈 챌린지',
      formatLabel: '9:16 릴스 · 15초',
      rewardLabel: '총 상금 1,500,000원 · 10인',
      slotsLabel: '팔로워 무관 · 누구나 즉시 참여',
      deadlineLabel: 'D-9',
      track: 'open',
      trackBadge: '오픈 캠페인 (팔로워 무관)',
      virtualFriendly: true,
      creatorSelfie: '/reel/viral/sakuranbo-01-ref.jpg',
      creatorName: '누구나 참여 가능',
      productRef: '/reel/campaigns/highteen.jpg',
      productLabel: '픽셀 체리 무드 · 비트 싱크',
      outputVideo: '/reel/campaigns/sakuranbo-yunseol.mp4',
      outputPoster: '/reel/campaigns/sakuranbo-yunseol.jpg',
      deliverableSummary: '공개 릴스 업로드 · 조회수 & 완성도 심사',
      hashtags: ['#사쿠란보챌린지', '#숏폼챌린지', '#TWINGS'],
      howItWorksNote: '팔로워 수 조건 없이 누구나 내 사진으로 챌린지 릴스를 만들어 게시하고 상금에 도전할 수 있어요.',
    },
    {
      id: 'tea-lifestyle',
      title: '보타니컬 티 하우스 무드 필름',
      brandCategory: 'F&B · 라이프스타일',
      genreLabel: 'F&B 라이프스타일',
      formatLabel: '9:16 릴스 / 4:5 화보',
      rewardLabel: '건당 150,000원',
      slotsLabel: '모집 12명 · 잔여 5자리',
      deadlineLabel: 'D-7',
      track: 'seeding',
      trackBadge: '버추얼·AI 페르소나 환영',
      virtualFriendly: true,
      creatorSelfie: '/reel/viral/interview-90s-01-ref.jpg',
      creatorName: '라이프스타일 · 버추얼 계정',
      productRef: '/reel/brands/tea-editorial.jpg',
      productLabel: '티 하우스 자연광 공간 무드',
      outputVideo: '/reel/brands/tea-editorial.mp4',
      outputPoster: '/reel/brands/tea-editorial.jpg',
      deliverableSummary: '릴스 1편 또는 피드 화보 3컷 게시',
      hashtags: ['#티하우스', '#라이프스타일릴스', '#TWINGS'],
      howItWorksNote: '오프라인 카페 방문 없이도 따뜻한 자연광 티 하우스 속 브랜드 무드 필름의 주인공이 됩니다.',
    },
  ] satisfies CampaignShowcaseItem[],
  states: [
    { id: 'recruiting', label: '모집 중 캠페인 활성' },
    { id: 'empty-live', label: '공식 모집 대기 (예시 쇼케이스 모드)' },
    { id: 'virtual-creator', label: '버추얼·멀티 계정 크리에이터 뷰' },
  ],
} as const;
