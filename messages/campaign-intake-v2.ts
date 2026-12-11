import type { A2uiIntakeStep } from '@/lib/a2ui/catalog';
import type { IntakeBudgetBand } from '@/lib/brands/workspace/intake-brief';

export interface CampaignIntakeV2Copy {
  steps: Record<A2uiIntakeStep, { num: string; label: string }>;
  budgetBands: Record<IntakeBudgetBand, string>;
  intro: {
    withPrompt: string;
    default: string;
    chatFirst: string;
    analyzingPrompt: string;
  };
  draft: {
    restoredBadge: string;
    resetBtn: string;
    reattachNotice: string;
    dismissReattachAria: string;
  };
  closeConfirm: {
    title: string;
    bodySaved: string;
    bodyFiles: string;
    bodyCreated: string;
    keepEditing: string;
    confirmClose: string;
    openRoom: string;
  };
  fileValidation: {
    unsupported: string;
    sizeExceeded: string;
    maxFiles: string;
    duplicate: string;
  };
  chat: {
    ariaLabel: string;
    inputAriaLabel: string;
    uploadedCountFallback: string;
    assistantDefaultReply: string;
    payloadTooLarge: string;
    delayedFallback: string;
    networkPaused: string;
    rateLimited: string;
    typing: string;
    attachBtn: string;
    filesAutoIncludedHint: string;
    updatedBriefTag: string;
    placeholder: string;
    sendBtn: string;
    removeFileAria: string;
  };
  submit: {
    creatingRoom: string;
    createError: string;
    rateLimitedError: string;
    forbiddenError: string;
    uploadingAttachment: string;
    partialUploadError: string;
    uploadQuotaError: string;
    uploadInvalidError: string;
    networkError: string;
    retryingUpload: string;
    retryUploadCta: string;
    openWithoutFilesCta: string;
    submitting: string;
    submitCta: string;
  };
  nav: {
    stepperAriaLabel: string;
    closeAriaLabel: string;
    back: string;
  };
  stepGoal: {
    title: string;
    subtitle: string;
    chatFirstTitle: string;
    chatFirstDesc: string;
  };
  stepFormat: {
    title: string;
    subtitle: string;
    routeAriaLabel: string;
    routeCurated: string;
    routeBrandOwned: string;
    nextTerms: string;
  };
  stepTerms: {
    title: string;
    subtitle: string;
    channelsLabel: string;
    igReels: string;
    tiktok: string;
    volumeLabel: string;
    customVolumeAriaLabel: string;
    customVolumePlaceholder: string;
    unitReels: string;
    budgetLabel: string;
    approvalLabel: string;
    brandPicksTitle: string;
    brandPicksDesc: string;
    studioPicksTitle: string;
    studioPicksDesc: string;
    nextChat: string;
  };
  summary: {
    ariaLabel: string;
    heading: string;
    titleLabel: string;
    formatLabel: string;
    brandTemplateValue: string;
    channelsLabel: string;
    igShort: string;
    tiktokShort: string;
    volumeLabel: string;
    budgetLabel: string;
    approvalLabel: string;
    approvalTeamShort: string;
    approvalBrandShort: string;
    dueLabel: string;
    dueFlexible: string;
    dueInputAriaLabel: string;
    dueClearAriaLabel: string;
    filesLabel: string;
    filesUnit: string;
    filesUnitSingle: string;
    contactLabel: string;
    contactPlaceholder: string;
    roomAlreadyCreatedNote: string;
    viewerReadOnlyNote: string;
    expectationNote: string;
  };
}

