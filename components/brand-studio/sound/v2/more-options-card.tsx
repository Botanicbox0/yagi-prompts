'use client';
/**
 * Advanced mode More options card (CONTRACT-v2 §A.2):
 *  - Collapsed by default; every row has an `(i)` `Tip` (`components/brand-studio/dock.tsx`).
 *  - Suno v6 / Wild: Target length (`Auto` | `15` | `30` | `60` | `Video`), Prompt Architect on/off,
 *    and `더 고르게 만들기` (`careful`) ONLY when `maxMode === true`.
 *  - MiniMax Music 3.0: Engine length 1–75 s (`15` | `30` | `60` | `75` | `Video` + number input, labeled
 *    `길이 · 최대 75초`), Prompt Architect on/off. `더 고르게 만들기` is ABSENT (unmounted).
 */
import { useId, useState } from 'react';
import type { MusicModelId } from '@/lib/brand-studio/sound/engine';
import { interpolate } from '@/lib/i18n/format';
import type { StudioSoundV2Copy } from '@/messages/studio-sound-v2';
import { Tip } from '../../dock';
import { StudioIcon } from '../../icons';
import type { LyricsVideo } from '../lyrics-kit';
import v2s from './composer-v2.module.css';

export type SunoLengthChoice = null | 15 | 30 | 60 | 'video';
export type MinimaxLengthMode = 'seconds' | 'video';

const SUNO_PRESETS = [15, 30, 60] as const;
const MINIMAX_PRESETS = [15, 30, 60, 75] as const;

