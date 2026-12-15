import 'server-only';
import sharp from 'sharp';
import type { FreestyleAssetRole } from './contracts';
export { autoMaskOutfitReference, type OutfitMaskMode, type OutfitMaskResult } from '@/lib/renders/outfit-mask';

export type FashionMaskMode = 'crop' | 'blur' | 'grey_mask';

export interface FashionMaskState {
  status: 'uncertain' | 'masked' | 'clean_garment';
  cropTopPercent: number;
  mode?: FashionMaskMode;
  maskedStorageKey?: string | null;
  reason?: string;
  confirmedAt?: string | null;
}

const MIN_CROP_PERCENT = 15;
const MAX_CROP_PERCENT = 45;
export const DEFAULT_FASHION_CROP_TOP_PERCENT = 30;

function clampCropPercent(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_FASHION_CROP_TOP_PERCENT;
  return Math.max(MIN_CROP_PERCENT, Math.min(MAX_CROP_PERCENT, Math.round(raw)));
}

/**
 * Inspects uploaded fashion/outfit images cleanly and fails closed as `uncertain` until
 * masked or explicitly confirmed garment-only so third-party faces never reach providers unmasked.
 */
export async function analyzeFashionAssetMask(
  bytes: Uint8Array,
  _mime: string,
  role: FreestyleAssetRole,
): Promise<FashionMaskState | null> {
  if (role !== 'outfit') return null;
  try {
    await sharp(bytes).metadata();
  } catch {
    return {
      status: 'uncertain',
      cropTopPercent: DEFAULT_FASHION_CROP_TOP_PERCENT,
      reason: 'human_head_region_unverified',
    };
  }
  return {
    status: 'uncertain',
    cropTopPercent: DEFAULT_FASHION_CROP_TOP_PERCENT,
    reason: 'human_head_region_unverified',
  };
}

/**
 * Removes or obfuscates the upper head/face band of a fashion reference image so only
 * garment pixels are forwarded to upstream image/video models.
 */
export async function applyFashionHeadMask(
  bytes: Uint8Array,
  mime: string,
  options: { cropTopPercent?: number; mode?: FashionMaskMode } = {},
): Promise<{
  bytes: Uint8Array;
  mime: string;
  width: number;
  height: number;
  cropTopPercent: number;
}> {
  const cropTopPercent = clampCropPercent(options.cropTopPercent);
  const mode: FashionMaskMode =
    options.mode === 'grey_mask' ? 'grey_mask' : options.mode === 'blur' ? 'blur' : 'crop';

  const base = sharp(bytes).rotate();
  const meta = await base.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width < 32 || height < 32) {
    throw new Error('image_too_small_for_mask');
  }

  const minRemainingHeight = Math.min(height - 1, Math.max(24, Math.floor(height * 0.45)));
  const maxCropPixels = Math.max(1, height - minRemainingHeight);
  const topBand = Math.min(maxCropPixels, Math.max(1, Math.round((height * cropTopPercent) / 100)));

  let pipeline: ReturnType<typeof sharp>;
  let outWidth = width;
  let outHeight = height;

  if (mode === 'grey_mask') {
    const maskLeft = Math.max(0, Math.round(width * 0.18));
    const maskWidth = Math.max(1, Math.min(width - maskLeft, Math.round(width * 0.64)));
    const greyOverlay = await sharp({
      create: {
        width: maskWidth,
        height: topBand,
        channels: 4,
        background: { r: 128, g: 128, b: 128, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    pipeline = sharp(bytes)
      .rotate()
      .composite([{ input: greyOverlay, top: 0, left: maskLeft }]);
  } else if (mode === 'blur') {
    const obfuscatedBand = await sharp(bytes)
      .rotate()
      .extract({ left: 0, top: 0, width, height: topBand })
      .blur(45)
      .modulate({ brightness: 0.65 })
      .toBuffer();
    pipeline = sharp(bytes)
      .rotate()
      .composite([{ input: obfuscatedBand, top: 0, left: 0 }]);
  } else {
    outHeight = Math.max(1, height - topBand);
    pipeline = sharp(bytes)
      .rotate()
      .extract({ left: 0, top: topBand, width, height: outHeight });
  }

  let outMime = 'image/jpeg';
  let outBuffer: Buffer;
  if (mime === 'image/png') {
    outMime = 'image/png';
    outBuffer = await pipeline.png().toBuffer();
  } else if (mime === 'image/webp') {
    outMime = 'image/webp';
    outBuffer = await pipeline.webp({ quality: 92 }).toBuffer();
  } else {
    outBuffer = await pipeline.jpeg({ quality: 92 }).toBuffer();
  }

  return {
    bytes: new Uint8Array(outBuffer),
    mime: outMime,
    width: outWidth,
    height: outHeight,
    cropTopPercent,
  };
}

export function readFashionMaskFromAnalysis(analysis: unknown): FashionMaskState | null {
  if (!analysis || typeof analysis !== 'object') return null;
  const raw = (analysis as Record<string, unknown>).fashionMask;
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const status =
    obj.status === 'masked' || obj.status === 'clean_garment' || obj.status === 'uncertain'
      ? obj.status
      : null;
  if (!status) return null;
  return {
    status,
    cropTopPercent: clampCropPercent(typeof obj.cropTopPercent === 'number' ? obj.cropTopPercent : undefined),
    mode: obj.mode === 'grey_mask' ? 'grey_mask' : obj.mode === 'blur' ? 'blur' : 'crop',
    maskedStorageKey: typeof obj.maskedStorageKey === 'string' ? obj.maskedStorageKey : null,
    reason: typeof obj.reason === 'string' ? obj.reason : undefined,
    confirmedAt: typeof obj.confirmedAt === 'string' ? obj.confirmedAt : null,
  };
}

export function writeFashionMaskToAnalysis(
  analysis: unknown,
  fashionMask: FashionMaskState,
): Record<string, unknown> {
  const base =
    analysis && typeof analysis === 'object' && !Array.isArray(analysis)
      ? { ...(analysis as Record<string, unknown>) }
      : {};
  return {
    ...base,
    fashionMask,
  };
}
