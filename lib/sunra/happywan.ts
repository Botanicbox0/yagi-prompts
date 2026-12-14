import { SUNRA_TOPUP_FEE_MULTIPLIER } from './fees';
import { unresolvedPromptTokens } from './magi2';
import { isPublicHttpsUrl, unattachedReferences, type SunraReferenceCounts } from './seedance';

/**
 * HappyWan & HappyWan Prime (Alibaba) on Sunra's queue (`POST {SUNRA_BASE_URL}/v1/queue/alibaba/happywan/generate`).
 * Pure module: no network, no environment, no database, and no Node imports so client and server bundles can share it.
 *
 * Verified against live Sunra OpenAPI schema & `estimate_cost` (2026-12-13):
 *   - Models: `happywan` (`alibaba/happywan/generate`), `happywan-prime` (`alibaba/happywan-prime/generate`)
 *   - Prompt: 1–20,000 chars upstream (TWINGS caps at 15,000 chars per `AGENTS.md`)
 *   - Duration: integer 2–45 seconds (or `-1` follow-source when `reference_task_type === 'edit'`); TWINGS native policy allows 2–45s (overridable via `maxSeconds`)
 *   - Aspect ratios: `adaptive`, `21:9`, `16:9`, `4:3`, `1:1`, `3:4`, `9:16`
 *   - Resolutions: `480p`, `720p` (default), `1080p` — serialized uppercase (`480P`, `720P`, `1080P`) for `additionalProperties: false`
 *   - References: <= 50 images, <= 10 videos, <= 10 audios (all trimmed public https URLs <= 2,083 chars); never mixed with frame URLs
 *   - List prices before Sunra's 5% top-up fee (`SUNRA_TOPUP_FEE_MULTIPLIER = 1.05`):
 *       happywan:       5 / 10 / 20 credits/s ($0.05 / $0.10 / $0.20 per s)
 *       happywan-prime: 7 / 14 / 28 credits/s ($0.07 / $0.14 / $0.28 per s)
 */

export const HAPPYWAN_MODEL_IDS = ['happywan', 'happywan-prime'] as const;
export type HappyWanModelId = (typeof HAPPYWAN_MODEL_IDS)[number];

export const HAPPYWAN_ENDPOINT = 'alibaba/happywan/generate' as const;
export const HAPPYWAN_PRIME_ENDPOINT = 'alibaba/happywan-prime/generate' as const;

export const HAPPYWAN_ENDPOINTS: Readonly<Record<HappyWanModelId, string>> = {
  happywan: HAPPYWAN_ENDPOINT,
  'happywan-prime': HAPPYWAN_PRIME_ENDPOINT,
};

export const HAPPYWAN_RESOLUTIONS = ['480p', '720p', '1080p'] as const;
export type HappyWanResolution = (typeof HAPPYWAN_RESOLUTIONS)[number];

export const HAPPYWAN_DEFAULT_RESOLUTION: HappyWanResolution = '720p';

export const HAPPYWAN_WIRE_RESOLUTION: Readonly<Record<HappyWanResolution, '480P' | '720P' | '1080P'>> = {
  '480p': '480P',
  '720p': '720P',
  '1080p': '1080P',
};

export const HAPPYWAN_RATIOS = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;
export type HappyWanRatio = (typeof HAPPYWAN_RATIOS)[number];

export const HAPPYWAN_CAPABILITIES = [
  'reference-images',
  'audio-generation',
  'image-to-video',
  'end-frame',
  'extend-video',
] as const;
export type HappyWanCapability = (typeof HAPPYWAN_CAPABILITIES)[number];

export const HAPPYWAN_REFERENCE_TASK_TYPES = ['auto', 'reference', 'edit', 'extend'] as const;
export type HappyWanReferenceTaskType = (typeof HAPPYWAN_REFERENCE_TASK_TYPES)[number];

