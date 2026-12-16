/**
 * Twing Studio's closed vocabularies, limits and default settings, without zod.
 *
 * The studio island (`components/freestyle/freestyle-studio.tsx`) needs these values in the browser.
 * `./contracts` builds its request schemas from the same lists and re-exports everything here, so
 * server code keeps one import; a client module reads them from this file, because a value import
 * of `./contracts` ships zod (~28 kB gzip) to `/direct` for five constants.
 */
import { FREESTYLE_VIDEO_MODEL_ID } from './models';
import type { FreestyleSessionSettings } from './contracts';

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
