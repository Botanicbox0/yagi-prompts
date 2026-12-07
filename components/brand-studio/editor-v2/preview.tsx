'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { fill } from '@/components/brand-studio/copy';
import { materialBySrc } from '@/lib/brand-studio/editor-v2/fixture';
import { cssFilterForColorGrade } from '@/lib/brand-studio/compose/color-grade';
import { activeColorGradeForFrame, toColorGradeSpec } from '@/lib/brand-studio/compose/timeline';
import {
  CANVAS_LANDSCAPE_PRESETS,
  CANVAS_MAX_DIM,
  CANVAS_MIN_DIM,
  CANVAS_PORTRAIT_PRESETS,
  CANVAS_PRESET_DIMENSIONS,
  canvasButtonLabel,
  canvasPresetLabel,
  evenDim,
  resolveCanvasDimensions,
} from '@/lib/brand-studio/editor-v2/canvas';
import { SOTA_SAFE_ZONES, captionBottomPercent, resolveCaptionWords } from '@/lib/brand-studio/editor-v2/caption-layout';
import { imageOverlaysAt, soundShiftSec, storedCutFor } from '@/lib/brand-studio/editor-v2/export-plan';
import { CURRENT_EXPORT_BACKGROUND, currentExportFrame } from '@/lib/brand-studio/editor-v2/framing';
import { clipFrameAt, clipSpeedAt, formatTimecode } from '@/lib/brand-studio/editor-v2/frames';
import { DEFAULT_REFRAME, gradeMatrix, isNeutral } from '@/lib/brand-studio/editor-v2/model';
import { previewSound } from '@/lib/brand-studio/editor-v2/preview-sound';
import { formatBinding } from '@/lib/brand-studio/editor-v2/shortcuts';
import { everyCutMissing } from '@/lib/brand-studio/editor-v2/sources';
import {
  EMPTY_OVERLAY_TRACKS,
  activeOverlaysAt,
  overlayTrackNearFrame,
  overlayTracksOf,
  p9DefaultOverlayFraming,
  type ActiveOverlayLayer,
  type OverlayClip,
} from '@/lib/brand-studio/editor-v2/tracks';
import { EditorIcon } from './icons';
import { disablePitchPreservation, playForward, setElementSound } from './play-forward';
import type { EditorApi } from './use-editor';
import styles from './editor-v2.module.css';

export { disablePitchPreservation } from './play-forward';

/** A cut's sound track: not known for a real film's files (heard if they have one). */
const unknownTrack = (): boolean | null => null;
/** The sample film's footage has none (tests/brand-studio/editor-v2/preview-sound.test.ts reads each file). */
const sampleTrack = (): boolean | null => false;

/** Maximum inter-layer drift (seconds) at 1× before a playing overlay `<video>` re-seeks to match the main clock (C7). */
export const OVERLAY_PLAY_DRIFT_SEC = 0.08;

/** Rate-scaled inter-layer drift tolerance so 2×/4× shuttle does not constantly re-seek (S4). */
export function overlayDriftLimitSec(rate: number): number {
  return OVERLAY_PLAY_DRIFT_SEC * Math.max(1, Math.abs(rate));
}

/** Unique settle key per overlay video frame (track + src + seek time, S4). */
export function overlaySettleKey(src: string, seekSec: number): string {
  return `${src}@${seekSec.toFixed(4)}`;
}

function releaseVideoElement(video: HTMLVideoElement): void {
  video.muted = true;
  video.pause();
  video.removeAttribute('src');
  delete video.dataset.src;
  if (typeof video.load === 'function') video.load();
}

const EMPTY_ACTIVE_OVERLAYS: readonly ActiveOverlayLayer[] = [];
const EMPTY_MOUNTED_OVERLAYS: ReadonlyArray<{
  trackId: string;
  trackIndex: number;
  nearClip: OverlayClip;
  activeLayer: ActiveOverlayLayer | null;
}> = [];

/**
 * One stacked `<video>` element for an overlay track with a clip at or near the playhead (C7, S4, S3).
 * No `crossOrigin`, no Web Audio: native element audio + best-effort play sync, exact paused/step settle,
 * resource release on src change/unmount, pre-roll before start, rate-scaled drift, muted retry without
 * per-tick unmute loops, and synchronous gesture-path unmute via "소리 켜기".
 */