export const HAPPYWAN_OUTPUT_FORMATS = ['mp4', 'mov'] as const;
export type HappyWanOutputFormat = (typeof HAPPYWAN_OUTPUT_FORMATS)[number];

export const HAPPYWAN_OPENAPI_INPUT_KEYS = [
  'prompt',
  'audio',
  'duration',
  'first_frame_url',
  'last_frame_url',
  'output_format',
  'ratio',
  'reference_audio_urls',
  'reference_image_urls',
  'reference_task_type',
  'reference_video_urls',
  'resolution',
  'return_last_frame',
  'watermark',
] as const;

export const HAPPYWAN_PROMPT_MIN_CHARS = 1;
export const HAPPYWAN_API_PROMPT_MAX_CHARS = 20_000;
export const HAPPYWAN_PROMPT_MAX_CHARS = 15_000;
export const HAPPYWAN_MIN_SECONDS = 2;
export const HAPPYWAN_MAX_SECONDS = 45;
export const HAPPYWAN_POLICY_MAX_SECONDS = 45;
export const HAPPYWAN_DEFAULT_SECONDS = 5;
export const HAPPYWAN_MAX_REFERENCE_IMAGES = 50;
export const HAPPYWAN_MAX_REFERENCE_VIDEOS = 10;
export const HAPPYWAN_MAX_REFERENCE_AUDIOS = 10;
export const HAPPYWAN_MAX_URL_CHARS = 2083;

export const HAPPYWAN_CREDITS_PER_SECOND: Readonly<Record<HappyWanModelId, Readonly<Record<HappyWanResolution, number>>>> = {
  happywan: { '480p': 5, '720p': 10, '1080p': 20 },
  'happywan-prime': { '480p': 7, '720p': 14, '1080p': 28 },
};

function usdRatesFromCredits(
  credits: Readonly<Record<HappyWanResolution, number>>,
): Readonly<Record<HappyWanResolution, number>> {
  return {
    '480p': credits['480p'] / 100,
    '720p': credits['720p'] / 100,
    '1080p': credits['1080p'] / 100,
  };
}

export const HAPPYWAN_USD_PER_SECOND: Readonly<Record<HappyWanModelId, Readonly<Record<HappyWanResolution, number>>>> = {
  happywan: usdRatesFromCredits(HAPPYWAN_CREDITS_PER_SECOND.happywan),
  'happywan-prime': usdRatesFromCredits(HAPPYWAN_CREDITS_PER_SECOND['happywan-prime']),
};

export interface HappyWanModelSpec {
  id: HappyWanModelId;
  label: string;
  source: 'sunra';
  endpoint: string;
  capabilities: readonly HappyWanCapability[];
  ratios: readonly HappyWanRatio[];
  resolutions: readonly HappyWanResolution[];
  defaultResolution: HappyWanResolution;
  minSeconds: number;
  maxSeconds: number;
  policyMaxSeconds: number;
  maxReferenceImages: number;
  maxReferenceVideos: number;
  maxReferenceAudios: number;
  apiPromptMaxChars: number;
  promptMaxChars: number;
  creditsPerSecond: Readonly<Record<HappyWanResolution, number>>;
  usdPerSecond: Readonly<Record<HappyWanResolution, number>>;
  supportsDraftFinalize: false;
}

