import { z } from 'zod';
import {
  FREESTYLE_IMAGE_MODEL_IDS,
  FREESTYLE_VIDEO_MODEL_ID,
  FREESTYLE_VIDEO_MODEL_IDS,
} from './models';

export const FREESTYLE_ASPECTS = ['9:16', '3:4', '1:1', '4:3', '16:9'] as const;
export type FreestyleAspect = (typeof FREESTYLE_ASPECTS)[number];

export const FREESTYLE_IMAGE_RESOLUTIONS = ['1K', '2K'] as const;
export type FreestyleImageResolution = (typeof FREESTYLE_IMAGE_RESOLUTIONS)[number];

export const FREESTYLE_VIDEO_RESOLUTIONS = ['480p', '720p', '1080p'] as const;
export type FreestyleVideoResolution = (typeof FREESTYLE_VIDEO_RESOLUTIONS)[number];

export const FREESTYLE_VIDEO_MODES = ['direct_reference', 'blueprint'] as const;
export type FreestyleVideoMode = (typeof FREESTYLE_VIDEO_MODES)[number];

export const FREESTYLE_ASSET_KINDS = ['image', 'video', 'pdf', 'audio'] as const;
export type FreestyleAssetKind = (typeof FREESTYLE_ASSET_KINDS)[number];

export const FREESTYLE_ASSET_ROLES = [
  'person',
  'outfit',
  'backdrop',
  'prop',
  'reference',
  'video_ref',
  'brief_pdf',
  'audio_bgm',
] as const;
export type FreestyleAssetRole = (typeof FREESTYLE_ASSET_ROLES)[number];

export const FREESTYLE_LIMITS = {
  imageBytesMax: 12 * 1024 * 1024,
  videoBytesMax: 50 * 1024 * 1024,
  pdfBytesMax: 20 * 1024 * 1024,
  audioBytesMax: 50 * 1024 * 1024,
  maxImagesPerSession: 14,
  maxVideosPerSession: 4,
  maxPdfsPerSession: 3,
  maxAudiosPerSession: 3,
  minVideoSeconds: 2,
  maxVideoSeconds: 45,
  referenceVideoMinSeconds: 2,
  referenceVideoMaxSeconds: 30,
  chatMessageMaxChars: 4_000,
  draftExpiryDays: 7,
} as const;

export const FreestyleSourceContextSchema = z.object({
  id: z.string().trim().min(1).max(160),
  source: z.enum(['blog', 'template', 'preset']),
  title: z.string().trim().min(1).max(200),
  authorHandle: z.string().trim().max(80).nullable().optional(),
  detailHref: z.string().trim().max(320).nullable().optional(),
  medium: z.enum(['image', 'video']),
  aspect: z.string().trim().max(16),
  previewUrl: z.string().trim().max(500).nullable().optional(),
  previewKind: z.enum(['image', 'video']).optional(),
  posterUrl: z.string().trim().max(500).nullable().optional(),
  referenceThumbs: z.array(z.string().trim().max(500)).max(4).default([]),
  presetSlug: z.string().trim().max(120).nullable().optional(),
  templateSlug: z.string().trim().max(120).nullable().optional(),
  modelLabel: z.string().trim().max(80).nullable().optional(),
  durationSeconds: z.number().int().min(1).max(60).nullable().optional(),
});

export type FreestyleSourceContext = z.infer<typeof FreestyleSourceContextSchema>;

export const FreestyleSessionSettingsSchema = z.object({
  medium: z.enum(['image', 'video']).default('image'),
  aspect: z.enum(FREESTYLE_ASPECTS).default('9:16'),
  durationSeconds: z.number().int().min(2).max(45).default(5),
  videoResolution: z.enum(FREESTYLE_VIDEO_RESOLUTIONS).default('480p'),
  videoMode: z.enum(FREESTYLE_VIDEO_MODES).default('direct_reference'),
  videoModelMode: z.enum(['auto', 'manual']).default('auto'),
  selectedVideoModel: z.enum(FREESTYLE_VIDEO_MODEL_IDS).default(FREESTYLE_VIDEO_MODEL_ID),
  imageModelMode: z.enum(['auto', 'manual']).default('auto'),
  selectedImageModel: z.enum(FREESTYLE_IMAGE_MODEL_IDS).default('seedream-5.5'),
  compareTwo: z.boolean().default(false),
  imageResolution: z.enum(FREESTYLE_IMAGE_RESOLUTIONS).default('2K'),
  askBeforeGenerating: z.boolean().default(true),
  sourceContext: FreestyleSourceContextSchema.nullable().optional(),
});

export type FreestyleSessionSettings = z.infer<typeof FreestyleSessionSettingsSchema>;

