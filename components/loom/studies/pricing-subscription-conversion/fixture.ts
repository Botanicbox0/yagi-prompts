export type PricingPlanId = 'starter' | 'creator' | 'pro' | 'ultra';
export type FilmSeconds = 10 | 15 | 30;

export interface PricingPlanSpec {
  id: PricingPlanId;
  name: string;
  tagline: string;
  webPrice: string;
  webPriceNum: number;
  iosPrice: string;
  monthlyCredits: number;
  allowsVideo: boolean;
  popular?: boolean;
  films720p: Record<FilmSeconds, number>;
  draft480p10s: number;
  imageRange: string;
  imageMax: string;
  perFilm10sWeb: string;
  highlights: readonly string[];
  samplePoster: string;
  sampleTitle: string;
}

export const STUDY_FIXTURE = {
  eyebrow: 'TWINGS MONTHLY MEMBERSHIP',
  heading: '원하는 만큼 만들고, 크레딧으로 자유롭게 전환하세요',
  subheading:
    '영상 템플릿부터 2K 화보, Twing Studio 자유 연출까지 하나의 월간 크레딧으로 모두 이용합니다.',
  iosNotice: 'iOS 앱 내 결제는 App Store 인앱 결제 가격(수수료 반영)이 적용되며, 제공되는 월간 크레딧은 웹과 동일합니다.',
  durations: [10, 15, 30] as readonly FilmSeconds[],
  legalGuarantees: [
    '결제일로부터 7일 이내 크레딧 미사용 시 전액 환불',
    '생성 실패·오류 시 차감 크레딧 자동 복구',
    '월 크레딧은 해당 결제 주기에만 사용 가능 (이월 없음)',
    '언제든 다음 결제일 전 자동결제 해지 가능',
  ],
  plans: [
    {
      id: 'starter',
      name: '스타터',
      tagline: '2K 이미지 화보와 스냅 템플릿만 가볍게 시작',
      webPrice: '4,900원',
      webPriceNum: 4900,
      iosPrice: '5,700원',
      monthlyCredits: 430,
      allowsVideo: false,
      films720p: { 10: 0, 15: 0, 30: 0 },
      draft480p10s: 0,
      imageRange: '약 20~61장',
      imageMax: '최대 61장 (2K 기준)',
      perFilm10sWeb: '이미지 전용',
      highlights: [
        'Seedream 5.5 2K 기준 월 최대 61장',
        'Nano Banana 3 기준 월 53장',
        '이미지 전용 플랜 (영상 생성 미지원)',
      ],
      samplePoster: '/reel/landing/look-feather.webp',
      sampleTitle: '2K 에디토리얼 화보',
    },
    {
      id: 'creator',
      name: '크리에이터',
      tagline: '내 얼굴 트렌드 릴스와 2K 화보를 함께 만드는 기본 플랜',
      webPrice: '24,900원',
      webPriceNum: 24900,
      iosPrice: '29,000원',
      monthlyCredits: 2180,
      allowsVideo: true,
      popular: true,
      films720p: { 10: 13, 15: 9, 30: 4 },
      draft480p10s: 27,
      imageRange: '약 103~311장',
      imageMax: '2K 이미지 최대 311장',
      perFilm10sWeb: '10초 720p 편당 약 1,915원',
      highlights: [
        'HappyWan 720p 기본 · 480p 빠른 시안 최대 27편',
        '1080p 고화질 업그레이드 선택 가능',
        'Twing Studio 자유 연출 · 2K 이미지 최대 311장',
      ],
      samplePoster: '/reel/brands/house-runway-1080p.jpg',
      sampleTitle: '나이트 패션쇼 셀럽 등장',
    },
    {
      id: 'pro',
      name: '프로',
      tagline: '정기 숏폼 업로드와 의상·연출 맞춤 수정을 위한 플랜',
      webPrice: '49,000원',
      webPriceNum: 49000,
      iosPrice: '57,000원',
      monthlyCredits: 4300,
      allowsVideo: true,
      films720p: { 10: 26, 15: 17, 30: 8 },
      draft480p10s: 53,
      imageRange: '약 204~614장',
      imageMax: '2K 이미지 최대 614장',
      perFilm10sWeb: '10초 720p 편당 약 1,885원',
      highlights: [
        'HappyWan 720p 10초 최대 26편 · 480p 시안 53편',
        '1080p 마스터 화질 · 영상 추가 수정 요청 지원',
        '2K 이미지 최대 614장 · 멀티 프로젝트 보관',
      ],
      samplePoster: '/reel/campaigns/sakuranbo-yunseol.jpg',
      sampleTitle: '사쿠란보 음악 홍보 캠페인',
    },
    {
      id: 'ultra',
      name: '울트라',
      tagline: '대용량 시리즈 제작과 Twing Studio 집중 작업용 플랜',
      webPrice: '99,000원',
      webPriceNum: 99000,
      iosPrice: '115,000원',
      monthlyCredits: 8700,
      allowsVideo: true,
      films720p: { 10: 54, 15: 36, 30: 18 },
      draft480p10s: 108,
      imageRange: '약 414~1,242장',
      imageMax: '2K 이미지 최대 1,242장',
      perFilm10sWeb: '10초 720p 편당 약 1,833원',
      highlights: [
        'HappyWan 720p 10초 최대 54편 · 480p 시안 108편',
        '1080p 마스터 · 영상 추가 수정 요청 우선 처리',
        '2K 이미지 최대 1,242장 · 대량 시리즈 제작',
      ],
      samplePoster: '/reel/landing/v7/film-runway.jpg',
      sampleTitle: '레드 런웨이 퍼 룩북',
    },
  ] satisfies PricingPlanSpec[],
  states: [
    { id: 'pricing', label: '1. 구독 요금제 비교 (/ko/pricing)' },
    { id: 'checkout', label: '2. 정기결제 체크아웃 (/billing/subscription)' },
    { id: 'ios-app', label: '3. iOS 스토어 인앱 결제 뷰' },
  ],
} as const;
