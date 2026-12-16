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
    '내 얼굴 사진 한 장을 브랜드가 준비한 공식 캠페인 포맷에 바로 적용해 릴스·화보를 완성하고, 게시 검수 후 리워드를 정산받으세요.',
  moatBadges: [
    '정면 사진 1장으로 브랜드 포맷 완성',
    '실제 캠페인 레퍼런스·출력 1:1 매칭',
    '실사 · AI 버추얼 인플루언서 모두 참여',
    '새 캠페인 오픈 시 가장 먼저 알림',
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
      title: '포맷과 참여 조건 확인',
      summary:
        '로그인 전에도 캠페인 콘셉트, 제출 규격(9:16 릴스 / 16:9 영상), 참여 조건을 확인하고 오픈 알림을 신청할 수 있습니다.',
      highlightMetric: '규격 · 참여 조건 사전 공개',
    },
    {
      id: 'generate',
      stepLabel: 'STEP 2',
      title: '내 사진 1장으로 브랜드 영상 완성',
      summary:
        '브랜드가 고정한 제품·무대·카메라 워킹 안에 내 얼굴(또는 내 버추얼 페르소나)이 자연스럽게 담긴 시안이 완성됩니다.',
      highlightMetric: '720p/1080p 브랜드 포맷 자동 생성',
    },
    {
      id: 'payout',
      stepLabel: 'STEP 3',
      title: 'SNS 게시 후 검수 및 정산',
      summary:
        '완성된 릴스를 연결된 인스타그램 계정에 필수 해시태그와 함께 업로드하고 URL을 제출하면 검수 후 리워드가 지급됩니다.',
      highlightMetric: '멀티 인스타·버추얼 계정 등록 지원',
    },
  ],
  campaigns: [
    {
      id: 'beauty-lipgloss',
      title: '로즈 립글로스 뷰티 캠페인',
      brandCategory: '뷰티 · 립 메이크업',
      genreLabel: '뷰티 · 립글로스',
      formatLabel: '9:16 릴스 · 10초',
      rewardLabel: '협업 포맷 예시',
      slotsLabel: '오픈 알림 신청 가능',
      deadlineLabel: '오픈 준비 중',
      track: 'seeding',
      trackBadge: '3,000+ 인플루언서 시딩',
      virtualFriendly: true,
      creatorSelfie: '/reel/campaigns/yunseol-face-ref.jpg',
      creatorName: '윤설 (@yunseolfromseoul)',
      productRef: '/reel/campaigns/yagi-lipgloss-ref.jpg',
      productLabel: 'YAGI 핑크 립글로스 제품 컷',
      outputVideo: '/reel/campaigns/beauty-rose.mp4',
      outputPoster: '/reel/campaigns/beauty-rose.jpg',
      deliverableSummary: '인스타그램 릴스 1편 게시 · 오픈 시 상세 조건 공개',
      hashtags: ['#뷰티캠페인', '#립글로스릴스', '#TWINGS'],
      howItWorksNote:
        '실제 립글로스 제품 이미지와 @yunseolfromseoul 얼굴 사진을 결합해 로즈 톤 클로즈업 뷰티 릴스로 완성한 예시입니다.',
    },
    {
      id: 'sakuranbo-music',
      title: '사쿠란보 음악 홍보 캠페인',
      brandCategory: '음악 · 숏폼 챌린지',
      genreLabel: '음악 홍보 캠페인',
      formatLabel: '16:9 / 9:16 숏폼 · 15초',
      rewardLabel: '협업 포맷 예시',
      slotsLabel: '팔로워 무관 · 오픈 알림 운영 중',
      deadlineLabel: '오픈 준비 중',
      track: 'open',
      trackBadge: '오픈 캠페인 (팔로워 무관)',
      virtualFriendly: true,
      creatorSelfie: '/reel/campaigns/yunseol-face-ref.jpg',
      creatorName: '윤설 (@yunseolfromseoul)',
      productRef: '/reel/campaigns/sakuranbo-stage-ref.jpg',
      productLabel: '화이트 픽셀 체리 무대 세트',
      outputVideo: '/reel/campaigns/sakuranbo-yunseol.mp4',
      outputPoster: '/reel/campaigns/sakuranbo-yunseol.jpg',
      deliverableSummary: '음악 비트 싱크 숏폼 1편 게시 · 오픈 시 상금·조건 공개',
      hashtags: ['#사쿠란보음악캠페인', '#음악홍보', '#TWINGS'],
      howItWorksNote:
        '화이트 픽셀 체리 무대 레퍼런스와 @yunseolfromseoul 얼굴을 결합해 음원 홍보 숏폼으로 제작한 실제 예시입니다.',
    },
    {
      id: 'fashion-arrival',
      title: '패션 런웨이 입장 캠페인',
      brandCategory: '패션 · 어패럴',
      genreLabel: '패션 런웨이',
      formatLabel: '9:16 릴스 · 11초',
      rewardLabel: '협업 포맷 예시',
      slotsLabel: '오픈 알림 신청 가능',
      deadlineLabel: '오픈 준비 중',
      track: 'seeding',
      trackBadge: '실사 · 버추얼 계정 환영',
      virtualFriendly: true,
      creatorSelfie: '/reel/campaigns/yunseol-face-ref.jpg',
      creatorName: '윤설 (@yunseolfromseoul)',
      productRef: '/reel/campaigns/fashion-garment-ref.jpg',
      productLabel: '스웨이드 코르셋·스카프·부츠 룩',
      outputVideo: '/reel/brands/house-runway-1080p.mp4',
      outputPoster: '/reel/brands/house-runway-1080p.jpg',
      deliverableSummary: '인스타그램 릴스 1편 게시 · 오픈 시 상세 조건 공개',
      hashtags: ['#런웨이룩북', '#패션릴스', '#TWINGS'],
      howItWorksNote:
        '착장 의상 레퍼런스와 @yunseolfromseoul 얼굴 사진이 실제 나이트 패션쇼 입장 릴스로 이어지는 예시입니다.',
    },
  ] satisfies CampaignShowcaseItem[],
  states: [
    { id: 'empty-live', label: '공식 모집 대기 (알림 전용 기본)' },
    { id: 'recruiting', label: '향후 캠페인 오픈 시 시뮬레이션' },
    { id: 'virtual-creator', label: '버추얼·멀티 계정 크리에이터 뷰' },
  ],
} as const;
