import type { Locale } from '@/lib/i18n/config';

export interface FreestyleStudioCopy {
  brandLabel: string;
  pageEyebrow: string;
  pageHeading: string;
  pageSubcopy: string;
  emptyHeroBadge: string;
  emptyHeroTitle: string;
  emptyHeroBody: string;
  emptyEarningsToggle: string;
  emptyDirectUploadCta: string;
  emptyVideoCatalogCta: string;
  starterTitle: string;
  starters: ReadonlyArray<{
    id: string;
    badge: string;
    label: string;
    prompt: string;
    medium: 'image' | 'video';
    compareTwo: boolean;
  }>;
  sessionNew: string;
  sessionUntitled: string;
  sessionListLabel: string;
  signInBanner: string;
  signInCta: string;
  creditsBadgeLabel: string;
  creditsTopupCta: string;
  deductionOrderNote: string;
  subscriptionCreditsLabel: string;
  packCreditsLabel: string;
  starterVideoNotice: string;
  attachLabel: string;
  attachSelfieLabel: string;
  attachSelfieAdded: string;
  attachSelfieMissing: string;
  attachHints: string;
  roleLabels: Record<'person' | 'outfit' | 'backdrop' | 'prop' | 'reference' | 'video_ref' | 'brief_pdf' | 'audio_bgm', string>;
  rightsLabel: string;
  rightsRequiredNotice: string;
  mediumImage: string;
  mediumVideo: string;
  composerPlaceholder: string;
  sendChatCta: string;
  sendingLabel: string;
  generatingLabel: string;
  generateSingleCta: string;
  generateCompareCta: string;
  generateVideoCta: string;
  settingsTitle: string;
  settingsMobileOpen: string;
  settingsMobileClose: string;
  imageModelModeLabel: string;
  imageModelAuto: string;
  imageModelManual: string;
  compareTwoLabel: string;
  compareTwoDesc: string;
  imageAspectLabel: string;
  imageResolutionLabel: string;
  videoEngineLabel: string;
  videoEngineFixedNote: string;
  videoResolutionLabel: string;
  videoDraftBadge: string;
  videoDraftNotice: string;
  videoDurationLabel: string;
  videoModeLabel: string;
  videoModeDirectTitle: string;
  videoModeDirectDesc: string;
  videoModeBlueprintTitle: string;
  videoModeBlueprintDesc: string;
  promptDisclosureLabel: string;
  runStatusPending: string;
  runStatusSucceeded: string;
  runStatusFailed: string;
  runActionSelect: string;
  runActionSelected: string;
  runActionToVideo: string;
  runActionFinalize1080: string;
  runActionRemake720: string;
  runActionPromote: string;
  runActionBlog: string;
  runActionDownload: string;
  draftExpiresNote: string;
  topupModalTitle: string;
  topupModalSubtitle: string;
  topupModalDeductionNote: string;
  topupModalValidity: string;
  topupPopularBadge: string;
  topupBestBadge: string;
  topupCustomLabel: string;
  topupUnitRateHint: string;
  topupSelectedSummaryPattern: string;
  topupPayCta: string;
  topupSuccessBanner: string;
  topupCancelledBanner: string;
  topupCheckoutTitle: string;
  topupCheckoutSubtitle: string;
  topupCheckoutConsent: string;
  topupCheckoutBack: string;
  promoteModalTitle: string;
  promoteModalSubtitle: string;
  promoteTitleEnLabel: string;
  promoteTitleKoLabel: string;
  promoteRoyaltyLabel: string;
  promotePerMakePattern: string;
  promoteVisibilityLabel: string;
  promoteVisibilityPublic: string;
  promoteVisibilityBlogOnly: string;
  promoteLockOutfit: string;
  promoteLockBackdrop: string;
  promoteRightsCheck: string;
  promotePrivacyNotice: string;
  promoteSubmitCta: string;
  blogModalTitle: string;
  blogModalSubtitle: string;
  blogTitleLabel: string;
  blogSummaryLabel: string;
  blogTemplateLabel: string;
  blogTemplateNone: string;
  blogRightsCheck: string;
  blogSubmitCta: string;
  closeLabel: string;
  cancelLabel: string;
  errors: Record<string, string>;
}