function buildHappyWanSpec(id: HappyWanModelId, label: string): HappyWanModelSpec {
  return {
    id,
    label,
    source: 'sunra',
    endpoint: HAPPYWAN_ENDPOINTS[id],
    capabilities: HAPPYWAN_CAPABILITIES,
    ratios: HAPPYWAN_RATIOS,
    resolutions: HAPPYWAN_RESOLUTIONS,
    defaultResolution: HAPPYWAN_DEFAULT_RESOLUTION,
    minSeconds: HAPPYWAN_MIN_SECONDS,
    maxSeconds: HAPPYWAN_MAX_SECONDS,
    policyMaxSeconds: HAPPYWAN_POLICY_MAX_SECONDS,
    maxReferenceImages: HAPPYWAN_MAX_REFERENCE_IMAGES,
    maxReferenceVideos: HAPPYWAN_MAX_REFERENCE_VIDEOS,
    maxReferenceAudios: HAPPYWAN_MAX_REFERENCE_AUDIOS,
    apiPromptMaxChars: HAPPYWAN_API_PROMPT_MAX_CHARS,
    promptMaxChars: HAPPYWAN_PROMPT_MAX_CHARS,
    creditsPerSecond: HAPPYWAN_CREDITS_PER_SECOND[id],
    usdPerSecond: HAPPYWAN_USD_PER_SECOND[id],
    supportsDraftFinalize: false,
  };
}

export const HAPPYWAN_SPECS: Readonly<Record<HappyWanModelId, HappyWanModelSpec>> = {
  happywan: buildHappyWanSpec('happywan', 'HappyWan'),
  'happywan-prime': buildHappyWanSpec('happywan-prime', 'HappyWan Prime'),
};

export class HappyWanRequestError extends Error {
  constructor(readonly reason: string) {
    super(`happywan request: ${reason}`);
    this.name = 'HappyWanRequestError';
  }
}

export function isHappyWanModelId(id: string): id is HappyWanModelId {
  return (HAPPYWAN_MODEL_IDS as readonly string[]).includes(id);
}

export function happyWanEndpoint(model: HappyWanModelId = 'happywan'): string {
  if (!isHappyWanModelId(model)) {
    throw new HappyWanRequestError(`unknown model ${String(model)}`);
  }
  return HAPPYWAN_ENDPOINTS[model];
}

function roundUsd(usd: number): number {
  return Math.round((usd + Number.EPSILON) * 10_000) / 10_000;
}

function positiveFinite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function validOptionalNonNegative(value: unknown, label: string): number {
  if (value === undefined) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new HappyWanRequestError(`${label} must be a non-negative finite number`);
  }
  return value;
}

export function happyWanUsdPerSecond(
  resolution: HappyWanResolution,
  model: HappyWanModelId = 'happywan',
  options?: { includeTopupFee?: boolean },
): number {
  if (!isHappyWanModelId(model)) {
    throw new HappyWanRequestError(`unknown model ${String(model)}`);
  }
  if (!(HAPPYWAN_RESOLUTIONS as readonly string[]).includes(resolution)) {
    throw new HappyWanRequestError(`resolution ${String(resolution)}`);
  }
  const base = HAPPYWAN_USD_PER_SECOND[model][resolution];
  return roundUsd(options?.includeTopupFee ? base * SUNRA_TOPUP_FEE_MULTIPLIER : base);
}

export interface HappyWanEstimateInput {
  model?: HappyWanModelId;
  resolution: HappyWanResolution;
  /** Requested output seconds (> 0), or `-1` when edit mode follows a source video. */
  seconds: number;
  /** Source video seconds used when `seconds === -1` (rounded up like the provider's output duration). */
  sourceVideoSeconds?: number;
  /** Total attached reference video seconds (including any source video). */
  referenceVideoSeconds?: number;
  includeTopupFee?: boolean;
}

/**
 * Resolves billable seconds matching Sunra's `HappyWanOutput.output_video_dur` model
 * (output seconds plus total attached reference video seconds). Refuses non-positive durations
 * and unmeasured `-1` auto-edit calls so pricing can never fall back to zero.
 */
