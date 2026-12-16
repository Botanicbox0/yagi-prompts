/**
 * Creator campaign hub copy (`/[locale]/campaigns`).
 * Wired into `messages/en.ts` and `messages/ko.ts` under `campaigns.hub` so
 * `tests/i18n/dictionary.test.ts` audits key parity and translations.
 */
export const campaignHubEn = {
  heroTitle: 'One portrait.\nReal brand campaigns.',
  heroBody:
    'Star in official brand and music promotion formats with one front-facing photo. Turn on launch alerts to hear first when campaigns open, post on your channel once selected, and earn your fee after review.',
  heroPrimaryCta: 'See open campaigns',
  heroEmptyCta: 'Get notified when campaigns open',
  heroSecondaryCta: 'My campaigns',
  stageNote: 'Select a category to see how one portrait and a campaign reference become a finished film',
  stageStatusBadge: 'Preparing launch · Notifications open',
  stageInputFaceLabel: '1. Portrait photo',
  stageInputRefLabel: '2. Campaign reference',
  stageOutputLabel: '3. Finished campaign film',
  stageNotifyCta: 'Get notified when campaigns open',
  stagePreviewFormatCta: 'Preview format',
  showcase: {
    beauty: {
      tabLabel: 'Beauty · Cosmetics',
      category: 'Beauty · Cosmetics',
      title: 'Rose Glow Lip Gloss Campaign',
      faceCaption: '@yunseolfromseoul · Virtual creator',
      refCaption: 'Product reference · Rose lip gloss',
      formatMeta: '16:9 Beauty Film · Sample format',
      summary:
        'Combines @yunseolfromseoul’s front-facing portrait with the actual lip gloss product image into a locked-mood beauty film.',
      requirementsLine: 'Instagram Reels · YouTube Shorts · #ad required',
    },
    music: {
      tabLabel: 'Music Promotion',
      category: 'Music Promotion Campaign',
      title: 'Sakuranbo Music Promotion Campaign',
      faceCaption: '@yunseolfromseoul · Virtual creator',
      refCaption: 'Stage concept · Pixel Cherry Room',
      formatMeta: '16:9 Music Promo · Sample format',
      summary:
        'A music promotion format with locked choreography, beat pacing, and stage design where creators star with one portrait.',
      requirementsLine: 'Instagram Reels · YouTube Shorts · #TWINGS #Sakuranbo · #ad required',
    },
    fashion: {
      tabLabel: 'Fashion · Apparel',
      category: 'Fashion · Apparel',
      title: 'Night Fashion Show Arrival Lookbook',
      faceCaption: '@yunseolfromseoul · Virtual creator',
      refCaption: 'Garment reference · Suede corset look',
      formatMeta: '9:16 Fashion Reel · Sample format',
      summary:
        'Places the creator’s face inside a locked runway arrival scene with the seasonal garment reference and camera flash pacing.',
      requirementsLine: 'Instagram Reels · 9:16 Vertical · #ad required',
    },
  },
  exampleCampaign: {
    label: 'Sample brief · Music Promotion',
    title: 'Sakuranbo Music Promotion Campaign',
    creatorLine: 'Format by @yunseolfromseoul · 16:9 Music Promo',
    summary:
      'Put one front-facing photo into @yunseolfromseoul’s Sakuranbo music promotion format and share the finished clip on Reels or Shorts.',
    requirementsLine: 'Instagram Reels · YouTube Shorts · #TWINGS #Sakuranbo · #ad required',
    cta: 'Preview Sakuranbo format',
  },
  formatsHeading: 'Campaign formats creators star in',
  formatsSubcopy:
    'Camera framing, lighting, and styling stay locked in the format so one front-facing photo produces a channel-ready video.',
  formats: {
    fashion: {
      title: 'Runway Lookbook Film',
      line: 'Step into a locked editorial runway scene with your portrait and cohesive seasonal styling.',
    },
    beauty: {
      title: 'Beauty Product Film',
      line: 'Natural expression and texture paired with a locked product shot and studio lighting.',
    },
    trend: {
      title: 'Night Event Arrival Reel',
      line: 'Vertical 9:16 social pacing with flash-lit arrival framing designed for Reels and Shorts.',
    },
  },
  tracksHeading: 'Two ways to take part',
  tracksSubcopy:
    'Sign in to turn on open alerts and see every public or eligible private campaign for your account.',
  tracks: {
    open: {
      meta: 'Open to everyone · No follower minimum',
      title: 'Open participation campaigns',
      body: 'Apply with a short intro and your saved front-facing photo. Selected creators generate the video in the campaign format and submit their post link.',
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
    '정면 사진 한 장으로 브랜드와 음원 캠페인 공식 포맷의 주인공이 됩니다. 새 캠페인이 열리면 알림을 받고, 선정 후 내 채널에 게시해 원고료를 정산받으세요.',
  heroPrimaryCta: '참여 가능한 캠페인 보기',
  heroEmptyCta: '새 캠페인 오픈 알림 받기',
  heroSecondaryCta: '내 캠페인',
  stageNote: '카테고리를 눌러 얼굴 사진 1장과 캠페인 레퍼런스가 어떻게 완성 영상이 되는지 확인하세요',
  stageStatusBadge: '오픈 준비 중 · 알림 신청 가능',
  stageInputFaceLabel: '1. 참여 얼굴 사진',
  stageInputRefLabel: '2. 캠페인 레퍼런스',
  stageOutputLabel: '3. 완성된 캠페인 영상',
  stageNotifyCta: '새 캠페인 오픈 알림 받기',
  stagePreviewFormatCta: '포맷 살펴보기',
  showcase: {
    beauty: {
      tabLabel: '뷰티 · 코스메틱',
      category: '뷰티 · 코스메틱',
      title: '로즈 글로우 립글로스 뷰티 캠페인',
      faceCaption: '@yunseolfromseoul · 공식 버추얼 크리에이터',
      refCaption: '제품 레퍼런스 · 로즈 립글로스',
      formatMeta: '16:9 뷰티 필름 · 협업 포맷 예시',
      summary:
        '윤설(@yunseolfromseoul) 얼굴 사진과 실제 립글로스 제품 이미지를 결합해 완성한 뷰티 캠페인 예시입니다.',
      requirementsLine: '인스타그램 릴스 · 유튜브 쇼츠 · #광고 표기',
    },
    music: {
      tabLabel: '음악 홍보 캠페인',
      category: '음악 홍보 캠페인',
      title: '사쿠란보 음악 홍보 캠페인',
      faceCaption: '@yunseolfromseoul · 공식 버추얼 크리에이터',
      refCaption: '무대 콘셉트 · 픽셀 체리 룸',
      formatMeta: '16:9 음악 홍보 숏폼 · 협업 포맷 예시',
      summary:
        '음원 비트와 픽셀 체리 무대 연출을 고정해 참여자가 자신의 얼굴로 음악 홍보 숏폼을 완성하는 캠페인 예시입니다.',
      requirementsLine: '인스타그램 릴스 · 유튜브 쇼츠 · #TWINGS #사쿠란보 · #광고 표기',
    },
    fashion: {
      tabLabel: '패션 · 어패럴',
      category: '패션 · 어패럴',
      title: '나이트 패션쇼 셀럽 등장 룩북',
      faceCaption: '@yunseolfromseoul · 공식 버추얼 크리에이터',
      refCaption: '의상 레퍼런스 · 스웨이드 코르셋 룩',
      formatMeta: '9:16 패션 릴스 · 협업 포맷 예시',
      summary:
        '브랜드의 시즌 착장 레퍼런스와 현장 플래시 연출 안에 참여자 얼굴이 자연스럽게 반영되는 패션 캠페인 예시입니다.',
      requirementsLine: '인스타그램 릴스 · 9:16 세로 포맷 · #광고 표기',
    },
  },
  exampleCampaign: {
    label: '협업 포맷 예시 · 음악 홍보 캠페인',
    title: '사쿠란보 음악 홍보 캠페인',
    creatorLine: '포맷 @yunseolfromseoul · 16:9 음악 홍보 숏폼',
    summary:
      '윤설(@yunseolfromseoul)의 사쿠란보 음악 홍보 포맷에 정면 사진 1장을 넣어 댄스 영상을 완성하고, 릴스·쇼츠에 공유합니다.',
    requirementsLine: '인스타그램 릴스 · 유튜브 쇼츠 · #TWINGS #사쿠란보 · #광고 표기',
    cta: '사쿠란보 포맷 살펴보기',
  },
  formatsHeading: '이런 영상 포맷으로 참여합니다',
  formatsSubcopy:
    '카메라 구도와 조명, 연출이 포맷에 맞춰져 있어 정면 사진 한 장이면 내 채널에 올릴 영상이 나옵니다.',
  formats: {
    fashion: {
      title: '런웨이 룩북 필름',
      line: '고정된 에디토리얼 런웨이 구도와 착장 무드 안에 내 얼굴로 바로 등장합니다.',
    },
    beauty: {
      title: '뷰티 제품 필름',
      line: '제품 레퍼런스와 스튜디오 조명을 유지하면서 자연스러운 피부결과 표정을 담습니다.',
    },
    trend: {
      title: '나이트 셀럽 등장 릴스',
      line: '릴스·쇼츠 피드에 맞춰 인물이 또렷하게 보이는 9:16 세로 룩북 포맷입니다.',
    },
  },
  tracksHeading: '참여 방식은 두 가지입니다',
  tracksSubcopy:
    '로그인하면 오픈 알림을 신청하고 내 계정에 열린 공개·초대 캠페인을 한곳에서 볼 수 있습니다.',
  tracks: {
    open: {
      meta: '누구나 참여 · 팔로워 조건 없음',
      title: '오픈 참여 캠페인',
      body: '짧은 소개와 정면 사진만 준비하면 누구나 지원할 수 있습니다. 선정되면 캠페인 공식 포맷으로 영상을 만들어 게시하고 링크를 제출합니다.',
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
    step2: '캠페인 포맷으로 제작 · 정면 사진 1장을 올려 캠페인 공식 장면이 담긴 영상을 만듭니다.',
    step3: 'SNS 게시와 링크 제출 · 안내된 채널에 해시태그와 #광고 표기를 넣어 올리고 링크를 제출합니다.',
    step4: '검수 후 정산 · 게시 유지 기간 확인이 끝나면 안내된 기준에 따라 원고료를 지급합니다.',
  },
  proofFootnote:
    '글로벌 AI 플랫폼 캠페인 실적: 영상 9편 · 200만 뷰+ · 파생 오가닉 콘텐츠 300건+',
};
