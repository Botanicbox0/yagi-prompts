'use client';
/**
 * Attach row (`+ 오디오`, `+ 보이스`, `+ 인스포`) and live reading chips for Sound Studio composer v2
 * (CONTRACT-v2 §A.2, §B.3):
 *  - `+ 오디오`: visible in both Simple and Advanced (whether `보컬 없이` is on or off).
 *  - `+ 보이스`: visible ONLY when `voiceEnabled` is true AND `!instrumental` (`true` by default per founder decision 2026-11-29).
 *  - `+ 인스포`: visible ONLY in Advanced mode (up to 3 workspace tracks).
 *  - Truth rule: each chip carries an `(i)` `Tip` stating files are read into traits (and voice never clones
 *    identity); failed readings show retry + remove without blocking `[data-sound-create]`.
 */
import { useId, useState } from 'react';
import { SOUND_UPLOAD_CONSENT_VERSION, type SoundReadingView } from '@/lib/brand-studio/contracts';
import type { SoundTrackView } from '@/lib/brand-studio/sound/library';
import { interpolate } from '@/lib/i18n/format';
import type { StudioSoundV2Copy } from '@/messages/studio-sound-v2';
import { Tip } from '../../dock';
import { StudioIcon } from '../../icons';
import v2s from './composer-v2.module.css';
import { ReferencePickerPopover, type AttachPickerMode } from './reference-picker';

export interface AttachedReferenceChip {
  assetId: string;
  name: string;
  status: 'loading' | 'ready' | 'failed';
  reading?: SoundReadingView;
  consent?: { confirmed: true; version: string };
  needsConsent?: boolean;
}

export interface AttachedInspoChip {
  key: string;
  assetId?: string;
  outputId?: string;
  name: string;
  isMadeHere: boolean;
  status: 'loading' | 'ready' | 'failed';
  reading?: SoundReadingView;
  consent?: { confirmed: true; version: string };
  needsConsent?: boolean;
}

