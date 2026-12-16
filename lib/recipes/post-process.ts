import {
  hasActivePostProcess,
  PostProcessSpecSchema,
  type PostProcessSpec,
} from '@/lib/renders/post-process-contract';

/**
 * Validates and clamps a creator-supplied video post-process spec.
 * External creators cannot bind studio-internal logo assets or raw HTML templates,
 * and rendering deterministically uses the server ffmpeg pipeline.
 */
export function sanitizeMakerPostProcessSpec(raw: unknown): PostProcessSpec | null {
  if (raw === null || raw === undefined) return null;
  const parsed = PostProcessSpecSchema.safeParse(raw);
  if (!parsed.success) return null;
  const spec = parsed.data;
  if (!spec.enabled) return null;
  const clamped: PostProcessSpec = {
    version: 1,
    enabled: true,
    renderer: 'ffmpeg',
    letterboxBlack: spec.letterboxBlack,
    audioLoudness: spec.audioLoudness,
    logo: null,
    subtitles: spec.subtitles.map((sub, i) => ({
      ...sub,
      id: sub.id.trim() || `sub_${i + 1}`,
      text: sub.text.trim(),
    })),
    ...(spec.voiceOverlays && spec.voiceOverlays.length > 0
      ? {
          voiceOverlays: spec.voiceOverlays.map((vo, i) => ({
            ...vo,
            id: vo.id.trim() || `vo_${i + 1}`,
            text: vo.text.trim(),
            voiceName: vo.voiceName.trim(),
          })),
        }
      : { voiceOverlays: [] }),
    motionTemplateHtml: null,
    lutPreset: spec.lutPreset ?? null,
  };
  if (!hasActivePostProcess(clamped)) return null;
  return clamped;
}

export function parseStoredMakerPostProcessSpec(raw: unknown): PostProcessSpec | null {
  return sanitizeMakerPostProcessSpec(raw);
}
