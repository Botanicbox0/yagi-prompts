import type { A2uiIntakeStep } from '@/lib/a2ui/catalog';
import type { IntakeBudgetBand } from '@/lib/brands/workspace/intake-brief';

export interface CampaignIntakeV2Copy {
  steps: Record<A2uiIntakeStep, { num: string; label: string }>;
  budgetBands: Record<IntakeBudgetBand, string>;
  intro: {
    withPrompt: string;
    default: string;
  };
  fileValidation: {
    unsupported: string;
    sizeExceeded: string;
  };
  chat: {
    ariaLabel: string;
    inputAriaLabel: string;
    uploadedCountFallback: string;
    assistantDefaultReply: string;
    payloadTooLarge: string;
    delayedFallback: string;
    networkPaused: string;
    typing: string;
    attachBtn: string;
    placeholder: string;
    sendBtn: string;
    removeFileAria: string;
  };
  submit: {
    creatingRoom: string;
    createError: string;
    uploadingAttachment: string;
    partialUploadError: string;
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
    filesLabel: string;
    filesUnit: string;
    contactLabel: string;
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
  },
  fileValidation: {
    unsupported: '지원하지 않는 파일 형식이에요: {name} (PDF·PPTX·DOCX·문서·이미지·영상·오디오 첨부 가능)',
    sizeExceeded: '{name} 파일 크기가 허용 한도({limitMb} MB)를 넘었어요.',
  },
  chat: {
    ariaLabel: 'AI 브리프 채팅',
    inputAriaLabel: '캠페인 브리프 추가 요청 입력',
    uploadedCountFallback: '첨부 파일 {count}건을 전달해요.',
    assistantDefaultReply: '말씀해 주신 내용을 브리프에 반영했어요.',
    payloadTooLarge: '파일 크기가 채팅 미리보기 한도를 넘어 파일만 첨부 상태로 유지했어요. 최종 접수 시 함께 전달돼요.',
    delayedFallback: '지금은 응답이 잠시 지연되고 있어요. 선택하신 내용과 첨부 파일은 그대로 유지되며 바로 접수하실 수 있어요.',
    networkPaused: '네트워크 연결이 잠시 불안정해요. 선택하신 조건은 오른쪽 요약에 저장되었으니 다시 시도하거나 바로 접수해 주세요.',
    typing: '남겨주신 내용과 자료를 브리프에 반영하고 있어요…',
    attachBtn: '파일 첨부',
    placeholder: '제품 포인트나 일정을 적거나 파일(PDF·문서·이미지·영상·오디오)을 올려 주세요…',
    sendBtn: '전송',
    removeFileAria: '{name} 제거',
  },
  submit: {
    creatingRoom: '캠페인 룸을 생성하고 있어요…',
    createError: '캠페인 접수 중 오류가 발생했어요. 입력 내용을 확인하고 다시 시도해 주세요.',
    uploadingAttachment: '첨부 자료 업로드 중 ({current}/{total})…',
    partialUploadError: '일부 파일 업로드에 실패했어요({names}). 아래에서 다시 업로드하거나 파일 없이 룸으로 이동해 주세요.',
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
    filesLabel: '첨부 자료',
    filesUnit: '건',
    contactLabel: '회신 연락처',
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
  },
  fileValidation: {
    unsupported: 'Unsupported file format: {name} (PDF, PPTX, DOCX, TXT/MD/CSV, image, video, audio supported)',
    sizeExceeded: '{name} exceeds the size limit ({limitMb} MB).',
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
    typing: 'Organizing your campaign notes…',
    attachBtn: 'Attach file',
    placeholder: 'Ask anything, add notes, or drop PDF/deck/image/video/audio…',
    sendBtn: 'Send',
    removeFileAria: 'Remove {name}',
  },
  submit: {
    creatingRoom: 'Creating campaign room…',
    createError: 'Could not create the campaign right now. Please check your inputs and retry.',
    uploadingAttachment: 'Uploading attachment ({current}/{total})…',
    partialUploadError: 'Some attachments failed to upload ({names}). Retry below or open the room without them.',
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
    subtitle: 'Start with a verified viral format, bring your brand-built template, or ask us to propose one.',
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
    filesLabel: 'Files',
    filesUnit: ' files',
    contactLabel: 'Contact email or phone',
    expectationNote: 'Opens a private campaign room with our team immediately.',
  },
};

export function getCampaignIntakeV2Copy(locale: 'ko' | 'en'): CampaignIntakeV2Copy {
  return locale === 'en' ? campaignIntakeV2En : campaignIntakeV2Ko;
}