function FailedReadingBlock({
  copy,
  needsConsent,
  consentAttr,
  retryAttr,
  onRetry,
}: {
  copy: StudioSoundV2Copy['attach'];
  needsConsent?: boolean;
  consentAttr: string;
  retryAttr: string;
  onRetry: (consent?: { confirmed: true; version: string }) => void;
}) {
  const [checked, setChecked] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const inputId = useId();

  const handleRetry = () => {
    if (needsConsent) {
      if (!checked) {
        setShowHint(true);
        return;
      }
      onRetry({ confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION });
      return;
    }
    onRetry();
  };

  return (
    <div className={v2s.readingFailBox}>
      {needsConsent ? (
        <div className={v2s.readingConsentBox}>
          <label htmlFor={inputId} className={v2s.consentLabel}>
            <input
              id={inputId}
              type="checkbox"
              checked={checked}
              onChange={(event) => {
                setChecked(event.target.checked);
                if (event.target.checked) setShowHint(false);
              }}
              data-sound-chip-consent={consentAttr}
            />
            <span>{copy.uploadConsent}</span>
          </label>
          {showHint ? (
            <p className={v2s.error} role="alert" data-sound-chip-consent-hint={consentAttr}>
              {copy.consentRequired}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className={v2s.readingFailRow}>
        <p className={v2s.readingFailText} role="status">
          {copy.readFailed}
        </p>
        <button type="button" className={v2s.textBtn} onClick={handleRetry} data-sound-chip-retry={retryAttr}>
          {copy.retry}
        </button>
      </div>
    </div>
  );
}

export function AttachRow({
  composerMode,
  instrumental,
  voiceEnabled,
  locale,
  copy,
  libraryTracks,
  audioMaxMb,
  audioRef,
  voiceRef,
  inspoRefs,
  onPickLibraryAudio,
  onUploadAudio,
  onPickInspo,
  onRetryAudio,
  onRetryVoice,
  onRetryInspo,
  onRemoveAudio,
  onRemoveVoice,
  onRemoveInspo,
}: {
  composerMode: 'simple' | 'advanced';
  instrumental: boolean;
  voiceEnabled: boolean;
  locale: 'ko' | 'en';
  copy: StudioSoundV2Copy['attach'];
  libraryTracks: readonly SoundTrackView[];
  audioMaxMb: number;
  audioRef: AttachedReferenceChip | null;
  voiceRef: AttachedReferenceChip | null;
  inspoRefs: readonly AttachedInspoChip[];
  onPickLibraryAudio: (track: SoundTrackView, purpose: 'audio' | 'voice') => void;
  onUploadAudio: (
    file: File,
    purpose: 'audio' | 'voice',
    consent: { confirmed: true; version: string },
  ) => Promise<{ ok: true } | { error: string }>;
  onPickInspo: (track: SoundTrackView) => void;
  onRetryAudio: (consent?: { confirmed: true; version: string }) => void;
  onRetryVoice: (consent?: { confirmed: true; version: string }) => void;
  onRetryInspo: (key: string, consent?: { confirmed: true; version: string }) => void;
  onRemoveAudio: () => void;
  onRemoveVoice: () => void;
  onRemoveInspo: (key: string) => void;
}) {
  const [picker, setPicker] = useState<AttachPickerMode | null>(null);
  const audioTipId = useId();
  const voiceTipId = useId();
  const inspoTipId = useId();

  const isAdvanced = composerMode === 'advanced';
  const showVoice = voiceEnabled && !instrumental;
  const selectedInspoKeys = new Set(inspoRefs.map((i) => i.key));
  const hasVisibleChips = Boolean(audioRef) || (showVoice && Boolean(voiceRef)) || (isAdvanced && inspoRefs.length > 0);

  return (
    <div className={v2s.attachSection}>
      <div className={v2s.attachRow} role="group" aria-label={copy.rowLabel} data-sound-attach-row>
        <button
          type="button"
          className={v2s.chip}
          aria-expanded={picker === 'audio'}
          onClick={() => setPicker((cur) => (cur === 'audio' ? null : 'audio'))}
          data-sound-attach-audio
        >
          <StudioIcon name="plus" />
          <span>{copy.audio}</span>
        </button>

        {showVoice ? (
          <button
            type="button"
            className={v2s.chip}
            aria-expanded={picker === 'voice'}
            onClick={() => setPicker((cur) => (cur === 'voice' ? null : 'voice'))}
            data-sound-attach-voice
          >
            <StudioIcon name="plus" />
            <span>{copy.voice}</span>
          </button>
        ) : null}

        {isAdvanced ? (
          <button
            type="button"
            className={v2s.chip}
            aria-expanded={picker === 'inspo'}
            onClick={() => setPicker((cur) => (cur === 'inspo' ? null : 'inspo'))}
            data-sound-attach-inspo
          >
            <StudioIcon name="plus" />
            <span>{copy.inspo}</span>
          </button>
        ) : null}

        {picker && !(picker === 'voice' && !showVoice) && !(picker === 'inspo' && !isAdvanced) ? (
          <ReferencePickerPopover
            mode={picker}
            copy={copy}
            libraryTracks={libraryTracks}
            audioMaxMb={audioMaxMb}
            selectedInspoKeys={selectedInspoKeys}
            onClose={() => setPicker(null)}
            onPickLibraryAudio={onPickLibraryAudio}
            onUploadAudio={onUploadAudio}
            onPickInspo={onPickInspo}
          />
        ) : null}
      </div>

      {hasVisibleChips ? (
        <div className={v2s.attachChips} data-sound-attach-chips>
          {audioRef ? (
            <div className={v2s.readingChip} data-sound-chip="audio" data-reading-state={audioRef.status}>
              <div className={v2s.readingChipHead}>
                <span className={v2s.readingChipKind}>{copy.audio}</span>
                <span className={v2s.readingChipName}>{audioRef.name}</span>
                <Tip id={audioTipId} label={copy.audioTruthLabel}>
                  <span>{copy.audioTruthTip}</span>
                </Tip>
                <button
                  type="button"
                  className={v2s.chipRemove}
                  aria-label={interpolate(copy.remove, { name: audioRef.name })}
                  onClick={onRemoveAudio}
                  data-sound-chip-remove="audio"
                >
                  <StudioIcon name="close" />
                </button>
              </div>
              {audioRef.status === 'loading' ? (
                <p className={v2s.readingLine} role="status">
                  {copy.reading}
                </p>
              ) : audioRef.status === 'ready' && audioRef.reading ? (
                <p className={v2s.readingLine} data-sound-reading-line="audio">
                  {audioRef.reading.summary[locale]}
                </p>
              ) : (
                <FailedReadingBlock
                  copy={copy}
                  needsConsent={audioRef.needsConsent}
                  consentAttr="audio"
                  retryAttr="audio"
                  onRetry={onRetryAudio}
                />
              )}
            </div>
          ) : null}

          {showVoice && voiceRef ? (
            <div className={v2s.readingChip} data-sound-chip="voice" data-reading-state={voiceRef.status}>
              <div className={v2s.readingChipHead}>
                <span className={v2s.readingChipKind}>{copy.voice}</span>
                <span className={v2s.readingChipName}>{voiceRef.name}</span>
                <Tip id={voiceTipId} label={copy.voiceTruthLabel}>
                  <span>{copy.voiceTruthTip}</span>
                </Tip>
                <button
                  type="button"
                  className={v2s.chipRemove}
                  aria-label={interpolate(copy.remove, { name: voiceRef.name })}
                  onClick={onRemoveVoice}
                  data-sound-chip-remove="voice"
                >
                  <StudioIcon name="close" />
                </button>
              </div>
              {voiceRef.status === 'loading' ? (
                <p className={v2s.readingLine} role="status">
                  {copy.readingVoice}
                </p>
              ) : voiceRef.status === 'ready' && voiceRef.reading ? (
                <p className={v2s.readingLine} data-sound-reading-line="voice">
                  {voiceRef.reading.summary[locale]}
                </p>
              ) : (
                <FailedReadingBlock
                  copy={copy}
                  needsConsent={voiceRef.needsConsent}
                  consentAttr="voice"
                  retryAttr="voice"
                  onRetry={onRetryVoice}
                />
              )}
            </div>
          ) : null}

          {isAdvanced
            ? inspoRefs.map((item, idx) => (
                <div
                  key={item.key}
                  className={v2s.readingChip}
                  data-sound-chip="inspo"
                  data-sound-inspo-key={item.key}
                  data-reading-state={item.status}
                >
                  <div className={v2s.readingChipHead}>
                    <span className={v2s.readingChipKind}>{copy.inspo}</span>
                    <span className={v2s.readingChipName}>{item.name}</span>
                    {idx === 0 ? (
                      <Tip id={inspoTipId} label={copy.inspoTruthLabel}>
                        <span>{copy.inspoTruthTip}</span>
                      </Tip>
                    ) : null}
                    <button
                      type="button"
                      className={v2s.chipRemove}
                      aria-label={interpolate(copy.remove, { name: item.name })}
                      onClick={() => onRemoveInspo(item.key)}
                      data-sound-chip-remove={`inspo:${item.key}`}
                    >
                      <StudioIcon name="close" />
                    </button>
                  </div>
                  {item.status === 'loading' ? (
                    <p className={v2s.readingLine} role="status">
                      {copy.reading}
                    </p>
                  ) : item.status === 'ready' ? (
                    <p className={v2s.readingLine} data-sound-reading-line="inspo">
                      {item.isMadeHere ? copy.inspoReady : (item.reading?.summary[locale] ?? copy.inspoReady)}
                    </p>
                  ) : (
                    <FailedReadingBlock
                      copy={copy}
                      needsConsent={item.needsConsent}
                      consentAttr="inspo"
                      retryAttr={`inspo:${item.key}`}
                      onRetry={(consent) => onRetryInspo(item.key, consent)}
                    />
                  )}
                </div>
              ))
            : null}
        </div>
      ) : null}
    </div>
  );
}