const KO: FreestyleStudioCopy = {
  brandLabel: 'Freestyle Studio',
  pageEyebrow: 'Freestyle Studio · AI 크리에이티브 제작 공간',
  pageHeading: '이미지부터 영상까지 자유롭게 만들고,\n마음에 들면 템플릿으로 올려 80% 수익을 받으세요',
  pageSubcopy:
    '참고 사진·영상·기획서 PDF를 올리고 AI 디렉터와 대화하며 원하는 장면을 바로 만들어 보세요. 완성된 결과물은 템플릿으로 공개하고 블로그 글 하단에 바로 연결할 수 있습니다.',
  emptyHeroBadge: '템플릿 공개 시 순이익의 80% 정산',
  emptyHeroTitle: '나만의 결과물로 끝내지 마세요',
  emptyHeroBody:
    '여기서 만든 이미지·영상은 다른 사람이 내 얼굴로 만들 수 있는 템플릿으로 바로 전환할 수 있습니다. 내 원본 얼굴 사진은 비공개로 빠지고, 누군가 만들 때마다 순이익의 80%가 내 수익으로 쌓입니다.',
  emptyEarningsToggle: '예상 수익 시뮬레이터 펼쳐보기',
  emptyDirectUploadCta: '바로 템플릿 올리기 →',
  emptyVideoCatalogCta: '인기 템플릿 둘러보기 ↗',
  starterTitle: '바로 시작해보는 예시',
  starters: [
    {
      id: 'portrait-compare',
      badge: '이미지 · 2모델 비교',
      label: '내 얼굴 룩북을 두 모델로 비교 뽑기',
      prompt:
        '첨부한 내 정면 사진의 얼굴과 피부결을 그대로 살려서, 비 온 뒤 을지로 야간 골목 플래시 스트릿 화보 이미지를 만들어줘. Seedream 5.5랑 Nano Banana 2.1 결과물을 비교해보고 싶어.',
      medium: 'image',
      compareTwo: true,
    },
    {
      id: 'reference-video-draft',
      badge: '영상 · Seedance 2.5 480p 초안',
      label: '참고 영상으로 480p 초안 먼저 뽑기',
      prompt:
        '올린 참고 영상의 카메라 무빙과 조명 분위기를 살려서 5초 480p 초안 영상을 만들어줘. 마음에 들면 1080p로 올릴게.',
      medium: 'video',
      compareTwo: false,
    },
    {
      id: 'pdf-storyboard',
      badge: 'PDF · 기획서 콘티',
      label: '기획서 PDF 읽고 첫 키프레임 생성',
      prompt:
        '첨부한 기획서 PDF의 콘셉트와 무드를 읽고 핵심 컷에 맞는 시안 이미지를 제안한 뒤 생성해줘.',
      medium: 'image',
      compareTwo: false,
    },
  ],
  sessionNew: '새 작업',
  sessionUntitled: '제목 없는 작업',
  sessionListLabel: '작업 목록',
  signInBanner: '로그인하면 파일을 첨부하고 AI 디렉터와 대화하며 바로 이미지를 생성할 수 있습니다.',
  signInCta: '로그인하고 시작하기',
  creditsBadgeLabel: '사용 가능 크레딧',
  creditsTopupCta: '크레딧 충전',
  deductionOrderNote: '구독 월 크레딧이 먼저 차감되고, 부족할 때만 충전 크레딧이 사용됩니다.',
  subscriptionCreditsLabel: '구독 잔여',
  packCreditsLabel: '충전 잔여',
  starterVideoNotice: 'Starter 플랜은 이미지 전용입니다. 영상 제작은 충전 크레딧 또는 Creator 이상 구독이 필요합니다.',
  attachLabel: '파일 첨부 (사진·영상·PDF·오디오)',
  attachSelfieLabel: '내 저장된 얼굴 넣기',
  attachSelfieAdded: '내 정면 사진을 작업에 추가했어요.',
  attachSelfieMissing: '저장된 정면 사진이 아직 없어요. 본인 사진 등록 페이지에서 먼저 올릴 수 있어요.',
  attachHints: '이미지 최대 12MB · 영상 최대 50MB(2~30초) · PDF 최대 20MB · 오디오 최대 50MB',
  roleLabels: {
    person: '내 얼굴/인물',
    outfit: '의상 스타일',
    backdrop: '배경/장소',
    prop: '소품/제품',
    reference: '일반 참조',
    video_ref: '참고 영상',
    brief_pdf: '기획서 PDF',
    audio_bgm: '오디오/사운드',
  },
  rightsLabel: '첨부한 참고 영상·자료에 대한 사용 권리가 있음을 확인했습니다.',
  rightsRequiredNotice: '참고 영상을 직접 참조·복제하려면 위 사용 권리 확인 체크가 필요합니다.',
  mediumImage: '이미지',
  mediumVideo: '영상 (Seedance 2.5)',
  composerPlaceholder: '원하는 장면, 분위기, 바꿀 의상이나 카메라 움직임을 편하게 적어주세요...',
  sendChatCta: 'AI 디렉터에게 제안받기',
  sendingLabel: '분석·설계 중…',
  generatingLabel: '생성 요청 중…',
  generateSingleCta: '이미지 생성',
  generateCompareCta: '2개 모델 동시 비교 생성',
  generateVideoCta: 'Seedance 2.5 생성',
  settingsTitle: '제작 옵션 & 모델',
  settingsMobileOpen: '모델·화질 설정',
  settingsMobileClose: '설정 닫기',
  imageModelModeLabel: '이미지 모델 선택',
  imageModelAuto: 'TWINGS 자동 추천',
  imageModelManual: '직접 모델 고르기',
  compareTwoLabel: '2개 모델 나란히 비교 생성',
  compareTwoDesc: '성격이 다른 두 이미지 모델로 동시에 뽑아보고 마음에 드는 시안을 고를 수 있습니다.',
  imageAspectLabel: '화면 비율',
  imageResolutionLabel: '이미지 해상도',
  videoEngineLabel: '영상 모델',
  videoEngineFixedNote: 'Seedance 2.5 고정 · 비용 손실 방지를 위해 480p 초안부터 제작하는 것을 권장합니다.',
  videoResolutionLabel: '영상 화질',
  videoDraftBadge: '480p 초안 권장',
  videoDraftNotice: '480p 초안을 만든 뒤 마음에 들면 7일 안에 1080p 완성본으로 바로 승격할 수 있습니다.',
  videoDurationLabel: '영상 길이',
  videoModeLabel: '참고 영상 활용 방식',
  videoModeDirectTitle: '직접 참조·복제 (동작·타이밍 유지)',
  videoModeDirectDesc: '올린 영상의 움직임과 구도를 직접 참조해 주인공이나 스타일을 바꿔 생성하고 템플릿으로도 올립니다.',
  videoModeBlueprintTitle: '분위기·구도 블루프린트 (새로 연출)',
  videoModeBlueprintDesc: '영상의 컷·카메라 무빙·색감만 설계로 추출해 원본 영상 없이 새롭게 생성하고 템플릿으로 올립니다.',
  promptDisclosureLabel: 'AI 디렉터 프롬프트 보기',
  runStatusPending: '생성 중…',
  runStatusSucceeded: '완성',
  runStatusFailed: '생성 실패',
  runActionSelect: '대표 시안 선택',
  runActionSelected: '선택됨',
  runActionToVideo: '이 이미지로 영상 만들기',
  runActionFinalize1080: '1080p 완성본으로 올리기',
  runActionRemake720: '720p로 새로 만들기',
  runActionPromote: '템플릿으로 올리기 (80%)',
  runActionBlog: '블로그 글 쓰기',
  runActionDownload: '다운로드',
  draftExpiresNote: '1080p 승격 가능 기간:',
  topupModalTitle: 'Freestyle Studio 크레딧 충전',
  topupModalSubtitle: '1,000 크레딧 단위로 필요한 만큼 선택해 바로 충전하세요.',
  topupModalDeductionNote: '결제 시 먼저 구독 월 크레딧이 사용되고, 부족한 금액만 충전 크레딧에서 차감됩니다.',
  topupModalValidity: '충전일로부터 1년간 사용 가능 · 미사용 시 전액 환불',
  topupPopularBadge: '인기',
  topupBestBadge: '추천 대용량',
  topupCustomLabel: '충전 수량 직접 조절 (1,000 크레딧 단위)',
  topupUnitRateHint: '1,000 cr = 11,500원 (부가세 포함 · 최대 100,000 cr)',
  topupSelectedSummaryPattern: '선택한 충전량: {credits} cr · {amount}',
  topupPayCta: '충전하기',
  topupSuccessBanner: '크레딧 충전이 완료되어 바로 사용할 수 있습니다.',
  topupCancelledBanner: '크레딧 충전 결제가 취소되었습니다.',
  topupCheckoutTitle: 'Freestyle Studio 크레딧 충전 결제',
  topupCheckoutSubtitle: '결제 완료 즉시 내 계정에 크레딧이 반영됩니다.',
  topupCheckoutConsent: '충전 즉시 사용 가능한 디지털 크레딧 공급 및 청약철회 안내에 동의합니다.',
  topupCheckoutBack: 'Freestyle Studio로 돌아가기',
  promoteModalTitle: '내 작업물을 템플릿으로 올리기 (순이익 80%)',
  promoteModalSubtitle: '이 작업의 연출과 구도를 템플릿 초안으로 옮겨 누구나 내 얼굴을 넣어 만들 수 있게 합니다.',
  promoteTitleEnLabel: '영문 템플릿 제목',
  promoteTitleKoLabel: '한국어 템플릿 제목',
  promoteRoyaltyLabel: '추가 수익금 설정 (0원~5,000원)',
  promotePerMakePattern: '구매자 1회 제작당 내 정산 예상 수익: +{amount}원 (순이익 80%)',
  promoteVisibilityLabel: '공개 범위',
  promoteVisibilityPublic: '전체 템플릿 목록에 공개',
  promoteVisibilityBlogOnly: '블로그 글 전용 (목록 비공개)',
  promoteLockOutfit: '내 의상 스타일 고정 (해제 시 구매자 옷 사진 첨부 가능)',
  promoteLockBackdrop: '내 배경 분위기 고정 (해제 시 구매자 배경 사진 첨부 가능)',
  promoteRightsCheck: '결과물과 고정 참조 자료를 템플릿 예시·소스로 공개할 권리가 있음을 확인합니다.',
  promotePrivacyNotice: '내 원본 얼굴 사진은 템플릿에 절대 남지 않고, 다음 사용자의 얼굴 사진 자리로 바뀝니다.',
  promoteSubmitCta: '템플릿 초안 만들고 편집기 열기 →',
  blogModalTitle: '블로그 제작기 초안 만들기',
  blogModalSubtitle: '결과물·프롬프트와 함께 독자가 바로 만들어볼 수 있는 템플릿 카드를 글 하단에 붙입니다.',
  blogTitleLabel: '블로그 글 제목',
  blogSummaryLabel: '한 줄 소개 (선택)',
  blogTemplateLabel: '글 하단에 연결할 내 공개 템플릿',
  blogTemplateNone: '연결할 공개 템플릿 없음 (글만 먼저 작성)',
  blogRightsCheck: '이 작업물을 내 블로그에 게시할 권리가 있음을 확인합니다.',
  blogSubmitCta: '블로그 초안 열고 편집하기 →',
  closeLabel: '닫기',
  cancelLabel: '취소',
  errors: {
    sign_in_required: '로그인 후 이용할 수 있습니다.',
    insufficient_credits: '사용 가능한 크레딧이 부족합니다. 크레딧 팩을 충전해주세요.',
    rights_required: '참고 영상·자료 사용 권리 확인 체크가 필요합니다.',
    bad_file: '지원하지 않는 파일 형식입니다. 이미지(JPG/PNG/WebP), 영상(MP4/MOV/WebM), PDF, 오디오(MP3/WAV/M4A)만 올려주세요.',
    too_large: '파일 크기가 제한을 초과했습니다.',
    provider_unavailable: '생성 서버가 일시적으로 응답하지 않습니다. 사용되지 않은 크레딧은 자동 반환됩니다.',
    provider_rejected: '안전 정책 기준에 맞지 않아 생성이 거절되었습니다.',
    draft_expired: '480p 초안의 1080p 승격 가능 기간(7일)이 지났습니다. 720p 또는 새 초안으로 제작해주세요.',
    invalid: '입력값을 다시 확인해주세요.',
    rate_limited: '요청이 너무 빠릅니다. 잠시 후 다시 시도해주세요.',
    store_checkout_unavailable: '모바일 앱에서는 웹 결제를 이용할 수 없습니다. twings.app 웹에서 충전해주세요.',
    unavailable: '일시적인 오류가 발생했습니다. 잠시 후 다시 시도해주세요.',
  },
};

