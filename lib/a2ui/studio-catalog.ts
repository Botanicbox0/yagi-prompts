import { z } from 'zod';
import {
  FREESTYLE_ASPECTS,
  FREESTYLE_IMAGE_RESOLUTIONS,
  FREESTYLE_VIDEO_RESOLUTIONS,
  type FreestyleAssetView,
  type FreestyleCreditBalanceView,
  type FreestyleSessionSettings,
} from '@/lib/freestyle/contracts';
import {
  quoteFreestyleCompareCredits,
  quoteFreestyleHappyWanCredits,
  quoteFreestyleImageCredits,
  quoteFreestyleVideoCredits,
  type FreestyleVideoQuoteMode,
} from '@/lib/freestyle/credit-packs';
import {
  FREESTYLE_IMAGE_MODEL_IDS,
  FREESTYLE_VIDEO_MODEL_ID,
  FREESTYLE_VIDEO_MODEL_IDS,
  freestyleModelLabel,
  freestyleVideoModelSpec,
  pickAutoImageModels,
  secondaryImageModelFor,
  type FreestyleImageModelId,
  type FreestyleVideoModelId,
} from '@/lib/freestyle/models';

/**
 * Isolated Twing Studio interactive A2UI surface catalog (`SPEC §6 P0 #3`).
 * Strictly separated from `lib/a2ui/catalog.ts` (brand campaign intake).
 *
 * Security boundaries:
 *   - Only accepts session-owned `freestyle_assets` UUIDs (never arbitrary URLs).
 *   - Generation cost is computed strictly on the server; client/LLM prices are ignored.
 *   - Paid video runs ALWAYS set `requiresExplicitConfirm: true` even when `askBeforeGenerating` is false.
 */

export const FacePickerStepSchema = z.object({
  kind: z.literal('face_picker'),
  savedSelfieAvailable: z.boolean(),
  selectedAssetId: z.string().uuid().nullable(),
  requiresConsentNotice: z.literal(true),
});
export type FacePickerStep = z.infer<typeof FacePickerStepSchema>;

export const FashionChangeStepSchema = z.object({
  kind: z.literal('fashion_change'),
  mode: z.enum(['keep', 'reference']),
  referenceAssetId: z.string().uuid().nullable(),
  maskStatus: z.enum(['clean_garment', 'masked', 'uncertain']).nullable(),
});
export type FashionChangeStep = z.infer<typeof FashionChangeStepSchema>;

export const ExtraEditsStepSchema = z.object({
  kind: z.literal('extra_edits'),
  note: z.string().max(2_000),
  aspect: z.enum(FREESTYLE_ASPECTS),
  durationSeconds: z.number().int().min(2).max(45),
});
export type ExtraEditsStep = z.infer<typeof ExtraEditsStepSchema>;

export const CostConfirmCardSchema = z.object({
  kind: z.literal('cost_confirm'),
  medium: z.enum(['image', 'video']),
  mode: z.enum(['single', 'compare_two', 'video', 'finalize']),
  modelId: z.string(),
  secondaryModelId: z.string().nullable(),
  modelLabel: z.string(),
  resolution: z.string(),
  durationSeconds: z.number().int().nullable(),
  credits: z.number().int().positive(),
  availableCredits: z.number().int().nonnegative(),
  affordable: z.boolean(),
  requiresExplicitConfirm: z.boolean(),
  quotedAt: z.string(),
});
export type CostConfirmCard = z.infer<typeof CostConfirmCardSchema>;

export const StudioA2UiSurfaceSchema = z.object({
  version: z.literal(1),
  steps: z.tuple([FacePickerStepSchema, FashionChangeStepSchema, ExtraEditsStepSchema]),
  costCard: CostConfirmCardSchema,
});
export type StudioA2UiSurface = z.infer<typeof StudioA2UiSurfaceSchema>;

