import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VIDEO_MODEL,
  selectableModels,
  studioModelOrLegacy,
  type StudioImageModel,
  type StudioVideoModel,
} from '@/lib/brand-studio/models';

export const FREESTYLE_DEFAULT_IMAGE_MODEL_ID = DEFAULT_IMAGE_MODEL;
export const FREESTYLE_VIDEO_MODEL_ID = DEFAULT_VIDEO_MODEL;

export const FREESTYLE_IMAGE_MODEL_IDS = [
  'seedream-5.5',
  'gpt-image-2.6-flare',
  'gpt-image-2.6-sunburst',
  'nano-banana-pro',
  'nano-banana-2.1',
] as const;

export type FreestyleImageModelId = (typeof FREESTYLE_IMAGE_MODEL_IDS)[number];

export function isFreestyleImageModelId(id: string): id is FreestyleImageModelId {
  return (FREESTYLE_IMAGE_MODEL_IDS as readonly string[]).includes(id);
}

export function freestyleImageModels(): StudioImageModel[] {
  return selectableModels('image').filter(
    (m): m is StudioImageModel => m.medium === 'image' && isFreestyleImageModelId(m.id),
  );
}

export function freestyleVideoModel(): StudioVideoModel {
  const model = studioModelOrLegacy(FREESTYLE_VIDEO_MODEL_ID);
  if (!model || model.medium !== 'video') {
    throw new Error('Seedance 2.5 video model missing from studio registry');
  }
  return model;
}

export function freestyleModelLabel(id: string): string {
  return FREESTYLE_MODEL_EXPLANATIONS[id]?.label ?? studioModelOrLegacy(id)?.label ?? id;
}

export interface FreestyleModelExplanation {
  id: FreestyleImageModelId | typeof FREESTYLE_VIDEO_MODEL_ID;
  label: string;
  taglineKo: string;
  taglineEn: string;
  bestForKo: string;
  bestForEn: string;
}

export const FREESTYLE_MODEL_EXPLANATIONS: Readonly<Record<string, FreestyleModelExplanation>> = {
  'seedream-5.5': {
    id: 'seedream-5.5',
    label: 'Seedream 5.5',
    taglineKo: '인물 피부결과 실사 패션·화보 감성에 최적화',
    taglineEn: 'Natural living skin texture and editorial fashion photography',
    bestForKo: '인물 닮음새 · 룩북 · 자연광 실사',
    bestForEn: 'Facial likeness, lookbooks, natural daylight',
  },
  'nano-banana-2.1': {
    id: 'nano-banana-2.1',
    label: 'Nano Banana 2.1',
    taglineKo: '최대 14장 다중 참조 합성 · 또렷한 디테일과 텍스트',
    taglineEn: 'Up to 14 reference images with crisp detail and text accuracy',
    bestForKo: '다중 레퍼런스 합성 · 정밀 편집',
    bestForEn: 'Multi-reference fusion and precise edits',
  },
  'nano-banana-pro': {
    id: 'nano-banana-pro',
    label: 'Nano Banana Pro',
    taglineKo: '복합 인물 구도와 스타일 조합을 깊이 추론해 구성',
    taglineEn: 'Deep spatial reasoning for multi-subject and style compositions',
    bestForKo: '복잡한 다인 구도 · 무드 조합',
    bestForEn: 'Multi-person scenes and mood blending',
  },
  'gpt-image-2.6-sunburst': {
    id: 'gpt-image-2.6-sunburst',
    label: 'GPT Image 2.6 Sunburst',
    taglineKo: '포스터 레이아웃 · 타이포그래피 · 제품 정밀 묘사 최고 티어',
    taglineEn: 'Top-tier typography layout and fine product instruction precision',
    bestForKo: '포스터 문구 · 패키지 제품 · 그래픽',
    bestForEn: 'Posters, typography, fine product work',
  },
  'gpt-image-2.6-flare': {
    id: 'gpt-image-2.6-flare',
    label: 'GPT Image 2.6 Flare',
    taglineKo: '빠른 속도로 시안을 뽑는 올라운더 모델',
    taglineEn: 'Fast everyday generation for quick concept iteration',
    bestForKo: '빠른 콘셉트 시안 · 썸네일',
    bestForEn: 'Fast visual drafts and thumbnails',
  },
  'seedance-2.5': {
    id: 'seedance-2.5',
    label: 'Seedance 2.5',
    taglineKo: 'TWINGS 영상 표준 엔진 · 480p 초안 후 1080p 승격 지원',
    taglineEn: 'TWINGS video engine with 480p draft preview and 1080p finalize',
    bestForKo: '480p 초안 · 직접 참조 · 블루프린트 생성',
    bestForEn: '480p drafts, direct video reference, blueprint remakes',
  },
};

export interface AutoModelSelection {
  primary: FreestyleImageModelId;
  secondary: FreestyleImageModelId;
  reasonKey: 'typography_and_layout' | 'multi_reference_blend' | 'natural_skin_and_likeness' | 'editorial_balance';
}

const TYPOGRAPHY_HINT_RE =
  /포스터|타이포|글씨|텍스트|문구|로고|카드뉴스|인포그래픽|매거진\s*커버|표지|\b(?:poster|typography|headline|lettering|logo|infographic|magazine cover|title card)\b/i;

const PERSON_HINT_RE =
  /얼굴|인물|셀카|셀피|초상|화보|룩북|패션|뷰티|피부|코트|착장|주인공|\b(?:face|portrait|selfie|fashion|lookbook|beauty|skin|editorial|model|person|outfit)\b/i;

export function secondaryImageModelFor(primary: FreestyleImageModelId): FreestyleImageModelId {
  switch (primary) {
    case 'seedream-5.5':
      return 'nano-banana-2.1';
    case 'nano-banana-2.1':
      return 'seedream-5.5';
    case 'nano-banana-pro':
      return 'seedream-5.5';
    case 'gpt-image-2.6-sunburst':
      return 'nano-banana-2.1';
    case 'gpt-image-2.6-flare':
      return 'seedream-5.5';
  }
}

export function pickAutoImageModels(input: {
  intent: string;
  hasPerson: boolean;
  referenceCount: number;
  wantsTypography?: boolean;
}): AutoModelSelection {
  const wantsType = input.wantsTypography ?? TYPOGRAPHY_HINT_RE.test(input.intent);
  if (wantsType) {
    return {
      primary: 'gpt-image-2.6-sunburst',
      secondary: 'nano-banana-2.1',
      reasonKey: 'typography_and_layout',
    };
  }
  if (input.referenceCount >= 3) {
    return {
      primary: 'nano-banana-2.1',
      secondary: 'seedream-5.5',
      reasonKey: 'multi_reference_blend',
    };
  }
  if (input.hasPerson || PERSON_HINT_RE.test(input.intent)) {
    return {
      primary: 'seedream-5.5',
      secondary: 'nano-banana-2.1',
      reasonKey: 'natural_skin_and_likeness',
    };
  }
  return {
    primary: 'seedream-5.5',
    secondary: 'gpt-image-2.6-flare',
    reasonKey: 'editorial_balance',
  };
}
