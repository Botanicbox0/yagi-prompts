/**
 * Creator campaign hub copy (`/[locale]/campaigns`).
 * Wired into `messages/en.ts` and `messages/ko.ts` under `campaigns.hub` so
 * `tests/i18n/dictionary.test.ts` audits key parity and translations.
 */
export const campaignHubEn = {
  heroTitle: 'One portrait.\nReal brand campaigns.',
  heroBody:
    'No studio visit or shipping. Make a brand film with one front-facing photo, post it on your channel if selected, and earn your fee after review.',
  heroPrimaryCta: 'See open campaigns',
  heroEmptyCta: 'Preview sample campaign',
  heroSecondaryCta: 'My campaigns',
  exampleCampaign: {
    label: 'Sample brief · TWINGS',
    title: 'TWINGS Sakuranbo Dance MV Campaign',
    creatorLine: 'Format by @yunseolfromseoul · 16:9 Dance MV',
    summary:
      'Put one front-facing photo into @yunseolfromseoul’s Sakuranbo Pixel Cherry Cube dance format and post the finished clip on Reels or Shorts.',
    requirementsLine: 'Instagram Reels · YouTube Shorts · #TWINGS #SakuranboChallenge · #ad required',
    cta: 'Preview Sakuranbo format',
  },
  formatsHeading: 'Campaign formats creators star in',
  formatsSubcopy:
    'Camera framing, lighting, and styling stay locked in the format so one front-facing photo produces a channel-ready video.',
  formats: {
    fashion: {
      title: 'City Runway Lookbook',
      line: 'Walk into a locked street runway scene with one photo and zero garment shipping.',
    },
    beauty: {
      title: 'Studio Close-Up Film',
      line: 'Natural expression and skin detail captured inside locked studio lighting and framing.',
    },
    trend: {
      title: 'Retro Short-Form Challenge',
      line: 'Vertical 4:5 pacing built around a clear visual hook for social feeds.',
    },
  },
  tracksHeading: 'Two ways to take part',
  tracksSubcopy:
    'Sign in to see every public and eligible private campaign open to your account.',
  tracks: {
    open: {
      meta: 'Open to everyone · No follower minimum',
      title: 'Open participation campaigns',
      body: 'Apply with a short intro and your saved front-facing photo. Selected creators generate the video in the brand format and submit their post link.',
      point1: 'Shown directly on this page whenever applications are open',
      point2: 'Channels, deadlines, and posting rules listed upfront before you apply',
      cta: 'Prepare front-facing photo',
    },
    influencer: {
      meta: 'Influencer · Invited · 3,000+ followers or invite link',
      soonBadge: 'Opening soon',
      title: 'Influencer seeding and private briefs',
      body: 'Verify an Instagram, TikTok, or YouTube account with 3,000+ followers, or open a brand’s invite link to view private campaigns.',
      point1: 'Verified follower counts unlock influencer briefs',
      point2: 'Private briefs stay off the public listing',
      cta: 'Link SNS account',
      comingSoonNote: 'SNS verification opening soon',
      secondaryCta: 'Open eligible list',
    },
  },
  stepsHeading: 'How a campaign runs',
  steps: {
    step1: 'Apply and get selected · Share your SNS link and short intro on a brief that fits.',
    step2: 'Create with the format · Upload one front-facing photo to generate the campaign film.',
    step3: 'Post and submit link · Publish on your channel with required tags and #ad disclosure.',
    step4: 'Review and payout · After review and the holding window clear, your fee is paid.',
  },
  proofFootnote:
    'Global AI platform track record: 9 films · 2M+ views · 300+ derived organic posts.',
};

export type CampaignHubCopy = typeof campaignHubEn;

