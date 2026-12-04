'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  POST_PROCESS_AUDIO_LOUDNESS,
  POST_PROCESS_AUDIO_MODES,
  POST_PROCESS_LOGO_POSITIONS,
  POST_PROCESS_LOGO_TIMINGS,
  POST_PROCESS_MAX_OVERLAYS,
  POST_PROCESS_MAX_SUBTITLES,
  POST_PROCESS_MAX_USER_INPUTS,
  POST_PROCESS_MAX_USER_INPUT_VALUE_CHARS,
  POST_PROCESS_OVERLAY_POSITIONS,
  POST_PROCESS_SUBTITLE_POSITIONS,
  POST_PROCESS_SUBTITLE_STYLES,
  computeSafeZoneBox,
  emptyPostProcessSpec,
  interpolatePostProcessText,
  resolveNormalizedAnchor,
  type PostProcessAudioLoudness,
  type PostProcessAudioMode,
  type PostProcessImageOverlay,
  type PostProcessLogoPosition,
  type PostProcessLogoTiming,
  type PostProcessOverlayPosition,
  type PostProcessSpec,
  type PostProcessSubtitleItem,
  type PostProcessSubtitlePosition,
  type PostProcessSubtitleStyle,
  type PostProcessUserInput,
} from '@/lib/renders/post-process-contract';
import type { StudioReferenceAsset } from '@/lib/renders/studio-reference-contract';
import type { Dictionary } from '@/lib/i18n/dictionaries';

type PostProcessLabels = Dictionary['admin']['postProcess'];

function clampNum(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function inferMime(file: File): string {
  const raw = file.type.split(';')[0]!.trim().toLowerCase();
  if (raw) return raw;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  return 'application/octet-stream';
}

function probeAudioDuration(file: File): Promise<number | null> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const el = document.createElement('audio');
    const url = URL.createObjectURL(file);
    let done = false;
    const finish = (sec: number | null) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      resolve(sec);
    };
    const timer = setTimeout(() => finish(null), 4000);
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      clearTimeout(timer);
      finish(Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration * 100) / 100 : null);
    };
    el.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
    el.src = url;
  });
}

