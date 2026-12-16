import { z } from 'zod';
import {
  STUDIO_REF_ASSET_ID_RE,
  type StudioRefKind,
} from './studio-reference-contract';

/**
 * Pure, browser-safe contract for deterministic post-processing applied to template renders
 * (`prompt_items.post_process_spec` & `render_job_post_processes`, migration 0216).
 *
 * All coordinate bounds follow `D:\dev\Video-Creator\docs\TWINGS-SOTA-BRIDGE.md` §2-1:
 *  - 9:16 1080x1920 safe zone: `x ∈ [130, 950]`, `y ∈ [250, 1440]`.
 *  - Pure OLED `#000000` letterbox when fitting disparate aspect ratios.
 *  - No semi-transparent variable-font stroke outlines; solid or soft-glow fills only.
 */

export const POST_PROCESS_LOGO_POSITIONS = [
  'top_left',
  'top_right',
  'bottom_left',
  'bottom_right',
  'bottom_center',
  'center',
] as const;
export type PostProcessLogoPosition = (typeof POST_PROCESS_LOGO_POSITIONS)[number];

export const POST_PROCESS_LOGO_TIMINGS = ['full', 'ending', 'custom'] as const;
export type PostProcessLogoTiming = (typeof POST_PROCESS_LOGO_TIMINGS)[number];

export const POST_PROCESS_SUBTITLE_POSITIONS = ['safe_bottom', 'center', 'safe_top'] as const;
export type PostProcessSubtitlePosition = (typeof POST_PROCESS_SUBTITLE_POSITIONS)[number];

export const POST_PROCESS_SUBTITLE_STYLES = [
  'clean_sans',
  'editorial_serif',
  'kinetic_bold',
  'pill_caption',
] as const;
export type PostProcessSubtitleStyle = (typeof POST_PROCESS_SUBTITLE_STYLES)[number];

export const POST_PROCESS_SUBTITLE_ANIMATIONS = ['none', 'fade', 'slide_up', 'word_pop'] as const;
export type PostProcessSubtitleAnimation = (typeof POST_PROCESS_SUBTITLE_ANIMATIONS)[number];

export const POST_PROCESS_AUDIO_LOUDNESS = ['keep', 'reels_music_9lufs', 'dialogue_14lufs'] as const;
export type PostProcessAudioLoudness = (typeof POST_PROCESS_AUDIO_LOUDNESS)[number];

export const POST_PROCESS_AUDIO_MODES = ['replace', 'mix'] as const;
export type PostProcessAudioMode = (typeof POST_PROCESS_AUDIO_MODES)[number];

export const POST_PROCESS_RENDERERS = ['ffmpeg', 'hyperframes'] as const;
export type PostProcessRenderer = (typeof POST_PROCESS_RENDERERS)[number];

export const POST_PROCESS_LUT_PRESETS = ['vintage_35mm_warm', 'kodak_2383_soft', 'neutral_film'] as const;
export type PostProcessLutPreset = (typeof POST_PROCESS_LUT_PRESETS)[number];

export const POST_PROCESS_VOICE_MODELS = ['elevenlabs-tts', 'minimax-tts'] as const;
export type PostProcessVoiceModel = (typeof POST_PROCESS_VOICE_MODELS)[number];

export const POST_PROCESS_VOICE_EQ_PRESETS = ['warm_close_mic', 'flat'] as const;
export type PostProcessVoiceEqPreset = (typeof POST_PROCESS_VOICE_EQ_PRESETS)[number];

export const POST_PROCESS_MAX_SUBTITLES = 20;
export const POST_PROCESS_MAX_VOICE_OVERLAYS = 24;
export const POST_PROCESS_MAX_HTML_CHARS = 32_768;

export const PostProcessAudioOverlaySchema = z.object({
  assetId: z.string().regex(STUDIO_REF_ASSET_ID_RE, 'invalid audio asset id'),
  mode: z.enum(POST_PROCESS_AUDIO_MODES).default('replace'),
  volume: z.number().min(0.05).max(1.5).default(1),
  originalVolume: z.number().min(0).max(1).default(0.25),
  startSec: z.number().min(0).max(120).default(0),
  fadeOutSec: z.number().min(0).max(5).default(0),
});
export type PostProcessAudioOverlay = z.infer<typeof PostProcessAudioOverlaySchema>;