export const campaignHubKo: CampaignHubCopy = {
  heroTitle: '사진 한 장으로 참여하는\n브랜드 캠페인.',
  heroBody:
    '촬영이나 제품 배송 없이 정면 사진 1장으로 브랜드 영상을 만듭니다. 선정되면 내 채널에 게시하고 검수 뒤 원고료를 받습니다.',
  heroPrimaryCta: '참여 가능한 캠페인 보기',
  heroEmptyCta: '캠페인 예시 보기',
  heroSecondaryCta: '내 캠페인',
  exampleCampaign: {
    label: '모집 예시 · TWINGS 공식',
    title: 'TWINGS 사쿠란보 댄스 릴스 캠페인',
    creatorLine: '포맷 @yunseolfromseoul · 16:9 댄스 MV',
    summary:
      '윤설(@yunseolfromseoul)의 사쿠란보 픽셀 체리 큐브 포맷에 정면 사진 1장을 넣어 댄스 영상을 완성하고, 릴스·쇼츠에 공유합니다.',
    requirementsLine: '인스타그램 릴스 · 유튜브 쇼츠 · #TWINGS #사쿠란보챌린지 · #광고 표기',
    cta: '사쿠란보 포맷 살펴보기',
  },
  formatsHeading: '이런 영상 포맷으로 참여합니다',
  formatsSubcopy:
    '카메라 구도와 조명, 연출이 포맷에 맞춰져 있어 정면 사진 한 장이면 내 채널에 올릴 영상이 나옵니다.',
  formats: {
    fashion: {
      title: '도심 런웨이 룩북',
      line: '의상 배송 없이 정면 사진 한 장으로 런웨이 장면에 바로 들어갑니다.',
    },
    beauty: {
      title: '스튜디오 클로즈업',
      line: '고정된 조명과 구도 안에서 자연스러운 표정과 소품 디테일을 담습니다.',
    },
    trend: {
      title: '레트로 숏폼 챌린지',
      line: '릴스·틱톡 피드에 맞춰 인물이 또렷하게 보이는 4:5 세로 포맷입니다.',
    },
  },
  tracksHeading: '참여 방식은 두 가지입니다',
  tracksSubcopy:
    '로그인하면 내 계정에 열린 공개·초대 캠페인을 한곳에서 볼 수 있습니다.',
  tracks: {
    open: {
      meta: '누구나 참여 · 팔로워 조건 없음',
      title: '오픈 참여 캠페인',
      body: '짧은 소개와 정면 사진만 준비하면 누구나 지원할 수 있습니다. 선정되면 브랜드 포맷으로 영상을 만들어 게시하고 링크를 제출합니다.',
      point1: '모집이 열리면 이 페이지 상단에서 바로 확인할 수 있습니다',
      point2: '지원 전에 게시 채널, 마감일, 참여 조건을 미리 안내합니다',
      cta: '정면 사진 미리 올리기',
    },
    influencer: {
      meta: '인플루언서 · 초대 전용 · 팔로워 3,000명 이상 또는 초대',
      soonBadge: '곧 오픈',
      title: '인플루언서 시딩 · 초대 캠페인',
      body: '팔로워 3,000명 이상의 인스타그램·틱톡·유튜브 계정을 확인하거나 브랜드 초대 링크를 받으면 비공개 캠페인에 참여할 수 있습니다.',
      point1: 'SNS 계정 확인이 끝나면 전용 모집 목록이 열립니다',
      point2: '일반 공개 목록에는 노출되지 않는 전용 브리프를 확인합니다',
      cta: 'SNS 계정 연결하기',
      comingSoonNote: 'SNS 연결 기능은 곧 열립니다',
      secondaryCta: '전용 캠페인 확인하기',
    },
  },
  stepsHeading: '진행 순서',
  steps: {
    step1: '지원과 선정 · 활동 중인 SNS 링크와 짧은 소개를 적어 지원하면 모집 인원에 맞춰 선정됩니다.',
    step2: '브랜드 포맷으로 제작 · 정면 사진 1장을 올려 캠페인 공식 장면이 담긴 영상을 만듭니다.',
    step3: 'SNS 게시와 링크 제출 · 안내된 채널에 해시태그와 #광고 표기를 넣어 올리고 링크를 제출합니다.',
    step4: '검수 후 정산 · 게시 유지 기간 확인이 끝나면 안내된 기준에 따라 원고료를 지급합니다.',
  },
  proofFootnote:
    '글로벌 AI 플랫폼 캠페인 실적: 영상 9편 · 200만 뷰+ · 파생 오가닉 콘텐츠 300건+',
};