export function happyWanBillableSeconds(input: {
  seconds: number;
  sourceVideoSeconds?: number;
  referenceVideoSeconds?: number;
}): number {
  const refInputSeconds = validOptionalNonNegative(input.referenceVideoSeconds, 'referenceVideoSeconds');
  const sourceSeconds = positiveFinite(input.sourceVideoSeconds);
  if (input.sourceVideoSeconds !== undefined && sourceSeconds === null) {
    throw new HappyWanRequestError('sourceVideoSeconds must be a positive finite number');
  }

  let outputSeconds: number;
  if (input.seconds === -1) {
    const measuredSource = sourceSeconds ?? positiveFinite(refInputSeconds);
    if (measuredSource === null) {
      throw new HappyWanRequestError('edit duration -1 requires sourceVideoSeconds or positive referenceVideoSeconds');
    }
    outputSeconds = Math.max(HAPPYWAN_MIN_SECONDS, Math.ceil(measuredSource - 1e-6));
  } else {
    const validSeconds = positiveFinite(input.seconds);
    if (validSeconds === null) {
      throw new HappyWanRequestError(`seconds must be a positive number or -1 for measured edit (got ${String(input.seconds)})`);
    }
    outputSeconds = validSeconds;
  }

  const effectiveRefSeconds = sourceSeconds !== null ? Math.max(refInputSeconds, sourceSeconds) : refInputSeconds;
  return outputSeconds + effectiveRefSeconds;
}

function rawHappyWanUsd(input: HappyWanEstimateInput): number {
  const model = input.model ?? 'happywan';
  const rate = happyWanUsdPerSecond(input.resolution, model);
  const billableSeconds = happyWanBillableSeconds(input);
  return rate * billableSeconds * (input.includeTopupFee ? SUNRA_TOPUP_FEE_MULTIPLIER : 1);
}

/**
 * Estimates provider USD cost for HappyWan / HappyWan Prime using Sunra's `output_video_dur` model.
 */
export function estimateHappyWanUsd(input: HappyWanEstimateInput): number {
  return roundUsd(rawHappyWanUsd(input));
}

/** Estimates integer whole Sunra credits (1 credit = US$0.01, rounded up before 4-decimal USD truncation). */
export function estimateHappyWanCredits(input: HappyWanEstimateInput): number {
  return Math.ceil(rawHappyWanUsd(input) * 100 - 1e-6);
}

export type HappyWanReferenceCounts = SunraReferenceCounts;

/**
 * Finds `Image N`, `Video N`, `Audio N`, or `@ImageN` / `@VideoN` / `@AudioN` tokens outside double quotes
 * that point outside the attached reference arrays.
 */
export const unattachedHappyWanReferences = unattachedReferences;

function validateUrl(url: string, label: string): void {
  if (
    typeof url !== 'string' ||
    /\s/.test(url) ||
    url.length > HAPPYWAN_MAX_URL_CHARS ||
    !isPublicHttpsUrl(url)
  ) {
    throw new HappyWanRequestError(
      `${label} must contain only public https URLs without whitespace within ${HAPPYWAN_MAX_URL_CHARS} characters`,
    );
  }
}

function validateUrlList(urls: readonly string[], label: string, max: number): void {
  if (!Array.isArray(urls)) {
    throw new HappyWanRequestError(`${label} must be an array`);
  }
  if (urls.length > max) {
    throw new HappyWanRequestError(`takes at most ${max} ${label}`);
  }
  for (const url of urls) {
    validateUrl(url, label);
  }
}

export interface HappyWanRequestInput {
  model?: HappyWanModelId;
  prompt: string;
  resolution?: HappyWanResolution;
  ratio?: HappyWanRatio | null;
  seconds?: number;
  maxSeconds?: number;
  /** Required when `referenceTaskType === 'edit'` and `seconds` is omitted or `-1` so policy `maxSeconds` is enforced. */
  sourceVideoSeconds?: number;
  audio?: boolean;
  firstFrameUrl?: string | null;
  lastFrameUrl?: string | null;
  referenceImages?: readonly string[];
  referenceVideos?: readonly string[];
  referenceAudios?: readonly string[];
  referenceTaskType?: HappyWanReferenceTaskType;
  outputFormat?: HappyWanOutputFormat;
  returnLastFrame?: boolean;
  watermark?: boolean | null;
}

