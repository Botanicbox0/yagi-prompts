/**
 * Creator campaign hub copy (`/[locale]/campaigns`).
 * Wired into `messages/en.ts` and `messages/ko.ts` under `campaigns.hub` so
 * `tests/i18n/dictionary.test.ts` audits key parity and translations.
 */
export const campaignHubEn = {
  heroEyebrow: 'Creator Campaigns',
  heroTitle: 'Star in brand reels.\nPost and get paid.',
  heroBody:
    'No studio visit or product shipping. Pick a brand format, add one front-facing photo, publish on Reels or TikTok, and receive your fee after review.',
  heroPrimaryCta: 'Browse eligible campaigns',
  heroSecondaryCta: 'My campaigns',
  heroChips: {
    selfie: '1 front-facing photo',
    channel: 'Reels · TikTok · Shorts',
    proof: 'Proven: 9 films · 2M+ views · 300+ posts',
  },
  heroReels: {
    lookbook: { badge: 'Lookbook', title: 'Urban runway reel' },
    editorial: { badge: 'Editorial', title: 'Studio close-up film' },
    trend: { badge: 'Short-form', title: 'Retro phone challenge' },
  },
  formatsEyebrow: 'Campaign format examples',
  formatsHeading: 'Campaigns open with locked brand formats like these',
  formatsSubcopy:
    'Camera framing, lighting, and product styling stay consistent across creators while your face leads the scene.',
  formats: {
    fashion: {
      tag: 'Fashion · Lookbook',
      title: 'Seasonal outerwear runway reel',
      line: 'Step into the brand’s locked camera move and styling without waiting for garment delivery.',
    },
    beauty: {
      tag: 'Portrait · Detail close-up',
      title: 'Studio styling & accessory film',
      line: 'Pair your natural portrait with locked framing, texture, and accessory detail.',
    },
    trend: {
      tag: 'Trend · Short-form',
      title: 'Product hook & vertical reel',
      line: 'Publish a fast vertical reel built around a clear visual hook for social feeds.',
    },
  },
  tracksEyebrow: 'Two ways campaigns open',
  tracksHeading: 'Join open rollouts with zero follower floor, or unlock influencer & invited briefs',
  tracksSubcopy:
    'Both tracks appear inside your eligible campaign list once you sign in.',
  tracks: {
    open: {
      badge: 'Open to everyone',
      limit: 'No follower minimum',
      title: 'Open participation campaigns',
      body: 'Apply with a short intro and your saved front-facing photo. Selected participants make the video in the brand’s format and submit their post link.',
      point1: 'Publicly listed on this page while recruiting',
      point2: 'Clear posting rules and fee schedule upfront',
      cta: 'Prepare my front-facing photo',
    },
    influencer: {
      badge: 'Influencer · Invited',
      soonBadge: 'Opening soon',
      limit: '3,000+ followers or direct invite',
      title: 'Influencer seeding & private briefs',
      body: 'Link one verified Instagram, TikTok, or YouTube account with 3,000+ followers—or open a brand’s invite link—to view private campaigns.',
      point1: 'Verified follower count unlocks influencer briefs',
      point2: 'Private briefs stay hidden from the public feed',
      cta: 'Link my SNS account',
      comingSoonCta: 'SNS verification opening soon',
      secondaryCta: 'Open my eligible list',
    },
  },
  stepsHeading: 'How a campaign runs',
  steps: {
    step1: 'Apply & get selected — Share your SNS link and intro on a campaign that fits you.',
    step2: 'Create with the brand format — Add one front-facing photo to generate the campaign scene.',
    step3: 'Post & submit link — Publish on your channel with required tags and #ad disclosure.',
    step4: 'Review & payout — Once review and the campaign holding period clear, your fee is paid.',
  },
  proofFootnote:
    'Global AI platform track record: 9 films · 2M+ views · 300+ derived organic posts.',
};

export type CampaignHubCopy = typeof campaignHubEn;

