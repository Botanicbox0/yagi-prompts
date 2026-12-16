import type { Locale } from '@/lib/i18n/config';

export interface FreestyleStudioCopy {
  brandLabel: string;
  pageEyebrow: string;
  pageHeading: string;
  pageSubcopy: string;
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
  sidebarSearchPlaceholder: string;
  sidebarEmptySearch: string;
  sidebarMcpCta: string;
  sidebarToggleLabel: string;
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
  generatePrimaryCta: string;
  generateSingleCta: string;
  generateCompareCta: string;
  generateVideoCta: string;
  askBeforeGeneratingLabel: string;
  outfitMaskNotice: string;
  outfitMaskActionMask: string;
  outfitMaskActionGarmentOnly: string;
  outfitMaskDoneBadge: string;
  happywanPersonGatedNote: string;
  sourceCardBadge: string;
  sourceCardPresetBadge: string;
  sourceCardOpenBlog: string;
  sourceCardOpenTemplate: string;
  presetReadyNotice: string;
  longPromptNotice: string;
  clarifyTitle: string;
  clarifyReadyCta: string;
  clarifyUseSelfie: string;
  clarifyUploadFace: string;
  clarifyUploadPet: string;
  clarifyUploadOutfit: string;
  clarifyKeepOutfit: string;
  clarifySwitchBlueprint: string;
  a2uiCardTitle: string;
  a2uiFaceStepLabel: string;
  a2uiFashionStepLabel: string;
  a2uiFashionKeep: string;
  a2uiFashionSwap: string;
  a2uiExtraStepLabel: string;
  a2uiCostConfirmTitle: string;
  a2uiConfirmGenerateCta: string;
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
  runActionRefineV2: string;
  runActionPromote: string;
  runActionBlog: string;
  runActionDownload: string;
  draftExpiresNote: string;
  v2RefiningNotice: string;
  expiredDraftNotice: string;
  recreateTabLabel: string;
  myProjectsTabLabel: string;
  recreateSectionDesc: string;
  recreateActionCta: string;
  recreateImageActionCta: string;
  recreateDetailCta: string;
  recreateEmptyLabel: string;
  recreateChipLabel: string;
  recreateRestoreDraftCta: string;
  askLockedVideoHint: string;
  switchSeedanceCta: string;
  myProjectsEmptyLabel: string;
  bottomCreatorNote: string;
  mcpModalTitle: string;
  mcpModalDesc: string;
  mcpWorkspaceLinkLabel: string;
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
  brandLabel: 'Twing Studio',
  pageEyebrow: 'TWINGS AI MEDIA ENGINE',
  pageHeading: 'Create Exceptional Quality,\nwith Minimum Effort',
  pageSubcopy:
    '정면 사진, 의상·참고 영상, 오디오·기획서를 올려 인물 표현에 특화된 AI 이미지와 영상을 바로 만듭니다.',
  emptyDirectUploadCta: '바로 템플릿 올리기 →',
  emptyVideoCatalogCta: '인기 템플릿 둘러보기 ↗',
  starterTitle: '바로 시작해 보기',
  starters: [
    {
      id: 'portrait-compare',
      badge: '이미지 · 2모델 비교',
      label: '내 얼굴 룩북 두 모델로 비교하기',
      prompt:
        '첨부한 정면 사진의 얼굴과 피부결을 그대로 살려서, 비 온 뒤 야간 골목 플래시 스트릿 화보 이미지를 만들어줘.',
      medium: 'image',
      compareTwo: true,
    },
    {
      id: 'reference-video-draft',
      badge: '영상 · 480p 초안',
      label: '참고 영상으로 480p 초안 만들기',
      prompt:
        '올린 참고 영상의 카메라 무빙과 조명 분위기를 살려서 5초 480p 초안 영상을 만들어줘.',
      medium: 'video',
      compareTwo: false,
    },
    {
      id: 'pdf-storyboard',
      badge: 'PDF · 기획서 콘티',
      label: '기획서 PDF로 첫 장면 만들기',
      prompt:
        '첨부한 기획서 PDF의 콘셉트와 무드를 읽고 핵심 컷에 맞는 시안 이미지를 생성해줘.',
      medium: 'image',
      compareTwo: false,
    },
  ],
  sessionNew: '새 작업',
  sessionUntitled: '제목 없는 작업',
  sessionListLabel: '내 프로젝트',
  sidebarSearchPlaceholder: '작업 검색',
  sidebarEmptySearch: '일치하는 작업이 없습니다.',
  sidebarMcpCta: 'MCP 연결',
  sidebarToggleLabel: '사이드바 열기/닫기',
  signInBanner: '로그인하면 파일을 첨부하고 바로 이미지와 영상을 만들 수 있습니다.',
  signInCta: '로그인하고 시작하기',
  creditsBadgeLabel: '크레딧',
  creditsTopupCta: '크레딧 충전',
  deductionOrderNote: '구독 월 크레딧이 먼저 차감되고, 부족할 때 충전 크레딧이 사용됩니다.',
  subscriptionCreditsLabel: '구독 잔여',
  packCreditsLabel: '충전 잔여',
  starterVideoNotice: 'Starter 플랜은 이미지 전용입니다. 영상은 충전 크레딧 또는 Creator 이상 구독이 필요합니다.',
  attachLabel: '파일 첨부',
  attachSelfieLabel: '내 얼굴',
  attachSelfieAdded: '저장된 정면 사진을 작업에 추가했어요.',
  attachSelfieMissing: '저장된 정면 사진이 아직 없어요. 본인 사진 페이지에서 먼저 등록해 주세요.',
  attachHints: '이미지 12MB · 영상 50MB(2~30초) · PDF 20MB · 오디오 50MB',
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
  rightsRequiredNotice: '참고 영상을 직접 참조하려면 위 사용 권리 확인이 필요합니다.',
  mediumImage: '이미지',
  mediumVideo: '영상',
  composerPlaceholder: '만들고 싶은 장면, 바꿀 의상이나 카메라 움직임을 편하게 적어주세요...',
  sendChatCta: 'AI 디렉터',
  sendingLabel: '설계 중…',
  generatingLabel: '생성 중…',
  generatePrimaryCta: '생성 요청하기',
  generateSingleCta: '이미지 생성 요청',
  generateCompareCta: '2모델 비교 요청',
  generateVideoCta: '영상 생성 요청',
  askBeforeGeneratingLabel: '생성 전 확인',
  outfitMaskNotice: '의상 참고 사진에 다른 인물 얼굴이 포함될 수 있어요. 가림 적용 후 생성할 수 있습니다.',
  outfitMaskActionMask: '상단 얼굴 자동 가리기',
  outfitMaskActionGarmentOnly: '의상만 있는 사진입니다',
  outfitMaskDoneBadge: '얼굴 가림 완료',
  happywanPersonGatedNote: 'HappyWan 인물 직접 참조는 준비 중입니다. 인물 사진 시 Seedance 2.5를 선택해 주세요.',
  sourceCardBadge: '기준 작품',
  sourceCardPresetBadge: '프리셋 연동됨',
  sourceCardOpenBlog: '원본 글 보기 ↗',
  sourceCardOpenTemplate: '원본 템플릿 보기 ↗',
  presetReadyNotice: '우측 생성 요청하기를 누르면 프롬프트대로 제작을 시작합니다.',
  longPromptNotice: '장문 프롬프트(4,000자 초과)가 설정되어 있습니다. 우측 생성 요청하기 버튼으로 실행해 주세요.',
  clarifyTitle: '생성 전 확인 항목',
  clarifyReadyCta: '준비 완료 · 예상 크레딧 확인 후 생성 요청하기',
  clarifyUseSelfie: '저장된 내 얼굴 사진 사용',
  clarifyUploadFace: '얼굴 사진 올리기',
  clarifyUploadPet: '반려동물 사진 올리기',
  clarifyUploadOutfit: '의상 사진 올리기 (얼굴 자동 가림)',
  clarifyKeepOutfit: '기존 의상 유지',
  clarifySwitchBlueprint: '장면 무드만 참고해 새로 연출',
  a2uiCardTitle: '생성 전 최종 확인',
  a2uiFaceStepLabel: '1. 인물 기준 (내 얼굴)',
  a2uiFashionStepLabel: '2. 의상 참고 적용',
  a2uiFashionKeep: '기존 스타일 유지',
  a2uiFashionSwap: '의상 사진 적용',
  a2uiExtraStepLabel: '3. 비율 · 길이 · 요청',
  a2uiCostConfirmTitle: '예상 소모 크레딧 확인',
  a2uiConfirmGenerateCta: '확인 후 생성 요청하기',
  settingsTitle: '모델 · 옵션',
  settingsMobileOpen: '옵션',
  settingsMobileClose: '닫기',
  imageModelModeLabel: '이미지 모델',
  imageModelAuto: 'AUTO',
  imageModelManual: '직접 선택',
  compareTwoLabel: '2모델 동시 비교',
  compareTwoDesc: '두 이미지 모델을 나란히 비교해 고를 수 있습니다.',
  imageAspectLabel: '비율',
  imageResolutionLabel: '해상도',
  videoEngineLabel: '영상 모델',
  videoEngineFixedNote: 'Seedance 2.5는 480p 초안 확인 후 1080p 승격을 지원합니다.',
  videoResolutionLabel: '영상 화질',
  videoDraftBadge: '480p 초안 권장',
  videoDraftNotice: '480p 초안 확인 뒤 7일 안에 1080p 완성본으로 올릴 수 있습니다.',
  videoDurationLabel: '길이',
  videoModeLabel: '영상 참조 방식',
  videoModeDirectTitle: '직접 참조 (동작 유지)',
  videoModeDirectDesc: '올린 영상의 움직임과 타이밍을 직접 참조해 새 장면을 만듭니다.',
  videoModeBlueprintTitle: '블루프린트 (분위기 재연출)',
  videoModeBlueprintDesc: '구도와 카메라 무빙만 추출해 원본 영상 없이 새롭게 생성합니다.',
  promptDisclosureLabel: '컴파일된 프롬프트 보기',
  runStatusPending: '생성 중…',
  runStatusSucceeded: '완성',
  runStatusFailed: '생성 실패',
  runActionSelect: '대표 선택',
  runActionSelected: '선택됨',
  runActionToVideo: '이 이미지로 영상 만들기',
  runActionFinalize1080: '1080p 완성',
  runActionRemake720: '720p 다시 만들기',
  runActionRefineV2: '수정이 필요하신가요? · 다시 다듬기',
  runActionPromote: '템플릿으로 올려 수익 만들기',
  runActionBlog: '블로그 글 쓰기',
  runActionDownload: '다운로드',
  draftExpiresNote: '1080p 승격 마감:',
  v2RefiningNotice: '이전 결과를 바탕으로 다듬는 중입니다. 수정할 부분만 적어 생성 요청하기를 눌러 주세요.',
  expiredDraftNotice: '7일이 지난 초안이라 1080p 직접 승격 기간이 종료되었어요. 같은 설정으로 새 버전을 생성할 수 있습니다.',
  recreateTabLabel: '다시 만들기',
  myProjectsTabLabel: '내 프로젝트',
  recreateSectionDesc: '마음에 드는 장면을 골라 내 얼굴과 스타일에 맞춰 다시 만들어 보세요.',
  recreateActionCta: '이 영상 커스텀하기',
  recreateImageActionCta: '이 이미지 커스텀하기',
  recreateDetailCta: '자세히 보기',
  recreateEmptyLabel: '공개된 다시 만들기 작품이 아직 없습니다.',
  recreateChipLabel: '기준 작품',
  recreateRestoreDraftCta: '이전 입력 복구',
  askLockedVideoHint: '크레딧 소진을 막기 위해 영상 생성 전 확인 절차가 필요합니다.',
  switchSeedanceCta: 'Seedance 2.5로 전환',
  myProjectsEmptyLabel: '아직 생성한 프로젝트가 없습니다. 위 입력창에서 첫 작업을 시작해 보세요.',
  bottomCreatorNote: '완성한 장면을 템플릿으로 공개해 수익을 만들 수 있어요.',
  mcpModalTitle: 'Twing Studio MCP 연결',
  mcpModalDesc: '로컬 Claude Code 또는 Codex에서 Twing Studio 프로젝트를 만들고 대화를 이어갈 수 있습니다. 실제 결제 차감과 셀카 동의는 웹 확인 카드에서만 진행됩니다.',
  mcpWorkspaceLinkLabel: 'MCP 토큰 관리 열기 →',
  topupModalTitle: 'Twing Studio 크레딧 충전',
  topupModalSubtitle: '1,000 크레딧 단위로 필요한 만큼 선택해 바로 충전하세요.',
  topupModalDeductionNote: '결제 시 먼저 구독 월 크레딧이 사용되고, 부족한 금액만 충전 크레딧에서 차감됩니다.',
  topupModalValidity: '충전일로부터 1년간 사용 가능 · 미사용 시 전액 환불',
  topupPopularBadge: '인기',
  topupBestBadge: '대용량',
  topupCustomLabel: '충전 수량 직접 조절 (1,000 크레딧 단위)',
  topupUnitRateHint: '1,000 cr = 11,500원 (부가세 포함)',
  topupSelectedSummaryPattern: '선택한 충전량: {credits} cr · {amount}',
  topupPayCta: '충전하기',
  topupSuccessBanner: '크레딧 충전이 완료되어 바로 사용할 수 있습니다.',
  topupCancelledBanner: '크레딧 충전 결제가 취소되었습니다.',
  topupCheckoutTitle: 'Twing Studio 크레딧 충전 결제',
  topupCheckoutSubtitle: '결제 완료 즉시 내 계정에 크레딧이 반영됩니다.',
  topupCheckoutConsent: '충전 즉시 사용 가능한 디지털 크레딧 공급 및 청약철회 안내에 동의합니다.',
  topupCheckoutBack: 'Twing Studio로 돌아가기',
  promoteModalTitle: '내 작업물을 템플릿으로 올리기',
  promoteModalSubtitle: '이 작업의 구도와 무드를 템플릿 초안으로 옮겨 다른 사용자도 자신의 사진으로 만들 수 있게 합니다.',
  promoteTitleEnLabel: '영문 템플릿 제목',
  promoteTitleKoLabel: '한국어 템플릿 제목',
  promoteRoyaltyLabel: '추가 수익금 설정 (0원~5,000원)',
  promotePerMakePattern: '구매자 1회 제작당 설정 추가 수익금: +{amount}원 (수수료·원가 기준 별도 정산)',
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
    fashion_face_mask_required: '의상 참고 사진의 얼굴 가림 또는 의상 전용 확인이 필요합니다.',
    cost_confirmation_required: '예상 크레딧 확인 카드에서 비용을 확인한 뒤 생성해 주세요.',
    happywan_person_ref_gated: '인물 사진 참조가 포함된 영상은 Seedance 2.5 모델로 생성해 주세요.',
    starter_video_blocked: 'Starter 플랜에서는 영상 생성을 이용할 수 없습니다.',
    bad_file: '지원하지 않는 파일 형식입니다. 이미지(JPG/PNG/WebP), 영상(MP4/MOV/WebM), PDF, 오디오(MP3/WAV/M4A)만 올려주세요.',
    too_large: '파일 크기가 제한을 초과했습니다.',
    provider_unavailable: '생성 서버가 일시적으로 응답하지 않습니다. 사용되지 않은 크레딧은 자동 반환됩니다.',
    provider_rejected: '생성 엔진의 안전·콘텐츠 정책(저작권·실존 인물·민감 표현 등)으로 생성이 차단되었어요. 프롬프트나 참조를 수정해 다시 시도해 주세요.',
    provider_copyright: '저작권이나 유명 캐릭터·브랜드 보호 정책으로 생성이 차단되었어요. 캐릭터명·브랜드명·작품명을 빼고 오리지널 묘사로 바꿔 다시 시도해 주세요.',
    draft_expired: '480p 초안의 1080p 승격 가능 기간(7일)이 지났습니다. 720p 또는 새 초안으로 제작해주세요.',
    invalid: '입력값을 다시 확인해주세요.',
    rate_limited: '요청이 너무 빠릅니다. 잠시 후 다시 시도해주세요.',
    store_checkout_unavailable: '모바일 앱에서는 웹 결제를 이용할 수 없습니다. twings.app 웹에서 충전해주세요.',
    unavailable: '일시적인 오류가 발생했습니다. 잠시 후 다시 시도해주세요.',
  },
};