function clock(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function MoreOptionsCard({
  model,
  maxMode,
  architect,
  careful,
  sunoLength,
  minimaxLengthMode,
  minimaxDuration,
  videos,
  selectedVideo,
  copy,
  onChangeArchitect,
  onChangeCareful,
  onChangeSunoLength,
  onChangeMinimaxDuration,
  onSelectMinimaxVideoMode,
  onSelectVideo,
}: {
  model: MusicModelId;
  maxMode: boolean;
  architect: boolean;
  careful: boolean;
  sunoLength: SunoLengthChoice;
  minimaxLengthMode: MinimaxLengthMode;
  minimaxDuration: number;
  videos: readonly LyricsVideo[];
  selectedVideo: LyricsVideo | null;
  copy: StudioSoundV2Copy['moreOptions'];
  onChangeArchitect: (next: boolean) => void;
  onChangeCareful: (next: boolean) => void;
  onChangeSunoLength: (next: SunoLengthChoice) => void;
  onChangeMinimaxDuration: (nextSeconds: number) => void;
  onSelectMinimaxVideoMode: () => void;
  onSelectVideo: (video: LyricsVideo) => void;
}) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const lengthTipId = useId();
  const architectTipId = useId();
  const carefulTipId = useId();
  const isMinimax = model === 'minimax-music-3';
  const showVideoPick =
    videos.length > 0 && ((isMinimax && minimaxLengthMode === 'video') || (!isMinimax && sunoLength === 'video'));

  return (
    <section className={v2s.card} data-sound-card="more" data-open={open ? '' : undefined}>
      <div className={v2s.cardHead}>
        <button
          type="button"
          className={v2s.cardToggle}
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={copy.toggle}
          onClick={() => setOpen((cur) => !cur)}
          data-sound-more-toggle
        >
          <span className="chevron">
            <StudioIcon name="chevron" />
          </span>
          <span>{copy.title}</span>
        </button>
      </div>
      {open ? (
        <div id={bodyId} className={v2s.cardBody} data-sound-more-body>
          {isMinimax ? (
            <div className={v2s.moreRow} data-sound-more-row="minimax-length">
              <div className={v2s.moreRowHead}>
                <span className={v2s.moreLabel}>
                  <span>{copy.minimaxLengthLabel}</span>
                  <Tip id={lengthTipId} label={copy.minimaxLengthLabel}>
                    <span>{copy.minimaxLengthTip}</span>
                  </Tip>
                </span>
              </div>
              <div className={v2s.durationControls} role="radiogroup" aria-label={copy.minimaxLengthLabel} data-sound-minimax-presets>
                {MINIMAX_PRESETS.map((sec) => {
                  const checked = minimaxLengthMode === 'seconds' && minimaxDuration === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      className={v2s.chip}
                      onClick={() => onChangeMinimaxDuration(sec)}
                      data-sound-minimax-preset={sec}
                    >
                      {interpolate(copy.seconds, { n: String(sec) })}
                    </button>
                  );
                })}
                {videos.length > 0 ? (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={minimaxLengthMode === 'video'}
                    className={v2s.chip}
                    onClick={onSelectMinimaxVideoMode}
                    data-sound-minimax-preset="video"
                  >
                    {copy.videoLength}
                  </button>
                ) : null}
                <label className="bs-sr" htmlFor={`${bodyId}-mm-dur`}>
                  {copy.minimaxInputLabel}
                </label>
                <input
                  id={`${bodyId}-mm-dur`}
                  type="number"
                  min={1}
                  max={75}
                  step={1}
                  value={minimaxDuration}
                  className={v2s.durationInput}
                  onChange={(event) => {
                    const parsed = Number(event.target.value);
                    if (!Number.isFinite(parsed)) return;
                    onChangeMinimaxDuration(Math.min(75, Math.max(1, Math.round(parsed))));
                  }}
                  data-sound-minimax-duration
                />
              </div>
            </div>
          ) : (
            <div className={v2s.moreRow} data-sound-more-row="suno-length">
              <div className={v2s.moreRowHead}>
                <span className={v2s.moreLabel}>
                  <span>{copy.sunoLengthLabel}</span>
                  <Tip id={lengthTipId} label={copy.sunoLengthLabel}>
                    <span>{copy.sunoLengthTip}</span>
                  </Tip>
                </span>
              </div>
              <div className={v2s.durationControls} role="radiogroup" aria-label={copy.sunoLengthLabel} data-sound-suno-length>
                <button
                  type="button"
                  role="radio"
                  aria-checked={sunoLength === null}
                  className={v2s.chip}
                  onClick={() => onChangeSunoLength(null)}
                  data-sound-suno-preset="auto"
                >
                  {copy.sunoAuto}
                </button>
                {SUNO_PRESETS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    role="radio"
                    aria-checked={sunoLength === sec}
                    className={v2s.chip}
                    onClick={() => onChangeSunoLength(sec)}
                    data-sound-suno-preset={sec}
                  >
                    {interpolate(copy.seconds, { n: String(sec) })}
                  </button>
                ))}
                {videos.length > 0 ? (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={sunoLength === 'video'}
                    className={v2s.chip}
                    onClick={() => onChangeSunoLength('video')}
                    data-sound-suno-preset="video"
                  >
                    {copy.videoLength}
                  </button>
                ) : null}
              </div>
            </div>
          )}

          {showVideoPick ? (
            <div className={v2s.videoPick} role="radiogroup" aria-label={copy.videoPick} data-sound-video-pick>
              {videos.map((video) => (
                <button
                  key={video.assetId}
                  type="button"
                  role="radio"
                  aria-checked={selectedVideo?.assetId === video.assetId}
                  className={v2s.chip}
                  onClick={() => onSelectVideo(video)}
                  data-sound-video={video.assetId}
                >
                  <span>{video.name}</span>
                  <span className={v2s.videoTime}>{clock(video.seconds)}</span>
                </button>
              ))}
            </div>
          ) : null}

          <div className={v2s.moreRow} data-sound-more-row="architect">
            <div className={v2s.moreRowHead}>
              <span className={v2s.moreLabel}>
                <span>{copy.architectLabel}</span>
                <Tip id={architectTipId} label={copy.architectLabel}>
                  <span>{copy.architectTip}</span>
                </Tip>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={architect}
                className="bs-switch"
                onClick={() => onChangeArchitect(!architect)}
                data-sound-architect={architect ? 'on' : 'off'}
              >
                <span className="bs-switch-knob" aria-hidden="true" />
              </button>
            </div>
          </div>

          {!isMinimax && maxMode ? (
            <div className={v2s.moreRow} data-sound-more-row="careful">
              <div className={v2s.moreRowHead}>
                <span className={v2s.moreLabel}>
                  <span>{copy.carefulLabel}</span>
                  <Tip id={carefulTipId} label={copy.carefulLabel}>
                    <span>{copy.carefulTip}</span>
                  </Tip>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={careful}
                  className="bs-switch"
                  onClick={() => onChangeCareful(!careful)}
                  data-sound-careful={careful ? 'on' : 'off'}
                >
                  <span className="bs-switch-knob" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
