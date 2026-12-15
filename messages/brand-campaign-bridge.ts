export interface BrandCampaignBridgeCopy {
  eyebrow: string;
  title: string;
  subtitle: string;
  liveBadge: string;
  draftBadge: string;
  openUgcLabel: string;
  brandSelectsLabel: string;
  statsLine: string;
  viewLive: string;
  openProject: string;
  projectLabel: string;
  linkedSuffix: string;
  modeLabel: string;
  modeOpenUgc: string;
  modeBrandSelects: string;
  capLabel: string;
  capError: string;
  rewardLabel: string;
  budgetPreview: string;
  budgetInvalid: string;
  saveDraftTab: string;
  publishNowTab: string;
  working: string;
  alreadyLinked: string;
  ctaPublish: string;
  ctaDraft: string;
  okLive: string;
  okDraft: string;
  errFailed: string;
  errNetwork: string;
}

export const BRAND_CAMPAIGN_BRIDGE_COPY: Record<'ko' | 'en', BrandCampaignBridgeCopy> = {
  ko: {
    eyebrow: '크리에이터 모집',
    title: 'twings.app에서 크리에이터 모집하기',
    subtitle: '국가·휴대폰 본인 확인을 마친 크리에이터가 바로 지원하고 SNS 게시물 링크를 제출할 수 있습니다.',
    liveBadge: '모집 중',
    draftBadge: '초안',
    openUgcLabel: '선착순 공개 ({cap}명)',
    brandSelectsLabel: '브랜드 선별 ({cap}명)',
    statsLine: '지원 {applied} · 참여 {selected} · 게시 {posted}',
    viewLive: '모집 페이지 보기 ↗',
    openProject: '프로젝트 보기 →',
    projectLabel: '연결할 프로젝트',
    linkedSuffix: ' (연결됨)',
    modeLabel: '모집 방식',
    modeOpenUgc: '다수 공개 모집 (즉시 참여)',
    modeBrandSelects: '브랜드 직접 선별',
    capLabel: '최대 인원 (1~5,000명)',
    capError: '1명 이상 5,000명 이하로 입력해 주세요.',
    rewardLabel: '건당 리워드 (원)',
    budgetPreview: '최대 {cap}명 × {reward}원 = 최대 {total}원',
    budgetInvalid: '인원과 건당 리워드를 확인해 주세요.',
    saveDraftTab: '초안으로 저장',
    publishNowTab: '바로 모집 시작',
    working: '처리 중...',
    alreadyLinked: '이미 연결됨',
    ctaPublish: '모집 시작',
    ctaDraft: '초안 저장',
    okLive: '크리에이터 공개 모집을 시작했습니다.',
    okDraft: '모집 초안을 저장했습니다. 검토 후 공개할 수 있습니다.',
    errFailed: '캠페인을 열지 못했습니다. 입력값을 확인한 뒤 다시 시도해 주세요.',
    errNetwork: '네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
  },
  en: {
    eyebrow: 'Creator Recruitment',
    title: 'Recruit Verified Creators on twings.app',
    subtitle: 'Verified creators (country & phone checked) can apply directly and submit their social posts.',
    liveBadge: 'Live',
    draftBadge: 'Draft',
    openUgcLabel: 'Open UGC ({cap} cap)',
    brandSelectsLabel: 'Curated ({cap} slots)',
    statsLine: '{applied} applied · {selected} joined · {posted} posted',
    viewLive: 'View Live ↗',
    openProject: 'Open project →',
    projectLabel: 'Brand project',
    linkedSuffix: ' (Linked)',
    modeLabel: 'Mode',
    modeOpenUgc: 'Open UGC (instant join)',
    modeBrandSelects: 'Brand selects',
    capLabel: 'Cap (1-5,000)',
    capError: 'Enter between 1 and 5,000.',
    rewardLabel: 'Reward per post (KRW)',
    budgetPreview: 'Up to {cap} × ₩{reward} = ₩{total} max',
    budgetInvalid: 'Check participant cap and reward.',
    saveDraftTab: 'Save as draft',
    publishNowTab: 'Publish immediately',
    working: 'Working...',
    alreadyLinked: 'Already linked',
    ctaPublish: 'Start recruiting',
    ctaDraft: 'Save draft',
    okLive: 'Creator recruitment is now live.',
    okDraft: 'Campaign draft saved. You can publish it after review.',
    errFailed: 'Could not create the campaign. Please check your inputs and try again.',
    errNetwork: 'Network error. Please try again in a moment.',
  },
};
