/**
 * Campaign ops (slice C1 + overhaul): mode label, rail labels, 캠페인 & 제작 의뢰 pages,
 * team home doors, room bridge, creator pool showcase, and process stage copy.
 * Guarded by `tests/brands/campaign-ops-copy-and-css.test.ts`:
 *   - zero digits (\d), zero currency/price tokens, zero vendor/internal names.
 */
export const campaignOpsEn = {
  mode: {
    label: 'Campaign management',
  },
  rail: {
    campaigns: 'Campaigns',
    production: 'Production requests',
  },
  campaigns: {
    lead: 'Turn a single selfie into brand videos starring influencers and everyday participants—no shipping or studio shoots',
    hero: {
      title: 'Zero shipping or shoots.\nBrand videos from one photo.',
      body: 'Set your brand format once. Influencers and everyday participants step in with just a photo, publish on social media, and you track views and reactions here.',
      cta: 'Request a campaign',
      proofShip: 'No physical shipping or shoots',
      proofPeople: 'Influencers & everyday participants',
      proofSafety: 'Portrait consent & full report',
      visualInputLabel: 'Participant photo',
      visualOutputLabel: 'Same brand format · multiple people',
    },
    audience: {
      title: 'Who stars in your brand videos?',
      subtitle: 'Run seeding with creators who already have an audience, open participation for broad organic spread, or combine both in one campaign.',
      influencers: {
        title: 'Influencer seeding',
        body: 'Recruit verified creators who upload the locked brand format to their own followers with consistent lighting and product placement.',
        pointOne: 'Select applicants yourself or let the YAGI team cast',
        pointTwo: 'Post verification, usage tracking, and view reports included',
        cta: 'Start influencer campaign',
      },
      everyday: {
        title: 'Everyday user rollout',
        body: 'Anyone with a single portrait joins your campaign format without physical sample logistics and posts organically to their social feeds.',
        pointOne: 'Zero product fulfillment or offline coordination overhead',
        pointTwo: 'Consistent brand framing with pre-approved portrait consent',
        cta: 'Start open-participation campaign',
      },
    },
    formats: {
      title: 'Campaign formats ready to launch',
      subtitle: 'Pick a proven structure for your brand video campaign. Each format locks product fidelity and framing before recruiting starts.',
      cta: 'Use this format',
      wearable: {
        title: 'Editorial & lookbook rollout',
        body: 'Every participant steps into the same styling and camera move without shipping physical outfits.',
        meta: 'Single portrait → lookbook cut',
      },
      beauty: {
        title: 'Beauty & product closeup',
        body: 'Pair tactile product shots with natural skin texture across multiple creators cleanly.',
        meta: 'Brand packshot → social reel',
      },
      challenge: {
        title: 'Trend & short-form hook',
        body: 'Launch fast vertical reels designed to spread organically across feeds with a synced beat.',
        meta: 'One photo → vertical reel',
      },
    },
    afterGuide: {
      title: 'Launch your next campaign format',
      detailLink: 'View results',
    },
    emptyStage: {
      eyebrow: 'Creator Campaign',
      stepOne: 'Pick format & terms',
      stepTwo: 'Creator recruiting',
      stepThree: 'Publish & results',
      recommendedTitle: 'Recommended starter formats',
      recommendedCta: 'Start with this format',
    },
    resultsStrip: {
      total: 'Total campaigns',
      active: 'Active',
      pending: 'Needs review',
      published: 'Published posts',
    },
    how: {
      title: 'How do campaigns work?',
      example: 'Example screen',
    },
    steps: {
      step1: {
        label: 'Brief',
        body: 'Choose influencers or everyday participants and share your goal; the YAGI team reviews it',
      },
      step2: {
        label: 'Template',
        body: 'You preview the locked video format generated from a single photo and approve it',
      },
      step3: {
        label: 'Recruiting',
        body: 'Influencers and everyday participants apply on TWINGS with one portrait photo',
      },
      step4: {
        label: 'Selection',
        body: 'Approve shortlisted participants yourself or let the YAGI team finalize casting',
      },
      step5: {
        label: 'Making and posting',
        body: 'Each participant creates their video in your format, posts to social media, and gets verified',
      },
      step6: {
        label: 'Report',
        body: 'See published reels, views, and reactions gathered in one campaign dashboard',
      },
    },
    list: {
      title: 'All campaigns',
      empty: 'No campaigns found',
    },
  },
  production: {
    lead: 'Commission a hero brand film or a reusable brand format crafted end to end with the YAGI team',
    hero: {
      title: 'From brand hero films to\nreusable formats, made for you',
      body: 'Start with a brief, agree on the storyboard, inspect cut drafts frame by frame, and keep every final master in your assets.',
      cta: 'Request production',
      proofBoard: 'Storyboard agreed upfront',
      proofReview: 'Scene-by-scene draft review',
      proofArchive: 'Finals saved in your assets',
    },
    tracks: {
      title: 'Choose what you need made',
      film: {
        title: 'Brand film & commercial master',
        body: 'High-finish campaign video for launches, lookbooks, retail screens, or paid social placements.',
        cta: 'Request brand film',
      },
      template: {
        title: 'Custom studio format',
        body: 'Build a reusable brand format your team or campaign participants can render cleanly anytime.',
        cta: 'Request custom format',
      },
    },
    how: {
      title: 'How does production work?',
      example: 'Example screen',
    },
    steps: {
      step1: {
        label: 'Request',
        body: 'You send the details and references, and the YAGI team reviews them',
      },
      step2: {
        label: 'Storyboard',
        body: 'You review and approve the storyboard cuts uploaded by the YAGI team',
      },
      step3: {
        label: 'Draft',
        body: 'You watch the draft and pin notes directly on scenes',
      },
      step4: {
        label: 'Revision',
        body: 'You compare the revised cut side by side with the previous version',
      },
      step5: {
        label: 'Done',
        body: 'You receive the final master, and every deliverable stays organized in your assets',
      },
    },
    list: {
      title: 'All requests',
      empty: 'No requests found',
    },
  },
  home: {
    doorsTitle: 'Start or manage campaigns',
    campaignsTitle: 'Influencer & user campaigns',
    campaignsBody: 'Upload your brand direction once—participants join with a photo, post videos, and report performance here.',
    campaignsCta: 'Start a campaign',
    campaignsMore: 'Open campaigns',
    productionTitle: 'Brand films & custom formats',
    productionBody: 'Work directly with the YAGI team from storyboard to final master or reusable studio format.',
    productionCta: 'Request production',
    productionMore: 'View requests',
    productionSecondaryAction: 'Request production',
    campaignDetailLink: 'Campaign & results',
  },
  roomBridge: {
    title: 'Campaign operations tools',
    body: 'Use this room to align on brief files, master format, and chat with the YAGI team. Casting, post checks, and performance reports live in the campaign manager.',
    performance: 'Overview & timeline',
    shortlist: 'Creator shortlist',
    applicants: 'Applicants',
    review: 'Post checks',
    reports: 'Performance report',
    backCampaigns: 'Campaigns',
    backProduction: 'Production requests',
  },
  creatorsShowcase: {
    title: 'Recruit influencers and everyday participants in one place',
    body: 'Participants only upload a single portrait photo—no sample shipping or offline shoot scheduling needed to launch your video campaign.',
    influencerTitle: 'Verified influencers',
    influencerBody: 'Invite creators matched by social platform and follower scale, review applicants, and verify published reels.',
    everydayTitle: 'Everyday participants',
    everydayBody: 'Let customers and regular users star in your brand video format with built-in portrait consent.',
    safetyNote: 'Every participant consents per campaign scope, and published reels are verified before payout.',
    cta: 'Launch a recruiting campaign',
  },
  intakeHeader: {
    campaigns: {
      title: 'Request an influencer & user campaign',
      intro: 'Choose your participant mix and locked brand format direction—no product shipping or offline studio shoots needed.',
    },
    production: {
      title: 'Request brand film or custom format',
      intro: 'Share what you need crafted with the YAGI team from storyboard sign-off to scene-by-scene draft review.',
    },
  },
  shared: {
    filterAll: 'All',
    howClose: 'Close',
  },
  pic: {
    brief: {
      title: 'Campaign brief',
      goal: 'Goal',
      video: 'Video',
      schedule: 'Schedule',
      review: 'In review',
      noShip: 'Zero shipping',
      mixTag: 'Influencers · Users',
      pickTag: 'Brand picks',
    },
    template: {
      title: 'Video template',
      approved: 'Approved',
      photoIn: 'Single photo',
      formatReady: 'Locked brand format',
    },
    recruit: {
      open: 'Recruiting',
      applicants: 'Applicants',
      influencerTag: 'Influencer',
      everydayTag: 'Everyday user',
    },
    pick: {
      picked: 'Selection',
      confirmed: 'Confirmed',
      brandPick: 'Selected',
    },
    post: {
      posted: 'Posts verified',
      multiPost: 'Published across social feeds',
    },
    report: {
      title: 'Report',
      views: 'Views',
      reactions: 'Reactions',
    },
    request: {
      title: 'Production request',
    },
    board: {
      title: 'Storyboard',
      approve: 'Approve',
    },
    draft: {
      title: 'Draft',
      note: 'Note',
    },
    revise: {
      before: 'Previous',
      after: 'New',
    },
    done: {
      title: 'Final',
      saved: 'Saved to assets',
    },
  },
};

