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

export const POST_PROCESS_OVERLAY_POSITIONS = [
  ...POST_PROCESS_LOGO_POSITIONS,
  'full_frame',
  'custom',
] as const;
export type PostProcessOverlayPosition = (typeof POST_PROCESS_OVERLAY_POSITIONS)[number];

export const POST_PROCESS_LOGO_TIMINGS = ['full', 'ending', 'custom'] as const;
export type PostProcessLogoTiming = (typeof POST_PROCESS_LOGO_TIMINGS)[number];

export const POST_PROCESS_SUBTITLE_POSITIONS = ['safe_bottom', 'center', 'safe_top', 'custom'] as const;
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

export const POST_PROCESS_MAX_SUBTITLES = 20;
export const POST_PROCESS_MAX_OVERLAYS = 16;
export const POST_PROCESS_MAX_USER_INPUTS = 6;
export const POST_PROCESS_MAX_USER_INPUT_VALUE_CHARS = 80;
export const POST_PROCESS_MAX_HTML_CHARS = 32_768;
export const POST_PROCESS_USER_INPUT_KEY_RE = /^[a-z][a-z0-9_]{0,23}$/;
const POST_PROCESS_HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const POST_PROCESS_VAR_TOKEN_RE = /\{\{\s*([a-z][a-z0-9_]{0,23})\s*\}\}/g;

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

export const PostProcessImageOverlaySchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    assetId: z.string().regex(STUDIO_REF_ASSET_ID_RE, 'invalid overlay asset id'),
    position: z.enum(POST_PROCESS_OVERLAY_POSITIONS).default('full_frame'),
    widthPct: z.number().min(5).max(100).default(100),
    x: z.number().min(0).max(1).optional(),
    y: z.number().min(0).max(1).optional(),
    opacity: z.number().min(0.05).max(1).default(1),
    timing: z.enum(POST_PROCESS_LOGO_TIMINGS).default('custom'),
    endingSeconds: z.number().min(0.5).max(15).default(2.5),
    startSec: z.number().min(0).max(120).optional(),
    endSec: z.number().min(0.1).max(120).optional(),
    fadeInSec: z.number().min(0).max(2).default(0),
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
        message: 'overlay endSec must be greater than startSec',
        path: ['endSec'],
      });
    }
  });
export type PostProcessImageOverlay = z.infer<typeof PostProcessImageOverlaySchema>;

export const PostProcessAudioMixSchema = z.object({
  assetId: z.string().regex(STUDIO_REF_ASSET_ID_RE, 'invalid audio asset id'),
  mode: z.enum(POST_PROCESS_AUDIO_MODES).default('replace'),
  volume: z.number().min(0).max(1).default(1),
  sourceVolume: z.number().min(0).max(1).default(0.35),
  startSec: z.number().min(0).max(600).default(0),
});
export type PostProcessAudioMix = z.infer<typeof PostProcessAudioMixSchema>;

export const PostProcessUserInputSchema = z.object({
  key: z.string().regex(POST_PROCESS_USER_INPUT_KEY_RE, 'invalid input key'),
  labelKo: z.string().trim().min(1).max(60),
  labelEn: z.string().trim().min(1).max(60),
  placeholderKo: z.string().trim().max(80).optional(),
  placeholderEn: z.string().trim().max(80).optional(),
  required: z.boolean().default(true),
  maxLength: z.number().int().min(1).max(POST_PROCESS_MAX_USER_INPUT_VALUE_CHARS).default(20),
  defaultValue: z.string().trim().max(POST_PROCESS_MAX_USER_INPUT_VALUE_CHARS).optional(),
});
export type PostProcessUserInput = z.infer<typeof PostProcessUserInputSchema>;

export interface PublicPostProcessInput {
  key: string;
  labelKo: string;
  labelEn: string;
  placeholderKo?: string;
  placeholderEn?: string;
  required: boolean;
  maxLength: number;
  defaultValue?: string;
}

export const PostProcessSubtitleItemSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    text: z.string().trim().min(1).max(240),
    startSec: z.number().min(0).max(120),
    endSec: z.number().min(0.1).max(120),
    position: z.enum(POST_PROCESS_SUBTITLE_POSITIONS).default('safe_bottom'),
    style: z.enum(POST_PROCESS_SUBTITLE_STYLES).default('clean_sans'),
    animation: z.enum(POST_PROCESS_SUBTITLE_ANIMATIONS).default('fade'),
    x: z.number().min(0).max(1).optional(),
    y: z.number().min(0).max(1).optional(),
    widthPct: z.number().min(10).max(95).optional(),
    fontSize: z.number().int().min(18).max(160).optional(),
    color: z.string().regex(POST_PROCESS_HEX_COLOR_RE, 'invalid hex color').optional(),
    backgroundColor: z.string().regex(POST_PROCESS_HEX_COLOR_RE, 'invalid hex backgroundColor').nullable().optional(),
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

export const PostProcessSpecSchema = z
  .object({
    version: z.literal(1).default(1),
    enabled: z.boolean().default(false),
    renderer: z.enum(POST_PROCESS_RENDERERS).default('ffmpeg'),
    letterboxBlack: z.boolean().default(true),
    audioLoudness: z.enum(POST_PROCESS_AUDIO_LOUDNESS).default('keep'),
    logo: PostProcessLogoOverlaySchema.nullable().default(null),
    overlays: z.array(PostProcessImageOverlaySchema).max(POST_PROCESS_MAX_OVERLAYS).default([]),
    audio: PostProcessAudioMixSchema.nullable().default(null),
    userInputs: z.array(PostProcessUserInputSchema).max(POST_PROCESS_MAX_USER_INPUTS).default([]),
    subtitles: z.array(PostProcessSubtitleItemSchema).max(POST_PROCESS_MAX_SUBTITLES).default([]),
    motionTemplateHtml: z.string().max(POST_PROCESS_MAX_HTML_CHARS).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    const seen = new Set<string>();
    for (let i = 0; i < val.userInputs.length; i += 1) {
      const key = val.userInputs[i]!.key;
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `duplicate userInput key "${key}"`,
          path: ['userInputs', i, 'key'],
        });
      }
      seen.add(key);
    }
  });
export type PostProcessSpec = z.infer<typeof PostProcessSpecSchema>;
export type PostProcessSpecInput = z.input<typeof PostProcessSpecSchema>;

export function emptyPostProcessSpec(): PostProcessSpec {
  return {
    version: 1,
    enabled: false,
    renderer: 'ffmpeg',
    letterboxBlack: true,
    audioLoudness: 'keep',
    logo: null,
    overlays: [],
    audio: null,
    userInputs: [],
    subtitles: [],
    motionTemplateHtml: null,
  };
}

export function hasActivePostProcess(spec: PostProcessSpec | null | undefined): spec is PostProcessSpec {
  if (!spec || !spec.enabled) return false;
  return Boolean(
    spec.logo !== null ||
      (spec.overlays?.length ?? 0) > 0 ||
      spec.audio !== null ||
      spec.subtitles.length > 0 ||
      spec.audioLoudness !== 'keep' ||
      (spec.motionTemplateHtml && spec.motionTemplateHtml.trim().length > 0),
  );
}

/**
 * True when post-processing requires multi-overlay compositing, external audio mixing/replacement,
 * dynamic `{{var}}` interpolation, or custom positioned/styled text overlays.
 */
export function needsRichMotionPostProcess(spec: PostProcessSpec | null | undefined): boolean {
  if (!spec || !spec.enabled) return false;
  if ((spec.overlays?.length ?? 0) > 0) return true;
  if (spec.audio !== null && spec.audio !== undefined) return true;
  return spec.subtitles.some(
    (s) =>
      s.position === 'custom' ||
      s.x !== undefined ||
      s.y !== undefined ||
      s.widthPct !== undefined ||
      s.fontSize !== undefined ||
      s.color !== undefined ||
      s.backgroundColor !== undefined ||
      /\{\{\s*[a-z][a-z0-9_]{0,23}\s*\}\}/.test(s.text),
  );
}