function putSignedFile(url: string, file: File, mime: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.setRequestHeader('Content-Type', mime);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`PUT ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('network_error'));
    xhr.send(file);
  });
}

async function uploadAdminReferenceAsset(
  file: File,
  opts: { kind: 'image' | 'audio'; role: 'logo' | 'prop' | 'audio'; reusable: boolean },
): Promise<StudioReferenceAsset> {
  const mime = inferMime(file);
  const label = file.name.replace(/\.[^.]+$/, '') || (opts.kind === 'audio' ? 'Audio Track' : 'Overlay PNG');
  const durationSeconds = opts.kind === 'audio' ? await probeAudioDuration(file) : null;

  if (file.size <= 3_800_000) {
    const fd = new FormData();
    fd.set('file', file);
    fd.set('label', label);
    fd.set('role', opts.role);
    fd.set('reusable', opts.reusable ? 'true' : 'false');
    if (durationSeconds !== null) fd.set('durationSeconds', String(durationSeconds));
    const res = await fetch('/api/admin/reference-assets', { method: 'POST', body: fd });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      asset?: StudioReferenceAsset;
      error?: string;
    };
    if (!res.ok || !json.ok || !json.asset) {
      throw new Error(json.error ?? 'upload_failed');
    }
    return json.asset;
  }

  const presignRes = await fetch('/api/admin/reference-assets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'presign', mime, bytes: file.size }),
  });
  const presignJson = (await presignRes.json().catch(() => ({}))) as {
    ok?: boolean;
    direct?: boolean;
    assetId?: string;
    storageKey?: string;
    uploadUrl?: string | null;
    error?: string;
  };
  if (!presignRes.ok || !presignJson.ok || !presignJson.assetId || !presignJson.storageKey) {
    throw new Error(presignJson.error ?? 'presign_failed');
  }
  if (!presignJson.direct || !presignJson.uploadUrl) {
    const fd = new FormData();
    fd.set('file', file);
    fd.set('label', label);
    fd.set('role', opts.role);
    fd.set('reusable', opts.reusable ? 'true' : 'false');
    if (durationSeconds !== null) fd.set('durationSeconds', String(durationSeconds));
    const res = await fetch('/api/admin/reference-assets', { method: 'POST', body: fd });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      asset?: StudioReferenceAsset;
      error?: string;
    };
    if (!res.ok || !json.ok || !json.asset) {
      throw new Error(json.error ?? 'upload_failed');
    }
    return json.asset;
  }

  await putSignedFile(presignJson.uploadUrl, file, mime);
  const doneRes = await fetch('/api/admin/reference-assets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'complete',
      assetId: presignJson.assetId,
      storageKey: presignJson.storageKey,
      label,
      role: opts.role,
      reusable: opts.reusable,
      durationSeconds,
    }),
  });
  const doneJson = (await doneRes.json().catch(() => ({}))) as {
    ok?: boolean;
    asset?: StudioReferenceAsset;
    error?: string;
  };
  if (!doneRes.ok || !doneJson.ok || !doneJson.asset) {
    throw new Error(doneJson.error ?? 'complete_failed');
  }
  return doneJson.asset;
}

export function TemplatePostProcess({
  initialSpec,
  reusableAssets,
  schemaReady,
  labels,
  uploadPersonBlockedLabel,
  uploadFailedLabel,
}: {
  initialSpec: PostProcessSpec | null;
  reusableAssets: readonly StudioReferenceAsset[];
  schemaReady: boolean;
  labels: PostProcessLabels;
  uploadPersonBlockedLabel: string;
  uploadFailedLabel: string;
}) {
  const logoInputRef = useRef<HTMLInputElement>(null);
  const overlayInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

  const [spec, setSpec] = useState<PostProcessSpec>(() => ({
    ...emptyPostProcessSpec(),
    ...(initialSpec ?? {}),
  }));
  const [imageLibrary, setImageLibrary] = useState<StudioReferenceAsset[]>(() =>
    reusableAssets.filter((a) => a.kind === 'image'),
  );
  const [audioLibrary, setAudioLibrary] = useState<StudioReferenceAsset[]>(() =>
    reusableAssets.filter((a) => a.kind === 'audio'),
  );
  const [uploadingKind, setUploadingKind] = useState<'logo' | 'overlay' | 'audio' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [activeSubtitleIdx, setActiveSubtitleIdx] = useState<number>(0);

  useEffect(() => {
    const onApply = (ev: Event) => {
      const custom = ev as CustomEvent<{ spec?: PostProcessSpec | null }>;
      if (custom.detail && 'spec' in custom.detail) {
        setSpec(custom.detail.spec ? { ...emptyPostProcessSpec(), ...custom.detail.spec } : emptyPostProcessSpec());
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
    () => (spec.logo ? imageLibrary.find((a) => a.id === spec.logo?.assetId) ?? null : null),
    [imageLibrary, spec.logo],
  );

  const previewVars = useMemo(() => {
    const map: Record<string, string> = {};
    for (const u of spec.userInputs ?? []) {
      map[u.key] = u.defaultValue || u.placeholderKo || u.placeholderEn || `{${u.key}}`;
    }
    return map;
  }, [spec.userInputs]);

  function addUniqueAsset<T extends StudioReferenceAsset>(prev: T[], uploaded: T): T[] {
    return prev.some((a) => a.id === uploaded.id) ? prev : [uploaded, ...prev];
  }

  async function handleLogoUpload(files: FileList | null) {
    const file = files?.[0];
    if (!file || !schemaReady) return;
    setUploadError(null);
    setUploadingKind('logo');
    try {
      const uploaded = await uploadAdminReferenceAsset(file, { kind: 'image', role: 'logo', reusable: true });
      setImageLibrary((prev) => addUniqueAsset(prev, uploaded));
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
      setUploadingKind(null);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  }

  async function handleOverlayUpload(files: FileList | null) {
    if (!files || files.length === 0 || !schemaReady) return;
    setUploadError(null);
    setUploadingKind('overlay');
    try {
      const created: PostProcessImageOverlay[] = [];
      for (const file of Array.from(files)) {
        const uploaded = await uploadAdminReferenceAsset(file, { kind: 'image', role: 'prop', reusable: false });
        setImageLibrary((prev) => addUniqueAsset(prev, uploaded));
        const nextNum = (spec.overlays?.length ?? 0) + created.length + 1;
        created.push({
          id: `ov-${nextNum}`,
          assetId: uploaded.id,
          position: 'full_frame',
          widthPct: 100,
          opacity: 1,
          timing: 'custom',
          endingSeconds: 2.5,
          startSec: 0,
          endSec: 15,
          fadeInSec: 0,
        });
      }
      if (created.length > 0) {
        setSpec((prev) => ({
          ...prev,
          enabled: true,
          overlays: [...(prev.overlays ?? []), ...created].slice(0, POST_PROCESS_MAX_OVERLAYS),
        }));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'upload_failed';
      setUploadError(msg === 'person_not_allowed' ? uploadPersonBlockedLabel : uploadFailedLabel);
    } finally {
      setUploadingKind(null);
      if (overlayInputRef.current) overlayInputRef.current.value = '';
    }
  }

  async function handleAudioUpload(files: FileList | null) {
    const file = files?.[0];
    if (!file || !schemaReady) return;
    setUploadError(null);
    setUploadingKind('audio');
    try {
      const uploaded = await uploadAdminReferenceAsset(file, { kind: 'audio', role: 'audio', reusable: false });
      setAudioLibrary((prev) => addUniqueAsset(prev, uploaded));
      setSpec((prev) => ({
        ...prev,
        enabled: true,
        audio: {
          assetId: uploaded.id,
          mode: prev.audio?.mode ?? 'replace',
          volume: prev.audio?.volume ?? 1,
          sourceVolume: prev.audio?.sourceVolume ?? 0.35,
          startSec: prev.audio?.startSec ?? 0,
        },
      }));
    } catch {
      setUploadError(uploadFailedLabel);
    } finally {
      setUploadingKind(null);
      if (audioInputRef.current) audioInputRef.current.value = '';
    }
  }

  function addOverlayRow() {
    if ((spec.overlays?.length ?? 0) >= POST_PROCESS_MAX_OVERLAYS) return;
    const defaultAsset = imageLibrary[0]?.id ?? '';
    const nextNum = (spec.overlays?.length ?? 0) + 1;
    const item: PostProcessImageOverlay = {
      id: `ov-${nextNum}`,
      assetId: defaultAsset,
      position: 'full_frame',
      widthPct: 100,
      opacity: 1,
      timing: 'custom',
      endingSeconds: 2.5,
      startSec: 0,
      endSec: 15,
      fadeInSec: 0,
    };
    setSpec((prev) => ({ ...prev, enabled: true, overlays: [...(prev.overlays ?? []), item] }));
  }

  function updateOverlay(idx: number, patch: Partial<PostProcessImageOverlay>) {
    setSpec((prev) => ({
      ...prev,
      overlays: (prev.overlays ?? []).map((ov, i) => (i === idx ? { ...ov, ...patch } : ov)),
    }));
  }

  function removeOverlay(idx: number) {
    setSpec((prev) => ({
      ...prev,
      overlays: (prev.overlays ?? []).filter((_, i) => i !== idx),
    }));
  }

  function addUserInputRow() {
    if ((spec.userInputs?.length ?? 0) >= POST_PROCESS_MAX_USER_INPUTS) return;
    const existingKeys = new Set((spec.userInputs ?? []).map((u) => u.key));
    let nextKey = existingKeys.has('participant_name') ? '' : 'participant_name';
    if (!nextKey) {
      let n = (spec.userInputs?.length ?? 0) + 1;
      while (existingKeys.has(`text_${n}`)) n += 1;
      nextKey = `text_${n}`;
    }
    const item: PostProcessUserInput = {
      key: nextKey,
      labelKo: nextKey === 'participant_name' ? '출연자 이름' : `문구 ${spec.userInputs.length + 1}`,
      labelEn: nextKey === 'participant_name' ? 'Your Name' : `Text ${spec.userInputs.length + 1}`,
      placeholderKo: nextKey === 'participant_name' ? '예: 김민수' : '',
      placeholderEn: nextKey === 'participant_name' ? 'e.g. Minsoo' : '',
      required: true,
      maxLength: 20,
    };
    setSpec((prev) => ({ ...prev, enabled: true, userInputs: [...(prev.userInputs ?? []), item] }));
  }

  function updateUserInput(idx: number, patch: Partial<PostProcessUserInput>) {
    setSpec((prev) => ({
      ...prev,
      userInputs: (prev.userInputs ?? []).map((u, i) => (i === idx ? { ...u, ...patch } : u)),
    }));
  }

  function removeUserInput(idx: number) {
    setSpec((prev) => ({
      ...prev,
      userInputs: (prev.userInputs ?? []).filter((_, i) => i !== idx),
    }));
  }

  function addSubtitleCue() {
    if (spec.subtitles.length >= POST_PROCESS_MAX_SUBTITLES) return;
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
    setActiveSubtitleIdx(spec.subtitles.length);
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
    setActiveSubtitleIdx((cur) => Math.max(0, Math.min(cur, spec.subtitles.length - 2)));
  }

  function insertVarToken(varKey: string) {
    if (spec.subtitles.length === 0) return;
    const targetIdx = activeSubtitleIdx < spec.subtitles.length ? activeSubtitleIdx : spec.subtitles.length - 1;
    const target = spec.subtitles[targetIdx];
    if (!target) return;
    const token = `{{${varKey}}}`;
    const nextText = target.text.trim().length > 0 ? `${target.text} ${token}` : token;
    updateSubtitle(targetIdx, { text: nextText });
  }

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

      {uploadError && <p className="font-mono text-[11px] text-accent">{uploadError}</p>}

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

            {/* Audio Track (Replace / Mix) */}
            <div className="flex flex-col gap-2.5 rounded-[8px] border border-hairline bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase">{labels.audioHeading}</span>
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
                    disabled={!schemaReady || uploadingKind !== null}
                    onClick={() => audioInputRef.current?.click()}
                    className="admin-btn px-2.5 py-1 text-[11px]"
                  >
                    {uploadingKind === 'audio' ? labels.audioUploading : labels.audioUpload}
                  </button>
                </div>
              </div>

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
                          audio: {
                            assetId,
                            mode: prev.audio?.mode ?? 'replace',
                            volume: prev.audio?.volume ?? 1,
                            sourceVolume: prev.audio?.sourceVolume ?? 0.35,
                            startSec: prev.audio?.startSec ?? 0,
                          },
                        }));
                      }
                    }}
                    className="rounded border border-hairline bg-transparent px-2 py-1 text-[11.5px]"
                  >
                    <option value="">{labels.audioNone}</option>
                    {audioLibrary.map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.label}
                        {asset.durationSeconds ? ` (${asset.durationSeconds}s)` : ''}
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
                            ? { ...prev, audio: { ...prev.audio, mode: ev.target.value as PostProcessAudioMode } }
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
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="opacity-70">{labels.audioVolume}</span>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      value={spec.audio.volume}
                      onChange={(ev) =>
                        setSpec((prev) =>
                          prev.audio
                            ? { ...prev, audio: { ...prev.audio, volume: clampNum(Number(ev.target.value), 0, 1, 1) } }
                            : prev,
                        )
                      }
                      className="rounded border border-hairline px-2 py-1 text-[11.5px]"
                    />
                  </label>
                  {spec.audio.mode === 'mix' && (
                    <label className="flex flex-col gap-1 text-[11px]">
                      <span className="opacity-70">{labels.audioSourceVolume}</span>
                      <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={spec.audio.sourceVolume}
                        onChange={(ev) =>
                          setSpec((prev) =>
                            prev.audio
                              ? {
                                  ...prev,
                                  audio: {
                                    ...prev.audio,
                                    sourceVolume: clampNum(Number(ev.target.value), 0, 1, 0.35),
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
                      max={600}
                      step={0.1}
                      value={spec.audio.startSec}
                      onChange={(ev) =>
                        setSpec((prev) =>
                          prev.audio
                            ? {
                                ...prev,
                                audio: { ...prev.audio, startSec: clampNum(Number(ev.target.value), 0, 600, 0) },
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

            {/* Multi-Image PNG Overlays */}
            <div className="flex flex-col gap-2.5 rounded-[8px] border border-hairline bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-[11px] font-semibold uppercase">{labels.overlaysHeading}</span>
                  <p className="mt-0.5 text-[11px] opacity-65">{labels.overlaysHint}</p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={overlayInputRef}
                    type="file"
                    multiple
                    accept="image/png,image/webp"
                    className="sr-only"
                    onChange={(ev) => void handleOverlayUpload(ev.target.files)}
                  />
                  <button
                    type="button"
                    disabled={!schemaReady || uploadingKind !== null}
                    onClick={() => overlayInputRef.current?.click()}
                    className="admin-btn px-2.5 py-1 text-[11px]"
                  >
                    {uploadingKind === 'overlay' ? labels.overlayUploading : labels.overlayUpload}
                  </button>
                  <button
                    type="button"
                    disabled={(spec.overlays?.length ?? 0) >= POST_PROCESS_MAX_OVERLAYS}
                    onClick={addOverlayRow}
                    className="admin-btn px-2.5 py-1 text-[11px]"
                  >
                    {labels.addOverlay}
                  </button>
                </div>
              </div>

              {(spec.overlays?.length ?? 0) === 0 ? (
                <p className="text-[11.5px] opacity-65">{labels.overlayEmpty}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {(spec.overlays ?? []).map((ov, idx) => (
                    <li
                      key={`${ov.id}-${idx}`}
                      className="flex flex-col gap-2 rounded border border-hairline p-2 text-[11px]"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10.5px] opacity-60">#{idx + 1}</span>
                        <select
                          value={ov.assetId}
                          onChange={(ev) => updateOverlay(idx, { assetId: ev.target.value })}
                          className="min-w-0 flex-1 rounded border border-hairline bg-transparent px-2 py-1 text-[11.5px]"
                        >
                          <option value="">{labels.overlaySelectNone}</option>
                          {imageLibrary.map((asset) => (
                            <option key={asset.id} value={asset.id}>
                              {asset.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => removeOverlay(idx)}
                          className="admin-btn px-2 py-1 text-[11px]"
                        >
                          {labels.removeOverlay}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.overlayPosition}</span>
                          <select
                            value={ov.position}
                            onChange={(ev) => {
                              const pos = ev.target.value as PostProcessOverlayPosition;
                              updateOverlay(idx, {
                                position: pos,
                                ...(pos === 'full_frame' ? { widthPct: 100 } : {}),
                              });
                            }}
                            className="rounded border border-hairline bg-transparent px-1.5 py-1 text-[11px]"
                          >
                            {POST_PROCESS_OVERLAY_POSITIONS.map((p) => (
                              <option key={p} value={p}>
                                {labels.overlayPositions[p]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.logoTiming}</span>
                          <select
                            value={ov.timing}
                            onChange={(ev) => updateOverlay(idx, { timing: ev.target.value as PostProcessLogoTiming })}
                            className="rounded border border-hairline bg-transparent px-1.5 py-1 text-[11px]"
                          >
                            {POST_PROCESS_LOGO_TIMINGS.map((timing) => (
                              <option key={timing} value={timing}>
                                {labels.logoTimings[timing]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.logoWidthPct}</span>
                          <input
                            type="number"
                            min={5}
                            max={100}
                            step={1}
                            value={ov.widthPct}
                            onChange={(ev) => updateOverlay(idx, { widthPct: clampNum(Number(ev.target.value), 5, 100, 100) })}
                            className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.logoOpacity}</span>
                          <input
                            type="number"
                            min={0.05}
                            max={1}
                            step={0.05}
                            value={ov.opacity}
                            onChange={(ev) => updateOverlay(idx, { opacity: clampNum(Number(ev.target.value), 0.05, 1, 1) })}
                            className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                          />
                        </label>
                      </div>

                      {ov.position === 'custom' && (
                        <div className="grid grid-cols-2 gap-2">
                          <label className="flex flex-col gap-0.5 text-[10.5px]">
                            <span className="opacity-70">{labels.overlayX}</span>
                            <input
                              type="number"
                              min={0}
                              max={1}
                              step={0.01}
                              value={ov.x ?? 0.5}
                              onChange={(ev) => updateOverlay(idx, { x: clampNum(Number(ev.target.value), 0, 1, 0.5) })}
                              className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5 text-[10.5px]">
                            <span className="opacity-70">{labels.overlayY}</span>
                            <input
                              type="number"
                              min={0}
                              max={1}
                              step={0.01}
                              value={ov.y ?? 0.5}
                              onChange={(ev) => updateOverlay(idx, { y: clampNum(Number(ev.target.value), 0, 1, 0.5) })}
                              className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                            />
                          </label>
                        </div>
                      )}

                      {ov.timing === 'custom' && (
                        <div className="grid grid-cols-2 gap-2">
                          <label className="flex flex-col gap-0.5 text-[10.5px]">
                            <span className="opacity-70">{labels.overlayStartSec}</span>
                            <input
                              type="number"
                              min={0}
                              max={120}
                              step={0.1}
                              value={ov.startSec ?? 0}
                              onChange={(ev) => updateOverlay(idx, { startSec: clampNum(Number(ev.target.value), 0, 120, 0) })}
                              className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5 text-[10.5px]">
                            <span className="opacity-70">{labels.overlayEndSec}</span>
                            <input
                              type="number"
                              min={0.1}
                              max={120}
                              step={0.1}
                              value={ov.endSec ?? 15}
                              onChange={(ev) => updateOverlay(idx, { endSec: clampNum(Number(ev.target.value), 0.1, 120, 15) })}
                              className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                            />
                          </label>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Customer Input Fields (Subtitle Variable Substitution) */}
            <div className="flex flex-col gap-2.5 rounded-[8px] border border-hairline bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-[11px] font-semibold uppercase">{labels.userInputsHeading}</span>
                  <p className="mt-0.5 text-[11px] opacity-65">{labels.userInputsHint}</p>
                </div>
                <button
                  type="button"
                  disabled={(spec.userInputs?.length ?? 0) >= POST_PROCESS_MAX_USER_INPUTS}
                  onClick={addUserInputRow}
                  className="admin-btn px-2.5 py-1 text-[11px]"
                >
                  {labels.addUserInput}
                </button>
              </div>

              {(spec.userInputs?.length ?? 0) === 0 ? (
                <p className="text-[11.5px] opacity-65">{labels.userInputEmpty}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {(spec.userInputs ?? []).map((input, idx) => (
                    <li
                      key={idx}
                      className="flex flex-col gap-2 rounded border border-hairline p-2 text-[11px]"
                    >
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.userInputKey}</span>
                          <input
                            type="text"
                            value={input.key}
                            onChange={(ev) =>
                              updateUserInput(idx, {
                                key: ev.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24),
                              })
                            }
                            className="rounded border border-hairline px-1.5 py-1 font-mono text-[11px]"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.userInputLabelKo}</span>
                          <input
                            type="text"
                            value={input.labelKo}
                            onChange={(ev) => updateUserInput(idx, { labelKo: ev.target.value })}
                            className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.userInputLabelEn}</span>
                          <input
                            type="text"
                            value={input.labelEn}
                            onChange={(ev) => updateUserInput(idx, { labelEn: ev.target.value })}
                            className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                          />
                        </label>
                        <div className="flex items-end justify-between gap-2">
                          <label className="flex items-center gap-1.5 text-[10.5px]">
                            <input
                              type="checkbox"
                              checked={input.required}
                              onChange={(ev) => updateUserInput(idx, { required: ev.target.checked })}
                              className="h-3.5 w-3.5"
                              style={{ accentColor: 'var(--accent)' }}
                            />
                            <span>{labels.userInputRequired}</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => removeUserInput(idx)}
                            className="admin-btn px-2 py-1 text-[11px]"
                          >
                            {labels.removeUserInput}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.userInputPlaceholderKo}</span>
                          <input
                            type="text"
                            value={input.placeholderKo ?? ''}
                            onChange={(ev) =>
                              updateUserInput(idx, { placeholderKo: ev.target.value || undefined })
                            }
                            className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.userInputPlaceholderEn}</span>
                          <input
                            type="text"
                            value={input.placeholderEn ?? ''}
                            onChange={(ev) =>
                              updateUserInput(idx, { placeholderEn: ev.target.value || undefined })
                            }
                            className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.userInputDefaultValue}</span>
                          <input
                            type="text"
                            value={input.defaultValue ?? ''}
                            onChange={(ev) =>
                              updateUserInput(idx, { defaultValue: ev.target.value || undefined })
                            }
                            className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.userInputMaxLength}</span>
                          <input
                            type="number"
                            min={1}
                            max={POST_PROCESS_MAX_USER_INPUT_VALUE_CHARS}
                            value={input.maxLength}
                            onChange={(ev) =>
                              updateUserInput(idx, {
                                maxLength: clampNum(
                                  Number(ev.target.value),
                                  1,
                                  POST_PROCESS_MAX_USER_INPUT_VALUE_CHARS,
                                  20,
                                ),
                              })
                            }
                            className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                          />
                        </label>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Subtitles */}
            <div className="flex flex-col gap-2.5 rounded-[8px] border border-hairline bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase">{labels.subtitlesHeading}</span>
                <button
                  type="button"
                  disabled={spec.subtitles.length >= POST_PROCESS_MAX_SUBTITLES}
                  onClick={addSubtitleCue}
                  className="admin-btn px-2.5 py-1 text-[11px]"
                >
                  {labels.addSubtitle}
                </button>
              </div>
              {(spec.userInputs?.length ?? 0) > 0 && spec.subtitles.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                  <span className="opacity-70">{labels.insertVariableHint}</span>
                  {(spec.userInputs ?? []).map((u) => (
                    <button
                      key={u.key}
                      type="button"
                      onClick={() => insertVarToken(u.key)}
                      className="rounded border border-hairline bg-[var(--surface)] px-2 py-0.5 font-mono text-[10.5px] hover:border-black"
                    >
                      {`{{${u.key}}}`}
                    </button>
                  ))}
                </div>
              )}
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
                          onFocus={() => setActiveSubtitleIdx(idx)}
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

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {sub.position === 'custom' && (
                          <>
                            <label className="flex flex-col gap-0.5 text-[10.5px]">
                              <span className="opacity-70">{labels.subtitleX}</span>
                              <input
                                type="number"
                                min={0}
                                max={1}
                                step={0.01}
                                value={sub.x ?? 0.5}
                                onChange={(ev) => updateSubtitle(idx, { x: clampNum(Number(ev.target.value), 0, 1, 0.5) })}
                                className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                              />
                            </label>
                            <label className="flex flex-col gap-0.5 text-[10.5px]">
                              <span className="opacity-70">{labels.subtitleY}</span>
                              <input
                                type="number"
                                min={0}
                                max={1}
                                step={0.01}
                                value={sub.y ?? 0.7}
                                onChange={(ev) => updateSubtitle(idx, { y: clampNum(Number(ev.target.value), 0, 1, 0.7) })}
                                className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                              />
                            </label>
                          </>
                        )}
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.subtitleFontSize}</span>
                          <input
                            type="number"
                            min={18}
                            max={160}
                            step={1}
                            value={sub.fontSize ?? ''}
                            placeholder="44"
                            onChange={(ev) =>
                              updateSubtitle(idx, {
                                fontSize: ev.target.value ? clampNum(Number(ev.target.value), 18, 160, 44) : undefined,
                              })
                            }
                            className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.subtitleColor}</span>
                          <input
                            type="text"
                            value={sub.color ?? ''}
                            placeholder="#FFFFFF"
                            onChange={(ev) =>
                              updateSubtitle(idx, {
                                color: /^#[0-9a-fA-F]{6}$/.test(ev.target.value)
                                  ? ev.target.value
                                  : ev.target.value === ''
                                    ? undefined
                                    : sub.color,
                              })
                            }
                            className="rounded border border-hairline px-1.5 py-1 font-mono text-[11px]"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.subtitleBgColor}</span>
                          <input
                            type="text"
                            value={sub.backgroundColor ?? ''}
                            placeholder="#09090B"
                            onChange={(ev) =>
                              updateSubtitle(idx, {
                                backgroundColor: /^#[0-9a-fA-F]{6}$/.test(ev.target.value)
                                  ? ev.target.value
                                  : ev.target.value === ''
                                    ? undefined
                                    : sub.backgroundColor,
                              })
                            }
                            className="rounded border border-hairline px-1.5 py-1 font-mono text-[11px]"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-[10.5px]">
                          <span className="opacity-70">{labels.subtitleWidthPct}</span>
                          <input
                            type="number"
                            min={10}
                            max={95}
                            step={1}
                            value={sub.widthPct ?? ''}
                            placeholder="76"
                            onChange={(ev) =>
                              updateSubtitle(idx, {
                                widthPct: ev.target.value ? clampNum(Number(ev.target.value), 10, 95, 76) : undefined,
                              })
                            }
                            className="rounded border border-hairline px-1.5 py-1 text-[11px]"
                          />
                        </label>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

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
                    disabled={!schemaReady || uploadingKind !== null}
                    onClick={() => logoInputRef.current?.click()}
                    className="admin-btn px-2.5 py-1 text-[11px]"
                  >
                    {uploadingKind === 'logo' ? labels.logoUploading : labels.logoUpload}
                  </button>
                </div>
              </div>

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
                    {imageLibrary.map((asset) => (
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
              {(spec.overlays ?? []).map((ov, idx) => {
                const asset = imageLibrary.find((a) => a.id === ov.assetId);
                if (!asset) return null;
                if (ov.position === 'full_frame') {
                  return (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={`${ov.id}-${idx}`}
                      src={`/api/admin/reference-assets/${asset.id}/media`}
                      alt={asset.label}
                      className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                      style={{ opacity: ov.opacity }}
                    />
                  );
                }
                const anchor = resolveNormalizedAnchor(ov.position, 1080, 1920, ov.widthPct, ov.x, ov.y);
                return (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={`${ov.id}-${idx}`}
                    src={`/api/admin/reference-assets/${asset.id}/media`}
                    alt={asset.label}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 object-contain"
                    style={{
                      left: `${anchor.x * 100}%`,
                      top: `${anchor.y * 100}%`,
                      width: `${ov.widthPct}%`,
                      opacity: ov.opacity,
                    }}
                  />
                );
              })}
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
              {spec.subtitles.map((sub, idx) => {
                const text = interpolatePostProcessText(sub.text, spec.userInputs ?? [], previewVars);
                if (!text) return null;
                const yPct =
                  sub.position === 'custom'
                    ? (sub.y ?? 0.7) * 100
                    : sub.position === 'safe_top'
                      ? safeTopPct + 4
                      : sub.position === 'center'
                        ? 50
                        : 70;
                const xPct = sub.position === 'custom' ? (sub.x ?? 0.5) * 100 : 50;
                return (
                  <div
                    key={`${sub.id}-${idx}`}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 px-2 text-center text-[10px] font-semibold drop-shadow"
                    style={{
                      left: `${xPct}%`,
                      top: `${yPct}%`,
                      width: `${sub.widthPct ?? safeWidthPct}%`,
                      color: sub.color ?? '#FFFFFF',
                      ...(sub.backgroundColor ? { backgroundColor: sub.backgroundColor, borderRadius: '4px', padding: '1px 4px' } : {}),
                    }}
                  >
                    {text}
                  </div>
                );
              })}
            </div>
            <p className="text-[10.5px] leading-snug opacity-65">{labels.safeZoneHint}</p>
          </div>
        </div>
      )}
    </section>
  );
}