export const campaignOpsKo: typeof campaignOpsEn = {
  mode: {
    label: '캠페인 운영',
  },
  rail: {
    campaigns: '캠페인',
    production: '제작 의뢰',
  },
  campaigns: {
    lead: '실물 배송이나 촬영 없이, 참여자 사진 한 장만으로 인플루언서·일반인 브랜드 영상을 확산해요',
    hero: {
      title: '제품 배송·촬영 없이,\n사진 한 장으로 여러 사람의 브랜드 영상을',
      body: '우리 브랜드 포맷을 한 번 정하면 인플루언서와 일반 참여자가 얼굴 사진 한 장으로 참여해 SNS에 올리고, 이곳에서 조회수와 반응을 확인해요.',
      cta: '새 캠페인 의뢰하기',
      proofShip: '실물 배송·오프라인 촬영 없음',
      proofPeople: '인플루언서 · 일반 참여자 선택',
      proofSafety: '초상권 사전 동의 · 성과 리포트',
      visualInputLabel: '참여자 사진 한 장',
      visualOutputLabel: '같은 브랜드 포맷 · 다중 인물 확산',
    },
    audience: {
      title: '누가 브랜드 영상의 주인공이 되나요?',
      subtitle: '팔로워를 보유한 인플루언서 시딩부터 일반 참여자의 자발적 확산까지, 목적에 맞게 선택해 시작할 수 있어요.',
      influencers: {
        title: '인플루언서 시딩',
        body: '팔로워와 채널이 검증된 크리에이터가 브랜드의 고정된 영상 포맷으로 콘텐츠를 제작해 본인 SNS 계정에 올려요.',
        pointOne: '지원자를 직접 골라 선정하거나 야기 팀에 일괄 추천을 맡겨요',
        pointTwo: '실제 게시 링크 확인, 조회수·반응 집계, 원고료 정산을 지원해요',
        cta: '인플루언서 캠페인 의뢰',
      },
      everyday: {
        title: '일반 참여자 확산',
        body: '촬영 장비나 제작 지식이 없는 일반 참여자도 얼굴 사진 한 장만으로 브랜드 포맷에 참여해 SNS에 올릴 수 있어요.',
        pointOne: '샘플 발송이나 촬영 스케줄 조율 없이 여러 사람이 동시에 참여해요',
        pointTwo: '브랜드가 승인한 포맷·조명·제품 컷을 그대로 유지해 품질을 지켜요',
        cta: '일반 참여형 캠페인 의뢰',
      },
    },
    formats: {
      title: '바로 시작할 수 있는 캠페인 포맷',
      subtitle: '캠페인 목적에 맞는 포맷을 고르면 의뢰서에 바로 반영돼요. 전용 포맷은 야기 팀이 브랜드 제품에 맞춰 완성해 드려요.',
      cta: '이 포맷으로 의뢰하기',
      wearable: {
        title: '패션 · 착장 룩북 확산',
        body: '의상을 직접 보내지 않아도 여러 참여자가 같은 무드와 카메라 워킹의 룩북 주인공이 돼요.',
        meta: '참여자 사진 한 장 → 룩북 영상',
      },
      beauty: {
        title: '뷰티 · 제품 클로즈업',
        body: '브랜드가 전달한 제품 컷과 자연스러운 피부 톤을 유지하면서 여러 인물의 후기성 릴스를 만들어요.',
        meta: '제품 컷 고정 → 인물 릴스 확산',
      },
      challenge: {
        title: '트렌드 · 챌린지 숏폼',
        body: '비트와 컷 전환이 살아 있는 세로형 포맷으로 여러 SNS 계정에 같은 브랜드 메시지를 퍼뜨려요.',
        meta: '사진 한 장 → 세로형 숏폼',
      },
    },
    afterGuide: {
      title: '다음 캠페인 포맷 바로 시작하기',
      detailLink: '결과 보기',
    },
    emptyStage: {
      eyebrow: '크리에이터 캠페인',
      stepOne: '포맷·조건 선택',
      stepTwo: '크리에이터 모집',
      stepThree: '게시·성과 집계',
      recommendedTitle: '추천 시작 포맷',
      recommendedCta: '이 포맷으로 열기',
    },
    resultsStrip: {
      total: '전체 캠페인',
      active: '진행 중',
      pending: '확인 대기',
      published: '게시된 콘텐츠',
    },
    how: {
      title: '캠페인은 어떻게 진행되나요?',
      example: '예시 화면이에요',
    },
    steps: {
      step1: {
        label: '브리프',
        body: '인플루언서·일반 참여자 구성을 고르고 목표를 보내면 야기 팀이 검토해요',
      },
      step2: {
        label: '템플릿',
        body: '사진 한 장으로 생성되는 브랜드 전용 포맷 시안을 확인하고 승인해요',
      },
      step3: {
        label: '모집',
        body: '인플루언서와 일반 참여자가 TWINGS에서 얼굴 사진 한 장으로 지원해요',
      },
      step4: {
        label: '선정',
        body: '후보 목록을 보고 직접 선정하거나 야기 팀에 섭외·선정을 맡겨요',
      },
      step5: {
        label: '제작·게시',
        body: '선정된 참여자가 포맷에 맞춰 영상을 만들어 SNS에 올리고 야기 팀이 확인해요',
      },
      step6: {
        label: '리포트',
        body: '올라온 게시물과 누적 조회수·반응을 캠페인 리포트로 받아요',
      },
    },
    list: {
      title: '전체 캠페인',
      empty: '조건에 맞는 캠페인이 없어요',
    },
  },
  production: {
    lead: '브랜드 메인 필름이나 스튜디오·캠페인용 전용 포맷 제작을 야기 팀에 맡겨요',
    hero: {
      title: '브랜드 메인 필름부터 전용 포맷까지\n야기 팀이 처음부터 마감까지 만들어요',
      body: '기획서만 보내면 스토리보드 합의부터 장면별 시안 검수, 최종 고화질 납품까지 전용 룸에서 한 번에 진행할 수 있어요.',
      cta: '새 제작 의뢰하기',
      proofBoard: '스토리보드 사전 합의',
      proofReview: '장면별 시안 검수',
      proofArchive: '완성본 에셋 자동 보관',
    },
    tracks: {
      title: '어떤 작업이 필요하신가요?',
      film: {
        title: '브랜드 필름 · 광고 마스터 제작',
        body: '신제품 런칭 필름, 시즌 화보 영상, 오프라인 매장·광고용 고화질 마스터를 완제품으로 납품해요.',
        cta: '영상 제작 의뢰하기',
      },
      template: {
        title: '브랜드 전용 AI 포맷 제작',
        body: '우리 브랜드 톤과 제품 구도를 고정한 전용 포맷을 만들어 팀과 캠페인에 반복 활용할 수 있어요.',
        cta: '전용 포맷 의뢰하기',
      },
    },
    how: {
      title: '제작 의뢰는 어떻게 진행되나요?',
      example: '예시 화면이에요',
    },
    steps: {
      step1: {
        label: '의뢰 접수',
        body: '만들고 싶은 내용과 참고 자료를 보내면 야기 팀이 검토해요',
      },
      step2: {
        label: '스토리보드',
        body: '야기 팀이 올린 스토리보드 컷을 확인하고 승인해요',
      },
      step3: {
        label: '시안',
        body: '시안 영상을 재생하며 원하는 장면에 의견을 남길 수 있어요',
      },
      step4: {
        label: '수정',
        body: '수정된 새 버전을 이전 버전과 나란히 놓고 비교해요',
      },
      step5: {
        label: '완료',
        body: '최종본을 내려받고 모든 파일은 에셋 공간에 안전하게 남아요',
      },
    },
    list: {
      title: '전체 의뢰',
      empty: '조건에 맞는 의뢰가 없어요',
    },
  },
  home: {
    doorsTitle: '캠페인과 제작 시작하기',
    campaignsTitle: '인플루언서 · 일반 참여자 캠페인',
    campaignsBody: '실물 배송 없이 참여자 사진 한 장만으로 브랜드 영상을 확산하고 조회수·반응을 확인해요.',
    campaignsCta: '캠페인 시작하기',
    campaignsMore: '캠페인 전체 보기',
    productionTitle: '브랜드 필름 · 전용 포맷 제작',
    productionBody: '야기 팀과 스토리보드 합의부터 시안 검수, 최종 마스터 납품까지 한 번에 진행해요.',
    productionCta: '제작 의뢰하기',
    productionMore: '제작 의뢰 보기',
    productionSecondaryAction: '제작 의뢰',
    campaignDetailLink: '캠페인·성과 관리',
  },
  roomBridge: {
    title: '인플루언서·참여자 운영 메뉴',
    body: '이 룸에서는 마스터 포맷 시사와 야기 팀 대화를 진행해요. 크리에이터 후보 선택, 지원자 확인, 게시물 검수와 성과 리포트는 캠페인·성과 상세에서 바로 관리할 수 있어요.',
    performance: '성과 · 진행 타임라인',
    shortlist: '크리에이터 후보',
    applicants: '지원자 관리',
    review: '콘텐츠 확인',
    reports: '성과 리포트',
    backCampaigns: '캠페인',
    backProduction: '제작 의뢰',
  },
  creatorsShowcase: {
    title: '인플루언서와 일반 참여자가 함께 브랜드 영상을 만들어요',
    body: '샘플을 배송하거나 스튜디오를 빌리지 않아도, 참여자가 얼굴 사진 한 장만 올리면 브랜드 포맷에 맞춘 SNS 영상을 만들어 올릴 수 있어요.',
    influencerTitle: '검증된 인플루언서 시딩',
    influencerBody: '팔로워 규모와 채널이 확인된 크리에이터에게 캠페인을 제안하고 게시 여부와 조회수를 한눈에 확인해요.',
    everydayTitle: '일반 참여자 오가닉 확산',
    everydayBody: '브랜드 팬이나 일반 유저가 직접 주인공으로 참여해 자연스러운 후기·챌린지 릴스를 확산해요.',
    safetyNote: '모든 참여자는 캠페인별 초상권·사용 범위 사전 동의 후 참여하며, 실제 게시물 확인 뒤 정산돼요.',
    cta: '참여자 모집 캠페인 의뢰하기',
  },
  intakeHeader: {
    campaigns: {
      title: '인플루언서 · 일반 참여자 캠페인 의뢰',
      intro: '실물 배송이나 오프라인 촬영 없이, 참여자 사진 한 장으로 확산할 캠페인 구성과 포맷 방향을 선택해 주세요.',
    },
    production: {
      title: '영상 · 전용 포맷 제작 의뢰',
      intro: '브랜드 필름이나 전용 포맷 제작 내용을 알려 주세요. 스토리보드 합의 후 시안 검수까지 전용 룸에서 진행해요.',
    },
  },
  shared: {
    filterAll: '전체',
    howClose: '닫기',
  },
  pic: {
    brief: {
      title: '캠페인 브리프',
      goal: '목표',
      video: '포맷 방향',
      schedule: '일정',
      review: '검토 중',
      noShip: '실물 배송 없음',
      mixTag: '인플루언서 · 일반 참여자',
      pickTag: '후보 선정 방식',
    },
    template: {
      title: '브랜드 포맷',
      approved: '승인',
      photoIn: '사진 한 장',
      formatReady: '포맷 고정',
    },
    recruit: {
      open: '모집 중',
      applicants: '지원자',
      influencerTag: '인플루언서',
      everydayTag: '일반 참여자',
    },
    pick: {
      picked: '참여자 선정',
      confirmed: '확정',
      brandPick: '선정 완료',
    },
    post: {
      posted: '게시 확인',
      multiPost: '다중 계정 동시 게시',
    },
    report: {
      title: '캠페인 리포트',
      views: '누적 조회수',
      reactions: '좋아요 · 공유 반응',
    },
    request: {
      title: '제작 의뢰',
    },
    board: {
      title: '스토리보드',
      approve: '승인하기',
    },
    draft: {
      title: '시안',
      note: '의견',
    },
    revise: {
      before: '이전 버전',
      after: '새 버전',
    },
    done: {
      title: '완성본',
      saved: '에셋에 저장됨',
    },
  },
};

export type CampaignOpsCopy = typeof campaignOpsEn;