export const campaignIntakeV2Ko: CampaignIntakeV2Copy = {
  steps: {
    goal: { num: '1', label: '목적' },
    format: { num: '2', label: '포맷' },
    terms: { num: '3', label: '운영 조건' },
    chat: { num: '4', label: 'AI 채팅 · 자료 첨부' },
  },
  budgetBands: {
    under_300: '300만 원 미만',
    '300_500': '300~500만 원',
    '500_1000': '500~1,000만 원',
    '1000_3000': '1,000~3,000만 원',
    over_3000: '3,000만 원 이상',
    undecided: '상담 후 결정',
  },
  intro: {
    withPrompt:
      '입력해 주신 방향("{prompt}")을 반영했어요. 브랜드 소개서(PDF·PPTX·DOCX), 이미지·영상, 오디오 파일을 올리시거나 추가 요청을 말씀해 주세요.',
    default:
      '선택하신 필수 조건이 정리되었어요. 완료 일정이나 제품 포인트를 채팅으로 남기거나, 소개서(PDF·PPTX·DOCX)·이미지·영상·오디오 파일을 바로 첨부해 주세요.',
    chatFirst:
      '캠페인 방향을 자유롭게 적어 주시거나 소개서(PDF·PPTX·DOCX)·이미지·영상·오디오 파일을 올려 주세요. 필요한 조건을 함께 정리해 드려요.',
    analyzingPrompt: '입력해 주신 내용을 분석해 브리프 조건을 맞추고 있어요…',
  },
  draft: {
    restoredBadge: '작성 중이던 브리프를 자동으로 불러왔어요.',
    resetBtn: '새로 시작',
    reattachNotice: '이전에 선택했던 파일({names})은 보안을 위해 다시 첨부해 주세요.',
    dismissReattachAria: '다시 첨부 안내 닫기',
  },
  closeConfirm: {
    title: '작성 중인 의뢰를 닫을까요?',
    bodySaved: '고르신 조건과 채팅 내용은 이 브라우저에 임시 저장돼요.',
    bodyFiles: '입력 내용은 임시 저장되지만, 올린 파일 {count}건은 다시 첨부해 주셔야 해요.',
    bodyCreated: '캠페인 룸은 이미 만들어졌어요. 지금 닫아도 캠페인 목록에서 바로 여실 수 있어요.',
    keepEditing: '계속 작성',
    confirmClose: '닫기',
    openRoom: '생성된 룸 열기',
  },
  fileValidation: {
    unsupported: '지원하지 않는 파일 형식이에요: {name} (PDF·PPTX·DOCX·문서·이미지·영상·오디오 첨부 가능)',
    sizeExceeded: '{name} 파일 크기가 허용 한도({limitMb} MB)를 넘었어요.',
    maxFiles: '파일은 최대 {max}개까지 첨부할 수 있어요.',
    duplicate: '이미 첨부된 파일이에요: {name}',
  },
  chat: {
    ariaLabel: 'AI 브리프 채팅',
    inputAriaLabel: '캠페인 브리프 추가 요청 입력',
    uploadedCountFallback: '첨부 파일 {count}건을 전달해요.',
    assistantDefaultReply: '말씀해 주신 내용을 브리프에 반영했어요.',
    payloadTooLarge: '파일 크기가 채팅 미리보기 한도를 넘어 파일만 첨부 상태로 유지했어요. 최종 접수 시 함께 전달돼요.',
    delayedFallback: '지금은 응답이 잠시 지연되고 있어요. 선택하신 내용과 첨부 파일은 그대로 유지되며 바로 접수하실 수 있어요.',
    networkPaused: '네트워크 연결이 잠시 불안정해요. 선택하신 조건은 임시 저장되었으니 다시 시도하거나 바로 접수해 주세요.',
    rateLimited: '잠시 요청이 몰렸어요. 1분 뒤 다시 보내시거나 오른쪽에서 바로 접수해 주세요.',
    typing: '남겨주신 내용과 자료를 브리프에 반영하고 있어요…',
    attachBtn: '파일 첨부',
    filesAutoIncludedHint: '올린 파일은 채팅을 보내지 않아도 접수 시 함께 전달돼요.',
    updatedBriefTag: '브리프 조건 반영',
    placeholder: '제품 포인트나 일정을 적거나 파일(PDF·문서·이미지·영상·오디오)을 올려 주세요…',
    sendBtn: '전송',
    removeFileAria: '{name} 제거',
  },
  submit: {
    creatingRoom: '캠페인 룸을 생성하고 있어요…',
    createError: '캠페인 접수 중 오류가 발생했어요. 입력 내용을 확인하고 다시 시도해 주세요.',
    rateLimitedError: '오늘 캠페인 접수 한도에 도달했어요. 잠시 후 다시 시도해 주세요.',
    forbiddenError: '캠페인 접수 권한이 없어요. 워크스페이스 관리자에게 문의해 주세요.',
    uploadingAttachment: '첨부 자료 업로드 중 ({current}/{total})…',
    partialUploadError: '일부 파일 업로드에 실패했어요({names}). 아래에서 다시 업로드하거나 파일 없이 룸으로 이동해 주세요.',
    uploadQuotaError: '워크스페이스 저장 용량 한도를 초과해 업로드하지 못했어요({names}).',
    uploadInvalidError: '파일 형식이 맞지 않아 업로드하지 못했어요({names}). 다른 파일로 다시 시도해 주세요.',
    networkError: '네트워크 오류로 접수가 완료되지 않았어요. 다시 시도해 주세요.',
    retryingUpload: '다시 업로드 중…',
    retryUploadCta: '실패 파일 다시 업로드',
    openWithoutFilesCta: '파일 없이 룸 열기',
    submitting: '접수 중…',
    submitCta: '캠페인 의뢰 접수하기',
  },
  nav: {
    stepperAriaLabel: '캠페인 의뢰 단계',
    closeAriaLabel: '닫기',
    back: '이전',
  },
  stepGoal: {
    title: '어떤 캠페인을 열고 싶으신가요?',
    subtitle: '가장 가까운 목적 하나를 고르시면 필요한 포맷과 조건을 바로 맞춰 드려요.',
    chatFirstTitle: '채팅으로 바로 설명하고 자료 첨부하기',
    chatFirstDesc: '브랜드 소개서(PDF·PPTX·DOCX), 이미지, 영상, 오디오 파일을 바로 올릴 수 있어요.',
  },
  stepFormat: {
    title: '캠페인 포맷을 골라 주세요',
    subtitle: '검증된 바이럴 포맷으로 바로 시작하거나, 브랜드 자체 제작 템플릿을 연결할 수 있어요.',
    routeAriaLabel: '템플릿 준비 방식',
    routeCurated: 'TWINGS 검증 포맷 · 맞춤 기획',
    routeBrandOwned: '브랜드 자체 제작 템플릿 활용',
    nextTerms: '다음: 운영 조건',
  },
  stepTerms: {
    title: '필수 운영 조건만 빠르게 선택하세요',
    subtitle: '인스타그램 릴스·틱톡 채널, 희망 수량, 예산 범위, 승인 방식만 고르면 바로 다음으로 넘어가요.',
    channelsLabel: '배포 채널',
    igReels: '인스타그램 릴스',
    tiktok: '틱톡',
    volumeLabel: '희망 콘텐츠 수량',
    customVolumeAriaLabel: '희망 콘텐츠 수량 직접 입력',
    customVolumePlaceholder: '직접 입력 (1~500)',
    unitReels: '편',
    budgetLabel: '예산 범위',
    approvalLabel: '크리에이터 승인 방식',
    brandPicksTitle: '브랜드 직접 승인',
    brandPicksDesc: '지원자 프로필과 무드를 직접 확인하고 참여를 승인해요.',
    studioPicksTitle: 'TWINGS 팀 일임 승인',
    studioPicksDesc: '브랜드 조건에 맞는 인원을 TWINGS가 선별·승인해 빠르게 진행해요.',
    nextChat: '다음: AI 채팅 · 자료 첨부',
  },
  summary: {
    ariaLabel: '캠페인 브리프 요약',
    heading: '최종 접수 브리프',
    titleLabel: '캠페인 제목',
    formatLabel: '포맷',
    brandTemplateValue: '브랜드 자체 템플릿',
    channelsLabel: '채널',
    igShort: '릴스',
    tiktokShort: '틱톡',
    volumeLabel: '희망 수량',
    budgetLabel: '예산',
    approvalLabel: '승인 방식',
    approvalTeamShort: 'TWINGS 팀 일임',
    approvalBrandShort: '브랜드 직접 승인',
    dueLabel: '희망 종료일',
    dueFlexible: '미정 · 협의',
    dueInputAriaLabel: '희망 종료일 선택',
    dueClearAriaLabel: '희망 종료일 지우기',
    filesLabel: '첨부 자료',
    filesUnit: '건',
    filesUnitSingle: '건',
    contactLabel: '회신 연락처',
    contactPlaceholder: 'name@brand.com 또는 연락처',
    roomAlreadyCreatedNote: '캠페인 룸이 이미 생성되어 브리프 항목은 잠겼어요. 실패한 파일만 다시 올리거나 룸을 열어 주세요.',
    viewerReadOnlyNote: '보기 전용 권한이라 캠페인을 접수할 수 없어요. 관리자에게 편집 권한을 요청해 주세요.',
    expectationNote: '접수하면 전용 캠페인 룸이 즉시 열려 포맷·모집 일정이 이어져요.',
  },
};

