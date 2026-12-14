import {
  DEFAULT_IMAGE_MODEL,
  selectableModels,
  studioModelOrLegacy,
  type StudioImageModel,
  type StudioVideoModel,
} from '@/lib/brand-studio/models';
import {
  HAPPYWAN_POLICY_MAX_SECONDS,
  HAPPYWAN_PROMPT_MAX_CHARS,
  HAPPYWAN_SPECS,
} from '@/lib/sunra/happywan';

export const FREESTYLE_DEFAULT_IMAGE_MODEL_ID = DEFAULT_IMAGE_MODEL;

/**
 * Isolated Twing Studio video model registry (never mutates or reads
 * `DEFAULT_VIDEO_MODEL` from `lib/brand-studio/models.ts`).
 */
export const FREESTYLE_VIDEO_MODEL_IDS = ['seedance-2.5', 'happywan'] as const;
export type FreestyleVideoModelId = (typeof FREESTYLE_VIDEO_MODEL_IDS)[number];

export const FREESTYLE_VIDEO_MODEL_ID: FreestyleVideoModelId = 'seedance-2.5';

export function isFreestyleVideoModelId(id: string): id is FreestyleVideoModelId {
  return (FREESTYLE_VIDEO_MODEL_IDS as readonly string[]).includes(id);
}

export function happyWanPersonRefEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.TWINGS_HAPPYWAN_PERSON_REF?.trim().toLowerCase() !== 'off';
}

export interface FreestyleVideoModelSpec {
  id: FreestyleVideoModelId;
  label: string;
  aspects: readonly string[];
  resolutions: readonly ('480p' | '720p' | '1080p')[];
  minSeconds: number;
  maxSeconds: number;
  defaultSeconds: number;
  promptMaxChars: number;
  supportsDraftFinalize: boolean;
  requiresPersonRefFlag: boolean;
}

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
  const model = studioModelOrLegacy('seedance-2.5');
  if (!model || model.medium !== 'video') {
    throw new Error('Seedance 2.5 video model missing from studio registry');
  }
  return model;
}

export function freestyleVideoModelSpec(
  id: FreestyleVideoModelId = FREESTYLE_VIDEO_MODEL_ID,
): FreestyleVideoModelSpec {
  if (id === 'happywan') {
    const hw = HAPPYWAN_SPECS.happywan;
    return {
      id: 'happywan',
      label: hw.label,
      aspects: ['9:16', '3:4', '1:1', '4:3', '16:9'],
      resolutions: ['480p', '720p', '1080p'],
      minSeconds: hw.minSeconds,
      maxSeconds: HAPPYWAN_POLICY_MAX_SECONDS,
      defaultSeconds: 5,
      promptMaxChars: HAPPYWAN_PROMPT_MAX_CHARS,
      supportsDraftFinalize: false,
      requiresPersonRefFlag: false,
    };
  }
  const seedance = freestyleVideoModel();
  return {
    id: 'seedance-2.5',
    label: seedance.label,
    aspects: seedance.aspects,
    resolutions: ['480p', '720p', '1080p'],
    minSeconds: seedance.minSeconds,
    maxSeconds: seedance.maxSeconds,
    defaultSeconds: seedance.defaultSeconds,
    promptMaxChars: 20_000,
    supportsDraftFinalize: true,
    requiresPersonRefFlag: false,
  };
}

export function freestyleVideoModels(): FreestyleVideoModelSpec[] {
  return FREESTYLE_VIDEO_MODEL_IDS.map((id) => freestyleVideoModelSpec(id));
}

export function freestyleModelLabel(id: string): string {
  return FREESTYLE_MODEL_EXPLANATIONS[id]?.label ?? studioModelOrLegacy(id)?.label ?? id;
}

export interface FreestyleModelExplanation {
  id: FreestyleImageModelId | FreestyleVideoModelId;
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
  happywan: {
    id: 'happywan',
    label: 'HappyWan',
    taglineKo: '2–45초 멀티포맷 · 장면·레퍼런스 기반 영상 생성 엔진',
    taglineEn: 'Versatile 2–45s video generation from prompts and references',
    bestForKo: '2–45초 영상 · 참조 이미지·영상 반영',
    bestForEn: '2–45s video, reference image & video creation',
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
