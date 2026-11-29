'use client';
/**
 * Reference & inspiration picker popover for Sound Studio composer v2 (CONTRACT-v2 §A.2, §B.3).
 *  - Audio / Voice: workspace library audio uploads + MP3/WAV upload gated by the 1-line consent checkbox.
 *  - Inspo (Advanced only, <= 3): workspace library tracks (studio-made `outputId` or uploaded `assetId`).
 *  - No audio recording control.
 */
import { useId, useRef, useState, type ChangeEvent } from 'react';
import { SOUND_UPLOAD_CONSENT_VERSION } from '@/lib/brand-studio/contracts';
import type { SoundTrackView } from '@/lib/brand-studio/sound/library';
import { interpolate } from '@/lib/i18n/format';
import type { StudioSoundV2Copy } from '@/messages/studio-sound-v2';
import { useDismiss } from '../../gallery/menu';
import { StudioIcon } from '../../icons';
import v2s from './composer-v2.module.css';

export type AttachPickerMode = 'audio' | 'voice' | 'inspo';

export function ReferencePickerPopover({
  mode,
  copy,
  libraryTracks,
  audioMaxMb,
  selectedInspoKeys,
  onClose,
  onPickLibraryAudio,
  onUploadAudio,
  onPickInspo,
}: {
  mode: AttachPickerMode;
  copy: StudioSoundV2Copy['attach'];
  libraryTracks: readonly SoundTrackView[];
  audioMaxMb: number;
  selectedInspoKeys: ReadonlySet<string>;
  onClose: () => void;
  onPickLibraryAudio: (track: SoundTrackView, purpose: 'audio' | 'voice') => void;
  onUploadAudio: (
    file: File,
    purpose: 'audio' | 'voice',
    consent: { confirmed: true; version: string },
  ) => Promise<{ ok: true } | { error: string }>;
  onPickInspo: (track: SoundTrackView) => void;
}) {
  const uploadedLibrary = libraryTracks.filter((t) => Boolean(t.assetId) && !t.outputId);
  const allUploaded = libraryTracks.filter((t) => Boolean(t.assetId));
  const audioSourceTracks = uploadedLibrary.length > 0 ? uploadedLibrary : allUploaded;
  const inspoTracks = libraryTracks.filter((t) => Boolean(t.outputId) || Boolean(t.assetId));

  const [tab, setTab] = useState<'upload' | 'library'>(() =>
    mode === 'inspo' ? 'library' : audioSourceTracks.length > 0 ? 'library' : 'upload',
  );
  const [consent, setConsent] = useState(false);
  const [consentHint, setConsentHint] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const consentRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const box = useDismiss(onClose);
  const id = useId();
  const title = mode === 'inspo' ? copy.inspo : mode === 'voice' ? copy.voice : copy.audio;

  const triggerFilePick = () => {
    if (uploading) return;
    if (!consent) {
      setConsentHint(true);
      consentRef.current?.focus();
      return;
    }
    fileRef.current?.click();
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || uploading) return;
    if (!consent) {
      setConsentHint(true);
      consentRef.current?.focus();
      return;
    }
    setUploading(true);
    setUploadError(null);
    const res = await onUploadAudio(file, mode === 'voice' ? 'voice' : 'audio', {
      confirmed: true,
      version: SOUND_UPLOAD_CONSENT_VERSION,
    });
    setUploading(false);
    if ('ok' in res) {
      onClose();
    } else {
      setUploadError(res.error || copy.uploadFailed);
    }
  };

  return (
    <div
      ref={box}
      className={`bs-popover ${v2s.pickerPopover}`}
      role="dialog"
      aria-label={title}
      data-sound-attach-picker={mode}
    >
      <div className={v2s.pickerHead}>
        <p className="bs-popover-title">{title}</p>
        <button
          type="button"
          className="bs-btn"
          data-variant="ghost"
          data-size="sm"
          onClick={onClose}
          data-sound-picker-close
        >
          {copy.pickerClose}
        </button>
      </div>

      {mode === 'inspo' ? (
        <div className={v2s.pickerBody}>
          <p className={v2s.pickerMeta} data-sound-inspo-count>
            {interpolate(copy.inspoCount, { count: String(selectedInspoKeys.size) })}
          </p>
          {inspoTracks.length === 0 ? (
            <p className={v2s.hint} data-sound-picker-empty>
              {copy.inspoEmpty}
            </p>
          ) : (
            <ul className={v2s.pickerList} data-sound-picker-list>
              {inspoTracks.map((track) => {
                const picked = selectedInspoKeys.has(track.key);
                const disabled = picked || selectedInspoKeys.size >= 3;
                return (
                  <li key={track.key}>
                    <button
                      type="button"
                      className={v2s.pickerItem}
                      disabled={disabled}
                      onClick={() => {
                        onPickInspo(track);
                        onClose();
                      }}
                      data-sound-pick-inspo={track.outputId ?? track.assetId}
                    >
                      <span className={v2s.pickerItemName}>{track.displayName ?? track.key}</span>
                      <span className={v2s.pickerBadge}>
                        {track.outputId ? copy.madeTrackBadge : copy.uploadedTrackBadge}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <div className={v2s.pickerBody}>
          <div className={v2s.pickerTabs} role="tablist">
            {(['library', 'upload'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                className={v2s.chip}
                onClick={() => {
                  setTab(t);
                  setUploadError(null);
                }}
                data-sound-picker-tab={t}
              >
                {t === 'upload' ? copy.uploadTab : copy.libraryTab}
              </button>
            ))}
          </div>

          {tab === 'library' ? (
            audioSourceTracks.length === 0 ? (
              <p className={v2s.hint} data-sound-picker-empty>
                {copy.libraryEmpty}
              </p>
            ) : (
              <ul className={v2s.pickerList} data-sound-picker-list>
                {audioSourceTracks.map((track) => (
                  <li key={track.key}>
                    <button
                      type="button"
                      className={v2s.pickerItem}
                      onClick={() => {
                        onPickLibraryAudio(track, mode === 'voice' ? 'voice' : 'audio');
                        onClose();
                      }}
                      data-sound-pick-audio={track.assetId}
                    >
                      <span className={v2s.pickerItemName}>{track.displayName ?? track.key}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <div className={v2s.uploadPane} data-sound-upload-pane>
              <label htmlFor={`${id}-consent`} className={v2s.consentLabel}>
                <input
                  ref={consentRef}
                  id={`${id}-consent`}
                  type="checkbox"
                  checked={consent}
                  disabled={uploading}
                  aria-describedby={consentHint ? `${id}-consent-hint` : undefined}
                  onChange={(event) => {
                    setConsent(event.target.checked);
                    if (event.target.checked) setConsentHint(false);
                  }}
                  data-sound-upload-consent
                />
                <span>{copy.uploadConsent}</span>
              </label>
              {consentHint ? (
                <p id={`${id}-consent-hint`} className={v2s.error} role="alert" data-sound-upload-consent-hint>
                  {copy.consentRequired}
                </p>
              ) : null}
              <input
                ref={fileRef}
                type="file"
                accept="audio/mpeg,audio/wav,.mp3,.wav"
                hidden
                disabled={uploading}
                onChange={(event) => void handleFileChange(event)}
                data-sound-upload-file
              />
              <div className={v2s.uploadActions}>
                <button
                  type="button"
                  className="bs-btn"
                  data-variant="soft"
                  data-size="sm"
                  disabled={uploading}
                  onClick={triggerFilePick}
                  data-sound-upload-trigger
                >
                  <StudioIcon name="upload" />
                  <span>{uploading ? copy.uploading : copy.uploadButton}</span>
                </button>
                <span className={v2s.hint}>{interpolate(copy.uploadHint, { mb: String(audioMaxMb) })}</span>
              </div>
              {uploadError ? (
                <p className={v2s.error} role="alert" data-sound-upload-error>
                  {uploadError}
                </p>
              ) : null}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