export const campaignHubKo: CampaignHubCopy = {
  heroEyebrow: '크리에이터 캠페인',
  heroTitle: '브랜드 영상의 주인공이 되고\n게시하고 정산받으세요.',
  heroBody:
    '촬영장에 가거나 제품을 배송받을 필요가 없습니다. 정면 사진 1장으로 브랜드 포맷 영상을 만들고 릴스·틱톡에 올린 뒤 검수를 거쳐 원고료를 받습니다.',
  heroPrimaryCta: '참여 가능한 캠페인 보기',
  heroSecondaryCta: '내 캠페인',
  heroChips: {
    selfie: '정면 사진 1장 참여',
    channel: '릴스 · 틱톡 · 쇼츠',
    proof: '실적: 영상 9편 · 200만 뷰+ · 파생 오가닉 콘텐츠 300건+',
  },
  heroReels: {
    lookbook: { badge: '룩북', title: '도심 런웨이 릴스' },
    editorial: { badge: '에디토리얼', title: '스튜디오 클로즈업 필름' },
    trend: { badge: '트렌드', title: '레트로 숏폼 챌린지' },
  },
  formatsEyebrow: '캠페인 포맷 예시',
  formatsHeading: '브랜드가 준비한 이런 영상 포맷으로 참여합니다',
  formatsSubcopy:
    '카메라 구도와 조명, 제품 연출은 브랜드가 미리 맞춰 둡니다. 참여자의 얼굴을 담아 각자의 채널에 맞는 영상으로 완성됩니다.',
  formats: {
    fashion: {
      tag: '패션 · 룩북',
      title: '시즌 아우터 런웨이 릴스',
      line: '의상을 배송받지 않고도 정면 사진 한 장으로 동일한 스타일링과 워킹 장면에 들어갑니다.',
    },
    beauty: {
      tag: '인물 · 디테일 클로즈업',
      title: '스튜디오 스타일링 · 소품 필름',
      line: '브랜드가 맞춘 조명과 클로즈업 구도 안에서 자연스러운 표정과 디테일을 함께 담습니다.',
    },
    trend: {
      tag: '트렌드 · 숏폼',
      title: '제품 후킹 · 세로 릴스',
      line: '피드에서 시선을 잡는 짧은 세로 포맷으로 오가닉 확산을 노립니다.',
    },
  },
  tracksEyebrow: '참여 트랙 2가지',
  tracksHeading: '팔로워 제한 없는 오픈 캠페인과 인플루언서·초대 전용으로 나뉩니다',
  tracksSubcopy:
    '로그인 후 참여 가능한 목록에서 내 계정에 열린 캠페인을 바로 확인할 수 있습니다.',
  tracks: {
    open: {
      badge: '누구나 참여 · 오픈',
      limit: '팔로워 조건 없음',
      title: '오픈 참여 캠페인',
      body: '짧은 소개와 정면 사진만 준비하면 누구나 지원할 수 있습니다. 선정되면 브랜드 포맷으로 영상을 만들어 게시하고 링크를 제출합니다.',
      point1: '모집 중일 때 이 페이지에 바로 공개됩니다',
      point2: '지원 전 게시 채널, 마감일, 참여 조건을 미리 확인합니다',
      cta: '정면 사진 미리 준비하기',
    },
    influencer: {
      badge: '인플루언서 · 초대 전용',
      soonBadge: '곧 오픈',
      limit: '팔로워 3,000명+ 인증 또는 초대',
      title: '인플루언서 시딩 · 초대 캠페인',
      body: '팔로워 3,000명 이상의 인스타그램·틱톡·유튜브 계정을 인증하거나 브랜드 초대 링크를 받으면 비공개 캠페인에 참여할 수 있습니다.',
      point1: 'SNS 계정 확인이 끝나면 전용 모집 목록이 열립니다',
      point2: '일반 공개 목록에는 노출되지 않는 전용 브리프를 확인합니다',
      cta: 'SNS 계정 연결하기',
      comingSoonCta: 'SNS 연결 오픈 준비 중',
      secondaryCta: '전용 캠페인 확인하기',
    },
  },
  stepsHeading: '캠페인 진행 순서',
  steps: {
    step1: '지원 · 선정 — 활동 중인 SNS 링크와 짧은 소개를 적어 지원하면 모집 인원에 맞춰 선정됩니다.',
    step2: '브랜드 포맷으로 제작 — 정면 사진 1장을 올려 캠페인 공식 장면이 담긴 영상을 만듭니다.',
    step3: 'SNS 게시 · 링크 제출 — 안내된 채널에 해시태그와 #광고 표기를 넣어 올리고 링크를 제출합니다.',
    step4: '검수 후 정산 — 게시 유지 기간 확인이 끝나면 안내된 기준에 따라 원고료를 지급합니다.',
  },
  proofFootnote:
    '글로벌 AI 플랫폼 캠페인 실적: 영상 9편 · 200만 뷰+ · 파생 오가닉 콘텐츠 300건+',
};