export function collectPostProcessAssetIds(spec: PostProcessSpec | null | undefined): string[] {
  if (!spec) return [];
  const ids = new Set<string>();
  if (spec.logo?.assetId) ids.add(spec.logo.assetId);
  for (const ov of spec.overlays ?? []) {
    if (ov.assetId) ids.add(ov.assetId);
  }
  if (spec.audio?.assetId) ids.add(spec.audio.assetId);
  return [...ids];
}

export function projectPublicPostProcessInputs(
  spec: PostProcessSpec | null | undefined,
): PublicPostProcessInput[] | undefined {
  if (!spec || !spec.enabled || !spec.userInputs || spec.userInputs.length === 0) {
    return undefined;
  }
  return spec.userInputs.map((input) => ({
    key: input.key,
    labelKo: input.labelKo,
    labelEn: input.labelEn,
    ...(input.placeholderKo ? { placeholderKo: input.placeholderKo } : {}),
    ...(input.placeholderEn ? { placeholderEn: input.placeholderEn } : {}),
    required: input.required,
    maxLength: input.maxLength,
    ...(input.defaultValue ? { defaultValue: input.defaultValue } : {}),
  }));
}

export function sanitizePostProcessVars(
  userInputs: ReadonlyArray<Pick<PostProcessUserInput, 'key' | 'maxLength' | 'defaultValue'>>,
  rawVars: Readonly<Record<string, unknown>> | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const input of userInputs) {
    const raw = rawVars?.[input.key];
    const text = typeof raw === 'string' ? raw.replace(/[\r\n\t]+/g, ' ').trim() : '';
    const value = text ? text.slice(0, input.maxLength) : (input.defaultValue ?? '').trim().slice(0, input.maxLength);
    if (value) out[input.key] = value;
  }
  return out;
}

export function missingRequiredPostProcessInputs(
  userInputs: ReadonlyArray<Pick<PostProcessUserInput, 'key' | 'required' | 'maxLength' | 'defaultValue'>>,
  rawVars: Readonly<Record<string, unknown>> | null | undefined,
): string[] {
  const clean = sanitizePostProcessVars(userInputs, rawVars);
  const missing: string[] = [];
  for (const input of userInputs) {
    if (input.required && !clean[input.key]?.trim()) {
      missing.push(input.key);
    }
  }
  return missing;
}