export const StudioQuoteRequestSchema = z.object({
  medium: z.enum(['image', 'video']),
  mode: z.enum(['single', 'compare_two', 'video', 'finalize']).optional(),
  sourceRunId: z.string().uuid().optional(),
  assetIds: z.array(z.string().uuid()).max(20).optional(),
  aspect: z.enum(FREESTYLE_ASPECTS).optional(),
  imageResolution: z.enum(FREESTYLE_IMAGE_RESOLUTIONS).optional(),
  videoResolution: z.enum(FREESTYLE_VIDEO_RESOLUTIONS).optional(),
  durationSeconds: z.number().int().min(2).max(45).optional(),
  videoMode: z.enum(['direct_reference', 'blueprint', 'image_to_video', 'text_to_video']).optional(),
  modelId: z.enum(FREESTYLE_IMAGE_MODEL_IDS).optional(),
  videoModelId: z.enum(FREESTYLE_VIDEO_MODEL_IDS).optional(),
  note: z.string().max(20_000).optional(),
  prompt: z.string().max(20_000).optional(),
  fashionMode: z.enum(['keep', 'reference']).optional(),
});
export type StudioQuoteRequest = z.infer<typeof StudioQuoteRequestSchema>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateOwnedAssetIds(
  requestedIds: readonly string[] | undefined,
  ownedAssets: readonly FreestyleAssetView[],
): { ok: true; assets: FreestyleAssetView[] } | { ok: false; invalidIds: string[] } {
  if (requestedIds === undefined) {
    return { ok: true, assets: [...ownedAssets] };
  }
  if (requestedIds.length === 0) {
    return { ok: true, assets: [] };
  }
  const byId = new Map(ownedAssets.map((a) => [a.id, a]));
  const invalidIds: string[] = [];
  const selected: FreestyleAssetView[] = [];
  const seen = new Set<string>();
  for (const id of requestedIds) {
    if (!UUID_RE.test(id) || !byId.has(id)) {
      invalidIds.push(id);
      continue;
    }
    if (!seen.has(id)) {
      seen.add(id);
      selected.push(byId.get(id)!);
    }
  }
  if (invalidIds.length > 0) {
    return { ok: false, invalidIds };
  }
  return { ok: true, assets: selected };
}

export function buildStudioCostConfirmCard(input: {
  medium: 'image' | 'video';
  mode?: 'single' | 'compare_two' | 'video' | 'finalize';
  imageModelId?: FreestyleImageModelId;
  videoModelId?: FreestyleVideoModelId;
  aspect?: (typeof FREESTYLE_ASPECTS)[number];
  imageResolution?: (typeof FREESTYLE_IMAGE_RESOLUTIONS)[number];
  videoResolution?: (typeof FREESTYLE_VIDEO_RESOLUTIONS)[number];
  durationSeconds?: number;
  videoMode?: FreestyleVideoQuoteMode;
  referenceVideoSeconds?: number;
  explicitVideoCredits?: number;
  imageReferenceCount?: number;
  askBeforeGenerating: boolean;
  balance: FreestyleCreditBalanceView | null;
  now?: Date;
}): CostConfirmCard {
  const nowIso = (input.now ?? new Date()).toISOString();

  if (input.medium === 'video' || input.mode === 'finalize') {
    const isFinalize = input.mode === 'finalize';
    const videoModelId = isFinalize ? FREESTYLE_VIDEO_MODEL_ID : input.videoModelId ?? FREESTYLE_VIDEO_MODEL_ID;
    const resolution = isFinalize ? '1080p' : input.videoResolution ?? '480p';
    const videoSpec = freestyleVideoModelSpec(videoModelId);
    const duration = Math.max(
      videoSpec.minSeconds,
      Math.min(videoSpec.maxSeconds, Math.round(input.durationSeconds ?? videoSpec.defaultSeconds)),
    );
    const videoMode = input.videoMode ?? 'text_to_video';
    const credits =
      typeof input.explicitVideoCredits === 'number' && input.explicitVideoCredits > 0
        ? input.explicitVideoCredits
        : videoModelId === 'happywan'
          ? quoteFreestyleHappyWanCredits({
              resolution,
              seconds: duration,
              referenceVideoSeconds:
                videoMode === 'direct_reference' ? input.referenceVideoSeconds : undefined,
            })
          : quoteFreestyleVideoCredits({
              resolution,
              seconds: duration,
              videoMode,
              referenceVideoSeconds: input.referenceVideoSeconds,
            });
    const available = input.balance?.totalAvailableForVideo ?? 0;

    return {
      kind: 'cost_confirm',
      medium: 'video',
      mode: isFinalize ? 'finalize' : 'video',
      modelId: videoModelId,
      secondaryModelId: null,
      modelLabel: freestyleModelLabel(videoModelId),
      resolution,
      durationSeconds: duration,
      credits,
      availableCredits: available,
      affordable: input.balance === null ? false : available >= credits,
      // Paid video ALWAYS requires explicit server-quoted cost confirmation even when askBeforeGenerating is off.
      requiresExplicitConfirm: true,
      quotedAt: nowIso,
    };
  }

  const imageModel = input.imageModelId ?? 'seedream-5.5';
  const compareTwo = input.mode === 'compare_two';
  const secondaryModel = compareTwo ? secondaryImageModelFor(imageModel) : null;
  const resolution = input.imageResolution ?? '2K';
  const aspect = input.aspect ?? '9:16';
  const refs = Math.max(0, input.imageReferenceCount ?? 0);

  const credits = compareTwo
    ? quoteFreestyleCompareCredits(
        { modelId: imageModel, resolution, references: refs, aspect },
        { modelId: secondaryModel!, resolution, references: refs, aspect },
      ).totalCredits
    : quoteFreestyleImageCredits({ modelId: imageModel, resolution, references: refs, aspect });

  const available = input.balance?.totalAvailableForImage ?? 0;

  return {
    kind: 'cost_confirm',
    medium: 'image',
    mode: compareTwo ? 'compare_two' : 'single',
    modelId: imageModel,
    secondaryModelId: secondaryModel,
    modelLabel: compareTwo
      ? `${freestyleModelLabel(imageModel)} + ${freestyleModelLabel(secondaryModel!)}`
      : freestyleModelLabel(imageModel),
    resolution,
    durationSeconds: null,
    credits,
    availableCredits: available,
    affordable: input.balance === null ? false : available >= credits,
    requiresExplicitConfirm: input.askBeforeGenerating,
    quotedAt: nowIso,
  };
}