export const campaignIntakeV2En: CampaignIntakeV2Copy = {
  steps: {
    goal: { num: '1', label: 'Goal' },
    format: { num: '2', label: 'Format' },
    terms: { num: '3', label: 'Terms' },
    chat: { num: '4', label: 'AI Chat & Files' },
  },
  budgetBands: {
    under_300: '< 3M KRW',
    '300_500': '3M–5M KRW',
    '500_1000': '5M–10M KRW',
    '1000_3000': '10M–30M KRW',
    over_3000: '30M+ KRW',
    undecided: 'Discuss later',
  },
  intro: {
    withPrompt:
      'Got your initial direction ("{prompt}"). Drop any files (PDF, slides, images, audio, or video) or adjust details below before submitting.',
    default:
      'Your core picks are ready. Share target timing, product highlights, or drop any files (PDF, slides, images, video, audio) below—or submit directly on the right.',
    chatFirst:
      'Tell us about your campaign or drop any files (PDF, slides, images, video, audio) and we will organize your brief together.',
    analyzingPrompt: 'Analyzing your prompt and matching brief options…',
  },
  draft: {
    restoredBadge: 'Resumed your saved draft.',
    resetBtn: 'Start fresh',
    reattachNotice: 'Please re-attach previous file(s) ({names}) before submitting.',
    dismissReattachAria: 'Dismiss file re-attach notice',
  },
  closeConfirm: {
    title: 'Close this campaign draft?',
    bodySaved: 'Your selections and chat notes stay auto-saved in this browser.',
    bodyFiles: 'Your brief stays auto-saved, but {count} attached file(s) will need to be re-attached.',
    bodyCreated: 'Your campaign room is already created and saved in your campaigns list.',
    keepEditing: 'Keep editing',
    confirmClose: 'Close',
    openRoom: 'Open created room',
  },
  fileValidation: {
    unsupported: 'Unsupported file format: {name} (PDF, PPTX, DOCX, TXT/MD/CSV, image, video, audio supported)',
    sizeExceeded: '{name} exceeds the size limit ({limitMb} MB).',
    maxFiles: 'You can attach up to {max} files.',
    duplicate: 'Already attached: {name}',
  },
  chat: {
    ariaLabel: 'AI brief assistant chat',
    inputAriaLabel: 'Add campaign brief notes',
    uploadedCountFallback: 'Uploaded {count} brief file(s) for review.',
    assistantDefaultReply: 'Noted and reflected in your campaign brief.',
    payloadTooLarge:
      'The uploaded preview exceeded inline chat size, so it remains attached for direct campaign submission below.',
    delayedFallback: 'Could not reach the assistant right now, but your brief notes stay saved locally.',
    networkPaused: 'Network connection paused; your brief selections stay saved below so you can retry or submit.',
    rateLimited: 'Too many assistant requests right now. Retry in a minute or submit directly on the right.',
    typing: 'Organizing your campaign notes…',
    attachBtn: 'Attach file',
    filesAutoIncludedHint: 'Attached files are included when you submit, even without sending a chat message.',
    updatedBriefTag: 'Brief updated',
    placeholder: 'Ask anything, add notes, or drop PDF/deck/image/video/audio…',
    sendBtn: 'Send',
    removeFileAria: 'Remove {name}',
  },
  submit: {
    creatingRoom: 'Creating campaign room…',
    createError: 'Could not create the campaign right now. Please check your inputs and retry.',
    rateLimitedError: 'Daily campaign request limit reached. Please try again later.',
    forbiddenError: 'You do not have permission to submit campaigns for this workspace.',
    uploadingAttachment: 'Uploading attachment ({current}/{total})…',
    partialUploadError: 'Some attachments failed to upload ({names}). Retry below or open the room without them.',
    uploadQuotaError: 'Workspace storage limit exceeded while uploading ({names}).',
    uploadInvalidError: 'Unsupported or mismatched file content ({names}). Please try another file.',
    networkError: 'Network error while sending brief. Please retry.',
    retryingUpload: 'Retrying upload…',
    retryUploadCta: 'Retry failed attachments',
    openWithoutFilesCta: 'Open room without files',
    submitting: 'Submitting…',
    submitCta: 'Submit campaign request',
  },
  nav: {
    stepperAriaLabel: 'Campaign intake steps',
    closeAriaLabel: 'Close',
    back: 'Back',
  },
  stepGoal: {
    title: 'What is your main campaign goal?',
    subtitle: 'Choose the closest direction to jump straight into matching formats and terms.',
    chatFirstTitle: 'Describe freely in AI chat',
    chatFirstDesc: 'Upload PDF briefs, decks, images, video, or audio directly.',
  },
  stepFormat: {
    title: 'Choose format direction',
    subtitle: 'Start with a verified viral format or connect your brand-built template.',
    routeAriaLabel: 'Template source',
    routeCurated: 'TWINGS Viral Formats & Custom',
    routeBrandOwned: 'Brand-Built Template',
    nextTerms: 'Next: Terms',
  },
  stepTerms: {
    title: 'Lock channels, volume, budget & approval',
    subtitle: 'One tap per row. Add product materials or open notes in the next AI chat step.',
    channelsLabel: 'Supported channels',
    igReels: 'Instagram Reels',
    tiktok: 'TikTok',
    volumeLabel: 'Target reels volume',
    customVolumeAriaLabel: 'Custom target reels volume',
    customVolumePlaceholder: 'Custom (1–500)',
    unitReels: ' reels',
    budgetLabel: 'Budget range',
    approvalLabel: 'Creator approval mode',
    brandPicksTitle: 'Brand Approves Creators',
    brandPicksDesc: 'Review applicants inside your room before anyone shoots.',
    studioPicksTitle: 'TWINGS Team Curated',
    studioPicksDesc: 'Our directors shortlist and confirm matching creators for your brief.',
    nextChat: 'Next: AI Chat & File Upload',
  },
  summary: {
    ariaLabel: 'Campaign brief summary',
    heading: 'Campaign Summary',
    titleLabel: 'Campaign title',
    formatLabel: 'Format',
    brandTemplateValue: 'Brand template',
    channelsLabel: 'Channels',
    igShort: 'IG Reels',
    tiktokShort: 'TikTok',
    volumeLabel: 'Volume',
    budgetLabel: 'Budget',
    approvalLabel: 'Approval',
    approvalTeamShort: 'TWINGS Team',
    approvalBrandShort: 'Brand Approval',
    dueLabel: 'Preferred finish',
    dueFlexible: 'Flexible',
    dueInputAriaLabel: 'Select preferred finish date',
    dueClearAriaLabel: 'Clear preferred finish date',
    filesLabel: 'Files',
    filesUnit: ' files',
    filesUnitSingle: ' file',
    contactLabel: 'Contact email or phone',
    contactPlaceholder: 'name@brand.com or phone',
    roomAlreadyCreatedNote: 'Your campaign room is already created, so brief details are locked. Retry failed files or open the room.',
    viewerReadOnlyNote: 'View-only members cannot submit campaigns. Ask a workspace admin for editor access.',
    expectationNote: 'Opens a private campaign room with our team immediately.',
  },
};

export function getCampaignIntakeV2Copy(locale: 'ko' | 'en'): CampaignIntakeV2Copy {
  return locale === 'en' ? campaignIntakeV2En : campaignIntakeV2Ko;
}