/**
 * Pure request builder for HappyWan and HappyWan Prime.
 * Validates against TWINGS safety caps (15,000-char prompt, native 2–45s duration cap) and Sunra's OpenAPI schema.
 */
export function happyWanRequest(input: HappyWanRequestInput): {
  endpoint: string;
  body: Record<string, unknown>;
} {
  const model = input.model ?? 'happywan';
  if (!isHappyWanModelId(model)) {
    throw new HappyWanRequestError(`unknown model ${String(model)}`);
  }

  if (typeof input.prompt !== 'string') {
    throw new HappyWanRequestError('an empty prompt');
  }
  const trimmedPrompt = input.prompt.trim();
  if (trimmedPrompt.length < HAPPYWAN_PROMPT_MIN_CHARS) {
    throw new HappyWanRequestError('an empty prompt');
  }
  if (input.prompt.length > HAPPYWAN_PROMPT_MAX_CHARS) {
    throw new HappyWanRequestError(`prompt exceeds ${HAPPYWAN_PROMPT_MAX_CHARS} characters`);
  }

  const resolution = input.resolution ?? HAPPYWAN_DEFAULT_RESOLUTION;
  if (!(HAPPYWAN_RESOLUTIONS as readonly string[]).includes(resolution)) {
    throw new HappyWanRequestError(`resolution ${String(resolution)}`);
  }

  if (input.ratio !== undefined && input.ratio !== null && !(HAPPYWAN_RATIOS as readonly string[]).includes(input.ratio)) {
    throw new HappyWanRequestError(`ratio ${String(input.ratio)}`);
  }

  const audio = input.audio ?? true;
  if (typeof audio !== 'boolean') {
    throw new HappyWanRequestError('audio must be a boolean');
  }

  const outputFormat = input.outputFormat ?? 'mp4';
  if (!(HAPPYWAN_OUTPUT_FORMATS as readonly string[]).includes(outputFormat)) {
    throw new HappyWanRequestError(`output_format ${String(outputFormat)}`);
  }

  const returnLastFrame = input.returnLastFrame ?? false;
  if (typeof returnLastFrame !== 'boolean') {
    throw new HappyWanRequestError('return_last_frame must be a boolean');
  }

  if (input.watermark !== undefined && input.watermark !== null && typeof input.watermark !== 'boolean') {
    throw new HappyWanRequestError('watermark must be a boolean or null');
  }

  const referenceTaskType = input.referenceTaskType ?? 'auto';
  if (!(HAPPYWAN_REFERENCE_TASK_TYPES as readonly string[]).includes(referenceTaskType)) {
    throw new HappyWanRequestError(`reference_task_type ${String(referenceTaskType)}`);
  }

  if (input.firstFrameUrl != null) validateUrl(input.firstFrameUrl, 'first_frame_url');
  if (input.lastFrameUrl != null) validateUrl(input.lastFrameUrl, 'last_frame_url');

  const images = input.referenceImages ?? [];
  const videos = input.referenceVideos ?? [];
  const audios = input.referenceAudios ?? [];
  validateUrlList(images, 'reference_image_urls', HAPPYWAN_MAX_REFERENCE_IMAGES);
  validateUrlList(videos, 'reference_video_urls', HAPPYWAN_MAX_REFERENCE_VIDEOS);
  validateUrlList(audios, 'reference_audio_urls', HAPPYWAN_MAX_REFERENCE_AUDIOS);

  const hasFrameInputs = input.firstFrameUrl != null || input.lastFrameUrl != null;
  const totalRefs = images.length + videos.length + audios.length;
  if (hasFrameInputs && totalRefs > 0) {
    throw new HappyWanRequestError('cannot mix frame inputs with reference inputs');
  }

  if (referenceTaskType === 'reference' && totalRefs === 0) {
    throw new HappyWanRequestError('reference mode requires at least one reference');
  }
  if ((referenceTaskType === 'edit' || referenceTaskType === 'extend') && videos.length === 0) {
    throw new HappyWanRequestError(`${referenceTaskType} mode requires at least one reference_video_urls entry`);
  }

  if (input.sourceVideoSeconds !== undefined && positiveFinite(input.sourceVideoSeconds) === null) {
    throw new HappyWanRequestError('sourceVideoSeconds must be a positive finite number');
  }

  let effectiveMax = HAPPYWAN_POLICY_MAX_SECONDS;
  if (input.maxSeconds !== undefined) {
    if (
      !Number.isInteger(input.maxSeconds) ||
      input.maxSeconds < HAPPYWAN_MIN_SECONDS ||
      input.maxSeconds > HAPPYWAN_MAX_SECONDS
    ) {
      throw new HappyWanRequestError(
        `maxSeconds ${String(input.maxSeconds)} (whole seconds from ${HAPPYWAN_MIN_SECONDS} to ${HAPPYWAN_MAX_SECONDS})`,
      );
    }
    effectiveMax = input.maxSeconds;
  }

  const duration = input.seconds ?? (referenceTaskType === 'edit' ? -1 : HAPPYWAN_DEFAULT_SECONDS);
  if (duration === -1) {
    if (referenceTaskType !== 'edit') {
      throw new HappyWanRequestError(`-1 seconds (only allowed for edit mode)`);
    }
    const sourceSeconds = positiveFinite(input.sourceVideoSeconds);
    if (sourceSeconds === null) {
      throw new HappyWanRequestError('edit duration -1 requires measured sourceVideoSeconds');
    }
    const followedSeconds = Math.ceil(sourceSeconds - 1e-6);
    if (followedSeconds < HAPPYWAN_MIN_SECONDS || followedSeconds > effectiveMax) {
      throw new HappyWanRequestError(
        `sourceVideoSeconds ${String(input.sourceVideoSeconds)} must fall within ${HAPPYWAN_MIN_SECONDS} to ${effectiveMax} seconds`,
      );
    }
  } else if (!Number.isInteger(duration) || duration < HAPPYWAN_MIN_SECONDS || duration > effectiveMax) {
    throw new HappyWanRequestError(
      `${String(duration)} seconds (whole seconds from ${HAPPYWAN_MIN_SECONDS} to ${effectiveMax})`,
    );
  }

  const unresolved = unresolvedPromptTokens(input.prompt);
  if (unresolved.length > 0) {
    throw new HappyWanRequestError(`the prompt still holds unresolved tokens: ${unresolved.join(', ')}`);
  }

  const missing = unattachedHappyWanReferences(input.prompt, {
    images: images.length,
    videos: videos.length,
    audios: audios.length,
  });
  if (missing.length > 0) {
    throw new HappyWanRequestError(`the prompt names ${missing.join(', ')} that this request does not carry`);
  }

  const body: Record<string, unknown> = {
    prompt: input.prompt,
    resolution: HAPPYWAN_WIRE_RESOLUTION[resolution],
    duration,
    audio,
    output_format: outputFormat,
    return_last_frame: returnLastFrame,
    ...(input.ratio ? { ratio: input.ratio } : {}),
    ...(input.firstFrameUrl != null ? { first_frame_url: input.firstFrameUrl } : {}),
    ...(input.lastFrameUrl != null ? { last_frame_url: input.lastFrameUrl } : {}),
    ...(images.length > 0 ? { reference_image_urls: [...images] } : {}),
    ...(videos.length > 0 ? { reference_video_urls: [...videos] } : {}),
    ...(audios.length > 0 ? { reference_audio_urls: [...audios] } : {}),
    ...(totalRefs > 0 || referenceTaskType !== 'auto'
      ? { reference_task_type: referenceTaskType }
      : {}),
    ...(typeof input.watermark === 'boolean' ? { watermark: input.watermark } : {}),
  };

  return {
    endpoint: HAPPYWAN_ENDPOINTS[model],
    body,
  };
}