const EN: FreestyleStudioCopy = {
  brandLabel: 'Twing Studio',
  pageEyebrow: 'TWINGS AI MEDIA ENGINE',
  pageHeading: 'Create Exceptional Quality,\nwith Minimum Effort',
  pageSubcopy:
    'Bring your front photo, outfit references, clips, or PDF briefs to create portrait-grade AI images and video.',
  emptyDirectUploadCta: 'Upload a template directly →',
  emptyVideoCatalogCta: 'Explore templates ↗',
  starterTitle: 'Quick ways to start',
  starters: [
    {
      id: 'portrait-compare',
      badge: 'Image · Compare 2 models',
      label: 'Compare my lookbook portrait across 2 models',
      prompt:
        'Keep the exact facial features and natural skin texture from my attached photo and create a rainy night street lookbook portrait.',
      medium: 'image',
      compareTwo: true,
    },
    {
      id: 'reference-video-draft',
      badge: 'Video · 480p Draft',
      label: 'Make a 480p draft from a reference clip',
      prompt:
        'Use the camera motion and lighting mood from my attached reference clip to render a 5-second 480p draft.',
      medium: 'video',
      compareTwo: false,
    },
    {
      id: 'pdf-storyboard',
      badge: 'PDF · Brief to frame',
      label: 'Read a PDF brief and generate the opening still',
      prompt:
        'Read the attached PDF brief and generate an opening editorial frame matching its mood and shot list.',
      medium: 'image',
      compareTwo: false,
    },
  ],
  sessionNew: 'New project',
  sessionUntitled: 'Untitled project',
  sessionListLabel: 'My projects',
  sidebarSearchPlaceholder: 'Search projects',
  sidebarEmptySearch: 'No matching projects.',
  sidebarMcpCta: 'Try MCP',
  sidebarToggleLabel: 'Toggle sidebar',
  signInBanner: 'Sign in to attach references, run interactive steps, and generate images or video.',
  signInCta: 'Sign in to create',
  creditsBadgeLabel: 'Credits',
  creditsTopupCta: 'Top up',
  deductionOrderNote: 'Monthly subscription credits are deducted first; top-up credits cover the rest.',
  subscriptionCreditsLabel: 'Subscription',
  packCreditsLabel: 'Top-up packs',
  starterVideoNotice: 'Starter covers images only. Add top-up credits or upgrade to Creator+ for video.',
  attachLabel: 'Attach',
  attachSelfieLabel: 'My face',
  attachSelfieAdded: 'Added your saved front photo to this project.',
  attachSelfieMissing: 'No saved photo found yet. Upload one on your photo page first.',
  attachHints: 'Image ≤ 12 MB · Video ≤ 50 MB (2–30s) · PDF ≤ 20 MB · Audio ≤ 50 MB',
  roleLabels: {
    person: 'Person / Face',
    outfit: 'Outfit style',
    backdrop: 'Backdrop / Place',
    prop: 'Prop / Product',
    reference: 'General ref',
    video_ref: 'Reference video',
    brief_pdf: 'Brief PDF',
    audio_bgm: 'Audio / Sound',
  },
  rightsLabel: 'I confirm I hold the rights to use the attached reference video and materials.',
  rightsRequiredNotice: 'Confirm usage rights before running a direct reference video.',
  mediumImage: 'Image',
  mediumVideo: 'Video',
  composerPlaceholder: 'Describe the scene, outfit change, or camera movement you want...',
  sendChatCta: 'AI Director',
  sendingLabel: 'Directing…',
  generatingLabel: 'Generating…',
  generatePrimaryCta: 'Request generation',
  generateSingleCta: 'Request image',
  generateCompareCta: 'Compare 2 models',
  generateVideoCta: 'Request video',
  askBeforeGeneratingLabel: 'Ask before generating',
  outfitMaskNotice: 'Outfit photos may contain another person’s face. Mask the upper head band or confirm garment-only before generating.',
  outfitMaskActionMask: 'Mask face region',
  outfitMaskActionGarmentOnly: 'Garment only (no face)',
  outfitMaskDoneBadge: 'Face masked',
  happywanPersonGatedNote: 'HappyWan person reference is currently gated. Choose Seedance 2.5 when using face assets.',
  sourceCardBadge: 'Reference work',
  sourceCardPresetBadge: 'Preset linked',
  sourceCardOpenBlog: 'Open original post ↗',
  sourceCardOpenTemplate: 'Open original template ↗',
  presetReadyNotice: 'Click Request generation on the right to start.',
  longPromptNotice: 'A long prompt (>4,000 chars) is loaded. Click Request generation on the right to run it.',
  clarifyTitle: 'Check before generating',
  clarifyReadyCta: 'All set · Review credits & request generation',
  clarifyUseSelfie: 'Use saved face photo',
  clarifyUploadFace: 'Upload face photo',
  clarifyUploadPet: 'Upload pet photo',
  clarifyUploadOutfit: 'Upload outfit photo (auto face mask)',
  clarifyKeepOutfit: 'Keep original outfit',
  clarifySwitchBlueprint: 'Switch to Scene Blueprint',
  a2uiCardTitle: 'Review & confirm before generating',
  a2uiFaceStepLabel: '1. Subject face',
  a2uiFashionStepLabel: '2. Fashion styling',
  a2uiFashionKeep: 'Keep current outfit',
  a2uiFashionSwap: 'Use outfit reference',
  a2uiExtraStepLabel: '3. Ratio · duration · notes',
  a2uiCostConfirmTitle: 'Server-computed credit check',
  a2uiConfirmGenerateCta: 'Confirm & request generation',
  settingsTitle: 'Models & Controls',
  settingsMobileOpen: 'Options',
  settingsMobileClose: 'Close',
  imageModelModeLabel: 'Image model',
  imageModelAuto: 'AUTO',
  imageModelManual: 'Pick manually',
  compareTwoLabel: 'Compare 2 models',
  compareTwoDesc: 'Generate two versions side by side using contrasting image models.',
  imageAspectLabel: 'Aspect',
  imageResolutionLabel: 'Resolution',
  videoEngineLabel: 'Video model',
  videoEngineFixedNote: 'Seedance 2.5 supports 480p draft preview with 1080p finalization within 7 days.',
  videoResolutionLabel: 'Quality',
  videoDraftBadge: '480p Draft',
  videoDraftNotice: 'Preview at 480p first, then finalize to 1080p within 7 days.',
  videoDurationLabel: 'Duration',
  videoModeLabel: 'Reference mode',
  videoModeDirectTitle: 'Direct Reference (keep motion)',
  videoModeDirectDesc: 'Pass your uploaded video directly to preserve motion and timing.',
  videoModeBlueprintTitle: 'Blueprint (mood & framing)',
  videoModeBlueprintDesc: 'Extract pacing and light into text only without forwarding the raw video.',
  promptDisclosureLabel: 'View compiled prompt',
  runStatusPending: 'Rendering…',
  runStatusSucceeded: 'Ready',
  runStatusFailed: 'Failed',
  runActionSelect: 'Pick winner',
  runActionSelected: 'Selected',
  runActionToVideo: 'Animate into video',
  runActionFinalize1080: 'Finalize 1080p',
  runActionRemake720: 'Remake 720p',
  runActionRefineV2: 'Need tweaks? · Refine v2',
  runActionPromote: 'Publish as template',
  runActionBlog: 'Write blog post',
  runActionDownload: 'Download',
  draftExpiresNote: '1080p window ends:',
  v2RefiningNotice: 'Refining based on previous results. Describe changes and click Request generation.',
  expiredDraftNotice: 'This 480p draft passed its 7-day 1080p window. You can start a fresh render using the same project.',
  recreateTabLabel: 'Recreate',
  myProjectsTabLabel: 'My projects',
  recreateSectionDesc: 'Pick any showcase look below and recreate it with your own face and styling.',
  recreateActionCta: 'Customize this video',
  recreateImageActionCta: 'Customize this image',
  recreateDetailCta: 'View details',
  recreateEmptyLabel: 'No public Recreate items yet.',
  recreateChipLabel: 'Reference',
  recreateRestoreDraftCta: 'Restore prompt',
  askLockedVideoHint: 'Confirm before generating videos to avoid wasting credits.',
  switchSeedanceCta: 'Switch to Seedance 2.5',
  myProjectsEmptyLabel: 'No projects yet. Start creating from the prompt bar above.',
  bottomCreatorNote: 'Turn any creation you love into a published template on TWINGS.',
  mcpModalTitle: 'Connect Twing Studio via MCP',
  mcpModalDesc: 'Start projects and refine prompts directly from Claude Code or Codex. Paid generation confirmation and selfie consent always stay on the TWINGS web UI.',
  mcpWorkspaceLinkLabel: 'Manage MCP tokens →',
  topupModalTitle: 'Top up Twing Studio Credits',
  topupModalSubtitle: 'Buy exactly what you need in 1,000-credit increments.',
  topupModalDeductionNote: 'Monthly subscription credits are always deducted first; top-up credits cover only the remainder.',
  topupModalValidity: 'Valid for 1 year from purchase · Full refund when unused',
  topupPopularBadge: 'Popular',
  topupBestBadge: 'Best value',
  topupCustomLabel: 'Adjust amount (in 1,000-credit steps)',
  topupUnitRateHint: '1,000 cr = 11,500 KRW (VAT incl.)',
  topupSelectedSummaryPattern: 'Selected top-up: {credits} cr · {amount}',
  topupPayCta: 'Top up now',
  topupSuccessBanner: 'Credit pack added to your balance and ready to use.',
  topupCancelledBanner: 'Credit pack checkout was cancelled.',
  topupCheckoutTitle: 'Twing Studio Credit Top-Up',
  topupCheckoutSubtitle: 'Credits become available immediately after payment confirmation.',
  topupCheckoutConsent: 'I agree to immediate delivery of digital studio credits and the withdrawal terms.',
  topupCheckoutBack: 'Back to Twing Studio',
  promoteModalTitle: 'Publish Creation as Template',
  promoteModalSubtitle: 'Pre-fill a reusable template draft from this creation so others can cast their own photo.',
  promoteTitleEnLabel: 'English template title',
  promoteTitleKoLabel: 'Korean template title',
  promoteRoyaltyLabel: 'Creator bonus (0–5,000 KRW)',
  promotePerMakePattern: 'Configured bonus per buyer make: +{amount} KRW',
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
    fashion_face_mask_required: 'Please mask the upper face band or confirm garment-only before generating.',
    cost_confirmation_required: 'Please confirm the server-computed credit cost first.',
    happywan_person_ref_gated: 'HappyWan person reference is not enabled yet. Use Seedance 2.5 with face photos.',
    starter_video_blocked: 'Video generation is not included on Starter plan.',
    bad_file: 'Unsupported file format. Please upload JPG/PNG/WebP, MP4/MOV/WebM, PDF, or MP3/WAV/M4A.',
    too_large: 'File exceeds the maximum allowed size.',
    provider_unavailable: 'The generation service is temporarily unavailable. Any unused credits were released.',
    provider_rejected: 'Blocked by the generation engine’s safety or content policy (copyright, real-person likeness, or sensitive content). Adjust your prompt or reference media and try again.',
    provider_copyright: 'Blocked by the generation engine’s copyright or brand-IP policy. Remove protected character, brand, or title names and describe an original look instead.',
    draft_expired: 'The 7-day window to finalize this 480p draft has expired. Start a fresh render in the same project.',
    invalid: 'Please check your inputs and try again.',
    rate_limited: 'Too many requests. Please wait a moment and try again.',
    store_checkout_unavailable: 'Web checkout is unavailable inside the mobile app. Please top up at twings.app.',
    unavailable: 'Something went wrong temporarily. Please try again shortly.',
  },
};

export function getFreestyleCopy(locale: Locale): FreestyleStudioCopy {
  return locale === 'ko' ? KO : EN;
}
