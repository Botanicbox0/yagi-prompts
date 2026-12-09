import type { ImageAspect, SeedreamResolutionTier } from '@/lib/images/engines';
import { isPublicHttpsUrl } from './seedance';

/**
 * Pure request builder for ByteDance Seedream 5.5 on Sunra API (`bytedance/seedream-5.5`).
 *
 * OpenAPI schema (docs/research/SUNRA-API-SCHEMAS-2026-11-10.txt):
 *   - POST /v1/queue/bytedance/seedream-5.5/text-to-image
 *   - POST /v1/queue/bytedance/seedream-5.5/image-editing  (up to 10 `images` URLs)
 *   - aspect_ratio: 1:1, 4:3, 3:4, 16:9, 9:16, 3:2, 2:3, 21:9
 *   - resolution: 1K, 1.5K, 2K (default 2K for personal TWINGS quality parity)
 *   - output_format: jpeg | png
 *
 * No Node/env/DB imports so it stays safe to import anywhere.
 */

export const SUNRA_SEEDREAM_55_TEXT_ENDPOINT = 'bytedance/seedream-5.5/text-to-image' as const;
export const SUNRA_SEEDREAM_55_EDIT_ENDPOINT = 'bytedance/seedream-5.5/image-editing' as const;
export const SUNRA_SEEDREAM_55_MAX_REFERENCES = 10;

export type SunraSeedreamAspect = '1:1' | '4:3' | '3:4' | '16:9' | '9:16' | '3:2' | '2:3' | '21:9';

export class SunraSeedreamRequestError extends Error {
  constructor(readonly reason: string) {
    super(`sunra seedream request: ${reason}`);
    this.name = 'SunraSeedreamRequestError';
  }
}

const DATA_IMAGE_URL_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i;

/**
 * Maps TWINGS personal image aspects to Sunra's Seedream 5.5 `aspect_ratio` enum.
 * `4:5` (0.80) is absent from Sunra's enum and maps to its nearest vertical portrait ratio `3:4` (0.75).
 */
export function toSunraSeedreamAspect(aspect: ImageAspect): SunraSeedreamAspect {
  if (aspect === '4:5') return '3:4';
  return aspect;
}

export interface SunraSeedreamRequestInput {
  prompt: string;
  aspect: ImageAspect;
  resolution?: SeedreamResolutionTier;
  outputFormat?: 'jpeg' | 'png';
  images?: readonly string[];
  /** Test-only opt-in allowing base64 data URLs when local RenderStore yields no signed URL. */
  allowDataUrls?: boolean;
}

export function seedream55Request(
  input: SunraSeedreamRequestInput,
): { endpoint: string; body: Record<string, unknown> } {
  const prompt = input.prompt.trim();
  if (!prompt) throw new SunraSeedreamRequestError('an empty prompt');

  const images = input.images ?? [];
  if (images.length > SUNRA_SEEDREAM_55_MAX_REFERENCES) {
    throw new SunraSeedreamRequestError(`takes at most ${SUNRA_SEEDREAM_55_MAX_REFERENCES} reference images`);
  }

  for (const url of images) {
    if (url.startsWith('asset://')) {
      throw new SunraSeedreamRequestError('does not accept ModelArk asset:// references');
    }
    const ok = isPublicHttpsUrl(url) || (input.allowDataUrls === true && DATA_IMAGE_URL_RE.test(url));
    if (!ok) {
      throw new SunraSeedreamRequestError('every reference image must be a public https URL');
    }
  }

  const common: Record<string, unknown> = {
    prompt,
    aspect_ratio: toSunraSeedreamAspect(input.aspect),
    resolution: input.resolution ?? '2K',
    output_format: input.outputFormat ?? 'jpeg',
  };

  if (images.length === 0) {
    return { endpoint: SUNRA_SEEDREAM_55_TEXT_ENDPOINT, body: common };
  }
  return {
    endpoint: SUNRA_SEEDREAM_55_EDIT_ENDPOINT,
    body: { ...common, images: [...images] },
  };
}
