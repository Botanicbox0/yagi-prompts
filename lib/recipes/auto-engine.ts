import type { EngineId, ImageEngineId, VideoEngineId } from '@/lib/images/engines';

export type TemplateEngineSelection = 'auto' | EngineId;

export const DEFAULT_AUTO_VIDEO_ENGINE: VideoEngineId = 'happywan';
export const DEFAULT_AUTO_IMAGE_ENGINE: ImageEngineId = 'seedream-5.5';
export const FALLBACK_LONG_VIDEO_ENGINE: VideoEngineId = 'seedance-2.5';
export const TYPOGRAPHY_IMAGE_ENGINE: ImageEngineId = 'gpt-image-2.5-flare';

export interface AutoEngineContext {
  medium: 'image' | 'video';
  /** Raw selection from UI/API: `'auto'`, omitted/null, or an explicit engine id. */
  selection?: string | null;
  /** Target duration in seconds when medium is `'video'`. */
  durationSeconds?: number | null;
  /** Optional natural-language prompt/intent to detect typography-heavy posters for image Auto. */
  promptHint?: string | null;
  /** Optional reference counts to refine routing. */
  referenceImages?: number;
  referenceVideos?: number;
  /** Override when HappyWan is restricted on a given surface. */
  allowHappyWan?: boolean;
}

const TYPOGRAPHY_HINT_RE =
  /(poster|typography|headline|editorial\s+cover|magazine\s+cover|title\s+card|text\s+overlay|포스터|타이포|문구|글자|텍스트\s*삽입|표지|매거진)/i;

/**
 * Resolves `Auto` (or an explicit engine choice) into the concrete internal engine id.
 * - Video Auto defaults to `happywan` (≤15 s) so buyer raw `{{selfie}}` + optional garment refs
 *   go directly through without an intermediate Seedream face-prep step; clips >15 s route to
 *   `seedance-2.5`.
 * - Image Auto defaults to `seedream-5.5`, switching to `gpt-image-2.5-flare` when the prompt asks
 *   for rendered typography/posters/covers.
 */
export function resolveAutoTemplateEngine(ctx: AutoEngineContext): {
  engine: EngineId;
  mode: 'auto' | 'manual';
  reason: string;
} {
  const raw = (ctx.selection ?? '').trim();
  if (raw && raw !== 'auto') {
    return {
      engine: raw as EngineId,
      mode: 'manual',
      reason: 'manual_selection',
    };
  }

  if (ctx.medium === 'video') {
    const duration = typeof ctx.durationSeconds === 'number' && Number.isFinite(ctx.durationSeconds)
      ? ctx.durationSeconds
      : 5;
    if (duration > 15 || ctx.allowHappyWan === false) {
      return {
        engine: FALLBACK_LONG_VIDEO_ENGINE,
        mode: 'auto',
        reason: duration > 15 ? 'video_auto_over_15s_seedance_25' : 'video_auto_fallback_seedance_25',
      };
    }
    return {
      engine: DEFAULT_AUTO_VIDEO_ENGINE,
      mode: 'auto',
      reason: 'video_auto_happywan_direct_selfie',
    };
  }

  const hint = (ctx.promptHint ?? '').trim();
  if (hint && TYPOGRAPHY_HINT_RE.test(hint)) {
    return {
      engine: TYPOGRAPHY_IMAGE_ENGINE,
      mode: 'auto',
      reason: 'image_auto_typography_gpt_image_flare',
    };
  }
  return {
    engine: DEFAULT_AUTO_IMAGE_ENGINE,
    mode: 'auto',
    reason: 'image_auto_seedream_55',
  };
}
