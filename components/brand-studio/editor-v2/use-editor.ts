'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { fill } from '@/components/brand-studio/copy';
import {
  COMPOSE_DIMENSIONS,
  MAX_COMPOSE_CLIPS,
  emptyComposerProject,
  parseStoredProject,
  type CaptionPosition,
  type ComposeAspect,
  type ComposeClip,
  type ComposerProject,
} from '@/lib/brand-studio/compose/timeline';
import type { GradeNames } from '@/lib/brand-studio/editor-v2/film-contents';
import { createFilmSession, type FilmConflict, type FilmSession } from '@/lib/brand-studio/editor-v2/film-session';
import { mapLimit, measuredFromTiming, snapFilmFps, sourceFramesOf } from '@/lib/brand-studio/editor-v2/fps';
import { emptyFilm, realAssistAllowed, realDoc, sampleHrefFor, workspaceLocked } from '@/lib/brand-studio/editor-v2/real';
import type { StudioAssetView } from '@/lib/brand-studio/contracts';
import type { AssistDocPatch } from '@/lib/brand-studio/editor-v2/assist-apply';
import { alignScriptToSpeech } from '@/lib/brand-studio/editor-v2/caption-layout';
import { nearestComposeAspect, resolveCanvasDimensions, type CanvasSpec } from '@/lib/brand-studio/editor-v2/canvas';
import {
  deepLinkSource,
  editorSources,
  footageConfirmedMissing,
  missingAfterRead,
  parseClipParam,
  sourceSeconds,
  storedClipForSource,
  type AssetRecord,
  type EditorAudioTrack,
  type EditorReferenceImage,
  type EditorSource,
} from '@/lib/brand-studio/editor-v2/sources';
import {
  docStateFromStored,
  editorV2StateOf,
  fromStored,
  hasStoredOwnedOverlays,
  inheritClip,
  legacyOverlayCountOf,
  mergeFilmText,
  sourcesToMeasure,
  storedFilmView,
  type MeasuredSource,
  type StoredFilmView,
} from '@/lib/brand-studio/editor-v2/stored';
import type { VideoProjectSummary } from '@/lib/brand-studio/video-projects/contracts';
import {
  FIXTURE_MATERIALS,
  FIXTURE_MEASURED_LUFS,
  FIXTURE_REFERENCES,
  FIXTURE_SPEECH,
  clipOfMaterial,
  fixtureDoc,
  materialBySrc,
  type FixtureMaterial,
} from '@/lib/brand-studio/editor-v2/fixture';
import {
  addCaption,
  clipMaxFrames,
  filmFrames,
  frameStateAt,
  insertClips,
  moveClip as moveClipInSequence,
  neighbourCut,
  removeCaption as removeCaptionFromSequence,
  removeClips as removeClipsFromSequence,
  setAspect as setSequenceAspect,
  setClipAudio as setSequenceClipAudio,
  resetClipSpeed as resetSequenceClipSpeed,
  setClipConstantSpeed as setSequenceClipConstantSpeed,
  setClipSpeed as setSequenceClipSpeed,
  type SpeedCurveRefusal,
  type SpeedPoint,
  spansOf,
  splitAtFrame,
  trimClipEdge,
  updateCaption as updateSequenceCaption,
  type FrameCaption,
  type FrameClip,
  type FrameSequence,
} from '@/lib/brand-studio/editor-v2/frames';
import {
  MAX_OVERLAY_CLIPS,
  MAX_OVERLAY_TRACKS,
  allOverlayClips,
  applyOverlaySpeedCurve,
  dropOverlayToMain,
  findOverlayClip,
  liftMainCutToOverlay,
  moveClipDownOneTrack,
  moveClipUpOneTrack,
  moveOverlayClip,
  p10DefaultTrackToggles,
  removeOverlayClips,
  setOverlayAudio as setSequenceOverlayAudio,
  setOverlayConstantSpeed as setSequenceOverlayConstantSpeed,
  splitAllTracksAtFrame,
  splitOverlayAtFrame,
  trimOverlayEdge,
  type TrackRefusal,
} from '@/lib/brand-studio/editor-v2/tracks';
import type { StudioEditorTracksCopy } from '@/messages/studio-editor-tracks';
import { applyChange, mergeWindow, runCurveEdit } from '@/lib/brand-studio/editor-v2/edit-steps';
import { cloneSpeedCurve } from '@/lib/brand-studio/editor-v2/speed-curve';
import {
  DEFAULT_REFRAME,
  LOOK_DETAILS,
  NEUTRAL_DETAIL,
  PLATFORM_LUFS,
  balanceLooks,
  captionFindings,
  colorFindings,
  filmTarget,
  interpretUtterance,
  redo as redoHistory,
  scopeClipIds,
  settleScope,
  soundFindings,
  statsFromPixels,
  undo as undoHistory,
  withSequence,
  type AssistIntent,
  type CaptionFinding,
  type CaptionSettings,
  type ClipLook,
  type ColorFinding,
  type EditorDoc,
  type EditorHistory,
  type EditorWorkspace,
  type FrameStats,
  type GradeDetail,
  type LoudnessTier,
  type LookId,
  type MusicTrack,
  type Reframe,
  type ScopeMode,
  type SoundFinding,
  type SoundState,
  type SpeechRegion,
  type TitlePreset,
} from '@/lib/brand-studio/editor-v2/model';
import {
  DEFAULT_SHORTCUT_PREFS,
  effectiveBindings,
  type ShortcutAction,
  type ShortcutPrefs,
} from '@/lib/brand-studio/editor-v2/shortcuts';
import type { StudioEditorCopy } from '@/messages/studio-editor';
import { exportJobSnapshot } from './export-job';
import { readFilmText, watchFilmText, writeFilmText } from './film-store';
import { footageNotFound, readFootage } from './footage-facts';
import { sampleImageStats } from './frame-stats';
import { measureSource } from './measure-fps';
import { createServerProject, listServerProjects, saveServerProject } from './project-sync';
import { loadShortcutPrefs, loadTracksPrefs, saveShortcutPrefs, saveTracksPrefs } from './shortcut-store';
import { createSoundPreviewEngine, type SoundAnalysisSnapshot } from './sound-preview';
import { applyKeepIntervalsToSequence, detectSilenceKeepIntervals, remapTitlesForKeepIntervals } from '@/lib/brand-studio/editor-v2/silence-cut';
import { encodeMono16kWav, requestAutoTranscription } from './transcribe-client';
import {
  DEFAULT_EDITOR_LAYOUT,
  effectiveAssistDock,
  withAssistDock,
  withLaneHeight,
  withTimelineHeight,
  type AssistDock,
  type EditorLayout,
  type LaneKind,
} from './layout-model';
import { loadEditorLayout, saveEditorLayout } from './layout-store';

const useIsoLayoutEffect = typeof document !== 'undefined' ? useLayoutEffect : useEffect;

/** The line when the film already holds as many cuts as it may (audit A3): the number comes from the limit itself. */
export function cutLimitLine(copy: StudioEditorCopy): string {
  return fill(copy.toast.full, { max: MAX_COMPOSE_CLIPS });
}

/**
 * The line when a speed curve cannot go on a cut (audit A2): too short for that shape, or past the point
 * limit (the panel's own line for that limit).
 */
export function curveRefusalLine(copy: StudioEditorCopy, refused: SpeedCurveRefusal): string {
  return refused === 'too_short' ? copy.toast.curveTooShort : copy.cut.clip.speedCurveCapHint;
}

export function speedUndoKey(clipId: string): string {
  return `clip-speed:${clipId}`;
}

export const ASPECT_KEYS: Readonly<Record<ComposeAspect, keyof StudioEditorCopy['aspectNames']>> = {
  '16:9': 'r16x9',
  '9:16': 'r9x16',
  '1:1': 'r1x1',
  '4:5': 'r4x5',
};

/** Speeds offered in the cut panel, as fractions so a retimed cut still cuts on whole frames. */
export const SPEEDS: ReadonlyArray<{ label: string; num: number; den: number }> = [
  { label: '0.5×', num: 1, den: 2 },
  { label: '1×', num: 1, den: 1 },
  { label: '1.5×', num: 3, den: 2 },
  { label: '2×', num: 2, den: 1 },
];

export interface Proposal {
  key: number;
  utterance: string;
  lines: string[];
  run: (() => void) | null;
  note: string | null;
}

export interface EditorTabs {
  cut: 'clips' | 'titles';
  color: 'looks' | 'references';
}

/** A request to the timeline, which owns the zoom because it knows its own width. */
export interface ZoomCommand {
  kind: 'in' | 'out' | 'fit' | 'frames';
  n: number;
}

interface Stored {
  doc: EditorDoc;
  history: EditorHistory;
}

/** The organization's own film (V1). Without it the editor runs the sample film, as the prototype did. */
export interface RealFilmOptions {
  organizationId: string;
  /** Optional display name of the organization for default film titles. */
  organizationName?: string;
  /** Owner or editor of the brand, and not the studio team looking in. */
  canEdit: boolean;
  sources: readonly EditorSource[];
  /**
   * The sample film's address for this organization (`?sample=1`), or `null` when the sample film is not
   * offered (`BRAND_WORKSPACE_PROTOTYPE_LAYER` off): the locked workspaces then show no way to it.
   */
  sampleBase: string | null;
  /** The current editor's own names for colour grades, so the film's grade is named as it names it. */
  gradeNames?: GradeNames;
  /**
   * The organization's live, ready assets as the page read them, and whether that is all of them: the only
   * thing that can confirm a cut's file is missing (sources.ts `footageConfirmedMissing`). Without it no cut
   * is ever called missing.
   */
  assets?: AssetRecord;
  /** Stable identifier for this real film (e.g., server film id or project id); scopes per-film browser state. */
  filmId?: string;
  /** Optional initial title of the film. */
  filmTitle?: string;
  /** Brand reference images (role-tagged brand assets first) and generated image outputs for colour match. */
  referenceImages?: readonly EditorReferenceImage[];
  /** Organization music & sound-effect tracks from Sound Studio & uploaded audio assets. */
  audioTracks?: readonly EditorAudioTrack[];
  /** Currently open Brand Project scope for creating new server projects. */
  brandProjectId?: string | null;
  /** Customer UI locale for STT and server sync defaults. */
  locale?: 'ko' | 'en';
  /** Enable automatic server video-project sync. Live app enables it; unit tests opt in explicitly. */
  serverSync?: boolean;
}

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'offline' | 'conflict';

export interface EditorOptions {
  real?: RealFilmOptions | null;
  initialWorkspace?: EditorWorkspace;
  /** Default assistant dock when no explicit customer toggle is stored (`'bar'` normally, `'side'` with E-C chat open). */
  defaultAssistDock?: AssistDock;
  /** Parallel video tracks switch (slice E-T). Default false. */
  tracksOpen?: boolean;
  /** Draft dictionary for parallel video tracks (passed only when `tracksOpen` is true). */
  tracksCopy?: StudioEditorTracksCopy | null;
  /** UI language for track fallback labels when tracks switch is closed on films carrying v2 overlays. */
  locale?: 'ko' | 'en';
}

export type FilmStatus = 'loading' | 'ready';

const NO_FINDINGS: { color: ColorFinding[]; sound: SoundFinding[]; captions: CaptionFinding[]; croppedIds: string[] } = {
  color: [],
  sound: [],
  captions: [],
  croppedIds: [],
};

interface Clipboard {
  clips: FrameClip[];
  looks: Record<string, ClipLook>;
  reframe: Record<string, Reframe>;
}