export const DEFAULT_FREESTYLE_SETTINGS: FreestyleSessionSettings = {
  medium: 'image',
  aspect: '9:16',
  durationSeconds: 5,
  videoResolution: '480p',
  videoMode: 'direct_reference',
  videoModelMode: 'auto',
  selectedVideoModel: FREESTYLE_VIDEO_MODEL_ID,
  imageModelMode: 'auto',
  selectedImageModel: 'seedream-5.5',
  compareTwo: false,
  imageResolution: '2K',
  askBeforeGenerating: true,
};

export interface PdfBriefDigest {
  summary: string;
  moodAndPalette: string;
  subjects: string;
  shotList: string[];
  wardrobeAndProps: string;
  suggestedMedium: 'image' | 'video';
  suggestedAspect: FreestyleAspect;
}

export type FreestyleClarificationMissingSlot =
  | 'person'
  | 'pet'
  | 'outfit'
  | 'scene_order'
  | 'fashion_mask'
  | 'direction';

export interface FreestyleDirectorClarification {
  needed: boolean;
  missingSlots: FreestyleClarificationMissingSlot[];
  quickReplies: string[];
  suggestBlueprintSwitch?: boolean;
}

export interface FreestyleDirectorPlan {
  assistantReply: string;
  suggestedProjectTitle?: string;
  clarification?: FreestyleDirectorClarification;
  recommendedMedium: 'image' | 'video';
  recommendedImageModel: (typeof FREESTYLE_IMAGE_MODEL_IDS)[number];
  secondaryImageModel: (typeof FREESTYLE_IMAGE_MODEL_IDS)[number];
  modelRationale: string;
  suggestCompareTwo: boolean;
  recommendedVideoMode: 'direct_reference' | 'blueprint' | 'image_to_video' | 'text_to_video';
  videoModeRationale: string;
  suggestedAspect: FreestyleAspect;
  suggestedDurationSeconds: number;
  suggestedVideoResolution: FreestyleVideoResolution;
  compiledImagePrompts: {
    primary: string;
    secondary?: string;
  };
  compiledVideoPrompt: string;
  readyToGenerate: boolean;
  suggestPromoteTemplate: boolean;
  warnings: string[];
  /** Live estimated credit costs attached server-side before returning to the client. */
  quotes?: {
    imageSingleCredits: number;
    imageCompareCredits: number;
    videoDraft480Credits: number;
    video720Credits: number;
    video1080Credits: number;
    happywanDraft480Credits?: number;
    happywan720Credits?: number;
    happywan1080Credits?: number;
  };
}

export interface FreestyleFashionMaskView {
  status: 'uncertain' | 'masked' | 'clean_garment';
  maskedUrl: string | null;
  cropTopPercent: number;
}

export interface FreestylePetProfileRef {
  id: string;
  name: string;
  gender: 'male' | 'female';
}

export interface FreestyleAssetView {
  id: string;
  slotIndex?: number | null;
  kind: FreestyleAssetKind;
  role: FreestyleAssetRole;
  filename: string;
  mime: string;
  sizeBytes: number;
  url: string;
  durationSeconds: number | null;
  rightsConfirmed: boolean;
  analyzed: boolean;
  analysisSummary: string | null;
  fashionMask?: FreestyleFashionMaskView | null;
  petProfile?: FreestylePetProfileRef | null;
  createdAt: string;
}

export type PublicStudioPresetSlotView =
  | {
      slotIndex: number;
      role: 'person';
      kind: 'image';
      placeholder: true;
      required: true;
      label: string;
    }
  | {
      slotIndex: number;
      role: Exclude<FreestyleAssetRole, 'person'>;
      kind: FreestyleAssetKind;
      placeholder: false;
      filename: string;
      mime: string;
      durationSeconds: number | null;
      label: string;
      url: string;
    };

export interface PublicStudioPresetView {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  medium: 'image' | 'video';
  modelId: string;
  modelLabel: string;
  aspect: FreestyleAspect;
  durationSeconds: number | null;
  defaultResolution: FreestyleVideoResolution | FreestyleImageResolution;
  promptTemplate: string;
  slots: PublicStudioPresetSlotView[];
  requiresPersonSlot: boolean;
  previewPosterUrl: string | null;
  previewVideoUrl: string | null;
  postId: string | null;
  status: 'draft' | 'published' | 'hidden';
}