export const PostProcessLogoOverlaySchema = z
  .object({
    assetId: z.string().regex(STUDIO_REF_ASSET_ID_RE, 'invalid logo asset id'),
    position: z.enum(POST_PROCESS_LOGO_POSITIONS).default('bottom_center'),
    widthPct: z.number().min(6).max(45).default(18),
    opacity: z.number().min(0.1).max(1).default(0.92),
    timing: z.enum(POST_PROCESS_LOGO_TIMINGS).default('full'),
    endingSeconds: z.number().min(0.5).max(15).default(2.5),
    startSec: z.number().min(0).max(120).optional(),
    endSec: z.number().min(0.1).max(120).optional(),
    fadeInSec: z.number().min(0).max(2).default(0.35),
  })
  .superRefine((val, ctx) => {
    if (
      val.timing === 'custom' &&
      val.startSec !== undefined &&
      val.endSec !== undefined &&
      val.endSec <= val.startSec
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'logo endSec must be greater than startSec',
        path: ['endSec'],
      });
    }
  });
export type PostProcessLogoOverlay = z.infer<typeof PostProcessLogoOverlaySchema>;

export const PostProcessSubtitleItemSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    text: z.string().trim().min(1).max(160),
    startSec: z.number().min(0).max(120),
    endSec: z.number().min(0.1).max(120),
    position: z.enum(POST_PROCESS_SUBTITLE_POSITIONS).default('safe_bottom'),
    style: z.enum(POST_PROCESS_SUBTITLE_STYLES).default('clean_sans'),
    animation: z.enum(POST_PROCESS_SUBTITLE_ANIMATIONS).default('fade'),
  })
  .superRefine((val, ctx) => {
    if (val.endSec <= val.startSec) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'subtitle endSec must be greater than startSec',
        path: ['endSec'],
      });
    }
  });
export type PostProcessSubtitleItem = z.infer<typeof PostProcessSubtitleItemSchema>;

export const PostProcessVoiceOverlaySchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    /** Solo pet / off-lip cut window start (seconds) inside the clip or stitched video. */
    startSec: z.number().min(0).max(120),
    /** Solo pet / off-lip cut window end (seconds). */
    endSec: z.number().min(0.2).max(120),
    /** Compiled multilingual & gender-resolved off-lip voiceover line. */
    text: z.string().trim().min(1).max(200),
    /** Sunra TTS voice model (`elevenlabs-tts` default, or `minimax-tts`). */
    voiceModel: z.enum(POST_PROCESS_VOICE_MODELS).default('elevenlabs-tts'),
    /** Locked speaker voice name (e.g. `Sarah`, `Charlie`, `Harry`). */
    voiceName: z.string().trim().min(1).max(60),
    /** Close-mic apartment EQ matched to 35mm live-action room tone. */
    eqPreset: z.enum(POST_PROCESS_VOICE_EQ_PRESETS).default('warm_close_mic'),
    /** Replace stochastic video audio inside `[startSec, endSec]` with ambient room-tone bed + 30ms crossfade. */
    replaceWithRoomBed: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    if (val.endSec <= val.startSec) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'voiceOverlay endSec must be greater than startSec',
        path: ['endSec'],
      });
    }
  });
export type PostProcessVoiceOverlay = z.infer<typeof PostProcessVoiceOverlaySchema>;

export const PostProcessSpecSchema = z.object({
  version: z.literal(1).default(1),
  enabled: z.boolean().default(false),
  renderer: z.enum(POST_PROCESS_RENDERERS).default('ffmpeg'),
  letterboxBlack: z.boolean().default(true),
  audioLoudness: z.enum(POST_PROCESS_AUDIO_LOUDNESS).default('keep'),
  logo: PostProcessLogoOverlaySchema.nullable().default(null),
  audio: PostProcessAudioOverlaySchema.nullable().optional(),
  subtitles: z.array(PostProcessSubtitleItemSchema).max(POST_PROCESS_MAX_SUBTITLES).default([]),
  voiceOverlays: z.array(PostProcessVoiceOverlaySchema).max(POST_PROCESS_MAX_VOICE_OVERLAYS).optional(),
  motionTemplateHtml: z.string().max(POST_PROCESS_MAX_HTML_CHARS).nullable().optional(),
  lutPreset: z.enum(POST_PROCESS_LUT_PRESETS).nullable().optional(),
});
export type PostProcessSpec = z.infer<typeof PostProcessSpecSchema>;

export function emptyPostProcessSpec(): PostProcessSpec {
  return {
    version: 1,
    enabled: false,
    renderer: 'ffmpeg',
    letterboxBlack: true,
    audioLoudness: 'keep',
    logo: null,
    audio: null,
    subtitles: [],
    voiceOverlays: [],
    motionTemplateHtml: null,
    lutPreset: null,
  };
}

export function hasActivePostProcess(spec: PostProcessSpec | null | undefined): spec is PostProcessSpec {
  if (!spec || !spec.enabled) return false;
  return Boolean(
    spec.logo !== null ||
      (spec.audio !== null && spec.audio !== undefined) ||
      spec.subtitles.length > 0 ||
      (spec.voiceOverlays && spec.voiceOverlays.length > 0) ||
      spec.audioLoudness !== 'keep' ||
      (spec.lutPreset !== null && spec.lutPreset !== undefined) ||
      (spec.motionTemplateHtml && spec.motionTemplateHtml.trim().length > 0),
  );
}

