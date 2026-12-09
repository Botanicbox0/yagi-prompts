'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  POST_PROCESS_AUDIO_LOUDNESS,
  POST_PROCESS_AUDIO_MODES,
  POST_PROCESS_LOGO_POSITIONS,
  POST_PROCESS_LOGO_TIMINGS,
  POST_PROCESS_SUBTITLE_POSITIONS,
  POST_PROCESS_SUBTITLE_STYLES,
  computeSafeZoneBox,
  emptyPostProcessSpec,
  type PostProcessAudioLoudness,
  type PostProcessAudioMode,
  type PostProcessLogoPosition,
  type PostProcessLogoTiming,
  type PostProcessSpec,
  type PostProcessSubtitleItem,
  type PostProcessSubtitlePosition,
  type PostProcessSubtitleStyle,
} from '@/lib/renders/post-process-contract';
import type { StudioReferenceAsset } from '@/lib/renders/studio-reference-contract';
import { uploadStudioReferenceFile } from '@/lib/admin/upload-studio-reference';
import type { Dictionary } from '@/lib/i18n/dictionaries';

type PostProcessLabels = Dictionary['admin']['postProcess'];

function clampNum(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

export function TemplatePostProcess({
  initialSpec,
  reusableAssets,
  schemaReady,
  labels,
  uploadPersonBlockedLabel,
  uploadFailedLabel,
  onSpecChange,
  onAssetUploaded,
}: {
  initialSpec: PostProcessSpec | null;
  reusableAssets: readonly StudioReferenceAsset[];
  schemaReady: boolean;
  labels: PostProcessLabels;
  uploadPersonBlockedLabel: string;
  uploadFailedLabel: string;
  onSpecChange?: (spec: PostProcessSpec) => void;
  onAssetUploaded?: (asset: StudioReferenceAsset) => void;
}) {
  const logoInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const [spec, setSpec] = useState<PostProcessSpec>(() => initialSpec ?? emptyPostProcessSpec());
  const [logoLibrary, setLogoLibrary] = useState<StudioReferenceAsset[]>(() =>
    reusableAssets.filter((a) => a.kind === 'image'),
  );
  const [audioLibrary, setAudioLibrary] = useState<StudioReferenceAsset[]>(() =>
    reusableAssets.filter((a) => a.kind === 'audio'),
  );
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [audioUploadError, setAudioUploadError] = useState<string | null>(null);

  useEffect(() => {
    setLogoLibrary((prev) => {
      const merged = new Map<string, StudioReferenceAsset>();
      for (const a of prev) merged.set(a.id, a);
      for (const a of reusableAssets) if (a.kind === 'image') merged.set(a.id, a);
      return [...merged.values()];
    });
    setAudioLibrary((prev) => {
      const merged = new Map<string, StudioReferenceAsset>();
      for (const a of prev) merged.set(a.id, a);
      for (const a of reusableAssets) if (a.kind === 'audio') merged.set(a.id, a);
      return [...merged.values()];
    });
  }, [reusableAssets]);

  useEffect(() => {
    onSpecChange?.(spec);
  }, [spec, onSpecChange]);

  useEffect(() => {
    const onApply = (ev: Event) => {
      const custom = ev as CustomEvent<{ spec?: PostProcessSpec | null }>;
      if (custom.detail && 'spec' in custom.detail) {
        setSpec(custom.detail.spec ?? emptyPostProcessSpec());
      }
    };
    window.addEventListener('twings:apply-post-process', onApply);
    return () => window.removeEventListener('twings:apply-post-process', onApply);
  }, []);

  const serialized = useMemo(() => {
    if (!schemaReady) return '';
    return spec.enabled ? JSON.stringify(spec) : 'null';
  }, [schemaReady, spec]);

  const safeZone = useMemo(() => computeSafeZoneBox(1080, 1920), []);

  const selectedLogoAsset = useMemo(
    () => (spec.logo ? logoLibrary.find((a) => a.id === spec.logo?.assetId) ?? null : null),
    [logoLibrary, spec.logo],
  );

  async function handleLogoUpload(files: FileList | null) {
    const file = files?.[0];
    if (!file || !schemaReady) return;
    setUploadError(null);
    setUploadingLogo(true);
    try {
      const uploaded = await uploadStudioReferenceFile({
        file,
        label: file.name.replace(/\.[^.]+$/, '') || 'Brand Logo',
        role: 'logo',
        reusable: true,
      });
      setLogoLibrary((prev) => (prev.some((a) => a.id === uploaded.id) ? prev : [uploaded, ...prev]));
      onAssetUploaded?.(uploaded);
      setSpec((prev) => ({
        ...prev,
        enabled: true,
        logo: {
          assetId: uploaded.id,
          position: prev.logo?.position ?? 'bottom_center',
          widthPct: prev.logo?.widthPct ?? 18,
          opacity: prev.logo?.opacity ?? 0.92,
          timing: prev.logo?.timing ?? 'ending',
          endingSeconds: prev.logo?.endingSeconds ?? 2.5,
          fadeInSec: prev.logo?.fadeInSec ?? 0.35,
        },
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'upload_failed';
      setUploadError(msg === 'person_not_allowed' ? uploadPersonBlockedLabel : uploadFailedLabel);
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  }

  async function handleAudioUpload(files: FileList | null) {
    const file = files?.[0];
    if (!file || !schemaReady) return;
    setAudioUploadError(null);
    setUploadingAudio(true);
    try {
      const uploaded = await uploadStudioReferenceFile({
        file,
        label: file.name.replace(/\.[^.]+$/, '') || 'Template BGM',
        role: 'audio',
        reusable: true,
      });
      if (uploaded.kind !== 'audio') {
        throw new Error('bad_file');
      }
      setAudioLibrary((prev) => (prev.some((a) => a.id === uploaded.id) ? prev : [uploaded, ...prev]));
      onAssetUploaded?.(uploaded);
      setSpec((prev) => ({
        ...prev,
        enabled: true,
        audio: {
          assetId: uploaded.id,
          mode: prev.audio?.mode ?? 'replace',
          volume: prev.audio?.volume ?? 1,
          originalVolume: prev.audio?.originalVolume ?? 0.25,
          startSec: prev.audio?.startSec ?? 0,
          fadeOutSec: prev.audio?.fadeOutSec ?? 0.8,
        },
      }));
    } catch {
      setAudioUploadError(uploadFailedLabel);
    } finally {
      setUploadingAudio(false);
      if (audioInputRef.current) audioInputRef.current.value = '';
    }
  }

  function addSubtitleCue() {
    const nextIdx = spec.subtitles.length + 1;
    const prevEnd = spec.subtitles[spec.subtitles.length - 1]?.endSec ?? 0;
    const startSec = Number(prevEnd.toFixed(1));
    const endSec = Number((startSec + 2.5).toFixed(1));
    const cue: PostProcessSubtitleItem = {
      id: `sub-${nextIdx}`,
      text: '',
      startSec,
      endSec,
      position: 'safe_bottom',
      style: 'clean_sans',
      animation: 'fade',
    };
    setSpec((prev) => ({ ...prev, enabled: true, subtitles: [...prev.subtitles, cue] }));
  }

  function updateSubtitle(idx: number, patch: Partial<PostProcessSubtitleItem>) {
    setSpec((prev) => ({
      ...prev,
      subtitles: prev.subtitles.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    }));
  }

  function removeSubtitle(idx: number) {
    setSpec((prev) => ({
      ...prev,
      subtitles: prev.subtitles.filter((_, i) => i !== idx),
    }));
  }

  // Compute safe-zone CSS percentages for the 9:16 mini preview
  const safeLeftPct = (safeZone.left / 1080) * 100;
  const safeTopPct = (safeZone.top / 1920) * 100;
  const safeWidthPct = (safeZone.safeWidth / 1080) * 100;
  const safeHeightPct = (safeZone.safeHeight / 1920) * 100;

  return (
    <section
      data-post-process-panel
      className="flex flex-col gap-3 rounded-[10px] border border-hairline bg-[var(--surface)]/40 p-3.5"
    >
      <input type="hidden" name="postProcessSpecJson" value={serialized} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-label text-eyebrow uppercase">{labels.heading}</h3>
          <p className="mt-0.5 text-[11.5px] opacity-75">{labels.subheading}</p>
        </div>
        <label className="flex items-center gap-2 font-mono text-[11.5px] font-medium">
          <input
            type="checkbox"
            checked={spec.enabled}
            disabled={!schemaReady}
            onChange={(ev) => setSpec((prev) => ({ ...prev, enabled: ev.target.checked }))}
            className="h-3.5 w-3.5"
            style={{ accentColor: 'var(--accent)' }}
          />
          {labels.enableToggle}
        </label>
      </div>

      {!schemaReady && (
        <p className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 font-mono text-[11px] text-amber-700">
          {labels.schemaMissing}
        </p>
      )}

      {spec.enabled && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_170px]">
          <div className="flex flex-col gap-4">
            {/* Renderer, letterbox & audio loudness */}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-[11.5px]">
                <span className="font-mono text-[11px] opacity-75">{labels.rendererLabel}</span>
                <select
                  value={spec.renderer}
                  onChange={(ev) =>
                    setSpec((prev) => ({
                      ...prev,
                      renderer: ev.target.value === 'hyperframes' ? 'hyperframes' : 'ffmpeg',
                    }))
                  }
                  className="rounded border border-hairline bg-white px-2 py-1.5 text-[12px]"
                >
                  <option value="ffmpeg">{labels.rendererFfmpeg}</option>
                  <option value="hyperframes">{labels.rendererHyperframes}</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-[11.5px]">
                <span className="font-mono text-[11px] opacity-75">{labels.audioLoudness}</span>
                <select
                  value={spec.audioLoudness}
                  onChange={(ev) =>
                    setSpec((prev) => ({
                      ...prev,
                      audioLoudness: ev.target.value as PostProcessAudioLoudness,
                    }))
                  }
                  className="rounded border border-hairline bg-white px-2 py-1.5 text-[12px]"
                >
                  {POST_PROCESS_AUDIO_LOUDNESS.map((mode) => (
                    <option key={mode} value={mode}>
                      {labels.loudnessOptions[mode]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex items-center gap-2 text-[11.5px]">
              <input
                type="checkbox"
                checked={spec.letterboxBlack}
                onChange={(ev) => setSpec((prev) => ({ ...prev, letterboxBlack: ev.target.checked }))}
                className="h-3.5 w-3.5"
                style={{ accentColor: 'var(--accent)' }}
              />
              {labels.letterboxBlack}
            </label>

            {spec.renderer === 'hyperframes' && (
              <textarea
                value={spec.motionTemplateHtml ?? ''}
                onChange={(ev) =>
                  setSpec((prev) => ({ ...prev, motionTemplateHtml: ev.target.value || null }))
                }
                rows={4}
                placeholder="<div style='width:1080px;height:1920px;...'>...</div>"
                className="w-full rounded border border-hairline bg-white p-2 font-mono text-[11px]"
              />
            )}

            {/* Logo PNG overlay */}
            <div className="flex flex-col gap-2.5 rounded-[8px] border border-hairline bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase">{labels.logoHeading}</span>
                <div className="flex items-center gap-2">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/webp"
                    className="sr-only"
                    onChange={(ev) => void handleLogoUpload(ev.target.files)}
                  />
                  <button
                    type="button"
                    disabled={!schemaReady || uploadingLogo}
                    onClick={() => logoInputRef.current?.click()}
                    className="admin-btn px-2.5 py-1 text-[11px]"
                  >
                    {uploadingLogo ? labels.logoUploading : labels.logoUpload}
                  </button>
                </div>
              </div>

              {uploadError && <p className="admin-text-danger font-mono text-[11px]">{uploadError}</p>}

              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[11px]">
                  <span className="opacity-70">{labels.logoSelect}</span>
                  <select
                    value={spec.logo?.assetId ?? ''}
                    onChange={(ev) => {
                      const assetId = ev.target.value;
                      if (!assetId) {
                        setSpec((prev) => ({ ...prev, logo: null }));
                      } else {
                        setSpec((prev) => ({
                          ...prev,
                          logo: {
                            assetId,
                            position: prev.logo?.position ?? 'bottom_center',
                            widthPct: prev.logo?.widthPct ?? 18,
                            opacity: prev.logo?.opacity ?? 0.92,
                            timing: prev.logo?.timing ?? 'ending',
                            endingSeconds: prev.logo?.endingSeconds ?? 2.5,
                            fadeInSec: prev.logo?.fadeInSec ?? 0.35,
                          },
                        }));
                      }
                    }}
                    className="rounded border border-hairline bg-transparent px-2 py-1 text-[11.5px]"
                  >
                    <option value="">{labels.logoNone}</option>
                    {logoLibrary.map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.role === 'logo' ? `[LOGO] ${asset.label}` : asset.label}
                      </option>
                    ))}
                  </select>
                </label>

                {spec.logo && (
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="opacity-70">{labels.logoPosition}</span>
                    <select
                      value={spec.logo.position}
                      onChange={(ev) =>
                        setSpec((prev) =>
                          prev.logo
                            ? {
                                ...prev,
                                logo: { ...prev.logo, position: ev.target.value as PostProcessLogoPosition },
                              }
                            : prev,
                        )
                      }
                      className="rounded border border-hairline bg-transparent px-2 py-1 text-[11.5px]"
                    >
                      {POST_PROCESS_LOGO_POSITIONS.map((pos) => (
                        <option key={pos} value={pos}>
                          {labels.logoPositions[pos]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {spec.logo && (
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="opacity-70">{labels.logoWidthPct}</span>
                    <input
                      type="number"
                      min={6}
                      max={45}
                      step={1}
                      value={spec.logo.widthPct}
                      onChange={(ev) =>
                        setSpec((prev) =>
                          prev.logo
                            ? {
                                ...prev,
                                logo: { ...prev.logo, widthPct: clampNum(Number(ev.target.value), 6, 45, 18) },
                              }
                            : prev,
                        )
                      }
                      className="rounded border border-hairline px-2 py-1 text-[11.5px]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="opacity-70">{labels.logoOpacity}</span>
                    <input
                      type="number"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={spec.logo.opacity}
                      onChange={(ev) =>
                        setSpec((prev) =>
                          prev.logo
                            ? {
                                ...prev,
                                logo: { ...prev.logo, opacity: clampNum(Number(ev.target.value), 0.1, 1, 0.92) },
                              }
                            : prev,
                        )
                      }
                      className="rounded border border-hairline px-2 py-1 text-[11.5px]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="opacity-70">{labels.logoTiming}</span>
                    <select
                      value={spec.logo.timing}
                      onChange={(ev) =>
                        setSpec((prev) =>
                          prev.logo
                            ? {
                                ...prev,
                                logo: { ...prev.logo, timing: ev.target.value as PostProcessLogoTiming },
                              }
                            : prev,
                        )
                      }
                      className="rounded border border-hairline bg-transparent px-2 py-1 text-[11.5px]"
                    >
                      {POST_PROCESS_LOGO_TIMINGS.map((timing) => (
                        <option key={timing} value={timing}>
                          {labels.logoTimings[timing]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {spec.logo && spec.logo.timing === 'custom' && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="opacity-70">{labels.subtitleStartSec}</span>
                    <input
                      type="number"
                      min={0}
                      max={120}
                      step={0.1}
                      value={spec.logo.startSec ?? 0}
                      onChange={(ev) =>
                        setSpec((prev) =>
                          prev.logo
                            ? {
                                ...prev,
                                logo: { ...prev.logo, startSec: clampNum(Number(ev.target.value), 0, 120, 0) },
                              }
                            : prev,
                        )
                      }
                      className="rounded border border-hairline px-2 py-1 text-[11.5px]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="opacity-70">{labels.subtitleEndSec}</span>
                    <input
                      type="number"
                      min={0.1}
                      max={120}
                      step={0.1}
                      value={spec.logo.endSec ?? 3}
                      onChange={(ev) =>
                        setSpec((prev) =>
                          prev.logo
                            ? {
                                ...prev,
                                logo: { ...prev.logo, endSec: clampNum(Number(ev.target.value), 0.1, 120, 3) },
                              }
                            : prev,
                        )
                      }
                      className="rounded border border-hairline px-2 py-1 text-[11.5px]"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* External BGM / Audio post-attach */}
            <div className="flex flex-col gap-2.5 rounded-[8px] border border-hairline bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-[11px] font-semibold uppercase">{labels.audioHeading}</span>
                  <p className="mt-0.5 text-[11px] opacity-65">{labels.audioHint}</p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept="audio/mpeg,audio/wav,audio/mp4,audio/aac,.mp3,.wav,.m4a,.aac"
                    className="sr-only"
                    onChange={(ev) => void handleAudioUpload(ev.target.files)}
                  />
                  <button
                    type="button"
                    disabled={!schemaReady || uploadingAudio}
                    onClick={() => audioInputRef.current?.click()}
                    className="admin-btn px-2.5 py-1 text-[11px]"
                  >
                    {uploadingAudio ? labels.audioUploading : labels.audioUpload}
                  </button>
                </div>
              </div>

              {audioUploadError && <p className="admin-text-danger font-mono text-[11px]">{audioUploadError}</p>}

              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[11px]">
                  <span className="opacity-70">{labels.audioSelect}</span>
                  <select
                    value={spec.audio?.assetId ?? ''}
                    onChange={(ev) => {
                      const assetId = ev.target.value;
                      if (!assetId) {
                        setSpec((prev) => ({ ...prev, audio: null }));
                      } else {
                        setSpec((prev) => ({
                          ...prev,
                          enabled: true,
                          audio: {
                            assetId,
                            mode: prev.audio?.mode ?? 'replace',
                            volume: prev.audio?.volume ?? 1,
                            originalVolume: prev.audio?.originalVolume ?? 0.25,
                            startSec: prev.audio?.startSec ?? 0,
                            fadeOutSec: prev.audio?.fadeOutSec ?? 0.8,
                          },
                        }));
                      }
                    }}
                    className="rounded border border-hairline bg-transparent px-2 py-1 text-[11.5px]"
                  >
                    <option value="">{labels.audioNone}</option>
                    {audioLibrary.map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.label}{asset.durationSeconds ? ` (${Math.round(asset.durationSeconds)}s)` : ''}
                      </option>
                    ))}
                  </select>
                </label>

                {spec.audio && (
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="opacity-70">{labels.audioMode}</span>
                    <select
                      value={spec.audio.mode}
                      onChange={(ev) =>
                        setSpec((prev) =>
                          prev.audio
                            ? {
                                ...prev,
                                audio: { ...prev.audio, mode: ev.target.value as PostProcessAudioMode },
                              }
                            : prev,
                        )
                      }
                      className="rounded border border-hairline bg-transparent px-2 py-1 text-[11.5px]"
                    >
                      {POST_PROCESS_AUDIO_MODES.map((m) => (
                        <option key={m} value={m}>
                          {labels.audioModes[m]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {spec.audio && (
                <div className="grid gap-2.5 sm:grid-cols-4">
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="opacity-70">{labels.audioVolume}</span>
                    <input
                      type="number"
                      min={0.05}
                      max={1.5}
                      step={0.05}
                      value={spec.audio.volume}
                      onChange={(ev) =>
                        setSpec((prev) =>
                          prev.audio
                            ? {
                                ...prev,
                                audio: { ...prev.audio, volume: clampNum(Number(ev.target.value), 0.05, 1.5, 1) },
                              }
                            : prev,
                        )
                      }
                      className="rounded border border-hairline px-2 py-1 text-[11.5px]"
                    />
                  </label>
                  {spec.audio.mode === 'mix' && (
                    <label className="flex flex-col gap-1 text-[11px]">
                      <span className="opacity-70">{labels.audioOriginalVolume}</span>
                      <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={spec.audio.originalVolume}
                        onChange={(ev) =>
                          setSpec((prev) =>
                            prev.audio
                              ? {
                                  ...prev,
                                  audio: {
                                    ...prev.audio,
                                    originalVolume: clampNum(Number(ev.target.value), 0, 1, 0.25),
                                  },
                                }
                              : prev,
                          )
                        }
                        className="rounded border border-hairline px-2 py-1 text-[11.5px]"
                      />
                    </label>
                  )}
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="opacity-70">{labels.audioStartSec}</span>
                    <input
                      type="number"
                      min={0}
                      max={120}
                      step={0.5}
                      value={spec.audio.startSec}
                      onChange={(ev) =>
                        setSpec((prev) =>
                          prev.audio
                            ? {
                                ...prev,
                                audio: { ...prev.audio, startSec: clampNum(Number(ev.target.value), 0, 120, 0) },
                              }
                            : prev,
                        )
                      }
                      className="rounded border border-hairline px-2 py-1 text-[11.5px]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="opacity-70">{labels.audioFadeOutSec}</span>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      step={0.2}
                      value={spec.audio.fadeOutSec}
                      onChange={(ev) =>
                        setSpec((prev) =>
                          prev.audio
                            ? {
                                ...prev,
                                audio: { ...prev.audio, fadeOutSec: clampNum(Number(ev.target.value), 0, 5, 0) },
                              }
                            : prev,
                        )
                      }
                      className="rounded border border-hairline px-2 py-1 text-[11.5px]"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Subtitles */}
            <div className="flex flex-col gap-2.5 rounded-[8px] border border-hairline bg-white p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase">{labels.subtitlesHeading}</span>
                <button
                  type="button"
                  onClick={addSubtitleCue}
                  className="admin-btn px-2.5 py-1 text-[11px]"
                >
                  {labels.addSubtitle}
                </button>
              </div>
              {spec.subtitles.length === 0 ? (
                <p className="text-[11.5px] opacity-65">{labels.subtitleEmpty}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {spec.subtitles.map((sub, idx) => (
                    <li
                      key={`${sub.id}-${idx}`}
                      className="flex flex-col gap-2 rounded border border-hairline p-2 text-[11.5px]"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={sub.text}
                          placeholder={labels.subtitleTextPlaceholder}
                          onChange={(ev) => updateSubtitle(idx, { text: ev.target.value })}
                          className="min-w-0 flex-1 rounded border border-hairline px-2 py-1 text-[12px]"
                        />
                        <button
                          type="button"
                          onClick={() => removeSubtitle(idx)}
                          className="admin-btn px-2 py-1 text-[11px]"
                        >
                          {labels.removeSubtitle}
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.subtitleStartSec}</span>
                          <input
                            type="number"
                            min={0}
                            max={120}
                            step={0.1}
                            value={sub.startSec}
                            onChange={(ev) =>
                              updateSubtitle(idx, { startSec: clampNum(Number(ev.target.value), 0, 120, 0) })
                            }
                            className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.subtitleEndSec}</span>
                          <input
                            type="number"
                            min={0.1}
                            max={120}
                            step={0.1}
                            value={sub.endSec}
                            onChange={(ev) =>
                              updateSubtitle(idx, { endSec: clampNum(Number(ev.target.value), 0.1, 120, 2.5) })
                            }
                            className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.subtitleStyle}</span>
                          <select
                            value={sub.style}
                            onChange={(ev) =>
                              updateSubtitle(idx, { style: ev.target.value as PostProcessSubtitleStyle })
                            }
                            className="rounded border border-hairline bg-transparent px-1.5 py-1 text-[11px]"
                          >
                            {POST_PROCESS_SUBTITLE_STYLES.map((st) => (
                              <option key={st} value={st}>
                                {labels.subtitleStyles[st]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.subtitlePosition}</span>
                          <select
                            value={sub.position}
                            onChange={(ev) =>
                              updateSubtitle(idx, { position: ev.target.value as PostProcessSubtitlePosition })
                            }
                            className="rounded border border-hairline bg-transparent px-1.5 py-1 text-[11px]"
                          >
                            {POST_PROCESS_SUBTITLE_POSITIONS.map((p) => (
                              <option key={p} value={p}>
                                {labels.subtitlePositions[p]}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* 9:16 Safe-Zone Mini Preview (#000000 OLED letterbox + emerald safe box) */}
          <div className="flex flex-col gap-1.5">
            <span className="font-mono text-[10.5px] opacity-75">{labels.safeZonePreviewTitle}</span>
            <div className="relative aspect-[9/16] w-full overflow-hidden rounded-[10px] border border-hairline bg-black">
              <div
                aria-hidden
                className="pointer-events-none absolute border border-dashed border-emerald-400/75 bg-emerald-400/5"
                style={{
                  left: `${safeLeftPct}%`,
                  top: `${safeTopPct}%`,
                  width: `${safeWidthPct}%`,
                  height: `${safeHeightPct}%`,
                }}
              />
              {spec.logo && (
                <div
                  className="pointer-events-none absolute flex items-center justify-center rounded border border-white/40 bg-white/15 px-1.5 py-0.5 text-[9px] text-white"
                  style={{
                    width: `${spec.logo.widthPct}%`,
                    opacity: spec.logo.opacity,
                    left:
                      spec.logo.position === 'top_left' || spec.logo.position === 'bottom_left'
                        ? `${safeLeftPct + 2}%`
                        : spec.logo.position === 'top_right' || spec.logo.position === 'bottom_right'
                          ? `${safeLeftPct + safeWidthPct - spec.logo.widthPct - 2}%`
                          : `${50 - spec.logo.widthPct / 2}%`,
                    top:
                      spec.logo.position === 'top_left' || spec.logo.position === 'top_right'
                        ? `${safeTopPct + 2}%`
                        : spec.logo.position === 'center'
                          ? '46%'
                          : `${safeTopPct + safeHeightPct - 10}%`,
                  }}
                >
                  {selectedLogoAsset ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/admin/reference-assets/${selectedLogoAsset.id}/media`}
                      alt={selectedLogoAsset.label}
                      className="max-h-5 w-auto object-contain"
                    />
                  ) : (
                    <span>LOGO</span>
                  )}
                </div>
              )}
              {spec.subtitles[0]?.text && (
                <div
                  className="pointer-events-none absolute px-2 text-center text-[10px] font-semibold text-white drop-shadow"
                  style={{
                    left: `${safeLeftPct}%`,
                    width: `${safeWidthPct}%`,
                    top:
                      spec.subtitles[0].position === 'safe_top'
                        ? `${safeTopPct + 4}%`
                        : spec.subtitles[0].position === 'center'
                          ? '50%'
                          : `${safeTopPct + safeHeightPct - 16}%`,
                  }}
                >
                  {spec.subtitles[0].text}
                </div>
              )}
            </div>
            <p className="text-[10.5px] leading-snug opacity-65">{labels.safeZoneHint}</p>
          </div>
        </div>
      )}
    </section>
  );
}