export interface FreestyleRunView {
  id: string;
  messageId: string | null;
  batchId: string | null;
  medium: 'image' | 'video';
  kind: 'image_gen' | 'image_edit' | 'video_text' | 'video_image' | 'video_reference' | 'video_final';
  modelId: string;
  modelLabel: string;
  videoMode: 'direct_reference' | 'blueprint' | 'image_to_video' | 'text_to_video' | 'finalize' | null;
  aspect: string;
  resolution: string;
  durationSeconds: number | null;
  userPrompt: string;
  compiledPrompt: string;
  sourceRunId: string | null;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  errorCode: string | null;
  estimatedCredits: number;
  outputUrl: string | null;
  outputMime: string | null;
  outputDurationSeconds: number | null;
  canFinalize1080: boolean;
  finalizeCredits: number | null;
  draftExpiresAt: string | null;
  draftExpired?: boolean;
  selected: boolean;
  createdAt: string;
  finishedAt: string | null;
}

export interface FreestyleMessageView {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  assetIds: string[];
  directorPlan: FreestyleDirectorPlan | null;
  runIds: string[];
  createdAt: string;
}

export interface FreestyleSessionSummary {
  id: string;
  title: string;
  locale: 'ko' | 'en';
  runCount: number;
  lastThumbnailUrl: string | null;
  promotedFormatId: string | null;
  promotedPostId: string | null;
  updatedAt: string;
  createdAt: string;
}

export interface FreestyleSessionView {
  id: string;
  title: string;
  locale: 'ko' | 'en';
  settings: FreestyleSessionSettings;
  promotedFormatId: string | null;
  promotedPostId: string | null;
  assets: FreestyleAssetView[];
  messages: FreestyleMessageView[];
  runs: FreestyleRunView[];
  createdAt: string;
  updatedAt: string;
}

export interface FreestyleCreditBalanceView {
  subscriptionAvailable: number;
  subscriptionPlanId: string | null;
  subscriptionAllowsVideo: boolean;
  packAvailable: number;
  totalAvailableForImage: number;
  totalAvailableForVideo: number;
  packs: Array<{
    id: string;
    creditsTotal: number;
    creditsRemaining: number;
    expiresAt: string;
  }>;
}

export const ChatTurnRequestSchema = z.object({
  message: z.string().trim().min(1).max(FREESTYLE_LIMITS.chatMessageMaxChars),
  assetIds: z.array(z.string().uuid()).max(20).optional(),
  settings: FreestyleSessionSettingsSchema.partial().optional(),
});

export const GenerateRequestSchema = z.object({
  medium: z.enum(['image', 'video']),
  mode: z.enum(['single', 'compare_two', 'video', 'finalize']).default('single'),
  sourceRunId: z.string().uuid().optional(),
  prompt: z.string().trim().min(4).max(20_000).optional(),
  secondaryPrompt: z.string().trim().min(4).max(20_000).optional(),
  modelId: z.string().max(60).optional(),
  secondaryModelId: z.string().max(60).optional(),
  videoModelId: z.enum(FREESTYLE_VIDEO_MODEL_IDS).optional(),
  aspect: z.enum(FREESTYLE_ASPECTS).optional(),
  imageResolution: z.enum(FREESTYLE_IMAGE_RESOLUTIONS).optional(),
  videoResolution: z.enum(FREESTYLE_VIDEO_RESOLUTIONS).optional(),
  durationSeconds: z.number().int().min(2).max(45).optional(),
  videoMode: z.enum(['direct_reference', 'blueprint', 'image_to_video', 'text_to_video']).optional(),
  assetIds: z.array(z.string().uuid()).max(20).optional(),
  rightsConfirmed: z.boolean().optional(),
  costConfirmed: z.boolean().optional(),
  quotedCredits: z.number().int().min(1).max(100_000).optional(),
  messageId: z.string().uuid().optional(),
});
export type GenerateRequest = z.infer<typeof GenerateRequestSchema>;

export const PromoteTemplateRequestSchema = z.object({
  runId: z.string().uuid(),
  title: z.string().trim().min(3).max(120),
  titleKo: z.string().trim().max(120).optional(),
  royaltyKrw: z.number().int().min(0).max(5000).refine((v) => v % 100 === 0),
  catalogListed: z.boolean().default(true),
  lockOutfit: z.boolean().default(true),
  lockBackdrop: z.boolean().default(true),
  includeReferenceVideo: z.boolean().default(true),
  rightsAgreed: z.literal(true),
});
export type PromoteTemplateRequest = z.infer<typeof PromoteTemplateRequestSchema>;

export const BlogDraftRequestSchema = z.object({
  runId: z.string().uuid(),
  title: z.string().trim().min(3).max(120).optional(),
  summary: z.string().trim().max(200).optional(),
  templateSlug: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(120)
    .nullable()
    .optional(),
  includePromptBlock: z.boolean().default(true),
  rightsAgreed: z.literal(true),
});
export type BlogDraftRequest = z.infer<typeof BlogDraftRequestSchema>;

export function freestyleVideoModelLabel(): string {
  return FREESTYLE_VIDEO_MODEL_ID;
}
