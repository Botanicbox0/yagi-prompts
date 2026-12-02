'use client';

import type { Dictionary } from '@/messages/en';
import {
  emptyPostProcessSpec,
  POST_PROCESS_AUDIO_LOUDNESS,
  POST_PROCESS_MAX_SUBTITLES,
  POST_PROCESS_SUBTITLE_ANIMATIONS,
  POST_PROCESS_SUBTITLE_POSITIONS,
  POST_PROCESS_SUBTITLE_STYLES,
  type PostProcessAudioLoudness,
  type PostProcessSpec,
  type PostProcessSubtitleAnimation,
  type PostProcessSubtitleItem,
  type PostProcessSubtitlePosition,
  type PostProcessSubtitleStyle,
} from '@/lib/renders/post-process-contract';
import { FIELD, HINT, PANEL } from '@/components/creators/styles';

type Copy = Dictionary['makerRecipe']['studio']['postProcess'];

/**
 * Clean Creator Studio finishing card (letterbox + audio loudness + safe-zone subtitles).
 * Forces deterministic server-side rendering without internal company logos or raw HTML controls.
 */
export function FormatPostProcessCard({
  copy,
  value,
  disabled,
  maxDurationSeconds = 30,
  onChange,
}: {
  copy: Copy;
  value: PostProcessSpec | null;
  disabled: boolean;
  maxDurationSeconds?: number;
  onChange: (next: PostProcessSpec | null) => void;
}) {
  const active = Boolean(value?.enabled);
  const spec = value ?? emptyPostProcessSpec();

  function updateSpec(patch: Partial<PostProcessSpec>) {
    onChange({
      ...spec,
      ...patch,
      version: 1,
      renderer: 'ffmpeg',
      logo: null,
      motionTemplateHtml: null,
    });
  }

  function addSubtitle() {
    if (spec.subtitles.length >= POST_PROCESS_MAX_SUBTITLES) return;
    const last = spec.subtitles[spec.subtitles.length - 1];
    const startSec = last ? Math.min(maxDurationSeconds - 1, Math.round(last.endSec * 10) / 10) : 0;
    const endSec = Math.min(maxDurationSeconds, Math.max(startSec + 2.5, startSec + 0.5));
    const item: PostProcessSubtitleItem = {
      id: `cue_${spec.subtitles.length + 1}`,
      text: '',
      startSec,
      endSec,
      position: 'safe_bottom',
      style: 'clean_sans',
      animation: 'fade',
    };
    updateSpec({ enabled: true, subtitles: [...spec.subtitles, item] });
  }

  function updateSubtitle(index: number, patch: Partial<PostProcessSubtitleItem>) {
    const subtitles = spec.subtitles.map((item, i) => (i === index ? { ...item, ...patch } : item));
    updateSpec({ enabled: true, subtitles });
  }

  function removeSubtitle(index: number) {
    updateSpec({ enabled: true, subtitles: spec.subtitles.filter((_, i) => i !== index) });
  }

  return (
    <section data-recipe-post-process className={PANEL}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-[#09090B]">{copy.heading}</h3>
          <p className="text-xs leading-relaxed text-[#71717A]">{copy.hint}</p>
        </div>
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-[#09090B]/[0.12] bg-[#FAFAFA] px-3.5 text-xs font-medium text-[#09090B]">
          <input
            type="checkbox"
            data-post-process-toggle
            disabled={disabled}
            checked={active}
            onChange={(e) => {
              if (!e.target.checked) {
                onChange(null);
              } else {
                onChange({
                  ...emptyPostProcessSpec(),
                  enabled: true,
                  renderer: 'ffmpeg',
                  letterboxBlack: true,
                  audioLoudness: spec.audioLoudness === 'keep' ? 'reels_music_9lufs' : spec.audioLoudness,
                  subtitles: spec.subtitles,
                  logo: null,
                  motionTemplateHtml: null,
                });
              }
            }}
            className="h-4 w-4 accent-[#09090B]"
          />
          <span>{copy.enableLabel}</span>
        </label>
      </div>

      {active ? (
        <div className="space-y-5 border-t border-hairline pt-4">
          <label className="flex cursor-pointer items-start gap-3 text-sm text-[#09090B]">
            <input
              type="checkbox"
              disabled={disabled}
              checked={spec.letterboxBlack}
              onChange={(e) => updateSpec({ letterboxBlack: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-[#09090B]"
            />
            <span>
              <span className="block font-medium">{copy.letterboxLabel}</span>
              <span className={HINT}>{copy.letterboxHint}</span>
            </span>
          </label>

          <label className="block text-sm text-[#09090B]">
            {copy.loudnessLabel}
            <select
              disabled={disabled}
              data-post-process-loudness
              value={spec.audioLoudness}
              onChange={(e) => updateSpec({ audioLoudness: e.target.value as PostProcessAudioLoudness })}
              className={FIELD}
            >
              {POST_PROCESS_AUDIO_LOUDNESS.map((preset) => (
                <option key={preset} value={preset}>
                  {preset === 'keep'
                    ? copy.loudnessKeep
                    : preset === 'reels_music_9lufs'
                      ? copy.loudnessMusic
                      : copy.loudnessDialogue}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-3 border-t border-hairline pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-[#09090B]">{copy.subtitlesHeading}</p>
                <p className="text-xs text-[#71717A]">{copy.subtitlesHint}</p>
              </div>
              <button
                type="button"
                data-post-process-add-sub
                disabled={disabled || spec.subtitles.length >= POST_PROCESS_MAX_SUBTITLES}
                onClick={addSubtitle}
                className="inline-flex min-h-9 items-center rounded-full border border-[#09090B]/[0.16] bg-white px-3.5 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#F4F4F5] disabled:opacity-40"
              >
                + {copy.addSubtitle}
              </button>
            </div>

            {spec.subtitles.length > 0 ? (
              <ul className="space-y-3">
                {spec.subtitles.map((cue, index) => (
                  <li
                    key={`${cue.id}-${index}`}
                    data-post-process-subtitle={index + 1}
                    className="space-y-3 rounded-xl border border-[#09090B]/[0.1] bg-[#FAFAFA] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold tabular-nums text-[#52525B]">#{index + 1}</span>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => removeSubtitle(index)}
                        className="text-xs text-[#71717A] underline underline-offset-4 hover:text-[#09090B]"
                      >
                        {copy.removeSubtitle}
                      </button>
                    </div>
                    <input
                      type="text"
                      disabled={disabled}
                      value={cue.text}
                      maxLength={160}
                      placeholder={copy.subtitlePlaceholder}
                      aria-label={copy.subtitleText}
                      onChange={(e) => updateSubtitle(index, { text: e.target.value })}
                      className="min-h-10 w-full rounded-lg border border-hairline bg-white px-3 py-2 text-sm text-[#09090B]"
                    />
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                      <label className="text-xs text-[#52525B]">
                        {copy.subtitleStart}
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          max={maxDurationSeconds}
                          disabled={disabled}
                          value={cue.startSec}
                          onChange={(e) => updateSubtitle(index, { startSec: Math.max(0, Number(e.target.value) || 0) })}
                          className="mt-1 min-h-9 w-full rounded-lg border border-hairline bg-white px-2.5 text-xs tabular-nums text-[#09090B]"
                        />
                      </label>
                      <label className="text-xs text-[#52525B]">
                        {copy.subtitleEnd}
                        <input
                          type="number"
                          step="0.5"
                          min={0.5}
                          max={maxDurationSeconds}
                          disabled={disabled}
                          value={cue.endSec}
                          onChange={(e) =>
                            updateSubtitle(index, { endSec: Math.max(cue.startSec + 0.5, Number(e.target.value) || cue.startSec + 1) })
                          }
                          className="mt-1 min-h-9 w-full rounded-lg border border-hairline bg-white px-2.5 text-xs tabular-nums text-[#09090B]"
                        />
                      </label>
                      <label className="text-xs text-[#52525B]">
                        {copy.subtitlePosition}
                        <select
                          disabled={disabled}
                          value={cue.position}
                          onChange={(e) =>
                            updateSubtitle(index, { position: e.target.value as PostProcessSubtitlePosition })
                          }
                          className="mt-1 min-h-9 w-full rounded-lg border border-hairline bg-white px-2 text-xs text-[#09090B]"
                        >
                          {POST_PROCESS_SUBTITLE_POSITIONS.map((pos) => (
                            <option key={pos} value={pos}>
                              {copy.positions[pos]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs text-[#52525B]">
                        {copy.subtitleStyle}
                        <select
                          disabled={disabled}
                          value={cue.style}
                          onChange={(e) => updateSubtitle(index, { style: e.target.value as PostProcessSubtitleStyle })}
                          className="mt-1 min-h-9 w-full rounded-lg border border-hairline bg-white px-2 text-xs text-[#09090B]"
                        >
                          {POST_PROCESS_SUBTITLE_STYLES.map((style) => (
                            <option key={style} value={style}>
                              {copy.styles[style]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs text-[#52525B]">
                        {copy.subtitleAnimation}
                        <select
                          disabled={disabled}
                          value={cue.animation}
                          onChange={(e) =>
                            updateSubtitle(index, { animation: e.target.value as PostProcessSubtitleAnimation })
                          }
                          className="mt-1 min-h-9 w-full rounded-lg border border-hairline bg-white px-2 text-xs text-[#09090B]"
                        >
                          {POST_PROCESS_SUBTITLE_ANIMATIONS.map((anim) => (
                            <option key={anim} value={anim}>
                              {copy.animations[anim]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