function OverlayVideoLayer({
  trackId,
  trackIndex,
  nearClip,
  activeLayer,
  fps,
  rate,
  unmuteHandlersRef,
  onSettled,
  onSoundBlocked,
}: {
  trackId: string;
  trackIndex: number;
  nearClip: OverlayClip;
  activeLayer: ActiveOverlayLayer | null;
  fps: number;
  rate: number;
  unmuteHandlersRef: MutableRefObject<Map<string, () => void>>;
  onSettled: (trackId: string, key: string | null) => void;
  onSoundBlocked: (trackId: string, blocked: boolean) => void;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const soundRefusedRef = useRef(false);
  const framing = p9DefaultOverlayFraming();
  const activeClip = activeLayer?.clip ?? null;
  const activeClipId = activeClip?.id ?? null;
  const activeSrc = activeClip?.srcUrl ?? null;
  const activeSeekSec = activeLayer?.seekSec ?? 0;
  const activeOffset = activeLayer?.offset ?? 0;
  const activeVolume = activeClip?.volume ?? 1;
  const activeMuted = activeClip?.muted ?? false;
  const activeClipRef = useRef(activeClip);
  activeClipRef.current = activeClip;
  const rateRef = useRef(rate);
  rateRef.current = rate;

  const nearSrc = nearClip.srcUrl;
  const nearEntrySec = clipFrameAt(nearClip, 0, fps).seekSec;
  const src = activeSrc ?? nearSrc;
  const seekSec = activeLayer ? activeSeekSec : nearEntrySec;
  const isActive = activeLayer !== null;
  const targetSettleKey = isActive ? overlaySettleKey(src, seekSec) : null;

  const ensureSrc = (video: HTMLVideoElement, nextSrc: string) => {
    if (video.dataset.src === nextSrc) return;
    if (video.dataset.src) {
      releaseVideoElement(video);
    }
    video.dataset.src = nextSrc;
    video.src = nextSrc;
  };

  // S3: register synchronous gesture-path unmute handler called directly by the "소리 켜기" button's onClick.
  useEffect(() => {
    const handlers = unmuteHandlersRef.current;
    handlers.set(trackId, () => {
      soundRefusedRef.current = false;
      onSoundBlocked(trackId, false);
      const video = ref.current;
      const clipNow = activeClipRef.current;
      if (!video || rateRef.current <= 0 || !clipNow || clipNow.muted || clipNow.volume <= 0) return;
      video.muted = false;
      video.volume = Math.max(0, Math.min(1, clipNow.volume));
      const p = video.play();
      if (p && typeof p.catch === 'function') {
        void p.catch(() => {
          soundRefusedRef.current = true;
          video.muted = true;
          onSoundBlocked(trackId, true);
          const retry = video.play();
          if (retry && typeof retry.catch === 'function') void retry.catch(() => {});
        });
      }
    });
    return () => {
      handlers.delete(trackId);
    };
  }, [trackId, unmuteHandlersRef, onSoundBlocked]);

  // Paused / stepping: exact frame seek + report settled key (track + src + seek time, S4).
  useEffect(() => {
    if (rate > 0) {
      onSettled(trackId, null);
      return;
    }
    soundRefusedRef.current = false;
    const video = ref.current;
    if (!video) return;
    ensureSrc(video, src);
    video.muted = true;
    video.pause();
    onSoundBlocked(trackId, false);
    if (!isActive || !targetSettleKey) {
      onSettled(trackId, null);
      return;
    }
    onSettled(trackId, null);
    let alive = true;
    const landed = () => {
      if (alive && !video.seeking && Math.abs(video.currentTime - seekSec) < 0.002) {
        onSettled(trackId, targetSettleKey);
      }
    };
    const apply = () => {
      if (Math.abs(video.currentTime - seekSec) > 0.0005) video.currentTime = seekSec;
      else if (video.readyState >= 2) landed();
    };
    video.addEventListener('seeked', landed);
    video.addEventListener('loadeddata', landed);
    if (video.readyState >= 1) apply();
    else video.addEventListener('loadedmetadata', apply, { once: true });
    return () => {
      alive = false;
      video.removeEventListener('seeked', landed);
      video.removeEventListener('loadeddata', landed);
      video.removeEventListener('loadedmetadata', apply);
    };
  }, [rate, src, seekSec, isActive, targetSettleKey, trackId, onSettled, onSoundBlocked]);

  // Playing forward: preload upcoming clip shortly before start, follow pushed playhead with rate-scaled drift (S4, S3).
  useEffect(() => {
    if (rate <= 0) return;
    const video = ref.current;
    if (!video) return;
    const clipNow = activeClipRef.current;
    if (!clipNow || !activeSrc) {
      // S4: preload upcoming overlay at its entry frame so playback starts immediately without late decode.
      ensureSrc(video, nearSrc);
      video.muted = true;
      if (!video.paused) video.pause();
      if (video.readyState >= 1 && Math.abs(video.currentTime - nearEntrySec) > 0.02) {
        video.currentTime = nearEntrySec;
      }
      onSoundBlocked(trackId, false);
      return;
    }
    ensureSrc(video, activeSrc);
    const clipRate = clipSpeedAt(clipNow, activeOffset);
    disablePitchPreservation(video);
    video.playbackRate = Math.max(0.0625, Math.min(16, clipRate * rate));
    const driftLimit = overlayDriftLimitSec(rate);
    if (video.readyState >= 1 && Math.abs(video.currentTime - activeSeekSec) > driftLimit) {
      video.currentTime = activeSeekSec;
    }
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    // S3: pass remembered `soundRefusedRef.current` so a refused browser stays muted across ticks without stuttering.
    setElementSound(
      video,
      previewSound({
        playing: true,
        gesture: true,
        refused: soundRefusedRef.current,
        hidden,
        seeking: video.seeking,
        replay: false,
        cutChange: false,
        volume: activeVolume,
        muted: activeMuted,
        shifted: false,
        rate: video.playbackRate,
        soundTrack: null,
      }),
    );
    if (video.paused) {
      const wantedSound = !video.muted;
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        void playPromise.catch(() => {
          // S3 + S4: remember refusal, retry muted once, and surface "소리 켜기" until clicked.
          if (wantedSound) {
            soundRefusedRef.current = true;
            onSoundBlocked(trackId, true);
          }
          video.muted = true;
          const retry = video.play();
          if (retry && typeof retry.catch === 'function') void retry.catch(() => {});
        });
      }
    }
  }, [
    rate,
    activeClipId,
    activeSrc,
    activeSeekSec,
    activeOffset,
    activeVolume,
    activeMuted,
    nearSrc,
    nearEntrySec,
    trackId,
    onSoundBlocked,
  ]);

  // Release `<video>` resources on unmount (S4): capture the element before React clears `ref.current`.
  useEffect(() => {
    const video = ref.current;
    return () => {
      soundRefusedRef.current = false;
      if (video) releaseVideoElement(video);
      onSettled(trackId, null);
      onSoundBlocked(trackId, false);
    };
  }, [trackId, onSettled, onSoundBlocked]);

  return (
    <video
      ref={ref}
      className={styles.overlayVideo}
      muted
      playsInline
      preload="auto"
      poster={(activeLayer?.clip ?? nearClip).thumbUrl ?? undefined}
      style={{
        objectFit: framing.fit === 'fit' ? 'contain' : 'cover',
        objectPosition: '50% 50%',
        backgroundColor: 'transparent',
        opacity: isActive ? framing.opacity : 0,
        visibility: isActive ? 'visible' : 'hidden',
      }}
      data-overlay-video={trackIndex}
      data-overlay-clip-id={activeLayer?.clip.id ?? undefined}
      data-overlay-source-frame={activeLayer ? activeLayer.sourceFrame : undefined}
    />
  );
}