const EN: FreestyleStudioCopy = {
  brandLabel: 'Freestyle Studio',
  pageEyebrow: 'Freestyle Studio · Open Creation Workspace',
  pageHeading: 'Create images & videos freely,\nand earn 80% when you share them as templates',
  pageSubcopy:
    'Attach reference photos, videos, or a PDF brief and direct your scene in chat. Turn any finished result into a reusable template and link it right at the bottom of your blog post.',
  emptyHeroBadge: 'Earn 80% net profit per template make',
  emptyHeroTitle: 'Don’t stop at a one-off render',
  emptyHeroBody:
    'Promote any creation here into a template others can star in with their own photo. Your personal selfie stays private, and 80% of the net profit goes to you every time someone makes it.',
  emptyEarningsToggle: 'Preview potential template earnings',
  emptyDirectUploadCta: 'Upload a template directly →',
  emptyVideoCatalogCta: 'Browse popular templates ↗',
  starterTitle: 'Quick ways to start',
  starters: [
    {
      id: 'portrait-compare',
      badge: 'Image · Compare 2 models',
      label: 'Compare my lookbook portrait across 2 models',
      prompt:
        'Keep the exact facial features and natural skin texture from my attached selfie, and create a rainy night street press-flash lookbook portrait. Let me compare Seedream 5.5 and Nano Banana 2.1.',
      medium: 'image',
      compareTwo: true,
    },
    {
      id: 'reference-video-draft',
      badge: 'Video · Seedance 2.5 480p Draft',
      label: 'Make a 480p draft from a reference clip',
      prompt:
        'Use the camera movement and lighting mood from my attached reference video to render a 5-second 480p draft first so I can promote it to 1080p if it looks great.',
      medium: 'video',
      compareTwo: false,
    },
    {
      id: 'pdf-storyboard',
      badge: 'PDF · Brief to keyframe',
      label: 'Read a PDF brief and generate the opening frame',
      prompt:
        'Read the attached PDF brief and propose and generate an opening editorial still matching its mood and shot list.',
      medium: 'image',
      compareTwo: false,
    },
  ],
  sessionNew: 'New session',
  sessionUntitled: 'Untitled session',
  sessionListLabel: 'Sessions',
  signInBanner: 'Sign in to attach files, chat with the AI director, and start generating.',
  signInCta: 'Sign in to create',
  creditsBadgeLabel: 'Available credits',
  creditsTopupCta: 'Buy credits',
  deductionOrderNote: 'Monthly subscription credits are used first; top-up pack credits cover the rest.',
  subscriptionCreditsLabel: 'Subscription',
  packCreditsLabel: 'Top-up packs',
  starterVideoNotice: 'The Starter plan covers images only. Add top-up credits or upgrade to Creator+ for video.',
  attachLabel: 'Attach (Image · Video · PDF · Audio)',
  attachSelfieLabel: 'Use my saved selfie',
  attachSelfieAdded: 'Added your saved front selfie to this session.',
  attachSelfieMissing: 'No saved selfie found yet. Upload one on your photo page first.',
  attachHints: 'Images ≤ 12 MB · Video ≤ 50 MB (2–30s) · PDF ≤ 20 MB · Audio ≤ 50 MB',
  roleLabels: {
    person: 'Person / Selfie',
    outfit: 'Outfit style',
    backdrop: 'Backdrop / Place',
    prop: 'Prop / Product',
    reference: 'General ref',
    video_ref: 'Reference video',
    brief_pdf: 'Brief PDF',
    audio_bgm: 'Audio / Sound',
  },
  rightsLabel: 'I confirm I hold the rights to use the attached reference video and materials.',
  rightsRequiredNotice: 'Please confirm usage rights before running a direct reference video.',
  mediumImage: 'Image',
  mediumVideo: 'Video (Seedance 2.5)',
  composerPlaceholder: 'Describe the scene, mood, outfit swap, or camera motion you want...',
  sendChatCta: 'Ask AI Director',
  sendingLabel: 'Directing…',
  generatingLabel: 'Starting render…',
  generateSingleCta: 'Generate image',
  generateCompareCta: 'Compare 2 models side by side',
  generateVideoCta: 'Generate with Seedance 2.5',
  settingsTitle: 'Models & Controls',
  settingsMobileOpen: 'Models & settings',
  settingsMobileClose: 'Close settings',
  imageModelModeLabel: 'Image model selection',
  imageModelAuto: 'TWINGS Auto Pick',
  imageModelManual: 'Pick model manually',
  compareTwoLabel: 'Compare 2 models in parallel',
  compareTwoDesc: 'Generate two versions side by side using contrasting image models and pick your favorite.',
  imageAspectLabel: 'Aspect ratio',
  imageResolutionLabel: 'Image resolution',
  videoEngineLabel: 'Video engine',
  videoEngineFixedNote: 'Fixed to Seedance 2.5 · Start with a 480p draft before upgrading to 1080p.',
  videoResolutionLabel: 'Video resolution',
  videoDraftBadge: '480p Draft recommended',
  videoDraftNotice: 'Preview at 480p first, then finalize to 1080p within 7 days.',
  videoDurationLabel: 'Duration',
  videoModeLabel: 'Reference video mode',
  videoModeDirectTitle: 'Direct Reference (preserve motion & timing)',
  videoModeDirectDesc: 'Pass your uploaded video directly to swap the subject or styling while keeping motion, and promote as a template.',
  videoModeBlueprintTitle: 'Blueprint Extraction (recreate mood & camera)',
  videoModeBlueprintDesc: 'Extract cuts, camera moves, and lighting into text only and render fresh without sending the original clip.',
  promptDisclosureLabel: 'View compiled prompt',
  runStatusPending: 'Rendering…',
  runStatusSucceeded: 'Ready',
  runStatusFailed: 'Failed',
  runActionSelect: 'Pick winner',
  runActionSelected: 'Selected',
  runActionToVideo: 'Animate into video',
  runActionFinalize1080: 'Finalize in 1080p',
  runActionRemake720: 'Remake in 720p',
  runActionPromote: 'Promote to template (80%)',
  runActionBlog: 'Write blog post',
  runActionDownload: 'Download',
  draftExpiresNote: '1080p finalize window ends:',
  topupModalTitle: 'Top up Freestyle Studio Credits',
  topupModalSubtitle: 'Buy exactly what you need in 1,000-credit increments.',
  topupModalDeductionNote: 'Monthly subscription credits are always deducted first; top-up credits cover only the remainder.',
  topupModalValidity: 'Valid for 1 year from purchase · Full refund when unused',
  topupPopularBadge: 'Popular',
  topupBestBadge: 'Best value',
  topupCustomLabel: 'Adjust amount (in 1,000-credit steps)',
  topupUnitRateHint: '1,000 cr = 11,500 KRW (VAT incl. · up to 100,000 cr)',
  topupSelectedSummaryPattern: 'Selected top-up: {credits} cr · {amount}',
  topupPayCta: 'Top up now',
  topupSuccessBanner: 'Credit pack added to your balance and ready to use.',
  topupCancelledBanner: 'Credit pack checkout was cancelled.',
  topupCheckoutTitle: 'Freestyle Studio Credit Top-Up',
  topupCheckoutSubtitle: 'Credits become available immediately after payment confirmation.',
  topupCheckoutConsent: 'I agree to immediate delivery of digital studio credits and the withdrawal terms.',
  topupCheckoutBack: 'Back to Freestyle Studio',
  promoteModalTitle: 'Promote Creation to Template (80% Share)',
  promoteModalSubtitle: 'Pre-fill a reusable template draft from this creation so others can cast their own photo.',
  promoteTitleEnLabel: 'English template title',
  promoteTitleKoLabel: 'Korean template title',
  promoteRoyaltyLabel: 'Creator bonus (0–5,000 KRW)',
  promotePerMakePattern: 'Estimated 80% net payout per make: +{amount} KRW',
  promoteVisibilityLabel: 'Catalog visibility',
  promoteVisibilityPublic: 'Public template catalog',
  promoteVisibilityBlogOnly: 'Blog-only (unlisted from catalog)',
  promoteLockOutfit: 'Lock my outfit styling (uncheck to let buyers upload outfit photos)',
  promoteLockBackdrop: 'Lock my backdrop mood (uncheck to let buyers upload backdrop photos)',
  promoteRightsCheck: 'I confirm I hold the rights to publish this result and fixed non-person references as a template.',
  promotePrivacyNotice: 'Your personal selfie is never saved into the template; it becomes an empty slot for buyers.',
  promoteSubmitCta: 'Create draft & open editor →',
  blogModalTitle: 'Create Blog Post Draft',
  blogModalSubtitle: 'Pre-fill a making-of story, prompt block, and a bottom template card visitors can run directly.',
  blogTitleLabel: 'Blog post title',
  blogSummaryLabel: 'Short summary (optional)',
  blogTemplateLabel: 'Template card at the bottom of this post',
  blogTemplateNone: 'No published template yet (write post first)',
  blogRightsCheck: 'I confirm I hold the rights to publish this work on my blog.',
  blogSubmitCta: 'Create draft & open blog editor →',
  closeLabel: 'Close',
  cancelLabel: 'Cancel',
  errors: {
    sign_in_required: 'Please sign in first.',
    insufficient_credits: 'Not enough credits available. Please top up a credit pack.',
    rights_required: 'Please confirm you hold usage rights for the attached reference video.',
    bad_file: 'Unsupported file format. Please upload JPG/PNG/WebP, MP4/MOV/WebM, PDF, or MP3/WAV/M4A.',
    too_large: 'File exceeds the maximum allowed size.',
    provider_unavailable: 'The generation service is temporarily unavailable. Any unused credits were released.',
    provider_rejected: 'Generation was refused by safety moderation.',
    draft_expired: 'The 7-day window to finalize this 480p draft has expired. Please start a 720p render or a new draft.',
    invalid: 'Please check your inputs and try again.',
    rate_limited: 'Too many requests. Please wait a moment and try again.',
    store_checkout_unavailable: 'Web checkout is unavailable inside the mobile app. Please top up at twings.app.',
    unavailable: 'Something went wrong temporarily. Please try again shortly.',
  },
};

export function getFreestyleCopy(locale: Locale): FreestyleStudioCopy {
  return locale === 'ko' ? KO : EN;
}