let idCounter = 0;
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(idCounter += 1).toString(36)}`;

function loadStats(src: string): Promise<FrameStats | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 32;
        canvas.height = 18;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return resolve(null);
        context.drawImage(image, 0, 0, 32, 18);
        resolve(statsFromPixels(context.getImageData(0, 0, 32, 18).data));
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

export function useEditor(copy: StudioEditorCopy, options: EditorOptions = {}) {
  const real = options.real ?? null;
  const isReal = real !== null;
  const labelOf = useCallback(
    (materialId: string) => (materialId === 'm7' ? copy.cut.materials.frameClip : fill(copy.cut.materials.clipLabel, { number: materialId.replace(/\D/g, '') })),
    [copy],
  );
  // A real film starts empty and neutral and is read after mount, so the first paint matches the server.
  const [stored, setStored] = useState<Stored>(() => ({ doc: isReal ? realDoc(emptyFilm()) : fixtureDoc(labelOf), history: { past: [], future: [] } }));
  const { doc, history } = stored;
  const [workspace, setWorkspace] = useState<EditorWorkspace>(options.initialWorkspace ?? 'cut');
  const [status, setStatus] = useState<FilmStatus>(isReal ? 'loading' : 'ready');
  const [storageOk, setStorageOk] = useState(true);
  const [busySource, setBusySource] = useState<string | null>(null);
  /**
   * The stored film as last read or written (real film only). v2 does not own its captions, music,
   * colour grade, effects or overlays: they are shown from here, never from the undo history, so a
   * caption hidden because the film got shorter shows again when it is long enough (review round 1, item 1).
   */
  const [storedFilm, setStoredFilm] = useState<ComposerProject | null>(null);
  /** Measured rate of each piece of footage (`srcUrl`), and the ones that could not be measured. */
  const [rates, setRates] = useState<Record<string, number>>({});
  const [unknownRates, setUnknownRates] = useState<Record<string, true>>({});
  /** Footage whose frames are not evenly spaced (variable frame rate): shown, not supported (review round 1, item 10). */
  const [variableRates, setVariableRates] = useState<Record<string, true>>({});
  /**
   * Footage confirmed missing (audit A4, review): its file answered 404/410 the last time it was read AND the
   * organization's complete record does not hold the asset. Its cuts say the file cannot be found and the export
   * is blocked for that reason. A 404 the record does not confirm changes nothing here.
   */
  const [missingSources, setMissingSources] = useState<Readonly<Record<string, true>>>({});
  /**
   * No cut's rate is measured: the film runs at a stand-in rate and nothing frame-based is stored until a
   * later visit measures one (review round 1, item 3).
   */
  const [tentative, setTentative] = useState(false);
  const readOnly = isReal && !real.canEdit;
  const blocked = isReal && (readOnly || status !== 'ready');
  const [selection, setSelection] = useState<string[]>([]);
  const [selectedTitleId, setSelectedTitleId] = useState<string | null>(null);
  const [scopeMode, setScopeMode] = useState<ScopeMode>('all');
  const [playhead, setPlayhead] = useState(0);
  /** `0` stopped, `1` playing; `2`/`4` and the negatives are the shuttle (J · K · L). */
  const [rate, setRate] = useState(0);
  const [compare, setCompare] = useState(false);
  const defaultToggles = p10DefaultTrackToggles();
  const [magnet, setMagnetState] = useState(defaultToggles.snap);
  const [linkage, setLinkageState] = useState(defaultToggles.linkage);
  const [linkageOverlay, setLinkageOverlayState] = useState(defaultToggles.linkageOverlay);
  const tracksOpen = Boolean(options.tracksOpen && options.tracksCopy);
  const tracksCopy = tracksOpen ? (options.tracksCopy ?? null) : null;
  const locale: 'ko' | 'en' = options.locale ?? 'ko';
  const tracksOpenRef = useRef(tracksOpen);
  tracksOpenRef.current = tracksOpen;
  const effectiveOverlayLinkage = tracksOpen && linkage && linkageOverlay;
  const effectiveOverlayLinkageRef = useRef(effectiveOverlayLinkage);
  effectiveOverlayLinkageRef.current = effectiveOverlayLinkage;
  const tracksPrefsRef = useRef({ linkage, linkageOverlay, snap: magnet });
  tracksPrefsRef.current = { linkage, linkageOverlay, snap: magnet };
  const setMagnet = useCallback((value: boolean | ((prev: boolean) => boolean)) => {
    setMagnetState((prev) => {
      const next = typeof value === 'function' ? value(prev) : value;
      if (tracksOpenRef.current) {
        const updated = { ...tracksPrefsRef.current, snap: next };
        tracksPrefsRef.current = updated;
        saveTracksPrefs(updated);
      }
      return next;
    });
  }, []);
  const setLinkage = useCallback((value: boolean | ((prev: boolean) => boolean)) => {
    // S7: lock linkage toggles while a chat proposal draft is open so preview and apply cannot disagree.
    if (draftLockedRef.current) return;
    setLinkageState((prev) => {
      const next = typeof value === 'function' ? value(prev) : value;
      if (tracksOpenRef.current) {
        const updated = { ...tracksPrefsRef.current, linkage: next };
        tracksPrefsRef.current = updated;
        saveTracksPrefs(updated);
      }
      return next;
    });
  }, []);
  const setLinkageOverlay = useCallback((value: boolean | ((prev: boolean) => boolean)) => {
    if (draftLockedRef.current) return;
    setLinkageOverlayState((prev) => {
      const next = typeof value === 'function' ? value(prev) : value;
      if (tracksOpenRef.current) {
        const updated = { ...tracksPrefsRef.current, linkageOverlay: next };
        tracksPrefsRef.current = updated;
        saveTracksPrefs(updated);
      }
      return next;
    });
  }, []);
  const [isTracksDragging, setTracksDragging] = useState(false);
  /** Increments ONLY after explicit parallel-track operations when tracks switch is open (W2 + S5c). */
  const [trackOpSeq, setTrackOpSeq] = useState(0);
  const noteTrackOp = useCallback(() => setTrackOpSeq((n) => n + 1), []);
  const [zoomCommand, setZoomCommand] = useState<ZoomCommand>({ kind: 'fit', n: 0 });
  const defaultAssistDock = options.defaultAssistDock ?? 'bar';
  const defaultAssistDockRef = useRef<AssistDock>(defaultAssistDock);
  defaultAssistDockRef.current = defaultAssistDock;
  const [layout, setLayout] = useState<EditorLayout>(DEFAULT_EDITOR_LAYOUT);
  const layoutRef = useRef<EditorLayout>(layout);
  layoutRef.current = layout;
  const assistDock = effectiveAssistDock(layout, defaultAssistDock);
  const [exportOpen, setExportOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [shortcutPrefs, setShortcutPrefsState] = useState<ShortcutPrefs>(DEFAULT_SHORTCUT_PREFS);
  const [mac, setMac] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [captionsBusy, setCaptionsBusy] = useState(false);
  const [stats, setStats] = useState<Record<string, FrameStats>>({});
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [tabs, setTabs] = useState<EditorTabs>({ cut: 'clips', color: 'looks' });
  const setTab = useCallback(<K extends keyof EditorTabs>(key: K, value: EditorTabs[K]) => setTabs((current) => ({ ...current, [key]: value })), []);
  const proposalKey = useRef(0);
  const lastChange = useRef<{ key: string; at: number } | null>(null);
  const clipboard = useRef<Clipboard | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const realRef = useRef(real);
  realRef.current = real;
  /**
   * Assets saved from this screen's exports ("에셋에 저장", export-keep.tsx): listed first among the clips without a
   * reload, as the current editor prepends them to its list, and counted as the organization's own assets (a 404 on
   * one of them is never taken for a missing file).
   */
  const [savedSources, setSavedSources] = useState<readonly EditorSource[]>([]);
  const savedIdsRef = useRef<string[]>([]);
  const sources = useMemo(() => {
    const given = real?.sources ?? [];
    return savedSources.length === 0 ? given : [...savedSources.filter((saved) => !given.some((source) => source.key === saved.key)), ...given];
  }, [real?.sources, savedSources]);
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;
  const noteSavedAsset = useCallback((asset: StudioAssetView) => {
    const film = realRef.current;
    if (!film) return;
    const [source] = editorSources(film.organizationId, [asset], []);
    if (!source) return;
    savedIdsRef.current = [...savedIdsRef.current, asset.id.toLowerCase()];
    setSavedSources((current) => (current.some((entry) => entry.key === source.key) ? current : [source, ...current]));
  }, []);
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  /** True while a right-side chat proposal draft is open on screen (S5): locks every edit path at `change()`. */
  const draftLockedRef = useRef(false);
  const isEditLocked = () => blockedRef.current || draftLockedRef.current;
  const setDraftLocked = useCallback((locked: boolean) => {
    draftLockedRef.current = locked;
  }, []);
  const docRef = useRef(doc);
  docRef.current = doc;
  const unknownRef = useRef(unknownRates);
  unknownRef.current = unknownRates;
  const variableRef = useRef(variableRates);
  variableRef.current = variableRates;
  const tentativeRef = useRef(tentative);
  tentativeRef.current = tentative;
  /** Footage that gets no frame data when stored: not measured, or not evenly spaced. */
  const unmeasuredSources = () => [...Object.keys(unknownRef.current), ...Object.keys(variableRef.current)];
  /** Stored clips by id: what each cut carries that v2 does not own (lib/brand-studio/editor-v2/stored.ts). */
  const catalogue = useRef<Record<string, ComposeClip>>({});
  /** Reading and writing the shared key, kept in step with other tabs (lib/brand-studio/editor-v2/film-session.ts). */
  const sessionRef = useRef<FilmSession | null>(null);
  /** Another tab overwrote this screen's cuts: the bar with two choices is up. */
  const [conflict, setConflict] = useState<FilmConflict | null>(null);
  const deepLinkRead = useRef(false);

  // Server persistence & analysis state (real mode only).
  const defaultFilmTitle = real
    ? (real.filmTitle ??
        (real.organizationName ? fill(copy.real.filmName, { name: real.organizationName }) : copy.real.untitledFilm))
    : '';
  const [serverProjects, setServerProjects] = useState<VideoProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(real?.filmId ?? null);
  const [activeProjectTitle, setActiveProjectTitle] = useState<string>(defaultFilmTitle);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const saveStateRef = useRef<SaveState>('idle');
  saveStateRef.current = saveState;
  const [naturalFirst, setNaturalFirst] = useState<{ width: number; height: number } | null>(null);
  const naturalFirstRef = useRef<{ width: number; height: number } | null>(null);
  naturalFirstRef.current = naturalFirst;
  const statsRef = useRef<Record<string, FrameStats>>(stats);
  statsRef.current = stats;
  const makeAiCaptionsRef = useRef<() => Promise<void>>(async () => {});
  const [soundAnalysis, setSoundAnalysis] = useState<SoundAnalysisSnapshot>({
    measuredLufs: null,
    speechRegions: [],
    voiceWaveform: [],
    musicWaveform: [],
  });
  const [soundBypass, setSoundBypass] = useState(false);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [silenceBusy, setSilenceBusy] = useState(false);
  const soundEngineRef = useRef<ReturnType<typeof createSoundPreviewEngine> | null>(null);
  const serverMetaRef = useRef<{
    projectId: string | null;
    title: string;
    revision: number;
    pendingCreate: boolean;
    dirty: boolean;
    lastSyncedSig: string | null;
  }>({
    projectId: real?.filmId ?? null,
    title: real?.filmTitle ?? '',
    revision: 0,
    pendingCreate: false,
    dirty: false,
    lastSyncedSig: null,
  });
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const referenceImages = useMemo(() => real?.referenceImages ?? [], [real?.referenceImages]);
  const audioTracks = useMemo(() => real?.audioTracks ?? [], [real?.audioTracks]);

  const reportNaturalFirst = useCallback((width: number, height: number) => {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
    setNaturalFirst((prev) => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
  }, []);

  // Frame averages of materials and references.
  useEffect(() => {
    if (isReal) return;
    let alive = true;
    const sources: Array<[string, string]> = [
      ...FIXTURE_MATERIALS.map((material): [string, string] => [material.src, material.poster]),
      ...FIXTURE_REFERENCES.map((reference): [string, string] => [reference.src, reference.src]),
    ];
    void Promise.all(sources.map(async ([key, poster]) => [key, await loadStats(poster)] as const)).then((entries) => {
      if (!alive) return;
      const next: Record<string, FrameStats> = {};
      for (const [key, value] of entries) if (value) next[key] = value;
      setStats(next);
    });
    return () => {
      alive = false;
    };
  }, [isReal]);

  // Real-film frame sampling (`FrameStats`) for clip thumbs & brand reference images.
  useEffect(() => {
    if (!isReal || status !== 'ready') return;
    let alive = true;
    const missing: Array<[string, string]> = [];
    for (const clip of doc.sequence.clips) {
      if (clip.thumbUrl && !stats[clip.srcUrl]) missing.push([clip.srcUrl, clip.thumbUrl]);
    }
    for (const refImg of referenceImages) {
      const thumb = refImg.thumbUrl ?? refImg.url;
      if (thumb && !stats[refImg.url]) missing.push([refImg.url, thumb]);
    }
    if (missing.length === 0) return;
    void Promise.all(missing.map(async ([key, src]) => [key, await sampleImageStats(src)] as const)).then((entries) => {
      if (!alive || exportJobSnapshot().status === 'running') return;
      const found = entries.filter((entry): entry is [string, FrameStats] => entry[1] !== null);
      if (found.length === 0) return;
      setStats((prev) => ({ ...prev, ...Object.fromEntries(found) }));
    });
    return () => {
      alive = false;
    };
  }, [isReal, status, doc.sequence.clips, referenceImages, stats]);

  // Layout preferences are loaded in layout effect before paint to minimize visual jump after SSR.
  useIsoLayoutEffect(() => {
    const loadedLayout = loadEditorLayout();
    layoutRef.current = loadedLayout;
    setLayout(loadedLayout);
  }, []);
  // A person's keys and their keyboard's modifier, read after mount so the first paint matches the server.
  useEffect(() => {
    setShortcutPrefsState(loadShortcutPrefs());
    setMac(/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent));
  }, []);
  // Parallel-tracks toolbar preferences (linkage switch, Overlay kind, auto snap) loaded only when tracks switch is open (C6).
  useEffect(() => {
    if (!tracksOpen) return;
    const loaded = loadTracksPrefs();
    tracksPrefsRef.current = loaded;
    setLinkageState(loaded.linkage);
    setLinkageOverlayState(loaded.linkageOverlay);
    setMagnetState(loaded.snap);
  }, [tracksOpen]);
  const setAssistDock = useCallback((dock: AssistDock) => {
    const next = withAssistDock(layoutRef.current, dock, defaultAssistDockRef.current);
    if (next === layoutRef.current) return;
    layoutRef.current = next;
    setLayout(next);
    saveEditorLayout(next);
  }, []);
  const setTimelineHeight = useCallback((height: number | null, commit = false) => {
    const next = withTimelineHeight(layoutRef.current, height);
    if (next === layoutRef.current) return;
    layoutRef.current = next;
    setLayout(next);
    if (commit) saveEditorLayout(next);
  }, []);
  const setLaneHeight = useCallback((kind: LaneKind, height: number | null, commit = false) => {
    const next = withLaneHeight(layoutRef.current, kind, height);
    if (next === layoutRef.current) return;
    layoutRef.current = next;
    setLayout(next);
    if (commit) saveEditorLayout(next);
  }, []);
  const setShortcutPrefs = useCallback((next: ShortcutPrefs) => {
    setShortcutPrefsState(next);
    saveShortcutPrefs(next);
  }, []);
  const shortcutMap = useMemo(() => effectiveBindings(shortcutPrefs), [shortcutPrefs]);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const say = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  // On a real film the cuts come from the document (and its undo history), the captions from the stored
  // film: all of them, each at its offset into its cut (spec E, item A); one past the end is not shown.
  // The same view feeds the preview, the lanes, the lists and the export (`filmForExport`).
  const storedHasOwnedOverlays = useMemo(() => hasStoredOwnedOverlays(storedFilm), [storedFilm]);
  const legacyOverlayCount = useMemo(() => legacyOverlayCountOf(storedFilm), [storedFilm]);
  const maxOwnedOverlays = Math.max(0, MAX_OVERLAY_CLIPS - legacyOverlayCount);
  const maxOwnedOverlaysRef = useRef(maxOwnedOverlays);
  maxOwnedOverlaysRef.current = maxOwnedOverlays;

  const captionsTouchedRef = useRef(false);
  const musicTouchedRef = useRef(false);

  const buildPersistOptions = useCallback(
    (curDoc: EditorDoc, extraKnown?: Record<string, ComposeClip>, includeOverlays = tracksOpenRef.current) => ({
      known: extraKnown ?? catalogue.current,
      unmeasuredSources: unmeasuredSources(),
      tentative: tentativeRef.current,
      writeOverlays: includeOverlays,
      writeCaptions: captionsTouchedRef.current,
      ...(musicTouchedRef.current ? { music: curDoc.music, musicVolume: curDoc.sound.musicVolume } : {}),
      editorV2: editorV2StateOf(curDoc),
    }),
    [],
  );

  const docSequence = doc.sequence;
  const filmView = useMemo(
    (): StoredFilmView | null =>
      isReal
        ? storedFilmView(docSequence, storedFilm ?? emptyComposerProject(docSequence.aspect), {
            known: catalogue.current,
            unmeasuredSources: unmeasuredSources(),
            tentative,
            writeOverlays: tracksOpen,
            writeCaptions: captionsTouchedRef.current,
            ...(musicTouchedRef.current ? { music: doc.music, musicVolume: doc.sound.musicVolume } : {}),
            editorV2: editorV2StateOf(doc),
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes cleanly on doc edits and metadata changes
    [isReal, doc, docSequence, storedFilm, tentative, unknownRates, variableRates, tracksOpen],
  );
  /**
   * Read-only `StoredFilmView` for an unapplied chat draft (S1): includes `inheritClip` entries for
   * pending split pairs WITHOUT mutating `catalogue.current`, so the draft preview matches the applied
   * film identically (including parent-scoped colour grades and sound offsets).
   */
  const previewDraftView = useCallback(
    (draftSequence: FrameSequence, inherit?: ReadonlyArray<readonly [string, string]>): StoredFilmView | null => {
      if (!isReal) return null;
      let known: Record<string, ComposeClip> = catalogue.current;
      if (inherit && inherit.length > 0) {
        known = { ...catalogue.current };
        for (const [to, from] of inherit) {
          const origin = known[from];
          if (origin && !known[to]) known[to] = inheritClip(origin, to);
        }
      }
      const curDoc = docRef.current;
      return storedFilmView(draftSequence, storedFilm ?? emptyComposerProject(draftSequence.aspect), {
        known,
        unmeasuredSources: unmeasuredSources(),
        tentative,
        writeOverlays: tracksOpen,
        writeCaptions: captionsTouchedRef.current || JSON.stringify(draftSequence.captions) !== JSON.stringify(curDoc.sequence.captions),
        ...(musicTouchedRef.current ? { music: curDoc.music, musicVolume: curDoc.sound.musicVolume } : {}),
        editorV2: editorV2StateOf(curDoc),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- matches `filmView` dependencies
    [isReal, storedFilm, tentative, unknownRates, variableRates, tracksOpen],
  );
  const sequence = filmView ? filmView.sequence : docSequence;
  const fps = sequence.fps;
  const spans = useMemo(() => spansOf(sequence), [sequence]);
  const total = useMemo(() => filmFrames(sequence), [sequence]);
  const lastFrame = Math.max(0, total - 1);
  const frame = useMemo(() => frameStateAt(sequence, playhead), [sequence, playhead]);
  const activeClip = frame.active;
  const durationSec = total / fps;
  const playheadSec = frame.frame / fps;
  const settled = useMemo(() => settleScope(sequence, scopeMode, selection), [sequence, scopeMode, selection]);
  const targetIds = useMemo(() => scopeClipIds(sequence, settled.mode, settled.selection, playhead), [sequence, settled, playhead]);

  /**
   * One undo step: `mutate` returns the next document, or `null` when nothing changes. A slider passes
   * `coalesce` so one drag is one step, not one per pixel.
   */
  const change = useCallback((mutate: (current: EditorDoc) => EditorDoc | null, coalesce?: string) => {
    // A real film that is loading, read-only, or previewing an open chat draft takes no edits (S5).
    if (isEditLocked()) return;
    const { merge, mark } = mergeWindow(lastChange.current, coalesce, Date.now());
    lastChange.current = mark;
    setStored((current) => applyChange(current, mutate(current.doc), merge));
  }, []);

  /** A change to the cuts. `inherit` pairs each new cut with the cut whose look and framing it keeps. */
  const edit = useCallback(
    (
      mutate: (current: FrameSequence) => FrameSequence,
      inherit?: ReadonlyArray<readonly [string, string]>,
      coalesce?: string,
      liftedClipIds?: readonly string[],
    ) => {
      if (isEditLocked()) return;
      if (inherit) remember(inherit);
      change(
        (current) =>
          withSequence(current, mutate(current.sequence), inherit, {
            linkage: effectiveOverlayLinkageRef.current,
            ...(liftedClipIds && liftedClipIds.length > 0 ? { liftedClipIds } : {}),
          }),
        coalesce,
      );
    },
    [change],
  );

  const applyDocPatchToDoc = useCallback(
    (current: EditorDoc, patch: AssistDocPatch): EditorDoc => {
      let next = current;
      if (patch.canvas !== undefined) {
        const dims = resolveCanvasDimensions(next.sequence.aspect, patch.canvas, naturalFirstRef.current);
        const mappedAspect = nearestComposeAspect(dims.width, dims.height);
        next = {
          ...withSequence(next, setSequenceAspect(next.sequence, mappedAspect), undefined, {
            linkage: effectiveOverlayLinkageRef.current,
          }),
          canvas: patch.canvas,
        };
      }
      if (patch.clearLooks) {
        const looks = { ...next.looks };
        for (const c of next.sequence.clips) delete looks[c.id];
        next = { ...next, looks };
      } else if (patch.looks) {
        const looks = { ...next.looks };
        for (const [id, look] of Object.entries(patch.looks)) {
          if (look) looks[id] = look;
          else delete looks[id];
        }
        next = { ...next, looks };
      }
      if (patch.autoColor) {
        const sMap = statsRef.current;
        const fStats = next.sequence.clips.map((c) => sMap[c.srcUrl]).filter((v): v is FrameStats => !!v);
        const autoLooks = balanceLooks(next.sequence, next.sequence.clips.map((c) => c.id), sMap, filmTarget(fStats), 'auto');
        next = { ...next, looks: { ...next.looks, ...autoLooks } };
      } else if (patch.matchFirstColor) {
        const sMap = statsRef.current;
        const first = next.sequence.clips[0];
        const target = first ? sMap[first.srcUrl] : undefined;
        if (target) {
          const matchLooks = balanceLooks(
            next.sequence,
            next.sequence.clips.slice(1).map((c) => c.id),
            sMap,
            target,
            'match',
            fill(copy.panel.cut, { number: 1 }),
          );
          next = { ...next, looks: { ...next.looks, ...matchLooks } };
        }
      }
      if (patch.removeMusic) {
        musicTouchedRef.current = true;
        next = { ...next, music: null };
      }
      if (patch.sound) {
        if (patch.sound.musicVolume !== undefined) musicTouchedRef.current = true;
        next = { ...next, sound: { ...next.sound, ...patch.sound } };
      }
      if (patch.captionSettings) {
        next = { ...next, captionSettings: { ...next.captionSettings, ...patch.captionSettings } };
      }
      return next;
    },
    [copy.panel.cut],
  );

  /**
   * Commits a chat proposal in 1 undo step, lifting the draft lock and recording split `inherit` pairs
   * in `catalogue` (B1 + S5). Still respects `blockedRef` (read-only / loading).
   * Applies both sequence mutations and non-sequence document patches (`docPatch`) atomically in one undo entry.
   */
  const commitChatEdit = useCallback(
    (
      mutate: (current: FrameSequence) => FrameSequence,
      inherit?: ReadonlyArray<readonly [string, string]>,
      docPatch?: AssistDocPatch,
    ): FrameSequence | null => {
      if (blockedRef.current) return null;
      draftLockedRef.current = false;
      if (inherit && inherit.length > 0) remember(inherit);
      const { merge, mark } = mergeWindow(lastChange.current, undefined, Date.now());
      lastChange.current = mark;
      const baseDoc = docRef.current;
      const applyToDoc = (d: EditorDoc): EditorDoc => {
        const mutatedSeq = mutate(d.sequence);
        if (JSON.stringify(mutatedSeq.captions) !== JSON.stringify(d.sequence.captions)) {
          captionsTouchedRef.current = true;
        }
        let next =
          mutatedSeq === d.sequence
            ? d
            : withSequence(d, mutatedSeq, inherit, { linkage: effectiveOverlayLinkageRef.current });
        if (docPatch) next = applyDocPatchToDoc(next, docPatch);
        return next;
      };
      const nextDoc = applyToDoc(baseDoc);
      setStored((current) => applyChange(current, current.doc === baseDoc ? nextDoc : applyToDoc(current.doc), merge));
      if (docPatch?.makeAiCaptions) void makeAiCaptionsRef.current();
      return nextDoc.sequence;
    },
    [applyDocPatchToDoc],
  );

  const undo = useCallback(() => {
    if (isEditLocked()) return;
    setStored((current) => {
      const result = undoHistory(current.history, current.doc);
      return result ? { doc: result.doc, history: result.history } : current;
    });
  }, []);
  const redo = useCallback(() => {
    if (isEditLocked()) return;
    setStored((current) => {
      const result = redoHistory(current.history, current.doc);
      return result ? { doc: result.doc, history: result.history } : current;
    });
  }, []);

  // ── The organization's film: read, written, kept in step with the other screens ──

  /**
   * A new cut (a split's right half, a copy) carries what the cut it came from carried, and remembers
   * that cut as its parent (so a colour grade scoped to the parent covers it in the export).
   */
  function remember(pairs: ReadonlyArray<readonly [string, string]>) {
    for (const [to, from] of pairs) {
      const origin = catalogue.current[from];
      if (origin && !catalogue.current[to]) catalogue.current[to] = inheritClip(origin, to);
    }
  }

  const secondsOfSrc = useCallback((src: string): number | null => {
    const source = sourcesRef.current.find((entry) => entry.srcUrl === src);
    return source ? sourceSeconds(source) : null;
  }, []);

  /** What measuring found: rates read, footage that could not be read, footage whose frames are uneven. */
  const noteRates = useCallback((known: Record<string, number>, unknown: readonly string[], variable: readonly string[] = []) => {
    const without = (current: Record<string, true>, srcs: readonly string[]) => {
      if (!srcs.some((src) => current[src])) return current;
      const next = { ...current };
      for (const src of srcs) delete next[src];
      return next;
    };
    const read = Object.keys(known);
    if (read.length > 0) setRates((current) => ({ ...current, ...known }));
    setUnknownRates((current) => ({ ...without(current, read), ...Object.fromEntries(unknown.map((src) => [src, true as const])) }));
    setVariableRates((current) => ({ ...without(current, read.filter((src) => !variable.includes(src))), ...Object.fromEntries(variable.map((src) => [src, true as const])) }));
  }, []);

  /** The footage just read, marked missing or cleared by its latest answer and the organization's record. */
  const noteMissing = useCallback((srcs: readonly string[]) => {
    const film = realRef.current;
    if (!film) return;
    const saved = savedIdsRef.current;
    const record = film.assets && saved.length > 0 ? { ...film.assets, ids: [...film.assets.ids, ...saved] } : film.assets;
    setMissingSources((current) =>
      missingAfterRead(current, srcs, (src) => footageConfirmedMissing(src, footageNotFound(src), film.organizationId, record)),
    );
  }, []);

  /**
   * Opens a stored film for the session: measures the footage that has no frame data yet, puts it on
   * frames, and replaces the film (and clears undo) only if the session still wants it: an edit made
   * while this ran is never replaced (review round 1, item 8).
   */
  const openFilm = useCallback(
    async (session: FilmSession, text: string | null, ticket: number) => {
      const project = parseStoredProject(text) ?? emptyComposerProject('9:16');
      const toMeasure = sourcesToMeasure(project);
      // Footage that has frame data is checked against its file's own count (spec E addendum C3): a block an
      // earlier playback measurement wrote with one picture too many is corrected, and stored so next time.
      const toCheck = [...new Set(project.clips.slice(0, MAX_COMPOSE_CLIPS).map((clip) => clip.srcUrl))].filter((src) => !!src && !toMeasure.includes(src));
      // At most four files at a time (review round 1 of part E, item 10).
      const read = await mapLimit([...toMeasure.map((src) => ({ src, check: false })), ...toCheck.map((src) => ({ src, check: true }))], 4, async ({ src, check }) =>
        check ? ([src, measuredFromTiming((await readFootage(src)).answer)] as const) : ([src, await measureSource(src, secondsOfSrc(src))] as const),
      );
      const entries = read.slice(0, toMeasure.length);
      const checks = read.slice(toMeasure.length);
      if (sessionRef.current !== session) return;
      const measured: Record<string, MeasuredSource | null> = { ...Object.fromEntries(checks.filter(([, seen]) => seen !== null)), ...Object.fromEntries(entries) };
      const film = fromStored(project, measured, { loadOverlays: tracksOpenRef.current });
      const allLoadedClips = [...film.sequence.clips, ...allOverlayClips(film.sequence)];
      const unknown = film.sequence.clips.filter((clip) => film.rateUnknown.includes(clip.id)).map((clip) => clip.srcUrl);
      const known: Record<string, number> = {};
      for (const clip of allLoadedClips) if (!unknown.includes(clip.srcUrl)) known[clip.srcUrl] = clip.sourceFps;
      const variable = Object.entries(measured).filter(([, seen]) => seen?.variable).map(([src]) => src);
      noteRates(known, unknown, variable);
      noteMissing([...toMeasure, ...toCheck]);
      const hydratedSeq = film.sequence;
      if (!session.opened(ticket, hydratedSeq)) return;
      for (const clip of project.clips) catalogue.current[clip.id] = clip;
      captionsTouchedRef.current = Boolean(project.editorV2);
      musicTouchedRef.current = Boolean(project.editorV2 && project.bgm);
      const restored = docStateFromStored(project);
      setTentative(film.tentative && hydratedSeq.clips.length > 0);
      setStoredFilm(project);
      setStored({ doc: { sequence: hydratedSeq, ...restored }, history: { past: [], future: [] } });
      setStatus('ready');
    },
    [secondsOfSrc, noteRates, noteMissing],
  );
  const openFilmRef = useRef(openFilm);
  openFilmRef.current = openFilm;

  /** Hydrates an authoritative server `ComposerProject` without losing local playback state. */
  const applyServerProjectDetail = useCallback(
    async (project: ComposerProject, meta: { id: string; title: string; revision: number }) => {
      serverMetaRef.current = {
        ...serverMetaRef.current,
        projectId: meta.id,
        title: meta.title,
        revision: meta.revision,
        dirty: false,
      };
      setActiveProjectId(meta.id);
      setActiveProjectTitle(meta.title);
      setSaveState('saved');
      const serialized = JSON.stringify(project);
      const film = realRef.current;
      if (film) writeFilmText(film.organizationId, serialized);
      if (sessionRef.current) {
        const ticket = Date.now();
        await openFilmRef.current(sessionRef.current, serialized, ticket);
      }
    },
    [],
  );

  /** The stored film the session says the key now holds (after a write, or a change around the cuts). */
  const showStored = useCallback((text: string | null) => {
    const project = parseStoredProject(text);
    if (!project) return;
    for (const clip of project.clips) catalogue.current[clip.id] = clip;
    setStoredFilm(project);
  }, []);

  // The session: first read after mount, then every write, every other tab's change, focus and leaving.
  // Without browser storage the film lives in memory for this visit.
  useEffect(() => {
    const film = realRef.current;
    if (!film) return;
    let session: FilmSession | null = null;
    session = createFilmSession({
      store: { read: () => readFilmText(film.organizationId), write: (text) => writeFilmText(film.organizationId, text) },
      clock: { set: (run, ms) => window.setTimeout(run, ms), clear: (handle) => window.clearTimeout(handle as number) },
      host: {
        open: (text, ticket) => void openFilmRef.current(session!, text, ticket),
        show: showStored,
        conflict: setConflict,
        storageFailed: () => setStorageOk(false),
      },
      merge: (text, seqArg) =>
        mergeFilmText(text, seqArg, buildPersistOptions(docRef.current)),
      canEdit: film.canEdit,
    });
    sessionRef.current = session;
    session.start();
    const stopWatching = watchFilmText(film.organizationId, () => session!.external());
    const onFocus = () => session!.focus();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') session!.flush();
    };
    const onPageHide = () => session!.flush();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      stopWatching();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      session!.dispose();
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, [showStored, buildPersistOptions]);

  // Every change to `doc.sequence` marks filmSession; additionally mirror `editorV2` / `music` edits locally
  // and schedule 800ms debounced server save for server persistence & clean exit UX.
  const flushServerSave = useCallback(
    async (keepalive = false) => {
      const film = realRef.current;
      if (!film || !film.canEdit) return;
      const curDoc = docRef.current;
      const currentStored = storedFilm ?? emptyComposerProject(curDoc.sequence.aspect);
      const persisted = storedFilmView(curDoc.sequence, currentStored, buildPersistOptions(curDoc)).film;
      writeFilmText(film.organizationId, JSON.stringify(persisted));

      const meta = serverMetaRef.current;
      if (!meta.dirty) return;
      if (keepalive && meta.projectId) {
        void saveServerProject(
          film.organizationId,
          {
            projectId: meta.projectId,
            aspect: curDoc.sequence.aspect,
            timeline: persisted,
            ...(meta.title ? { title: meta.title } : {}),
            expectedRevision: meta.revision,
          },
          { keepalive: true },
        );
        return;
      }
      if (meta.pendingCreate) return;
      setSaveState('saving');

      if (!meta.projectId) {
        const hasContent =
          curDoc.sequence.clips.length > 0 ||
          curDoc.sequence.captions.length > 0 ||
          Boolean(curDoc.music) ||
          Boolean(curDoc.canvas);
        if (!hasContent) {
          setSaveState('idle');
          return;
        }
        meta.pendingCreate = true;
        const created = await createServerProject(film.organizationId, {
          requestId: `edv2-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          ...(meta.title ? { title: meta.title } : {}),
          aspect: curDoc.sequence.aspect,
          timeline: persisted,
          ...(film.brandProjectId ? { brandProjectId: film.brandProjectId } : {}),
          ...(film.locale ? { locale: film.locale } : {}),
        });
        meta.pendingCreate = false;
        if (created.ok) {
          meta.projectId = created.project.id;
          meta.title = created.project.title;
          meta.revision = created.project.revision;
          meta.dirty = false;
          setActiveProjectId(created.project.id);
          setActiveProjectTitle(created.project.title);
          setServerProjects((prev) => [
            {
              id: created.project.id,
              organizationId: film.organizationId,
              title: created.project.title,
              aspect: created.project.aspect,
              status: created.project.status,
              revision: created.project.revision,
              clipCount: curDoc.sequence.clips.length,
              durationSec:
                curDoc.sequence.fps > 0
                  ? curDoc.sequence.clips.reduce((sum, clip) => sum + clip.frames, 0) / curDoc.sequence.fps
                  : 0,
              thumbUrl: curDoc.sequence.clips[0]?.thumbUrl ?? null,
              completedAt: null,
              brandProjectId: created.project.brandProjectId,
              createdAt: created.project.createdAt,
              updatedAt: created.project.updatedAt,
            },
            ...prev.filter((p) => p.id !== created.project.id),
          ]);
          setSaveState('saved');
        } else {
          setSaveState(created.status === 0 ? 'offline' : 'dirty');
        }
        return;
      }

      const res = await saveServerProject(film.organizationId, {
        projectId: meta.projectId,
        aspect: curDoc.sequence.aspect,
        timeline: persisted,
        ...(meta.title ? { title: meta.title } : {}),
        expectedRevision: meta.revision,
      });
      if (res.ok) {
        meta.revision = res.project.revision;
        meta.dirty = false;
        setServerProjects((prev) =>
          prev.map((p) =>
            p.id === res.project.id
              ? { ...p, title: res.project.title, aspect: res.project.aspect, revision: res.project.revision, updatedAt: res.project.updatedAt }
              : p,
          ),
        );
        setSaveState('saved');
      } else if (res.code === 'conflict') {
        setSaveState('conflict');
      } else {
        setSaveState(res.status === 0 ? 'offline' : 'dirty');
      }
    },
    [storedFilm, buildPersistOptions],
  );
  const flushServerSaveRef = useRef(flushServerSave);
  flushServerSaveRef.current = flushServerSave;

  // Initial server project fetch on mount (real mode + explicit serverSync opt-in).
  useEffect(() => {
    const film = realRef.current;
    if (!film || !film.serverSync) return;
    const ac = new AbortController();
    void listServerProjects(film.organizationId, film.filmId, ac.signal).then(async (res) => {
      if (ac.signal.aborted || !res.ok || exportJobSnapshot().status === 'running') return;
      setServerProjects(res.projects);
      if (res.project && docRef.current.sequence.clips.length === 0 && !serverMetaRef.current.dirty) {
        await applyServerProjectDetail(res.project.timeline, {
          id: res.project.id,
          title: res.project.title,
          revision: res.project.revision,
        });
      } else if (res.project && !serverMetaRef.current.projectId) {
        serverMetaRef.current.projectId = res.project.id;
        serverMetaRef.current.title = res.project.title;
        serverMetaRef.current.revision = res.project.revision;
        setActiveProjectId(res.project.id);
        setActiveProjectTitle(res.project.title);
      }
    });
    return () => ac.abort();
  }, [applyServerProjectDetail]);

  // Every change to `doc` triggers local mirror + 800ms debounced server save (when `serverSync` is enabled).
  useEffect(() => {
    if (!isReal || status !== 'ready') return;
    sessionRef.current?.edited(doc.sequence);
    if (!realRef.current?.serverSync || !realRef.current?.canEdit) return;
    const sig = JSON.stringify([doc.sequence, editorV2StateOf(doc), doc.music?.id ?? null]);
    if (serverMetaRef.current.lastSyncedSig === null) {
      serverMetaRef.current.lastSyncedSig = sig;
      return;
    }
    if (sig === serverMetaRef.current.lastSyncedSig) return;
    serverMetaRef.current.lastSyncedSig = sig;
    serverMetaRef.current.dirty = true;
    setSaveState('dirty');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void flushServerSaveRef.current(false);
    }, 800);
  }, [isReal, status, doc]);

  // Pagehide keepalive flush & conditional `beforeunload` warning only when unsaved/exporting.
  useEffect(() => {
    if (!isReal) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const busyExport = exportJobSnapshot().status === 'running';
      const dirtyOrSaving =
        Boolean(realRef.current?.serverSync) &&
        (saveStateRef.current === 'dirty' || saveStateRef.current === 'saving' || serverMetaRef.current.dirty);
      if (busyExport || dirtyOrSaving) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    const onPageHideFlush = () => {
      if (realRef.current?.serverSync && serverMetaRef.current.dirty) void flushServerSaveRef.current(true);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onPageHideFlush);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onPageHideFlush);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [isReal]);

  // Real Web Audio analysis + live playback mastering engine (real mode only).
  useEffect(() => {
    if (!isReal || typeof window === 'undefined') return;
    const engine = createSoundPreviewEngine();
    soundEngineRef.current = engine;
    return () => {
      engine.dispose();
      if (soundEngineRef.current === engine) soundEngineRef.current = null;
    };
  }, [isReal]);

  useEffect(() => {
    if (!isReal || status !== 'ready' || !soundEngineRef.current) return;
    const ac = new AbortController();
    const timer = setTimeout(() => {
      if (exportJobSnapshot().status === 'running') return;
      void soundEngineRef.current?.analyze(sequence, doc.music, ac.signal).then((snapshot) => {
        if (ac.signal.aborted || exportJobSnapshot().status === 'running') return;
        setSoundAnalysis((prev) =>
          prev.measuredLufs === snapshot.measuredLufs &&
          prev.speechRegions.length === 0 &&
          snapshot.speechRegions.length === 0 &&
          prev.voiceWaveform.length === 0 &&
          snapshot.voiceWaveform.length === 0 &&
          prev.musicWaveform.length === 0 &&
          snapshot.musicWaveform.length === 0
            ? prev
            : snapshot,
        );
      });
    }, 220);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [isReal, status, sequence, doc.music]);

  useEffect(() => {
    if (!isReal || status !== 'ready' || !soundEngineRef.current) return;
    soundEngineRef.current.syncPlayback({
      playing: rate !== 0,
      currentSec: playheadSec,
      totalSec: durationSec,
      playbackRate: Math.abs(rate) || 1,
      clips: sequence.clips,
      fps,
      music: doc.music,
      sound: doc.sound,
      speechRegions: soundAnalysis.speechRegions,
      measuredLufs: soundAnalysis.measuredLufs,
      bypass: soundBypass,
    });
  }, [isReal, status, rate, playheadSec, durationSec, sequence.clips, fps, doc.music, doc.sound, soundAnalysis, soundBypass]);

  /**
   * The stored film the export carries besides the cuts (real film only; `null` on the sample film).
   */
  const filmForExport = useCallback((): StoredFilmView | null => {
    const film = realRef.current;
    if (!film) return null;
    sessionRef.current?.flush();
    const read = readFilmText(film.organizationId);
    const curDoc = docRef.current;
    const current = (read.ok ? parseStoredProject(read.text) : null) ?? emptyComposerProject(curDoc.sequence.aspect);
    return storedFilmView(curDoc.sequence, current, buildPersistOptions(curDoc));
  }, [buildPersistOptions]);

  /** The bar's two choices when another tab overwrote this screen's cuts. */
  const keepThisFilm = useCallback(() => sessionRef.current?.keep(), []);
  const openOtherFilm = useCallback(() => sessionRef.current?.openOther(), []);

  // ── Moving through the film: always on a whole frame ──
  const seek = useCallback((target: number) => setPlayhead(Math.min(Math.max(0, Math.round(target)), lastFrame)), [lastFrame]);
  const step = useCallback(
    (frames: number) => {
      setRate(0);
      setPlayhead((current) => Math.min(Math.max(0, current + frames), lastFrame));
    },
    [lastFrame],
  );
  const toCut = useCallback(
    (direction: -1 | 1) => {
      setRate(0);
      setPlayhead((current) => neighbourCut(sequence, current, direction));
    },
    [sequence],
  );
  const setPlaying = useCallback((on: boolean) => setRate(on ? 1 : 0), []);
  const shuttle = useCallback((direction: -1 | 0 | 1) => {
    setRate((current) => {
      if (direction === 0) return 0;
      if (direction === 1) return current > 0 ? Math.min(4, current * 2) : 1;
      return current < 0 ? Math.max(-4, current * 2) : -1;
    });
  }, []);
  const zoom = useCallback((kind: ZoomCommand['kind']) => setZoomCommand((current) => ({ kind, n: current.n + 1 })), []);

  const select = useCallback((clipId: string, additive: boolean) => {
    setSelectedTitleId(null);
    setSelection((current) => {
      if (!additive) {
        // W6: with tracks switch open, clicking an already-selected clip keeps it selected (deselect via blank click / Esc / Alt+X).
        if (tracksOpenRef.current) return [clipId];
        return current.length === 1 && current[0] === clipId ? [] : [clipId];
      }
      return current.includes(clipId) ? current.filter((id) => id !== clipId) : [...current, clipId];
    });
    setScopeMode('selected');
  }, []);
  const selectAll = useCallback(() => {
    setSelectedTitleId(null);
    setSelection(sequence.clips.map((clip) => clip.id));
    setScopeMode('selected');
  }, [sequence]);
  const clearSelection = useCallback(() => {
    setSelection([]);
    setSelectedTitleId(null);
    setScopeMode((mode) => (mode === 'selected' ? 'all' : mode));
  }, []);

  const sayTrackRefusal = useCallback(
    (refused: TrackRefusal | undefined) => {
      if (!refused) return;
      if (refused === 'track_limit') {
        say(tracksCopy ? fill(tracksCopy.toast.trackLimit, { max: MAX_OVERLAY_TRACKS }) : copy.toast.full);
      } else if (refused === 'overlay_limit') {
        say(tracksCopy ? fill(tracksCopy.toast.overlayLimit, { max: MAX_OVERLAY_CLIPS }) : copy.toast.full);
      } else if (refused === 'last_main_cut') {
        say(tracksCopy ? tracksCopy.toast.cannotLiftLast : copy.toast.lastCut);
      } else if (refused === 'below_main') {
        say(tracksCopy ? tracksCopy.toast.cannotDropBelowMain : copy.toast.full);
      } else if (refused === 'clip_limit') {
        say(cutLimitLine(copy));
      }
    },
    [tracksCopy, copy, say],
  );

  // ── Cut ──
  const splitAtPlayhead = useCallback(() => {
    if (isEditLocked()) return;
    if (tracksOpen && selection.length === 1) {
      const ov = findOverlayClip(sequence, selection[0]!);
      if (ov) {
        const id = newId('cut');
        const outcome = splitOverlayAtFrame(sequence, ov.clip.id, playhead, id, maxOwnedOverlaysRef.current);
        if (!outcome.ok) {
          if (outcome.refused === 'overlay_limit') return sayTrackRefusal('overlay_limit');
          return say(copy.toast.splitNo);
        }
        edit(() => outcome.seq, outcome.inherit);
        return;
      }
    }
    if (sequence.clips.length >= MAX_COMPOSE_CLIPS) return say(cutLimitLine(copy));
    const parent = frameStateAt(sequence, playhead).active;
    if (!parent || parent.offset === 0) return say(copy.toast.splitNo);
    const id = newId('cut');
    edit((current) => splitAtFrame(current, playhead, id), [[id, parent.clip.id]]);
  }, [tracksOpen, selection, sequence, playhead, edit, say, sayTrackRefusal, copy]);

  const splitAllAtPlayhead = useCallback(() => {
    if (!tracksOpen || isEditLocked()) return;
    const outcome = splitAllTracksAtFrame(sequence, playhead, () => newId('cut'), MAX_COMPOSE_CLIPS, maxOwnedOverlaysRef.current);
    if (!outcome.ok) {
      if (outcome.refused === 'overlay_limit') return sayTrackRefusal('overlay_limit');
      return say(tracksCopy?.toast.splitAllNo ?? copy.toast.splitNo);
    }
    edit(() => outcome.seq, outcome.inherit);
  }, [tracksOpen, tracksCopy, sequence, playhead, edit, say, sayTrackRefusal, copy]);

  const trimToPlayhead = useCallback(
    (edge: 'start' | 'end') => {
      if (isEditLocked()) return;
      if (tracksOpen && selection.length === 1) {
        const ov = findOverlayClip(sequence, selection[0]!);
        if (ov) {
          const offset = playhead - ov.clip.startFrame;
          if (offset <= 0 || offset >= ov.clip.frames) return;
          if (edge === 'start') {
            edit((current) => trimOverlayEdge(current, ov.clip.id, 'start', offset).seq);
          } else {
            edit((current) => trimOverlayEdge(current, ov.clip.id, 'end', offset - ov.clip.frames).seq);
          }
          return;
        }
      }
      const active = frameStateAt(sequence, playhead).active;
      if (!active || active.offset === 0) return;
      if (edge === 'start') {
        edit((current) => trimClipEdge(current, active.index, 'start', active.offset).seq);
        seek(active.start);
      } else {
        edit((current) => trimClipEdge(current, active.index, 'end', active.offset - active.clip.frames).seq);
      }
    },
    [tracksOpen, selection, sequence, playhead, edit, seek],
  );

  const trimEdge = useCallback(
    (index: number, edge: 'start' | 'end', delta: number) => edit((current) => trimClipEdge(current, index, edge, delta).seq),
    [edit],
  );
  const trimOverlay = useCallback(
    (clipId: string, edge: 'start' | 'end', delta: number) => {
      if (!tracksOpen || isEditLocked()) return;
      noteTrackOp();
      edit((current) => trimOverlayEdge(current, clipId, edge, delta).seq);
    },
    [tracksOpen, edit, noteTrackOp],
  );
  const moveClip = useCallback((from: number, to: number) => edit((current) => moveClipInSequence(current, from, to)), [edit]);

  const liftToOverlay = useCallback(
    (
      mainIndex: number,
      target: { kind: 'overlay-row'; trackIndex: number } | { kind: 'new-track'; insertTrackIndex: number },
      dropFrame: number,
    ) => {
      if (!tracksOpen || isEditLocked()) return false;
      const lifted = docRef.current.sequence.clips[mainIndex];
      if (!lifted) return false;
      const outcome = liftMainCutToOverlay(docRef.current.sequence, mainIndex, target, dropFrame, {
        linkage: effectiveOverlayLinkageRef.current,
        maxOwnedOverlays: maxOwnedOverlaysRef.current,
      });
      if (!outcome.ok) {
        sayTrackRefusal(outcome.refused);
        return false;
      }
      noteTrackOp();
      edit(() => outcome.seq, undefined, undefined, [lifted.id]);
      return true;
    },
    [tracksOpen, edit, sayTrackRefusal, noteTrackOp],
  );

  const dropToMain = useCallback(
    (clipId: string, insertIndex: number) => {
      if (!tracksOpen || isEditLocked()) return false;
      const outcome = dropOverlayToMain(docRef.current.sequence, clipId, insertIndex, MAX_COMPOSE_CLIPS);
      if (!outcome.ok) {
        sayTrackRefusal(outcome.refused);
        return false;
      }
      noteTrackOp();
      edit(() => outcome.seq);
      return true;
    },
    [tracksOpen, edit, sayTrackRefusal, noteTrackOp],
  );

  const moveOverlay = useCallback(
    (
      clipId: string,
      target: { kind: 'overlay-row'; trackIndex: number } | { kind: 'new-track'; insertTrackIndex: number },
      startFrame: number,
    ) => {
      if (!tracksOpen || isEditLocked()) return false;
      const outcome = moveOverlayClip(docRef.current.sequence, clipId, target, startFrame);
      if (!outcome.ok) {
        sayTrackRefusal(outcome.refused);
        return false;
      }
      noteTrackOp();
      edit(() => outcome.seq);
      return true;
    },
    [tracksOpen, edit, sayTrackRefusal, noteTrackOp],
  );

  const moveSelectedUp = useCallback(() => {
    if (!tracksOpen || isEditLocked()) return false;
    const seqNow = docRef.current.sequence;
    const targetId =
      selection.length === 1 ? selection[0]! : frameStateAt(seqNow, playhead).active?.clip.id ?? null;
    if (!targetId) return false;
    const wasMain = seqNow.clips.some((c) => c.id === targetId);
    const outcome = moveClipUpOneTrack(seqNow, targetId, {
      linkage: effectiveOverlayLinkageRef.current,
      maxOwnedOverlays: maxOwnedOverlaysRef.current,
    });
    if (!outcome.ok) {
      sayTrackRefusal(outcome.refused);
      return false;
    }
    noteTrackOp();
    edit(() => outcome.seq, undefined, undefined, wasMain ? [targetId] : undefined);
    setSelection([targetId]);
    setScopeMode('selected');
    return true;
  }, [tracksOpen, selection, playhead, edit, sayTrackRefusal, noteTrackOp]);

  const moveSelectedDown = useCallback(() => {
    if (!tracksOpen || isEditLocked()) return false;
    const seqNow = docRef.current.sequence;
    const targetId = selection.length === 1 ? selection[0]! : null;
    if (!targetId) return false;
    const outcome = moveClipDownOneTrack(seqNow, targetId, MAX_COMPOSE_CLIPS);
    if (!outcome.ok) {
      sayTrackRefusal(outcome.refused);
      return false;
    }
    noteTrackOp();
    edit(() => outcome.seq);
    setSelection([targetId]);
    setScopeMode('selected');
    return true;
  }, [tracksOpen, selection, edit, sayTrackRefusal, noteTrackOp]);

  const removeClips = useCallback(
    (ids: readonly string[]) => {
      if (isEditLocked()) return;
      const mainHits = sequence.clips.filter((clip) => ids.includes(clip.id));
      const overlayHits = tracksOpen ? allOverlayClips(sequence).filter((clip) => ids.includes(clip.id)) : [];
      if (mainHits.length === 0 && overlayHits.length === 0) return;
      if (mainHits.length > 0 && mainHits.length >= sequence.clips.length) return say(copy.toast.lastCut);
      if (overlayHits.length > 0) noteTrackOp();
      edit((current) => {
        let next = current;
        if (overlayHits.length > 0) next = removeOverlayClips(next, overlayHits.map((c) => c.id));
        if (mainHits.length > 0) next = removeClipsFromSequence(next, mainHits.map((c) => c.id));
        return next;
      });
      setSelection([]);
    },
    [tracksOpen, sequence, edit, say, copy, noteTrackOp],
  );

  const addMaterial = useCallback(
    (material: FixtureMaterial) => {
      if (isEditLocked()) return;
      if (sequence.clips.length >= MAX_COMPOSE_CLIPS) return say(cutLimitLine(copy));
      const clip = clipOfMaterial(material, newId('cut'), labelOf(material.id), sequence.fps);
      edit((current) => insertClips(current, current.clips.length, [clip]));
    },
    [sequence, edit, say, copy, labelOf],
  );

  /**
   * Puts the organization's footage into the film, whole, after measuring its rate. The first
   * cut of an empty film sets the film's rate (23.976 → 24, 29.97 → 30).
   * - `at: 'end'` (default, matching the materials list): appends at the end of the timeline;
   * - `at: 'playhead'`: inserts at the same cut boundary `pasteClips` uses (`active ? active.index + 1 : clips.length`).
   */
  const addSource = useCallback(
    async (
      source: EditorSource,
      options?: { at?: 'end' | 'playhead'; playhead?: number },
    ): Promise<{ ok: true; index: number; frames: number; fps: number; label: string } | { ok: false; reason: 'blocked' | 'limit' }> => {
      if (isEditLocked()) return { ok: false, reason: 'blocked' };
      if (docRef.current.sequence.clips.length >= MAX_COMPOSE_CLIPS) {
        say(cutLimitLine(copy));
        return { ok: false, reason: 'limit' };
      }
      setBusySource(source.key);
      const measured = await measureSource(source.srcUrl, sourceSeconds(source));
      setBusySource((current) => (current === source.key ? null : current));
      const now = docRef.current.sequence;
      if (isEditLocked()) return { ok: false, reason: 'blocked' };
      if (now.clips.length >= MAX_COMPOSE_CLIPS) {
        say(cutLimitLine(copy));
        return { ok: false, reason: 'limit' };
      }
      const fresh = now.clips.length === 0 && now.captions.length === 0;
      const fps = fresh ? snapFilmFps(measured?.fps ?? null) : now.fps;
      const seconds = sourceSeconds(source) ?? (measured ? measured.frames / measured.fps : null);
      const sourceFps = measured?.fps ?? fps;
      const sourceFrames = measured?.frames ?? sourceFramesOf(seconds ?? 5, sourceFps);
      if (measured) noteRates({ [source.srcUrl]: measured.fps }, [], measured.variable ? [source.srcUrl] : []);
      else noteRates({}, [source.srcUrl]);
      noteMissing([source.srcUrl]);
      // The first cut of an empty film sets its rate: a stand-in when that cut's rate could not be read.
      if (fresh) setTentative(!measured);
      const id = newId('cut');
      catalogue.current[id] = storedClipForSource(source, id, seconds);
      const clipBase: FrameClip = {
        id,
        label: source.label,
        srcUrl: source.srcUrl,
        thumbUrl: source.thumbUrl,
        sourceFps,
        sourceFrames,
        inFrame: 0,
        phase: 0,
        frames: 1,
        speedNum: 1,
        speedDen: 1,
        volume: 1,
        muted: false,
      };
      const placedFrames = clipMaxFrames(clipBase, fps);
      const placement = options?.at ?? 'end';
      const targetPlayhead = options?.playhead ?? 0;
      const nowBase = fresh ? { ...now, fps } : now;
      const nowActive = placement === 'playhead' ? frameStateAt(nowBase, targetPlayhead).active : null;
      const insertedAt = placement === 'playhead' && nowActive ? nowActive.index + 1 : nowBase.clips.length;
      edit((current) => {
        const base = current.clips.length === 0 && current.captions.length === 0 ? { ...current, fps } : current;
        const active = placement === 'playhead' ? frameStateAt(base, targetPlayhead).active : null;
        const atIdx = placement === 'playhead' && active ? active.index + 1 : base.clips.length;
        return insertClips(base, atIdx, [{ ...clipBase, frames: clipMaxFrames(clipBase, base.fps) }]);
      });
      return { ok: true, index: insertedAt, frames: placedFrames, fps, label: source.label };
    },
    [edit, say, copy, noteRates, noteMissing],
  );

  // A `clip=` link (asset hub, video studio): read once, the clip goes on the end, the link is tidied away.
  useEffect(() => {
    const film = realRef.current;
    if (!film || status !== 'ready' || deepLinkRead.current) return;
    deepLinkRead.current = true;
    let key: string | null = null;
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.has('clip')) return;
      key = parseClipParam(url.searchParams.get('clip'));
      url.searchParams.delete('clip');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      return;
    }
    if (!film.canEdit) return;
    const source = deepLinkSource(film.sources, key, docRef.current.sequence);
    if (source) void addSource(source);
  }, [status, addSource]);

  const setSpeed = useCallback((index: number, num: number, den: number) => edit((current) => setSequenceClipSpeed(current, index, num, den)), [edit]);
  const setConstantSpeed = useCallback(
    (index: number, rate: number, coalesce = false) => {
      const clipKey = speedUndoKey(docRef.current.sequence.clips[index]?.id ?? String(index));
      edit((current) => setSequenceClipConstantSpeed(current, index, rate), undefined, coalesce ? clipKey : undefined);
    },
    [edit],
  );
  const setSpeedCurve = useCallback(
    (index: number, points: readonly SpeedPoint[], coalesce = false) => {
      if (isEditLocked()) return;
      // A shape the cut cannot take leaves it as it is and says why (audit A2); the refused move still keeps a
      // drag's undo window open, and the retime is worked out once (review item 8, lib/brand-studio/editor-v2/edit-steps.ts).
      const clipKey = speedUndoKey(docRef.current.sequence.clips[index]?.id ?? String(index));
      runCurveEdit({ doc: docRef.current, change, say: (refused) => say(curveRefusalLine(copy, refused)), linkage: effectiveOverlayLinkageRef.current }, index, points, coalesce ? clipKey : undefined);
    },
    [change, say, copy],
  );
  const resetSpeed = useCallback((index: number) => edit((current) => resetSequenceClipSpeed(current, index)), [edit]);
  const setClipAudio = useCallback(
    (index: number, volume: number, muted: boolean) => edit((current) => setSequenceClipAudio(current, index, volume, muted), undefined, 'clip-volume'),
    [edit],
  );
  const setOverlayConstantSpeed = useCallback(
    (clipId: string, rate: number, coalesce = false) => {
      if (!tracksOpen) return;
      edit((current) => setSequenceOverlayConstantSpeed(current, clipId, rate), undefined, coalesce ? speedUndoKey(clipId) : undefined);
    },
    [tracksOpen, edit],
  );
  const setOverlaySpeedCurve = useCallback(
    (clipId: string, points: readonly SpeedPoint[], coalesce = false) => {
      if (!tracksOpen || isEditLocked()) return;
      const base = docRef.current;
      const first = applyOverlaySpeedCurve(base.sequence, clipId, points);
      change(
        (current) => {
          const result = current === base ? first : applyOverlaySpeedCurve(current.sequence, clipId, points);
          return result.refused ? null : withSequence(current, result.seq, [], { linkage: effectiveOverlayLinkageRef.current });
        },
        coalesce ? speedUndoKey(clipId) : undefined,
      );
      if (first.refused) say(curveRefusalLine(copy, first.refused));
    },
    [tracksOpen, change, say, copy],
  );
  const resetOverlaySpeed = useCallback(
    (clipId: string) => {
      if (!tracksOpen) return;
      edit((current) => setSequenceOverlayConstantSpeed(current, clipId, 1));
    },
    [tracksOpen, edit],
  );
  const setOverlayAudio = useCallback(
    (clipId: string, volume: number, muted: boolean) => {
      if (!tracksOpen) return;
      edit((current) => setSequenceOverlayAudio(current, clipId, volume, muted), undefined, 'clip-volume');
    },
    [tracksOpen, edit],
  );
  const setAspect = useCallback(
    (aspect: ComposeAspect) =>
      change((current) => ({
        ...withSequence(current, setSequenceAspect(current.sequence, aspect), undefined, {
          linkage: effectiveOverlayLinkageRef.current,
        }),
        canvas: { mode: 'preset', presetId: aspect },
      })),
    [change],
  );
  const setCanvas = useCallback(
    (spec: CanvasSpec | null) =>
      change((current) => {
        const dims = resolveCanvasDimensions(current.sequence.aspect, spec, naturalFirst);
        const mappedAspect = nearestComposeAspect(dims.width, dims.height);
        return {
          ...withSequence(current, setSequenceAspect(current.sequence, mappedAspect), undefined, {
            linkage: effectiveOverlayLinkageRef.current,
          }),
          canvas: spec,
        };
      }),
    [change, naturalFirst],
  );

  // Copy, cut, paste, duplicate: whole cuts with their look and framing. Kept in memory, never on the system clipboard.
  const pick = useCallback(
    (): FrameClip[] => {
      const chosen = sequence.clips.filter((clip) => selection.includes(clip.id));
      if (chosen.length > 0) return chosen;
      const active = frameStateAt(sequence, playhead).active;
      return active ? [active.clip] : [];
    },
    [sequence, selection, playhead],
  );
  const copyClips = useCallback(() => {
    const clips = pick();
    if (clips.length === 0) return false;
    const looks: Record<string, ClipLook> = {};
    const reframe: Record<string, Reframe> = {};
    for (const clip of clips) {
      if (doc.looks[clip.id]) looks[clip.id] = doc.looks[clip.id]!;
      if (doc.reframe[clip.id]) reframe[clip.id] = doc.reframe[clip.id]!;
    }
    clipboard.current = { clips, looks, reframe };
    return true;
  }, [pick, doc]);
  const cutClips = useCallback(() => {
    if (isEditLocked()) return;
    const clips = pick();
    if (clips.length === 0 || clips.length >= sequence.clips.length) return clips.length > 0 ? say(copy.toast.lastCut) : undefined;
    copyClips();
    removeClips(clips.map((clip) => clip.id));
  }, [pick, sequence, copyClips, removeClips, say, copy]);
  const insertCopies = useCallback(
    (source: Clipboard, atIndex: number) => {
      if (isEditLocked()) return;
      if (sequence.clips.length + source.clips.length > MAX_COMPOSE_CLIPS) return say(cutLimitLine(copy));
      const copies = source.clips.map((clip) => ({
        ...clip,
        id: newId('cut'),
        ...(clip.speedCurve ? { speedCurve: cloneSpeedCurve(clip.speedCurve) } : {}),
      }));
      remember(copies.map((made, i) => [made.id, source.clips[i]!.id] as const));
      change((current) => {
        const next = withSequence(current, insertClips(current.sequence, atIndex, copies), undefined, {
          linkage: effectiveOverlayLinkageRef.current,
        });
        const looks = { ...next.looks };
        const reframe = { ...next.reframe };
        copies.forEach((made, i) => {
          const from = source.clips[i]!.id;
          if (source.looks[from]) looks[made.id] = source.looks[from]!;
          if (source.reframe[from]) reframe[made.id] = source.reframe[from]!;
        });
        return { ...next, looks, reframe };
      });
      setSelectedTitleId(null);
      setSelection(copies.map((clip) => clip.id));
      setScopeMode('selected');
    },
    [sequence, change, say, copy],
  );
  const pasteClips = useCallback(() => {
    if (!clipboard.current) return;
    const active = frameStateAt(sequence, playhead).active;
    insertCopies(clipboard.current, active ? active.index + 1 : sequence.clips.length);
  }, [sequence, playhead, insertCopies]);
  const duplicateClips = useCallback(() => {
    const clips = pick();
    if (clips.length === 0) return;
    const looks: Record<string, ClipLook> = {};
    const reframe: Record<string, Reframe> = {};
    for (const clip of clips) {
      if (doc.looks[clip.id]) looks[clip.id] = doc.looks[clip.id]!;
      if (doc.reframe[clip.id]) reframe[clip.id] = doc.reframe[clip.id]!;
    }
    const last = Math.max(...clips.map((clip) => sequence.clips.findIndex((entry) => entry.id === clip.id)));
    insertCopies({ clips, looks, reframe }, last + 1);
  }, [pick, doc, sequence, insertCopies]);

  const setReframe = useCallback(
    (ids: readonly string[], next: Partial<Reframe>) => {
      change((current) => {
        const reframe = { ...current.reframe };
        for (const id of ids) reframe[id] = { ...(reframe[id] ?? DEFAULT_REFRAME), ...next };
        return { ...current, reframe };
      }, next.x !== undefined || next.y !== undefined ? 'reframe' : undefined);
    },
    [change],
  );

  const frameRatio = COMPOSE_DIMENSIONS[sequence.aspect].width / COMPOSE_DIMENSIONS[sequence.aspect].height;
  const croppedIds = useMemo(
    () =>
      isReal
        ? []
        : sequence.clips
            .filter((clip) => {
              const material = materialBySrc(clip.srcUrl);
              return !!material && material.ratio > frameRatio * 1.2 && !doc.reframe[clip.id];
            })
            .map((clip) => clip.id),
    [isReal, sequence, frameRatio, doc.reframe],
  );
  const centerOnSubject = useCallback(() => {
    change((current) => {
      const reframe = { ...current.reframe };
      for (const clip of current.sequence.clips) {
        if (!croppedIds.includes(clip.id)) continue;
        reframe[clip.id] = { fit: 'fill', x: materialBySrc(clip.srcUrl)?.focusX ?? 50 };
      }
      return { ...current, reframe };
    });
  }, [change, croppedIds]);

  const addTitle = useCallback(
    (preset: TitlePreset) => {
      const text = preset === 'big' ? copy.cut.titles.bigText : preset === 'lower' ? copy.cut.titles.lowerText : copy.cut.titles.endText;
      const length = Math.round(fps * 2.5);
      const start = preset === 'end' ? Math.max(0, total - length) : Math.min(playhead, Math.max(0, total - fps));
      const id = newId('title');
      change((current) => ({ ...current, titles: [...current.titles, { id, text, preset, start, end: Math.min(total, start + length) }] }));
      setSelection([]);
      setSelectedTitleId(id);
    },
    [change, copy, fps, total, playhead],
  );
  const updateTitle = useCallback(
    (id: string, text: string) => change((current) => ({ ...current, titles: current.titles.map((t) => (t.id === id ? { ...t, text } : t)) }), 'title'),
    [change],
  );
  const removeTitle = useCallback(
    (id: string) => {
      change((current) => ({ ...current, titles: current.titles.filter((t) => t.id !== id) }));
      setSelectedTitleId(null);
    },
    [change],
  );

  // ── Colour ──
  const setLooks = useCallback(
    (looks: Record<string, ClipLook | null>) => {
      change((current) => {
        const next = { ...current.looks };
        for (const [id, look] of Object.entries(looks)) {
          if (look) next[id] = look;
          else delete next[id];
        }
        return { ...current, looks: next };
      });
    },
    [change],
  );

  const filmStats = useMemo(
    () => sequence.clips.map((clip) => stats[clip.srcUrl]).filter((value): value is FrameStats => !!value),
    [sequence, stats],
  );
  const applyAuto = useCallback(
    (ids: readonly string[] = targetIds) => setLooks(balanceLooks(sequence, ids, stats, filmTarget(filmStats), 'auto')),
    [sequence, targetIds, stats, filmStats, setLooks],
  );
  const applyMatch = useCallback(
    (referenceKey: string, label: string, ids: readonly string[] = targetIds) => {
      const target = stats[referenceKey];
      if (!target) return;
      setLooks(balanceLooks(sequence, ids, stats, target, 'match', label));
    },
    [sequence, targetIds, stats, setLooks],
  );
  const applyLook = useCallback(
    (lookId: LookId) => {
      const looks: Record<string, ClipLook> = {};
      for (const id of targetIds) looks[id] = { source: 'look', lookId, detail: LOOK_DETAILS[lookId], strength: 0.85 };
      setLooks(looks);
    },
    [targetIds, setLooks],
  );
  const adjustLook = useCallback(
    (next: { strength?: number; detail?: Partial<GradeDetail>; skinProtect?: number }) => {
      change((current) => {
        const looks = { ...current.looks };
        for (const id of targetIds) {
          const base = looks[id] ?? { source: 'manual' as const, detail: NEUTRAL_DETAIL, strength: 1 };
          looks[id] = {
            ...base,
            ...(next.detail ? { source: base.source === 'look' || base.source === 'manual' ? base.source : 'manual', detail: { ...base.detail, ...next.detail } } : {}),
            ...(next.strength !== undefined ? { strength: next.strength } : {}),
            ...(next.skinProtect !== undefined ? { skinProtect: next.skinProtect } : {}),
          };
        }
        return { ...current, looks };
      }, 'look');
    },
    [change, targetIds],
  );
  const setSkinProtect = useCallback((skinProtect: number) => adjustLook({ skinProtect }), [adjustLook]);
  const saveBrandLook = useCallback(() => {
    const firstLook =
      (activeClip ? doc.looks[activeClip.clip.id] : undefined) ??
      targetIds.map((id) => doc.looks[id]).find(Boolean);
    if (!firstLook) return;
    change((current) => ({ ...current, brandLook: { ...firstLook.detail } }));
    say(copy.color.actions.brand);
  }, [activeClip, doc.looks, targetIds, change, say, copy]);
  const applyBrandLook = useCallback(() => {
    const detail = doc.brandLook ?? LOOK_DETAILS.brand;
    const looks: Record<string, ClipLook> = {};
    for (const id of targetIds) {
      looks[id] = { source: 'look', lookId: 'brand', detail, strength: 0.9, skinProtect: 0.75 };
    }
    setLooks(looks);
  }, [doc.brandLook, targetIds, setLooks]);
  const resetLook = useCallback(() => {
    const looks: Record<string, null> = {};
    for (const id of targetIds) looks[id] = null;
    setLooks(looks);
  }, [targetIds, setLooks]);

  // ── Sound ──
  const setSound = useCallback(
    (next: Partial<SoundState>) => {
      if (next.musicVolume !== undefined) musicTouchedRef.current = true;
      change(
        (current) => ({ ...current, sound: { ...current.sound, ...next } }),
        next.musicVolume !== undefined ? 'music-volume' : undefined,
      );
    },
    [change],
  );
  const setLoudnessTier = useCallback((loudnessTier: LoudnessTier) => setSound({ loudnessTier, loudness: true }), [setSound]);
  const setMusic = useCallback(
    (track: MusicTrack | null) => {
      musicTouchedRef.current = true;
      change((current) => ({ ...current, music: track }));
    },
    [change],
  );

  // ── Captions ──
  const transcript = useMemo(
    () => [copy.captions.transcript.l1, copy.captions.transcript.l2, copy.captions.transcript.l3],
    [copy],
  );
  const captionDrafts = useMemo(
    () =>
      FIXTURE_SPEECH.map((region, index): FrameCaption => ({
        id: `cap-${index + 1}`,
        text: transcript[index] ?? '',
        start: Math.round(region.startSec * fps),
        end: Math.round(region.endSec * fps),
        position: 'bottom',
        size: 'md',
      })).filter((caption) => caption.start < total),
    [transcript, fps, total],
  );
  const makeAiCaptions = useCallback(async () => {
    if (captionsBusy || isEditLocked()) return;
    if (!isReal) {
      setCaptionsBusy(true);
      setTimeout(() => {
        edit((current) => captionDrafts.reduce((next, caption) => addCaption(next, { ...caption, id: newId('cap') }), current));
        setCaptionsBusy(false);
        say(fill(copy.captions.made, { count: captionDrafts.length }));
      }, 600);
      return;
    }
    const film = realRef.current;
    if (!film || !soundEngineRef.current) return;
    setCaptionsBusy(true);
    setTranscribeError(null);
    try {
      const mixed = await soundEngineRef.current.getMixedVoiceAudio(docRef.current.sequence);
      if (!mixed) {
        setTranscribeError(copy.sound.listen.unavailable);
        setCaptionsBusy(false);
        return;
      }
      const wav = encodeMono16kWav(mixed.channels, mixed.sampleRate);
      const res = await requestAutoTranscription(film.organizationId, wav, locale, mixed.durationSec);
      if (!res.ok) {
        setTranscribeError(res.code === 'provider_unavailable' ? copy.captions.findings.none.replace('{count}', '0') : res.code);
        setCaptionsBusy(false);
        return;
      }
      if (res.segments.length === 0) {
        setTranscribeError(copy.captions.materials.empty);
        setCaptionsBusy(false);
        return;
      }
      captionsTouchedRef.current = true;
      const curFps = docRef.current.sequence.fps;
      const curTotal = Math.max(1, filmFrames(docRef.current.sequence));
      const nextCaps: FrameCaption[] = res.segments.map((seg, i) => {
        const { startSec: segStartSec, endSec: segEndSec, text } = seg;
        const start = Math.max(0, Math.min(curTotal - 1, Math.round(segStartSec * curFps)));
        const end = Math.max(start + 1, Math.min(curTotal, Math.round(segEndSec * curFps)));
        const words =
          Array.isArray(seg.words) && seg.words.length > 0
            ? seg.words
                .map((w) => {
                  const { text: rawWordText, startSec: wStartSec, endSec: wEndSec } = w;
                  const wt = rawWordText.trim().slice(0, 40);
                  if (!wt) return null;
                  const wStart = Math.max(start, Math.min(end - 1, Math.round(wStartSec * curFps)));
                  const wEnd = Math.max(wStart + 1, Math.min(end, Math.round(wEndSec * curFps)));
                  return { text: wt, start: wStart, end: wEnd };
                })
                .filter((w): w is { text: string; start: number; end: number } => Boolean(w))
            : undefined;
        return {
          id: newId(`cap${i}`),
          text,
          start,
          end,
          position: 'bottom',
          size: docRef.current.captionSettings.size ?? 'md',
          ...(words && words.length > 0 ? { words } : {}),
        };
      });
      edit((current) => ({ ...current, captions: nextCaps }));
      say(fill(copy.captions.made, { count: nextCaps.length }));
    } finally {
      setCaptionsBusy(false);
    }
  }, [captionsBusy, isReal, locale, edit, captionDrafts, say, copy]);
  makeAiCaptionsRef.current = makeAiCaptions;

  const makeCaptions = useCallback(
    (immediate = false) => {
      if (isReal) {
        void makeAiCaptions();
        return;
      }
      if (sequence.captions.length > 0 || captionsBusy) return;
      const run = () => {
        edit((current) => captionDrafts.reduce((next, caption) => addCaption(next, { ...caption, id: newId('cap') }), current));
        setCaptionsBusy(false);
        say(fill(copy.captions.made, { count: captionDrafts.length }));
      };
      if (immediate) return run();
      setCaptionsBusy(true);
      setTimeout(run, 1400);
    },
    [isReal, makeAiCaptions, sequence, captionsBusy, edit, captionDrafts, say, copy],
  );
  const applyScriptPaste = useCallback(
    (rawScript: string) => {
      if (isEditLocked()) return;
      const regions = isReal ? soundAnalysis.speechRegions : FIXTURE_SPEECH;
      const drafts = alignScriptToSpeech(rawScript, regions, Math.max(fps, total), fps, {
        position: 'bottom',
        size: doc.captionSettings.size ?? 'md',
      });
      if (drafts.length === 0) return;
      captionsTouchedRef.current = true;
      const nextCaps: FrameCaption[] = drafts.map((d, i) => ({ ...d, id: newId(`scp${i}`) }));
      edit((current) => ({ ...current, captions: nextCaps }));
      say(fill(copy.captions.made, { count: nextCaps.length }));
    },
    [isReal, soundAnalysis.speechRegions, fps, total, doc.captionSettings.size, edit, say, copy],
  );
  const trimSilence = useCallback(async () => {
    if (silenceBusy || isEditLocked()) return;
    if (docRef.current.sequence.clips.length === 0) return;

    if (!isReal) {
      const result = applyKeepIntervalsToSequence(
        docRef.current.sequence,
        FIXTURE_SPEECH.map((region) => ({ fromSec: region.startSec, toSec: region.endSec })),
        newId,
      );
      if (!result.ok) {
        say(result.reason === 'clip_limit' ? cutLimitLine(copy) : copy.toast.silenceNone);
        return;
      }
      const compactedTotal = Math.max(1, filmFrames(result.sequence));
      if (result.inherit.length > 0) remember(result.inherit);
      change((current) => {
        const nextDoc = withSequence(current, result.sequence, result.inherit, {
          linkage: effectiveOverlayLinkageRef.current,
        });
        return {
          ...nextDoc,
          titles: remapTitlesForKeepIntervals(current.titles, result.keepFrameIntervals, compactedTotal),
        };
      });
      setSelection([]);
      say(fill(copy.toast.silenceTrimmed, { count: result.pauseCount, seconds: (result.removedFrames / Math.max(1, result.sequence.fps)).toFixed(1) }));
      return;
    }

    if (!soundEngineRef.current) {
      say(copy.toast.silenceNoAudio);
      return;
    }

    setSilenceBusy(true);
    try {
      const seqNow = docRef.current.sequence;
      const mixed = await soundEngineRef.current.getMixedVoiceAudio(seqNow);
      if (!mixed) {
        say(copy.toast.silenceNoAudio);
        return;
      }
      const wordHints = seqNow.captions.flatMap((c) =>
        c.words && c.words.length > 0
          ? c.words.map((w) => ({ fromSec: w.start / Math.max(1, seqNow.fps), toSec: w.end / Math.max(1, seqNow.fps) }))
          : [],
      );
      const { keepIntervals } = detectSilenceKeepIntervals(mixed.channels, mixed.sampleRate, {
        minSilenceSec: 0.45,
        ...(wordHints.length > 0 ? { wordSpans: wordHints } : {}),
      });
      const result = applyKeepIntervalsToSequence(seqNow, keepIntervals, newId);
      if (!result.ok) {
        say(result.reason === 'clip_limit' ? cutLimitLine(copy) : copy.toast.silenceNone);
        return;
      }
      if (seqNow.captions.length > 0) captionsTouchedRef.current = true;
      const compactedTotal = Math.max(1, filmFrames(result.sequence));
      if (result.inherit.length > 0) remember(result.inherit);
      change((current) => {
        const nextDoc = withSequence(current, result.sequence, result.inherit, {
          linkage: effectiveOverlayLinkageRef.current,
        });
        return {
          ...nextDoc,
          titles: remapTitlesForKeepIntervals(current.titles, result.keepFrameIntervals, compactedTotal),
        };
      });
      setSelection([]);
      say(fill(copy.toast.silenceTrimmed, { count: result.pauseCount, seconds: (result.removedFrames / Math.max(1, result.sequence.fps)).toFixed(1) }));
    } finally {
      setSilenceBusy(false);
    }
  }, [silenceBusy, isReal, change, say, copy]);

  const addCaptionAtPlayhead = useCallback(
    (text?: string) => {
      if (isEditLocked()) return;
      captionsTouchedRef.current = true;
      const dur = Math.max(fps, Math.round(fps * 2));
      const start = Math.max(0, Math.min(Math.max(0, total - 1), playhead));
      const end = Math.max(start + 1, Math.min(Math.max(dur, total), start + dur));
      const label = (text?.trim() || copy.captions.style.sample).slice(0, 80);
      edit((current) =>
        addCaption(current, {
          id: newId('cap'),
          text: label,
          start,
          end,
          position: 'bottom',
          size: doc.captionSettings.size ?? 'md',
        }),
      );
    },
    [fps, total, playhead, copy.captions.style.sample, doc.captionSettings.size, edit],
  );
  const trimCaptionEdge = useCallback(
    (id: string, edge: 'start' | 'end', targetFrame: number) => {
      if (isEditLocked()) return;
      captionsTouchedRef.current = true;
      const cur = sequence.captions.find((c) => c.id === id);
      if (!cur) return;
      const rounded = Math.round(targetFrame);
      const start = edge === 'start' ? Math.max(0, Math.min(cur.end - 1, rounded)) : cur.start;
      const end = edge === 'end' ? Math.max(cur.start + 1, Math.min(Math.max(cur.end, total), rounded)) : cur.end;
      if (start === cur.start && end === cur.end) return;
      edit((current) => updateSequenceCaption(current, id, { start, end }), undefined, 'caption-trim');
    },
    [sequence.captions, total, edit],
  );
  const updateCaptionText = useCallback(
    (id: string, text: string) => {
      captionsTouchedRef.current = true;
      edit((current) => updateSequenceCaption(current, id, { text }));
    },
    [edit],
  );
  const removeCaption = useCallback(
    (id: string | 'all') => {
      captionsTouchedRef.current = true;
      edit((current) => removeCaptionFromSequence(current, id));
    },
    [edit],
  );
  const setCaptionSettings = useCallback(
    (next: Partial<CaptionSettings>) => change((current) => ({ ...current, captionSettings: { ...current.captionSettings, ...next } })),
    [change],
  );
  const setCaptionPosition = useCallback(
    (position: CaptionPosition) => {
      captionsTouchedRef.current = true;
      edit((current) => current.captions.reduce((next, caption) => updateSequenceCaption(next, caption.id, { position }), current));
    },
    [edit],
  );

  // ── Project Switching & DocPatch ──
  const selectServerProject = useCallback(
    async (projectId: string) => {
      const film = realRef.current;
      if (!film) return;
      if (serverMetaRef.current.dirty) await flushServerSaveRef.current(false);
      const res = await listServerProjects(film.organizationId, projectId);
      if (!res.ok || !res.project) return;
      setServerProjects(res.projects);
      await applyServerProjectDetail(res.project.timeline, {
        id: res.project.id,
        title: res.project.title,
        revision: res.project.revision,
      });
    },
    [applyServerProjectDetail],
  );
  const createNewFilm = useCallback(
    async (title?: string) => {
      const film = realRef.current;
      if (!film || !film.canEdit) return;
      if (serverMetaRef.current.dirty) await flushServerSaveRef.current(false);
      const fresh = emptyComposerProject('9:16');
      const res = await createServerProject(film.organizationId, {
        requestId: `edv2-new-${Date.now().toString(36)}`,
        ...(title ? { title } : {}),
        aspect: '9:16',
        timeline: fresh,
        ...(film.brandProjectId ? { brandProjectId: film.brandProjectId } : {}),
        ...(film.locale ? { locale: film.locale } : {}),
      });
      if (res.ok) {
        setServerProjects((prev) => [
          {
            id: res.project.id,
            organizationId: film.organizationId,
            title: res.project.title,
            aspect: res.project.aspect,
            status: res.project.status,
            revision: res.project.revision,
            clipCount: 0,
            durationSec: 0,
            thumbUrl: null,
            completedAt: null,
            brandProjectId: res.project.brandProjectId,
            createdAt: res.project.createdAt,
            updatedAt: res.project.updatedAt,
          },
          ...prev,
        ]);
        await applyServerProjectDetail(res.project.timeline, {
          id: res.project.id,
          title: res.project.title,
          revision: res.project.revision,
        });
      }
    },
    [applyServerProjectDetail],
  );
  const renameFilm = useCallback((nextTitle: string) => {
    const clean = nextTitle.trim().slice(0, 80);
    if (!clean) return;
    serverMetaRef.current.title = clean;
    serverMetaRef.current.dirty = true;
    setActiveProjectTitle(clean);
    setSaveState('dirty');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void flushServerSaveRef.current(false);
    }, 600);
  }, []);

  const applyDocPatch = useCallback(
    (patch: AssistDocPatch) => {
      if (patch.canvas !== undefined) setCanvas(patch.canvas);
      if (patch.clearLooks) {
        const cleared: Record<string, null> = {};
        for (const c of docRef.current.sequence.clips) cleared[c.id] = null;
        setLooks(cleared);
      } else if (patch.looks) {
        setLooks(patch.looks);
      }
      if (patch.removeMusic) setMusic(null);
      if (patch.sound) setSound(patch.sound);
      if (patch.captionSettings) setCaptionSettings(patch.captionSettings);
      if (patch.autoColor) applyAuto();
      if (patch.matchFirstColor) {
        const first = docRef.current.sequence.clips[0];
        if (first) applyMatch(first.srcUrl, fill(copy.panel.cut, { number: 1 }), docRef.current.sequence.clips.slice(1).map((c) => c.id));
      }
      if (patch.makeAiCaptions) void makeAiCaptions();
    },
    [setCanvas, setLooks, setMusic, setSound, setCaptionSettings, applyAuto, applyMatch, copy.panel.cut, makeAiCaptions],
  );

  const measuredLufs = isReal ? soundAnalysis.measuredLufs : FIXTURE_MEASURED_LUFS;
  const speechRegions = useMemo(
    () => (isReal ? soundAnalysis.speechRegions : FIXTURE_SPEECH),
    [isReal, soundAnalysis.speechRegions],
  );

  // ── Findings: computed from live sound analysis / frame stats on real films too ──
  const findings = useMemo(
    () =>
      isReal
        ? {
            color: colorFindings(sequence, stats, doc.looks),
            sound: soundAnalysis.measuredLufs !== null ? soundFindings(doc, soundAnalysis.measuredLufs, soundAnalysis.speechRegions) : [],
            captions: captionFindings(doc, soundAnalysis.speechRegions),
            croppedIds: [] as string[],
          }
        : {
            color: colorFindings(sequence, stats, doc.looks),
            sound: soundFindings(doc, FIXTURE_MEASURED_LUFS, FIXTURE_SPEECH),
            captions: captionFindings(doc, FIXTURE_SPEECH),
            croppedIds,
          },
    [isReal, sequence, stats, doc, croppedIds, soundAnalysis],
  );
  const openCount: Record<EditorWorkspace, number> = {
    cut: croppedIds.length > 0 ? 1 : 0,
    color: findings.color.length,
    sound: findings.sound.filter((finding) => finding.kind !== 'no_music').length,
    captions: findings.captions.length,
  };

  // ── Words → the same actions the buttons run ──
  const propose = useCallback(
    (utterance: string) => {
      const intent: AssistIntent | null = interpretUtterance(utterance);
      proposalKey.current += 1;
      const base = { key: proposalKey.current, utterance };
      if (isReal && (!intent || !realAssistAllowed(intent))) {
        return setProposal({ ...base, lines: [], run: null, note: intent ? copy.real.assistNotReady : copy.real.assistUnknown });
      }
      if (!intent) return setProposal({ ...base, lines: [], run: null, note: copy.assist.unknown });
      const none = () => setProposal({ ...base, lines: [], run: null, note: copy.assist.nothing });
      const lines = copy.assist.lines;
      const all = sequence.clips.map((clip) => clip.id);
      switch (intent.kind) {
        case 'aspect':
          if (intent.aspect === sequence.aspect && (!doc.canvas || (doc.canvas.mode === 'preset' && doc.canvas.presetId === intent.aspect))) return none();
          return setProposal({
            ...base,
            note: null,
            lines: [fill(lines.aspect, { aspect: copy.aspectNames[ASPECT_KEYS[intent.aspect]] })],
            run: () => setAspect(intent.aspect),
          });
        case 'canvas': {
          return setProposal({
            ...base,
            note: null,
            lines: [fill(lines.aspect, { aspect: intent.canvas.mode })],
            run: () => setCanvas(intent.canvas),
          });
        }
        case 'trim': {
          const clip = sequence.clips[intent.clipNumber - 1];
          const want = Math.max(1, Math.round(intent.seconds * fps));
          if (!clip || want === clip.frames) return none();
          return setProposal({
            ...base,
            note: null,
            lines: [fill(lines.trim, { number: intent.clipNumber, seconds: intent.seconds })],
            run: () => trimEdge(intent.clipNumber - 1, 'end', want - clip.frames),
          });
        }
        case 'remove_last':
          if (sequence.clips.length < 2) return none();
          return setProposal({
            ...base,
            note: null,
            lines: [fill(lines.removeLast, { number: sequence.clips.length })],
            run: () => removeClips([sequence.clips[sequence.clips.length - 1]!.id]),
          });
        case 'auto_balance':
          return setProposal({ ...base, note: null, lines: [fill(lines.autoBalance, { count: all.length })], run: () => applyAuto(all) });
        case 'match_first': {
          const first = sequence.clips[0];
          if (!first || all.length < 2) return none();
          return setProposal({
            ...base,
            note: null,
            lines: [fill(lines.matchFirst, { count: all.length - 1 })],
            run: () => applyMatch(first.srcUrl, fill(copy.panel.cut, { number: 1 }), all.slice(1)),
          });
        }
        case 'duck':
          if (!doc.music || doc.sound.duck) return none();
          return setProposal({
            ...base,
            note: null,
            lines: [fill(lines.duck, { count: speechRegions.length })],
            run: () => setSound({ duck: 'medium' }),
          });
        case 'loudness':
          if (doc.sound.loudness) return none();
          return setProposal({ ...base, note: null, lines: [fill(lines.loudness, { target: PLATFORM_LUFS })], run: () => setSound({ loudness: true }) });
        case 'speech_clear':
          if (doc.sound.speechClear) return none();
          return setProposal({ ...base, note: null, lines: [lines.speech], run: () => setSound({ speechClear: true }) });
        case 'make_captions':
          if (sequence.captions.length > 0) return none();
          return setProposal({
            ...base,
            note: null,
            lines: [isReal ? copy.captions.findings.make : fill(lines.makeCaptions, { count: captionDrafts.length })],
            run: () => makeCaptions(true),
          });
        case 'lift_captions':
          if (sequence.captions.length === 0 || doc.captionSettings.lift) return none();
          return setProposal({ ...base, note: null, lines: [lines.lift], run: () => setCaptionSettings({ lift: true }) });
      }
    },
    [isReal, copy, sequence, fps, doc, speechRegions.length, setAspect, setCanvas, trimEdge, removeClips, applyAuto, applyMatch, setSound, makeCaptions, setCaptionSettings, captionDrafts],
  );

  /** Every keyboard action, by id. The key that means it comes from the person's shortcut map. */
  const runAction = (action: ShortcutAction) => {
    switch (action) {
      case 'play': return setRate(rate === 0 ? 1 : 0);
      case 'stepBack': return step(-1);
      case 'stepForward': return step(1);
      case 'stepBack10': return step(-10);
      case 'stepForward10': return step(10);
      case 'prevCut': return toCut(-1);
      case 'nextCut': return toCut(1);
      case 'toStart': return step(-total);
      case 'toEnd': return step(total);
      case 'shuttleBack': return shuttle(-1);
      case 'shuttleStop': return shuttle(0);
      case 'shuttleForward': return shuttle(1);
      case 'split': return splitAtPlayhead();
      case 'splitAll': return tracksOpen ? splitAllAtPlayhead() : undefined;
      case 'trimStart': return trimToPlayhead('start');
      case 'trimEnd': return trimToPlayhead('end');
      case 'remove':
        if (selectedTitleId) return removeTitle(selectedTitleId);
        return settled.selection.length > 0 ? removeClips(settled.selection) : undefined;
      case 'magnet': return setMagnet((on) => !on);
      case 'toggleLinkage': return tracksOpen ? setLinkage((on) => !on) : undefined;
      case 'moveTrackUp': return tracksOpen ? void moveSelectedUp() : undefined;
      case 'moveTrackDown': return tracksOpen ? void moveSelectedDown() : undefined;
      case 'undo': return undo();
      case 'redo': return redo();
      case 'copy': return void copyClips();
      case 'cut': return cutClips();
      case 'paste': return pasteClips();
      case 'duplicate': return duplicateClips();
      case 'selectAll': return selectAll();
      case 'deselect':
        if (shortcutsOpen) return setShortcutsOpen(false);
        if (exportOpen) return setExportOpen(false);
        return clearSelection();
      case 'zoomIn': return zoom('in');
      case 'zoomOut': return zoom('out');
      case 'zoomFit': return zoom('fit');
      case 'zoomFrames': return zoom('frames');
      case 'workspaceCut': return setWorkspace('cut');
      case 'workspaceColor': return setWorkspace('color');
      case 'workspaceSound': return setWorkspace('sound');
      case 'workspaceCaptions': return setWorkspace('captions');
      case 'focusChat': return;
      case 'shortcuts': return setShortcutsOpen((open) => !open);
    }
  };

  return {
    copy,
    /** The organization's own film (V1) rather than the sample film. */
    real: isReal,
    /** Whose film it is (the export records itself for it); `null` on the sample film. */
    organizationId: real?.organizationId ?? null,
    /** The stored film as last read or written (real film only): what v2 shows but does not own. */
    storedFilm,
    filmView,
    previewDraftView,
    gradeNames: real?.gradeNames ?? null,
    status,
    readOnly,
    /** `false` once browser storage refused a read or a write: the film then lives in memory only. */
    storageOk,
    /** Another tab overwrote this screen's cuts; `keepThisFilm` writes them back, `openOtherFilm` opens that tab's film. */
    conflict,
    keepThisFilm,
    openOtherFilm,
    locked: workspaceLocked(isReal, workspace),
    sources,
    /** An asset just saved from this screen's export: listed first among the clips (export-keep.tsx). */
    noteSavedAsset,
    addSource,
    busySource,
    rates,
    unknownRates,
    variableRates,
    /** Footage confirmed missing (a 404/410 the organization's record confirms): its cuts say so, and the export is blocked for it (audit A4). */
    missingSources,
    /** No cut's rate is measured yet: the film's rate is a stand-in and nothing frame-based is stored. */
    tentative,
    /** The sample film's address in a workspace, or `null` when the sample film is not offered. */
    sampleHref: (target: EditorWorkspace): string | null => (real?.sampleBase ? sampleHrefFor(real.sampleBase, target) : null),
    doc,
    sequence,
    fps,
    spans,
    total,
    lastFrame,
    durationSec,
    frame,
    activeClip,
    playhead: frame.frame,
    playheadSec,
    seek,
    step,
    toCut,
    rate,
    setRate,
    playing: rate !== 0,
    setPlaying,
    shuttle,
    magnet,
    setMagnet,
    linkage,
    setLinkage,
    linkageOverlay,
    setLinkageOverlay,
    effectiveOverlayLinkage,
    tracksOpen,
    tracksCopy,
    locale,
    storedHasOwnedOverlays,
    maxOwnedOverlays,
    sayTrackRefusal,
    isTracksDragging,
    setTracksDragging,
    trackOpSeq,
    zoom,
    zoomCommand,
    stats,
    findings,
    openCount,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undo,
    redo,
    change,
    edit,
    setDraftLocked,
    commitChatEdit,
    tabs,
    setTab,
    workspace,
    setWorkspace,
    selection: settled.selection,
    selectedTitleId,
    setSelectedTitleId,
    select,
    selectAll,
    clearSelection,
    scopeMode: settled.mode,
    setScopeMode,
    targetIds,
    compare,
    setCompare,
    layout,
    setTimelineHeight,
    setLaneHeight,
    assistDock,
    setAssistDock,
    exportOpen,
    setExportOpen,
    filmForExport,
    shortcutsOpen,
    setShortcutsOpen,
    shortcutPrefs,
    setShortcutPrefs,
    shortcutMap,
    mac,
    runAction,
    toast,
    say,
    captionsBusy,
    proposal,
    setProposal,
    propose,
    splitAtPlayhead,
    splitAllAtPlayhead,
    trimToPlayhead,
    trimEdge,
    trimOverlay,
    moveClip,
    liftToOverlay,
    dropToMain,
    moveOverlay,
    moveSelectedUp,
    moveSelectedDown,
    removeClips,
    addMaterial,
    setSpeed,
    setConstantSpeed,
    setSpeedCurve,
    resetSpeed,
    setClipAudio,
    setOverlayConstantSpeed,
    setOverlaySpeedCurve,
    resetOverlaySpeed,
    setOverlayAudio,
    setAspect,
    setCanvas,
    naturalFirst,
    reportNaturalFirst,
    serverProjects,
    activeProjectId,
    activeProjectTitle,
    saveState,
    selectServerProject,
    createNewFilm,
    renameFilm,
    copyClips,
    cutClips,
    pasteClips,
    duplicateClips,
    setReframe,
    centerOnSubject,
    addTitle,
    updateTitle,
    removeTitle,
    referenceImages,
    applyAuto,
    applyMatch,
    applyLook,
    adjustLook,
    setSkinProtect,
    saveBrandLook,
    applyBrandLook,
    resetLook,
    audioTracks,
    measuredLufs,
    speechRegions,
    voiceWaveform: soundAnalysis.voiceWaveform,
    musicWaveform: soundAnalysis.musicWaveform,
    soundBypass,
    setSoundBypass,
    setSound,
    setLoudnessTier,
    setMusic,
    transcribeError,
    silenceBusy,
    trimSilence,
    makeCaptions,
    makeAiCaptions,
    applyScriptPaste,
    addCaptionAtPlayhead,
    trimCaptionEdge,
    updateCaptionText,
    removeCaption,
    setCaptionSettings,
    setCaptionPosition,
    applyDocPatch,
  };
}

export type EditorApi = ReturnType<typeof useEditor>;