/**
 * Computes the safe overlay rectangle (`x`, `y`, `width`, `height`) inside the target video resolution,
 * calibrated directly to `TWINGS-SOTA-BRIDGE.md` §2-1 for `9:16` (`1080x1920` -> `x in [130, 950]`, `y in [250, 1440]`).
 */
export function computeSafeZoneBox(width: number, height: number): {
  left: number;
  right: number;
  top: number;
  bottom: number;
  safeWidth: number;
  safeHeight: number;
} {
  const w = Math.max(120, Math.round(width));
  const h = Math.max(120, Math.round(height));
  if (h > w) {
    // Portrait 9:16 / 3:4 / 4:5: keep IG/TikTok/Shorts chrome clear.
    const left = Math.round((130 / 1080) * w);
    const right = Math.round((950 / 1080) * w);
    const top = Math.round((250 / 1920) * h);
    const bottom = Math.round((1440 / 1920) * h);
    return {
      left,
      right,
      top,
      bottom,
      safeWidth: Math.max(80, right - left),
      safeHeight: Math.max(80, bottom - top),
    };
  }
  const marginX = Math.round(w * 0.06);
  const marginTop = Math.round(h * 0.08);
  const marginBottom = Math.round(h * 0.1);
  return {
    left: marginX,
    right: w - marginX,
    top: marginTop,
    bottom: h - marginBottom,
    safeWidth: Math.max(80, w - marginX * 2),
    safeHeight: Math.max(80, h - marginTop - marginBottom),
  };
}

export function parsePostProcessSpecJson(
  raw: string,
): { ok: true; spec: PostProcessSpec | null } | { ok: false; detail: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, detail: 'postProcessSpec: invalid JSON payload' };
  }
  if (parsed === null) {
    return { ok: true, spec: null };
  }

  const result = PostProcessSpecSchema.safeParse(parsed);
  if (!result.success) {
    const first = result.error.issues[0];
    const path = first?.path.join('.') || 'root';
    return { ok: false, detail: `postProcessSpec: ${path}: ${first?.message ?? 'invalid spec'}` };
  }
  return { ok: true, spec: result.data };
}

export function validatePostProcessSpec(
  spec: PostProcessSpec | null,
  loadedLogoAsset?: { id: string; kind: StudioRefKind; containsPerson?: boolean } | null,
  loadedAudioAsset?: { id: string; kind: StudioRefKind } | null,
): { ok: true } | { ok: false; detail: string } {
  if (!spec || !spec.enabled) return { ok: true };

  if (spec.logo) {
    if (!loadedLogoAsset) {
      return { ok: false, detail: `postProcessSpec: unknown or archived logo asset ${spec.logo.assetId}` };
    }
    if (loadedLogoAsset.kind !== 'image') {
      return { ok: false, detail: 'postProcessSpec: logo overlay asset must be an image (PNG/WEBP)' };
    }
    if (loadedLogoAsset.containsPerson) {
      return { ok: false, detail: 'postProcessSpec: logo overlay asset cannot contain a real person' };
    }
  }

  if (spec.audio) {
    if (!loadedAudioAsset) {
      return { ok: false, detail: `postProcessSpec: unknown or archived audio asset ${spec.audio.assetId}` };
    }
    if (loadedAudioAsset.kind !== 'audio') {
      return { ok: false, detail: 'postProcessSpec: audio asset must be an audio file (MP3/WAV/M4A/AAC)' };
    }
  }

  if (spec.renderer === 'ffmpeg' && spec.motionTemplateHtml && spec.motionTemplateHtml.trim().length > 0) {
    return { ok: false, detail: 'postProcessSpec: motionTemplateHtml requires renderer "hyperframes"' };
  }

  if (spec.voiceOverlays && spec.voiceOverlays.length > 0) {
    const ids = new Set<string>();
    for (const overlay of spec.voiceOverlays) {
      if (ids.has(overlay.id)) {
        return { ok: false, detail: `postProcessSpec: duplicate voiceOverlay id "${overlay.id}"` };
      }
      ids.add(overlay.id);
    }
    const sorted = [...spec.voiceOverlays].sort((a, b) => a.startSec - b.startSec);
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i]!.startSec < sorted[i - 1]!.endSec - 1e-3) {
        return {
          ok: false,
          detail: `postProcessSpec: voiceOverlays windows must not overlap (${sorted[i - 1]!.id} vs ${sorted[i]!.id})`,
        };
      }
    }
  }

  return { ok: true };
}