export function Preview({ api }: { api: EditorApi }) {
  const { copy, doc, sequence, frame, activeClip, rate, workspace, fps, playhead } = api;
  // A film never measured whose cuts are all confirmed missing reads no rate next time: it says why instead (review item 6).
  const filmGone = api.real ? everyCutMissing(sequence.clips, api.missingSources) : null;
  const tentativeTitle = filmGone ? fill(copy.export.sourceMissing, { clip: filmGone.label }) : fill(copy.real.rateTentative, { fps });
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [split, setSplit] = useState(50);
  const [shown, setShown] = useState<{ src: string; sourceFrame: number } | null>(null);
  const [overlaySettled, setOverlaySettled] = useState<Record<string, string | null>>({});
  const handleOverlaySettled = useCallback((trackId: string, key: string | null) => {
    setOverlaySettled((prev) => (prev[trackId] === key ? prev : { ...prev, [trackId]: key }));
  }, []);
  const [overlaySoundBlocked, setOverlaySoundBlocked] = useState<Record<string, boolean>>({});
  const handleOverlaySoundBlocked = useCallback((trackId: string, blocked: boolean) => {
    setOverlaySoundBlocked((prev) => (Boolean(prev[trackId]) === blocked ? prev : { ...prev, [trackId]: blocked }));
  }, []);
  const overlayUnmuteHandlersRef = useRef<Map<string, () => void>>(new Map());
  /** The picture's own size, once the video knows it: a real film is framed by it (framing.ts). */
  const [natural, setNatural] = useState<{ src: string; width: number; height: number } | null>(null);

  const soundTrack = api.real ? unknownTrack : sampleTrack;
  // A cut's stored sound offset, as the export moves it: the film as the next save writes it (split pieces
  // carry their parent's). The preview cannot move the element's sound, so such a cut stays silent here.
  const storedNow = api.real ? (api.filmView?.film ?? null) : null;
  const soundShift = (cutId: string) => soundShiftSec(storedNow, cutId);
  const latest = useRef({ sequence, playhead, seek: api.seek, setRate: api.setRate, soundTrack, soundShift });
  latest.current = { sequence, playhead, seek: api.seek, setRate: api.setRate, soundTrack, soundShift };
  /** The rate the film last played at: a change from one forward speed to another resumes, it does not start over. */
  const lastRate = useRef(0);

  const clip = activeClip?.clip ?? null;
  const look = clip ? doc.looks[clip.id] : undefined;
  const graded = !!look && !(isNeutral(look.detail) || look.strength === 0);
  const matrix = useMemo(() => (look ? gradeMatrix(look.detail, look.strength) : null), [look]);
  const reframe = (clip && doc.reframe[clip.id]) || DEFAULT_REFRAME;
  const comparing = api.compare && graded && workspace === 'color';
  const [ratioOpen, setRatioOpen] = useState(false);
  const [customExpanded, setCustomExpanded] = useState(false);
  const dims = resolveCanvasDimensions(sequence.aspect, doc.canvas, api.naturalFirst);
  const [customWidth, setCustomWidth] = useState(() => String(dims.width));
  const [customHeight, setCustomHeight] = useState(() => String(dims.height));
  const ratioRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ratioOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (ratioRef.current && !ratioRef.current.contains(event.target as Node)) {
        setRatioOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setRatioOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [ratioOpen]);

  // Stopped (or shuttling backwards): show exactly the frame the playhead is on. The seek aims at the
  // middle of the source frame, so the browser cannot round onto a neighbour.
  const src = clip?.srcUrl ?? null;
  const seekSec = activeClip?.seekSec ?? 0;
  const sourceFrame = activeClip?.sourceFrame ?? 0;
  useEffect(() => {
    if (rate > 0) return;
    const video = videoRef.current;
    if (!video || !src) return;
    if (video.dataset.src !== src) {
      video.dataset.src = src;
      video.src = src;
    }
    video.pause();
    let alive = true;
    const landed = () => {
      if (alive && !video.seeking && Math.abs(video.currentTime - seekSec) < 0.002) setShown({ src, sourceFrame });
    };
    const apply = () => {
      if (Math.abs(video.currentTime - seekSec) > 0.0005) video.currentTime = seekSec;
      else if (video.readyState >= 2) landed();
    };
    video.addEventListener('seeked', landed);
    video.addEventListener('loadeddata', landed);
    if (video.readyState >= 1) apply();
    else video.addEventListener('loadedmetadata', apply, { once: true });
    return () => {
      alive = false;
      video.removeEventListener('seeked', landed);
      video.removeEventListener('loadeddata', landed);
      video.removeEventListener('loadedmetadata', apply);
    };
  }, [rate, src, seekSec, sourceFrame]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const read = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        const nextSrc = video.dataset.src ?? '';
        setNatural({ src: nextSrc, width: video.videoWidth, height: video.videoHeight });
        if (sequence.clips[0] && sequence.clips[0].srcUrl === nextSrc) {
          api.reportNaturalFirst?.(video.videoWidth, video.videoHeight);
        }
      }
    };
    video.addEventListener('loadedmetadata', read);
    video.addEventListener('resize', read);
    read();
    return () => {
      video.removeEventListener('loadedmetadata', read);
      video.removeEventListener('resize', read);
    };
  }, [sequence.clips, api]);

  // Playing forward (1×, or 2× and 4× on the shuttle): the video element is the clock and the playhead
  // follows it, one whole frame at a time, cut by cut; the cut on screen is heard (play-forward.ts).
  useEffect(() => {
    const resumed = lastRate.current > 0;
    lastRate.current = rate;
    if (rate <= 0) return;
    const video = videoRef.current;
    if (!video) return;
    return playForward(video, latest, rate, { resumed });
  }, [rate]);

  // Shuttling backwards: a browser cannot play a video in reverse, so the playhead steps back at the
  // film's rate and the frame is shown by seeking.
  useEffect(() => {
    if (rate >= 0) return;
    const timer = setInterval(() => {
      const at = latest.current.playhead;
      if (at <= 0) return latest.current.setRate(0);
      latest.current.seek(at + rate);
    }, 1000 / fps);
    return () => clearInterval(timer);
  }, [rate, fps]);

  // Before/after: the untouched picture is drawn over the left part of the frame.
  useEffect(() => {
    if (!comparing) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const box = frameRef.current;
    if (!video || !canvas || !box) return;
    let raf = 0;
    const draw = () => {
      const width = Math.round(box.clientWidth);
      const height = Math.round(box.clientHeight);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const context = canvas.getContext('2d');
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (context && vw > 0 && vh > 0 && width > 0 && height > 0) {
        const frameRatio = width / height;
        const videoRatio = vw / vh;
        context.clearRect(0, 0, width, height);
        if (reframe.fit === 'fill') {
          if (videoRatio > frameRatio) {
            const sw = vh * frameRatio;
            context.drawImage(video, (vw - sw) * (reframe.x / 100), 0, sw, vh, 0, 0, width, height);
          } else {
            const sh = vw / frameRatio;
            context.drawImage(video, 0, (vh - sh) * ((reframe.y ?? 50) / 100), vw, sh, 0, 0, width, height);
          }
        } else if (videoRatio > frameRatio) {
          const dh = width / videoRatio;
          context.drawImage(video, 0, 0, vw, vh, 0, (height - dh) * 0.5, width, dh);
        } else {
          const dw = height * videoRatio;
          context.drawImage(video, 0, 0, vw, vh, (width - dw) * 0.5, 0, dw, height);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [comparing, reframe.fit, reframe.x, reframe.y]);

  const dragSplit = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = frameRef.current;
    if (!box) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const move = (clientX: number) => {
      const rect = box.getBoundingClientRect();
      setSplit(Math.min(96, Math.max(4, ((clientX - rect.left) / rect.width) * 100)));
    };
    move(event.clientX);
    const target = event.currentTarget;
    const onMove = (e: PointerEvent) => move(e.clientX);
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
  };

  const settings = doc.captionSettings;
  const vertical = dims.isVertical;
  const zone = settings.safeArea !== 'none' ? SOTA_SAFE_ZONES[settings.safeArea] : null;
  const showZones = workspace === 'captions' && vertical && !!zone;
  const lifted = captionBottomPercent(settings, vertical);
  const activeTitles = doc.titles.filter((title) => playhead >= title.start && playhead < title.end);
  const material = clip ? materialBySrc(clip.srcUrl) : undefined;
  const key = (action: 'split' | 'play') => {
    const binding = api.shortcutMap[action][0];
    return binding ? formatBinding(binding, api.mac) : [];
  };
  const overlayTracks = api.tracksOpen ? overlayTracksOf(sequence) : EMPTY_OVERLAY_TRACKS;
  const hasAnyOverlays = overlayTracks.length > 0;
  const activeOverlays = useMemo(
    () => (hasAnyOverlays ? activeOverlaysAt(sequence, playhead) : EMPTY_ACTIVE_OVERLAYS),
    [hasAnyOverlays, sequence, playhead],
  );
  const mountedOverlayTracks = useMemo(() => {
    if (!hasAnyOverlays) return EMPTY_MOUNTED_OVERLAYS;
    const byTrack = new Map(activeOverlays.map((layer) => [layer.trackId, layer]));
    const margin = Math.max(1, Math.round(fps * 1.5));
    const list: Array<{ trackId: string; trackIndex: number; nearClip: OverlayClip; activeLayer: ActiveOverlayLayer | null }> = [];
    overlayTracks.forEach((track, trackIndex) => {
      const activeLayer = byTrack.get(track.id) ?? null;
      const nearClip = activeLayer?.clip ?? overlayTrackNearFrame(track, playhead, margin);
      if (nearClip) list.push({ trackId: track.id, trackIndex, nearClip, activeLayer });
    });
    return list;
  }, [hasAnyOverlays, overlayTracks, activeOverlays, playhead, fps]);

  // W1: closed switch or zero active overlays uses exact `main` (`7165e399`) settle condition.
  const settledOnFrame =
    !api.tracksOpen || activeOverlays.length === 0
      ? rate === 0 && !!shown && shown.src === src && shown.sourceFrame === sourceFrame
      : rate === 0 &&
        (!src || (!!shown && shown.src === src && shown.sourceFrame === sourceFrame)) &&
        activeOverlays.every((layer) => overlaySettled[layer.trackId] === overlaySettleKey(layer.clip.srcUrl, layer.seekSec));
  const anyOverlaySoundBlocked =
    api.tracksOpen && rate > 0 && activeOverlays.some((layer) => Boolean(overlaySoundBlocked[layer.trackId]));
  const hasCustomReframe = Boolean(clip && doc.reframe[clip.id]);
  const framed = api.real && !hasCustomReframe
    ? currentExportFrame(natural && natural.src === src ? natural.width : 0, natural && natural.src === src ? natural.height : 0, dims.width, dims.height)
    : null;
  const storedFilm = api.real ? api.storedFilm : null;
  const activeCut = activeClip?.clip ?? null;
  const activeIndex = activeClip?.index ?? 0;
  const storedGrade = useMemo(
    () => (storedFilm && activeCut ? activeColorGradeForFrame(storedFilm, storedCutFor(storedFilm, activeCut, activeIndex)) : null),
    [storedFilm, activeCut, activeIndex],
  );
  const gradeFilter = useMemo(() => (storedGrade ? cssFilterForColorGrade(toColorGradeSpec(storedGrade)) : 'none'), [storedGrade]);
  const gradeOnPicture = !!storedGrade && storedGrade.scope !== 'region' && gradeFilter !== 'none';
  const gradeRegion = !!storedGrade && storedGrade.scope === 'region' && gradeFilter !== 'none' ? storedGrade.region : null;
  const stills = api.real && api.filmView ? imageOverlaysAt(api.filmView.film, playhead, api.filmView.anchor) : [];
  const activeFilter = graded ? 'url(#ev2-grade)' : gradeOnPicture ? gradeFilter : undefined;
  const videoStyle: React.CSSProperties = framed
    ? {
        objectFit: framed.fit === 'fit' ? 'contain' : 'cover',
        objectPosition: '50% 50%',
        backgroundColor: CURRENT_EXPORT_BACKGROUND,
        filter: activeFilter,
      }
    : {
        objectFit: reframe.fit === 'fill' ? 'cover' : 'contain',
        objectPosition: `${reframe.x}% ${reframe.y ?? 50}%`,
        backgroundColor: CURRENT_EXPORT_BACKGROUND,
        filter: activeFilter,
      };

  return (
    <section
      className={styles.stage}
      aria-label={copy.title}
      data-editor-preview
      data-editor-playhead={playhead}
      data-editor-fps={fps}
      data-editor-source-frame={sourceFrame}
      data-editor-settled={settledOnFrame ? '' : undefined}
    >
      <svg className={styles.defs} aria-hidden="true" focusable="false">
        <filter id="ev2-grade" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={(matrix ?? gradeMatrix({ exposure: 0, contrast: 0, temperature: 0, saturation: 0 })).join(' ')} />
        </filter>
      </svg>
      <div className={styles.frameWrap}>
        <div
          ref={frameRef}
          className={styles.frame}
          style={{ aspectRatio: `${dims.width} / ${dims.height}`, '--ev-ratio': dims.ratio } as React.CSSProperties}
          data-aspect={sequence.aspect}
          data-editor-frame
        >
          {/* Muted unless the film plays forward: play-forward.ts lets the cut on screen be heard then. */}
          <video
            ref={videoRef}
            className={styles.video}
            muted
            playsInline
            preload="auto"
            poster={material?.poster ?? (api.real ? (clip?.thumbUrl ?? undefined) : undefined)}
            style={videoStyle}
            data-editor-framing={framed ? framed.fit : undefined}
            data-editor-grade={gradeOnPicture ? gradeFilter : undefined}
          />
          {mountedOverlayTracks.map((entry) => (
            <OverlayVideoLayer
              key={entry.trackId}
              trackId={entry.trackId}
              trackIndex={entry.trackIndex}
              nearClip={entry.nearClip}
              activeLayer={entry.activeLayer}
              fps={fps}
              rate={rate}
              unmuteHandlersRef={overlayUnmuteHandlersRef}
              onSettled={handleOverlaySettled}
              onSoundBlocked={handleOverlaySoundBlocked}
            />
          ))}
          {anyOverlaySoundBlocked && (
            <button
              type="button"
              className={styles.overlayUnmuteBtn}
              onClick={() => {
                setOverlaySoundBlocked({});
                overlayUnmuteHandlersRef.current.forEach((unmute) => unmute());
              }}
              data-editor-overlay-unmute
            >
              {api.tracksCopy?.preview.unmuteOverlay ?? '소리 켜기'}
            </button>
          )}
          {gradeRegion && (
            <div
              className={styles.gradeRegion}
              style={{
                left: `${gradeRegion.x * 100}%`,
                top: `${gradeRegion.y * 100}%`,
                width: `${gradeRegion.w * 100}%`,
                height: `${gradeRegion.h * 100}%`,
                backdropFilter: gradeFilter,
                WebkitBackdropFilter: gradeFilter,
              }}
              aria-hidden="true"
              data-editor-grade-region
            />
          )}
          {stills.map((still) => (
            // eslint-disable-next-line @next/next/no-img-element -- the stored film's own image, drawn where the export draws it
            <img
              key={still.id}
              className={styles.stillOverlay}
              src={still.srcUrl}
              alt=""
              style={{ left: `${still.x * 100}%`, top: `${still.y * 100}%`, width: `${still.scale * 100}%`, opacity: Math.max(0, Math.min(1, still.opacity)) }}
              data-editor-still={still.id}
            />
          ))}
          {comparing && (
            <>
              <canvas ref={canvasRef} className={styles.beforeCanvas} style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
              <span className={styles.compareTag} data-side="before">{copy.color.applied.before}</span>
              <span className={styles.compareTag} data-side="after">{copy.color.applied.after}</span>
              <div
                className={styles.splitHandle}
                style={{ left: `${split}%` }}
                onPointerDown={dragSplit}
                role="slider"
                aria-label={copy.color.applied.compare}
                aria-valuemin={4}
                aria-valuemax={96}
                aria-valuenow={Math.round(split)}
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                  event.stopPropagation();
                  setSplit((value) => Math.min(96, Math.max(4, value + (event.key === 'ArrowLeft' ? -4 : 4))));
                }}
                data-editor-split
              >
                <span />
              </div>
            </>
          )}
          {showZones && zone && (
            <div className={styles.zones} aria-hidden="true" data-editor-safe-area>
              <span style={{ top: 0, left: 0, right: 0, height: `${zone.top}%` }} />
              <span style={{ bottom: 0, left: 0, right: 0, height: `${zone.bottom}%` }} />
              <span style={{ left: 0, width: `${zone.left}%`, top: `${zone.top}%`, bottom: `${zone.bottom}%` }} />
              <span style={{ right: 0, width: `${zone.right}%`, top: `${zone.top}%`, bottom: `${zone.bottom}%` }} />
            </div>
          )}
          {activeTitles.map((title) => (
            <p key={title.id} className={styles.title} data-preset={title.preset}>{title.text}</p>
          ))}
          {frame.captions.map((caption) => {
            if (settings.styleId === 'kinetic') {
              const words = resolveCaptionWords(
                {
                  text: caption.text,
                  startSec: caption.start / fps,
                  endSec: caption.end / fps,
                  ...(caption.words && caption.words.length > 0
                    ? {
                        words: caption.words.map((w) => ({
                          text: w.text,
                          startSec: w.start / fps,
                          endSec: w.end / fps,
                        })),
                      }
                    : {}),
                },
                playhead / fps,
              );
              return (
                <p
                  key={caption.id}
                  className={styles.caption}
                  data-style={settings.styleId}
                  data-size={settings.size ?? caption.size}
                  data-position={caption.position}
                  style={caption.position === 'bottom' ? { bottom: `${lifted}%` } : undefined}
                  data-editor-caption
                >
                  {words.map((word, idx) => (
                    <span key={`${caption.id}-w${idx}`} className={styles.kineticWord} data-state={word.state}>
                      {word.text}
                    </span>
                  ))}
                </p>
              );
            }
            return (
              <p
                key={caption.id}
                className={styles.caption}
                data-style={settings.styleId}
                data-size={settings.size ?? caption.size}
                data-position={caption.position}
                style={caption.position === 'bottom' ? { bottom: `${lifted}%` } : undefined}
                data-editor-caption
              >
                {caption.text}
              </p>
            );
          })}
          {api.real && api.status === 'loading' && (
            <p className={styles.stageNote} role="status" data-editor-loading>{copy.real.loading}</p>
          )}
          {api.real && api.status === 'ready' && sequence.clips.length === 0 && (
            <p className={styles.stageNote} data-editor-empty>{copy.real.empty}</p>
          )}
        </div>
      </div>
      <div className={styles.transport}>
        <button type="button" className={styles.iconBtn} onClick={() => api.step(-api.total)} aria-label={copy.timeline.toStart} title={copy.timeline.toStart}>
          <EditorIcon name="toStart" />
        </button>
        <button type="button" className={styles.iconBtn} onClick={() => api.step(-1)} aria-label={copy.timeline.stepBack} title={copy.timeline.stepBack} data-editor-step="-1">
          <EditorIcon name="back" />
        </button>
        <button
          type="button"
          className={styles.playBtn}
          onClick={() => api.setPlaying(rate === 0)}
          aria-label={rate !== 0 ? copy.timeline.pause : copy.timeline.play}
          title={`${rate !== 0 ? copy.timeline.pause : copy.timeline.play} (${key('play').join(' ')})`}
          data-editor-play
        >
          <EditorIcon name={rate !== 0 ? 'pause' : 'play'} />
        </button>
        <button type="button" className={styles.iconBtn} onClick={() => api.step(1)} aria-label={copy.timeline.stepForward} title={copy.timeline.stepForward} data-editor-step="1">
          <EditorIcon name="forward" />
        </button>
        <span className={styles.clock} title={copy.timeline.timecodeNote}>
          <strong data-editor-timecode>{formatTimecode(playhead, fps)}</strong>
          <span>/ {formatTimecode(api.total, fps)}</span>
          {/* An empty real film has no rate yet: its first clip sets it. */}
          {(!api.real || sequence.clips.length > 0) && (
            <em title={api.tentative ? tentativeTitle : undefined} data-editor-fps-tentative={api.tentative ? '' : undefined}>
              {fps} fps{api.tentative ? ` · ${copy.real.rateTentativeShort}` : ''}
            </em>
          )}
          {rate !== 0 && rate !== 1 && <em data-editor-shuttle>{rate > 0 ? `${rate}×` : `−${Math.abs(rate)}×`}</em>}
        </span>
        <span className={styles.transportSpace} />
        {workspace === 'color' && (
          <button
            type="button"
            className={styles.chipBtn}
            aria-pressed={api.compare}
            disabled={!graded}
            onClick={() => api.setCompare(!api.compare)}
            data-editor-compare
          >
            <EditorIcon name="compare" />
            {copy.color.applied.compare}
          </button>
        )}
        <div className={styles.ratioWrap} ref={ratioRef}>
          <button
            type="button"
            className={styles.chipBtn}
            aria-expanded={ratioOpen}
            aria-haspopup="menu"
            disabled={api.readOnly}
            onClick={() => {
              setCustomWidth(String(dims.width));
              setCustomHeight(String(dims.height));
              setRatioOpen((open) => !open);
            }}
            data-editor-ratio-button
          >
            <span className={styles.ratioRect} style={{ aspectRatio: `${dims.width} / ${dims.height}` }} aria-hidden="true" />
            {canvasButtonLabel(sequence.aspect, doc.canvas, {
              original: copy.cut.film.ratioOriginal,
              custom: copy.cut.film.ratioCustom,
              inch58: copy.cut.film.ratio58Inch,
            })}
          </button>
          {ratioOpen && (
            <div className={styles.ratioPopover} role="menu" aria-label={copy.cut.film.shape} data-editor-ratio-menu>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={doc.canvas?.mode === 'original'}
                className={styles.ratioItem}
                data-active={doc.canvas?.mode === 'original' || undefined}
                onClick={() => {
                  api.setCanvas({ mode: 'original' });
                  setCustomExpanded(false);
                  setRatioOpen(false);
                }}
              >
                <span className={styles.ratioCheck}>{doc.canvas?.mode === 'original' ? <EditorIcon name="check" /> : null}</span>
                <span>{copy.cut.film.ratioOriginal}</span>
              </button>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={doc.canvas?.mode === 'custom'}
                className={styles.ratioItem}
                data-active={doc.canvas?.mode === 'custom' || undefined}
                onClick={() => {
                  setCustomWidth(String(dims.width));
                  setCustomHeight(String(dims.height));
                  setCustomExpanded((cur) => !cur);
                }}
              >
                <span className={styles.ratioCheck}>{doc.canvas?.mode === 'custom' ? <EditorIcon name="check" /> : null}</span>
                <span>{copy.cut.film.ratioCustom}</span>
              </button>
              {customExpanded && (
                <form
                  className={styles.ratioCustomForm}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const w = evenDim(Number(customWidth));
                    const h = evenDim(Number(customHeight));
                    api.setCanvas({ mode: 'custom', width: w, height: h });
                    setRatioOpen(false);
                  }}
                >
                  <input
                    type="number"
                    min={CANVAS_MIN_DIM}
                    max={CANVAS_MAX_DIM}
                    step={2}
                    value={customWidth}
                    onChange={(event) => setCustomWidth(event.target.value)}
                    aria-label="Width"
                  />
                  <span>×</span>
                  <input
                    type="number"
                    min={CANVAS_MIN_DIM}
                    max={CANVAS_MAX_DIM}
                    step={2}
                    value={customHeight}
                    onChange={(event) => setCustomHeight(event.target.value)}
                    aria-label="Height"
                  />
                  <button type="submit" className={styles.fixBtn}>
                    {copy.cut.film.ratioApply}
                  </button>
                </form>
              )}
              <hr className={styles.ratioDivider} />
              {CANVAS_LANDSCAPE_PRESETS.map((preset) => {
                const presetDims = CANVAS_PRESET_DIMENSIONS[preset];
                const active =
                  (doc.canvas?.mode === 'preset' && doc.canvas.presetId === preset) ||
                  (!doc.canvas && sequence.aspect === preset);
                return (
                  <button
                    key={preset}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    className={styles.ratioItem}
                    data-active={active || undefined}
                    data-editor-aspect={preset}
                    onClick={() => {
                      api.setCanvas({ mode: 'preset', presetId: preset });
                      setCustomExpanded(false);
                      setRatioOpen(false);
                    }}
                  >
                    <span className={styles.ratioCheck}>{active ? <EditorIcon name="check" /> : null}</span>
                    <span>{canvasPresetLabel(preset, copy.cut.film.ratio58Inch)}</span>
                    <span
                      className={styles.ratioRect}
                      style={{ aspectRatio: `${presetDims.width} / ${presetDims.height}` }}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
              <hr className={styles.ratioDivider} />
              {CANVAS_PORTRAIT_PRESETS.map((preset) => {
                const presetDims = CANVAS_PRESET_DIMENSIONS[preset];
                const active =
                  (doc.canvas?.mode === 'preset' && doc.canvas.presetId === preset) ||
                  (!doc.canvas && sequence.aspect === preset);
                return (
                  <button
                    key={preset}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    className={styles.ratioItem}
                    data-active={active || undefined}
                    data-editor-aspect={preset}
                    onClick={() => {
                      api.setCanvas({ mode: 'preset', presetId: preset });
                      setCustomExpanded(false);
                      setRatioOpen(false);
                    }}
                  >
                    <span className={styles.ratioCheck}>{active ? <EditorIcon name="check" /> : null}</span>
                    <span>{canvasPresetLabel(preset, copy.cut.film.ratio58Inch)}</span>
                    <span
                      className={styles.ratioRect}
                      style={{ aspectRatio: `${presetDims.width} / ${presetDims.height}` }}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <button type="button" className={styles.chipBtn} onClick={api.splitAtPlayhead} disabled={api.readOnly || sequence.clips.length === 0} data-editor-split-button>
          <EditorIcon name="split" />
          {copy.timeline.split}
          <kbd>{key('split').join(' ')}</kbd>
        </button>
      </div>
    </section>
  );
}