export function interpolatePostProcessText(
  templateText: string,
  userInputs: ReadonlyArray<Pick<PostProcessUserInput, 'key' | 'maxLength' | 'defaultValue'>>,
  rawVars: Readonly<Record<string, unknown>> | null | undefined,
): string {
  const clean = sanitizePostProcessVars(userInputs, rawVars);
  return templateText
    .replace(POST_PROCESS_VAR_TOKEN_RE, (_match, key: string) => clean[key] ?? '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Computes normalized `(x, y)` center coordinates `[0..1]` inside the target resolution's safe zone.
 */
export function resolveNormalizedAnchor(
  position: PostProcessOverlayPosition,
  width: number,
  height: number,
  widthPct: number,
  customX?: number,
  customY?: number,
): { x: number; y: number } {
  if (position === 'full_frame') return { x: 0.5, y: 0.5 };
  if (position === 'custom') {
    return {
      x: Math.max(0, Math.min(1, customX ?? 0.5)),
      y: Math.max(0, Math.min(1, customY ?? 0.5)),
    };
  }
  const safe = computeSafeZoneBox(width, height);
  const halfW = (widthPct / 100) * 0.5;
  const padY = 0.035;
  switch (position) {
    case 'top_left':
      return { x: Math.min(0.95, safe.left / width + halfW), y: Math.max(0.05, safe.top / height + padY) };
    case 'top_right':
      return { x: Math.max(0.05, safe.right / width - halfW), y: Math.max(0.05, safe.top / height + padY) };
    case 'bottom_left':
      return { x: Math.min(0.95, safe.left / width + halfW), y: Math.min(0.95, safe.bottom / height - padY) };
    case 'bottom_right':
      return { x: Math.max(0.05, safe.right / width - halfW), y: Math.min(0.95, safe.bottom / height - padY) };
    case 'center':
      return { x: 0.5, y: 0.5 };
    case 'bottom_center':
    default:
      return { x: 0.5, y: Math.min(0.95, safe.bottom / height - padY) };
  }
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

export interface LoadedPostProcessAsset {
  id: string;
  kind: StudioRefKind;
  containsPerson?: boolean;
}

export function validatePostProcessSpecAssets(
  spec: PostProcessSpec | null,
  loadedAssets: ReadonlyMap<string, LoadedPostProcessAsset>,
): { ok: true } | { ok: false; detail: string } {
  if (!spec || !spec.enabled) return { ok: true };

  if (spec.logo) {
    const logoAsset = loadedAssets.get(spec.logo.assetId);
    if (!logoAsset) {
      return { ok: false, detail: `postProcessSpec: unknown or archived logo asset ${spec.logo.assetId}` };
    }
    if (logoAsset.kind !== 'image') {
      return { ok: false, detail: 'postProcessSpec: logo overlay asset must be an image (PNG/WEBP)' };
    }
    if (logoAsset.containsPerson) {
      return { ok: false, detail: 'postProcessSpec: logo overlay asset cannot contain a real person' };
    }
  }

  for (const ov of spec.overlays ?? []) {
    const asset = loadedAssets.get(ov.assetId);
    if (!asset) {
      return { ok: false, detail: `postProcessSpec: unknown or archived overlay asset ${ov.assetId}` };
    }
    if (asset.kind !== 'image') {
      return { ok: false, detail: `postProcessSpec: overlay ${ov.id} asset must be an image (PNG/WEBP)` };
    }
    if (asset.containsPerson) {
      return { ok: false, detail: `postProcessSpec: overlay ${ov.id} asset cannot contain a real person` };
    }
  }

  if (spec.audio) {
    const audioAsset = loadedAssets.get(spec.audio.assetId);
    if (!audioAsset) {
      return { ok: false, detail: `postProcessSpec: unknown or archived audio asset ${spec.audio.assetId}` };
    }
    if (audioAsset.kind !== 'audio') {
      return { ok: false, detail: 'postProcessSpec: post-process audio asset must be audio (MP3/WAV/M4A/AAC)' };
    }
  }

  const declaredKeys = new Set((spec.userInputs ?? []).map((u) => u.key));
  for (const sub of spec.subtitles) {
    for (const match of sub.text.matchAll(POST_PROCESS_VAR_TOKEN_RE)) {
      const varKey = match[1]!;
      if (!declaredKeys.has(varKey)) {
        return {
          ok: false,
          detail: `postProcessSpec: subtitle "${sub.id}" references undeclared variable {{${varKey}}}`,
        };
      }
    }
  }

  if (spec.renderer === 'ffmpeg' && spec.motionTemplateHtml && spec.motionTemplateHtml.trim().length > 0) {
    return { ok: false, detail: 'postProcessSpec: motionTemplateHtml requires renderer "hyperframes"' };
  }

  return { ok: true };
}

export function validatePostProcessSpec(
  spec: PostProcessSpec | null,
  loadedLogoAsset?: LoadedPostProcessAsset | null,
): { ok: true } | { ok: false; detail: string } {
  const map = new Map<string, LoadedPostProcessAsset>();
  if (loadedLogoAsset) map.set(loadedLogoAsset.id, loadedLogoAsset);
  return validatePostProcessSpecAssets(spec, map);
}
