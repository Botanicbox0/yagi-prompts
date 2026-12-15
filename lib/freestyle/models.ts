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
export const FREESTYLE_VIDEO_MODEL_IDS = ['happywan', 'seedance-2.5'] as const;
export type FreestyleVideoModelId = (typeof FREESTYLE_VIDEO_MODEL_IDS)[number];

export const FREESTYLE_VIDEO_MODEL_ID: FreestyleVideoModelId = 'happywan';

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
    taglineKo: '인물 피부결과 자연광·실사 화보 표현력이 가장 뛰어남',
    taglineEn: 'Best for lifelike skin texture, natural daylight, and realistic portraits',
    bestForKo: '실사 인물 닮음새 · 룩북 · 매트 피부결',
    bestForEn: 'Photorealistic likeness, lookbooks, living skin',
  },
  'nano-banana-pro': {
    id: 'nano-banana-pro',
    label: 'Nano Banana 3',
    taglineKo: '인물 얼굴 보존과 전신·의상 앞뒤 일관성 추론에 강점',
    taglineEn: 'Strong facial preservation with consistent outfit & multi-angle body reasoning',
    bestForKo: '인물·의상 일관성 · 복합 구도 · 2인 이상',
    bestForEn: 'Portrait & outfit consistency, multi-person framing',
  },
  'nano-banana-2.1': {
    id: 'nano-banana-2.1',
    label: 'Nano Banana 2.1',
    taglineKo: '최대 14장 다중 인물·소품 합성과 또렷한 이목구비 묘사',
    taglineEn: 'Crisp facial features across up to 14 multi-reference blends',
    bestForKo: '다중 레퍼런스 합성 · 또렷한 눈매·윤곽',
    bestForEn: 'Multi-reference fusion, sharp facial contours',
  },
  'gpt-image-2.6-sunburst': {
    id: 'gpt-image-2.6-sunburst',
    label: 'GPT Image 2.6 Sunburst',
    taglineKo: '인물과 매거진 타이포·포스터 구도를 정밀하게 조합',
    taglineEn: 'Precise editorial portraits paired with magazine typography and layouts',
    bestForKo: '인물 포스터 · 매거진 커버 · 정밀 연출',
    bestForEn: 'Portrait posters, magazine covers, strict framing',
  },
  'gpt-image-2.6-flare': {
    id: 'gpt-image-2.6-flare',
    label: 'GPT Image 2.6 Flare',
    taglineKo: '빠른 속도로 인물 구도·조명 시안을 뽑는 올라운더',
    taglineEn: 'Fast portrait framing and lighting exploration for quick drafts',
    bestForKo: '빠른 인물 시안 · 콘셉트 테스트',
    bestForEn: 'Fast portrait drafts & lighting tests',
  },
  happywan: {
    id: 'happywan',
    label: 'HappyWan',
    taglineKo: '자연스러운 인물 표정·몸짓과 매끄러운 실사 움직임 기본 엔진',
    taglineEn: 'Default portrait video engine for natural expressions, body motion, and skin realism',
    bestForKo: '자연스러운 인물 연기 · 표정 · 데일리 릴스',
    bestForEn: 'Natural portrait acting, subtle expressions, reels',
  },
  'seedance-2.5': {
    id: 'seedance-2.5',
    label: 'Seedance 2.5',
    taglineKo: '인물·의상·카메라 무빙 정밀 제어 및 480p→1080p 승격 특화',
    taglineEn: 'Precision portrait, outfit, and camera choreography with 480p→1080p finalize',
    bestForKo: '정교한 인물 무빙 · 480p 초안→1080p 승격',
    bestForEn: 'Choreographed portrait motion, 480p draft → 1080p',
  },
};

export interface AutoVideoModelSelection {
  modelId: FreestyleVideoModelId;
  reasonKey: 'natural_portrait_motion' | 'precision_choreography_finalize';
}

const SEEDANCE_HINT_RE =
  /seedance|시댄스|1080p\s*승격|초안\s*후\s*승격|안무|댄스|멀티컷|\b(?:seedance|choreography|multi-cut|finalize\s*1080)\b/i;

export function pickAutoVideoModel(input: {
  intent: string;
  hasReferenceVideo: boolean;
  durationSeconds: number;
}): AutoVideoModelSelection {
  if (SEEDANCE_HINT_RE.test(input.intent)) {
    return {
      modelId: 'seedance-2.5',
      reasonKey: 'precision_choreography_finalize',
    };
  }
  return {
    modelId: 'happywan',
    reasonKey: 'natural_portrait_motion',
  };
}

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