export function buildStudioA2UiSurface(input: {
  savedSelfieAvailable: boolean;
  assets: readonly FreestyleAssetView[];
  settings: FreestyleSessionSettings;
  balance: FreestyleCreditBalanceView | null;
  medium?: 'image' | 'video';
  note?: string;
  prompt?: string;
  fashionMode?: 'keep' | 'reference';
  mode?: 'single' | 'compare_two' | 'video' | 'finalize';
  modelId?: FreestyleImageModelId;
  preferredAutoImageModel?: FreestyleImageModelId;
  videoModelId?: FreestyleVideoModelId;
  explicitVideoCredits?: number;
  aspect?: (typeof FREESTYLE_ASPECTS)[number];
  imageResolution?: (typeof FREESTYLE_IMAGE_RESOLUTIONS)[number];
  videoResolution?: (typeof FREESTYLE_VIDEO_RESOLUTIONS)[number];
  durationSeconds?: number;
  videoMode?: 'direct_reference' | 'blueprint' | 'image_to_video' | 'text_to_video';
  now?: Date;
}): StudioA2UiSurface {
  const personAsset = input.assets.find((a) => a.role === 'person') ?? null;
  const outfitAsset = input.assets.find((a) => a.role === 'outfit') ?? null;
  const videoAsset = input.assets.find((a) => a.kind === 'video') ?? null;
  const imageCount = input.assets.filter((a) => a.kind === 'image').length;

  const faceStep: FacePickerStep = {
    kind: 'face_picker',
    savedSelfieAvailable: input.savedSelfieAvailable,
    selectedAssetId: personAsset?.id ?? null,
    requiresConsentNotice: true,
  };

  const fashionMode: 'keep' | 'reference' =
    input.fashionMode ?? (outfitAsset ? 'reference' : 'keep');
  const fashionStep: FashionChangeStep = {
    kind: 'fashion_change',
    mode: fashionMode,
    referenceAssetId: outfitAsset?.id ?? null,
    maskStatus: outfitAsset ? (outfitAsset.fashionMask?.status ?? 'uncertain') : null,
  };

  const aspect = input.aspect ?? input.settings.aspect;
  const durationSeconds = input.durationSeconds ?? input.settings.durationSeconds;
  const extraStep: ExtraEditsStep = {
    kind: 'extra_edits',
    note: (input.note ?? input.prompt ?? '').slice(0, 2_000),
    aspect,
    durationSeconds,
  };

  const medium: 'image' | 'video' =
    input.medium ??
    (input.mode === 'video' || input.mode === 'finalize'
      ? 'video'
      : input.mode === 'single' || input.mode === 'compare_two'
        ? 'image'
        : input.settings.medium);
  const effectiveVideoMode: FreestyleVideoQuoteMode =
    input.mode === 'finalize'
      ? 'finalize'
      : videoAsset
        ? (input.videoMode ?? input.settings.videoMode) === 'blueprint'
          ? 'blueprint'
          : 'direct_reference'
        : imageCount > 0
          ? 'image_to_video'
          : 'text_to_video';

  const resolvedImageModel: FreestyleImageModelId =
    input.modelId ??
    (input.settings.imageModelMode === 'manual'
      ? input.settings.selectedImageModel
      : input.preferredAutoImageModel ??
        pickAutoImageModels({
          intent: input.prompt ?? input.note ?? '',
          hasPerson: Boolean(personAsset),
          referenceCount: imageCount,
        }).primary);

  const costCard = buildStudioCostConfirmCard({
    medium,
    mode: input.mode ?? (medium === 'video' ? 'video' : input.settings.compareTwo ? 'compare_two' : 'single'),
    imageModelId: resolvedImageModel,
    videoModelId: input.videoModelId ?? input.settings.selectedVideoModel,
    aspect,
    imageResolution: input.imageResolution ?? input.settings.imageResolution,
    videoResolution: input.videoResolution ?? input.settings.videoResolution,
    durationSeconds,
    videoMode: effectiveVideoMode,
    referenceVideoSeconds: videoAsset?.durationSeconds ?? durationSeconds,
    explicitVideoCredits: input.explicitVideoCredits,
    imageReferenceCount: imageCount,
    askBeforeGenerating: input.settings.askBeforeGenerating,
    balance: input.balance,
    now: input.now,
  });

  return {
    version: 1,
    steps: [faceStep, fashionStep, extraStep],
    costCard,
  };
}
