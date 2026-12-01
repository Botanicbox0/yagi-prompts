'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { fill, studioUploadErrorLine } from '@/components/brand-studio/copy';
import type { MeasuredMedia } from '@/components/brand-studio/api';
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
import type { StudioAssetKind, StudioAssetView } from '@/lib/brand-studio/contracts';
import {
  deepLinkSource,
  editorAudioSources,
  editorSources,
  footageConfirmedMissing,
  missingAfterRead,
  parseClipParam,
  sourceSeconds,
  storedClipForSource,
  type AssetRecord,
  type EditorAudioSource,
  type EditorSource,
} from '@/lib/brand-studio/editor-v2/sources';
import {
  fromStored,
  hasStoredOwnedOverlays,
  inheritClip,
  legacyOverlayCountOf,
  legacySfxCountOf,
  mergeFilmText,
  sourcesToMeasure,
  storedFilmView,
  type MeasuredSource,
  type StoredFilmView,
} from '@/lib/brand-studio/editor-v2/stored';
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
  MAX_AUDIO_CLIPS,
  MAX_AUDIO_TRACKS,
  addAudioClip,
  allAudioClips,
  extractAudioFromClip,
  findAudioClip,
  moveAudioClip,
  removeAudioClips,
  setAudioClipVolume as setSequenceAudioClipVolume,
  splitAllAudioClipsAt,
  splitAudioClipAt,
  toggleAudioTrackMute,
  toggleMainTrackMute,
  toggleOverlayTrackMute,
  trimAudioClip,
  type AudioTrackRefusal,
} from '@/lib/brand-studio/editor-v2/audio-tracks';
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
  type LookId,
  type MusicTrack,
  type Reframe,
  type ScopeMode,
  type SoundFinding,
  type SoundState,
  type TitlePreset,
} from '@/lib/brand-studio/editor-v2/model';
import {
  DEFAULT_SHORTCUT_PREFS,
  effectiveBindings,
  type ShortcutAction,
  type ShortcutPrefs,
} from '@/lib/brand-studio/editor-v2/shortcuts';
import type { StudioEditorCopy } from '@/messages/studio-editor';
import { readFilmText, watchFilmText, writeFilmText } from './film-store';
import { footageNotFound, readFootage } from './footage-facts';
import { measureAudioDuration, measureSource } from './measure-fps';
import {
  precheckChatUploadFile,
  uploadChatAttachmentFile,
  type ChatUploadClient,
  type ChatUploadErrorCopy,
} from './chat-upload';
import { loadShortcutPrefs, loadTracksPrefs, saveShortcutPrefs, saveTracksPrefs } from './shortcut-store';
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
  cut: 'clips' | 'titles' | 'audio';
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
}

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
  /** Organization audio sources for audio tracks (passed only when `tracksOpen` is true). */
  audioSources?: readonly EditorAudioSource[];
  /** Upload error messages for local `.mp3`/`.wav` upload in the audio tab. */
  audioUploadCopy?: ChatUploadErrorCopy | null;
  audioUploadClient?: ChatUploadClient;
  audioUploadMeasure?: (file: Blob, kind: StudioAssetKind) => Promise<MeasuredMedia>;
  brandProjectId?: string | null;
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
  const [savedAudioSources, setSavedAudioSources] = useState<readonly EditorAudioSource[]>([]);
  const [busyAudioSource, setBusyAudioSource] = useState<string | null>(null);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const savedIdsRef = useRef<string[]>([]);
  const sources = useMemo(() => {
    const given = real?.sources ?? [];
    return savedSources.length === 0 ? given : [...savedSources.filter((saved) => !given.some((source) => source.key === saved.key)), ...given];
  }, [real?.sources, savedSources]);
  const audioSources = useMemo(() => {
    const given = options.audioSources ?? [];
    return savedAudioSources.length === 0
      ? given
      : [...savedAudioSources.filter((saved) => !given.some((source) => source.key === saved.key)), ...given];
  }, [options.audioSources, savedAudioSources]);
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

  // Frame averages of every material and reference: what the colour outcomes compute from. On the device.
  // The sample film only: a real film opens no colour work in V1.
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
  }, []);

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
  const legacySfxCount = useMemo(() => legacySfxCountOf(storedFilm), [storedFilm]);
  const maxOwnedAudio = Math.max(0, MAX_AUDIO_CLIPS - legacySfxCount);
  const maxOwnedAudioRef = useRef(maxOwnedAudio);
  maxOwnedAudioRef.current = maxOwnedAudio;

  const docSequence = doc.sequence;
  const filmView = useMemo(
    (): StoredFilmView | null =>
      isReal
        ? storedFilmView(docSequence, storedFilm ?? emptyComposerProject(docSequence.aspect), {
            known: catalogue.current,
            unmeasuredSources: unmeasuredSources(),
            tentative,
            writeOverlays: tracksOpen,
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the catalogue and the unmeasured list change with these
    [isReal, docSequence, storedFilm, tentative, unknownRates, variableRates, tracksOpen],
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
      return storedFilmView(draftSequence, storedFilm ?? emptyComposerProject(draftSequence.aspect), {
        known,
        unmeasuredSources: unmeasuredSources(),
        tentative,
        writeOverlays: tracksOpen,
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

  /**
   * Commits a chat proposal in 1 undo step, lifting the draft lock and recording split `inherit` pairs
   * in `catalogue` (B1 + S5). Still respects `blockedRef` (read-only / loading).
   * Returns the exact reconciled `FrameSequence` stored in history so chat cards track Undo/Redo accurately.
   */
  const commitChatEdit = useCallback(
    (
      mutate: (current: FrameSequence) => FrameSequence,
      inherit?: ReadonlyArray<readonly [string, string]>,
    ): FrameSequence | null => {
      if (blockedRef.current) return null;
      draftLockedRef.current = false;
      if (inherit && inherit.length > 0) remember(inherit);
      const { merge, mark } = mergeWindow(lastChange.current, undefined, Date.now());
      lastChange.current = mark;
      const baseDoc = docRef.current;
      // Normal path: build once from `baseDoc`; inside `setStored`, reuse `nextDoc` ONLY when `current.doc === baseDoc`,
      // otherwise rebuild from `current.doc` so a queued, not-yet-rendered edit is never overwritten (S1).
      const nextDoc = withSequence(baseDoc, mutate(baseDoc.sequence), inherit, {
        linkage: effectiveOverlayLinkageRef.current,
      });
      setStored((current) => {
        const applied =
          current.doc === baseDoc
            ? nextDoc
            : withSequence(current.doc, mutate(current.doc.sequence), inherit, {
                linkage: effectiveOverlayLinkageRef.current,
              });
        return applyChange(current, applied, merge);
      });
      return nextDoc.sequence;
    },
    [],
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
      // The captions stay with the stored film; the document holds the cuts only.
      const cuts = { ...film.sequence, captions: [] };
      if (!session.opened(ticket, cuts)) return;
      for (const clip of project.clips) catalogue.current[clip.id] = clip;
      setTentative(film.tentative && cuts.clips.length > 0);
      setStoredFilm(project);
      setStored({ doc: realDoc(cuts), history: { past: [], future: [] } });
      setStatus('ready');
    },
    [secondsOfSrc, noteRates, noteMissing],
  );
  const openFilmRef = useRef(openFilm);
  openFilmRef.current = openFilm;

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
      merge: (text, sequence) =>
        mergeFilmText(text, sequence, {
          known: catalogue.current,
          unmeasuredSources: unmeasuredSources(),
          tentative: tentativeRef.current,
          writeOverlays: tracksOpenRef.current,
        }),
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
  }, [showStored]);

  // Every change to the cuts (undo and redo included) goes to the session, which writes it after a pause.
  useEffect(() => {
    if (!isReal || status !== 'ready') return;
    sessionRef.current?.edited(doc.sequence);
  }, [isReal, status, doc.sequence]);

  /**
   * The stored film the export carries besides the cuts (real film only; `null` on the sample film).
   * What waits to be saved is written first, then the key is read back and the cuts on screen are put
   * onto it the way the next save would, so captions, the colour grade, music, sound effects and still
   * overlays made in the current editor (or the sound studio) go into the file with exactly these cuts,
   * even when this browser could not write (or another tab's film is waiting for a choice).
   */
  const filmForExport = useCallback((): StoredFilmView | null => {
    const film = realRef.current;
    if (!film) return null;
    sessionRef.current?.flush();
    const read = readFilmText(film.organizationId);
    const sequence = docRef.current.sequence;
    const current = (read.ok ? parseStoredProject(read.text) : null) ?? emptyComposerProject(sequence.aspect);
    return storedFilmView(sequence, current, {
      known: catalogue.current,
      unmeasuredSources: unmeasuredSources(),
      tentative: tentativeRef.current,
      writeOverlays: tracksOpenRef.current,
    });
  }, []);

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

  const sayAudioRefusal = useCallback(
    (refused: AudioTrackRefusal | undefined) => {
      if (!refused) return;
      if (refused === 'track_limit') {
        say(tracksCopy ? fill(tracksCopy.audio.trackLimit, { max: MAX_AUDIO_TRACKS }) : copy.toast.full);
      } else if (refused === 'clip_limit') {
        say(tracksCopy ? fill(tracksCopy.audio.clipLimit, { max: MAX_AUDIO_CLIPS }) : copy.toast.full);
      } else {
        say(copy.toast.full);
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
      const au = findAudioClip(sequence, selection[0]!);
      if (au) {
        const id = newId('auclip');
        const res = splitAudioClipAt(sequence, au.clip.id, playhead, id, maxOwnedAudioRef.current);
        if (!res) {
          if (allAudioClips(sequence).length >= maxOwnedAudioRef.current) return sayAudioRefusal('clip_limit');
          return say(copy.toast.splitNo);
        }
        noteTrackOp();
        edit(() => res.sequence);
        setSelection([res.rightId]);
        return;
      }
    }
    if (sequence.clips.length >= MAX_COMPOSE_CLIPS) return say(cutLimitLine(copy));
    const parent = frameStateAt(sequence, playhead).active;
    if (!parent || parent.offset === 0) return say(copy.toast.splitNo);
    const id = newId('cut');
    edit((current) => splitAtFrame(current, playhead, id), [[id, parent.clip.id]]);
  }, [tracksOpen, selection, sequence, playhead, edit, say, sayTrackRefusal, sayAudioRefusal, copy, noteTrackOp]);

  const splitAllAtPlayhead = useCallback(() => {
    if (!tracksOpen || isEditLocked()) return;
    const outcome = splitAllTracksAtFrame(sequence, playhead, () => newId('cut'), MAX_COMPOSE_CLIPS, maxOwnedOverlaysRef.current);
    const baseSeq = outcome.ok ? outcome.seq : sequence;
    const audioSplit = splitAllAudioClipsAt(baseSeq, playhead, () => newId('auclip'), maxOwnedAudioRef.current);
    if (!outcome.ok && audioSplit.splitIds.length === 0) {
      if (outcome.refused === 'overlay_limit') return sayTrackRefusal('overlay_limit');
      return say(tracksCopy?.toast.splitAllNo ?? copy.toast.splitNo);
    }
    if (audioSplit.splitIds.length > 0) noteTrackOp();
    edit(() => audioSplit.sequence, outcome.ok ? outcome.inherit : undefined);
  }, [tracksOpen, tracksCopy, sequence, playhead, edit, say, sayTrackRefusal, copy, noteTrackOp]);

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
        const au = findAudioClip(sequence, selection[0]!);
        if (au) {
          const offset = playhead - au.clip.startFrame;
          if (offset <= 0 || offset >= au.clip.frames) return;
          noteTrackOp();
          edit((current) =>
            trimAudioClip(current, au.clip.id, edge, edge === 'start' ? offset : offset - au.clip.frames).seq,
          );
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
      const audioHits = tracksOpen ? allAudioClips(sequence).filter((clip) => ids.includes(clip.id)) : [];
      if (mainHits.length === 0 && overlayHits.length === 0 && audioHits.length === 0) return;
      if (mainHits.length > 0 && mainHits.length >= sequence.clips.length) return say(copy.toast.lastCut);
      if (overlayHits.length > 0 || audioHits.length > 0) noteTrackOp();
      edit((current) => {
        let next = current;
        if (overlayHits.length > 0) next = removeOverlayClips(next, overlayHits.map((c) => c.id));
        if (audioHits.length > 0) next = removeAudioClips(next, audioHits.map((c) => c.id));
        if (mainHits.length > 0) next = removeClipsFromSequence(next, mainHits.map((c) => c.id));
        return next;
      });
      setSelection([]);
    },
    [tracksOpen, sequence, edit, say, copy, noteTrackOp],
  );

  const toggleMainMute = useCallback(() => {
    if (!tracksOpen || isEditLocked()) return;
    edit((current) => toggleMainTrackMute(current));
  }, [tracksOpen, edit]);

  const toggleOverlayMute = useCallback(
    (trackId: string) => {
      if (!tracksOpen || isEditLocked()) return;
      edit((current) => toggleOverlayTrackMute(current, trackId));
    },
    [tracksOpen, edit],
  );

  const toggleAudioMute = useCallback(
    (trackId: string) => {
      if (!tracksOpen || isEditLocked()) return;
      edit((current) => toggleAudioTrackMute(current, trackId));
    },
    [tracksOpen, edit],
  );

  const extractAudio = useCallback(
    (sourceClipId: string) => {
      if (!tracksOpen || isEditLocked()) return false;
      const seqNow = docRef.current.sequence;
      const sourceClip = seqNow.clips.find((c) => c.id === sourceClipId) ?? allOverlayClips(seqNow).find((c) => c.id === sourceClipId);
      if (!sourceClip) return false;
      const label = tracksCopy ? fill(tracksCopy.audio.extractedSuffix, { label: sourceClip.label }) : sourceClip.label;
      const outcome = extractAudioFromClip(seqNow, sourceClipId, {
        label,
        maxOwnedAudio: maxOwnedAudioRef.current,
        newClipId: newId('auclip'),
      });
      if (!outcome.ok) {
        sayAudioRefusal(outcome.reason);
        return false;
      }
      noteTrackOp();
      edit(() => outcome.sequence);
      setSelectedTitleId(null);
      setSelection([outcome.clipId]);
      setScopeMode('selected');
      if (tracksCopy) say(tracksCopy.audio.extractedToast);
      return true;
    },
    [tracksOpen, tracksCopy, edit, say, sayAudioRefusal, noteTrackOp],
  );

  const addAudioSource = useCallback(
    async (source: EditorAudioSource): Promise<boolean> => {
      if (!tracksOpen || isEditLocked()) return false;
      if (allAudioClips(docRef.current.sequence).length >= maxOwnedAudioRef.current) {
        sayAudioRefusal('clip_limit');
        return false;
      }
      setBusyAudioSource(source.key);
      const measuredDuration = source.durationSec ?? (await measureAudioDuration(source.srcUrl));
      setBusyAudioSource((current) => (current === source.key ? null : current));
      if (isEditLocked()) return false;
      const now = docRef.current.sequence;
      const fpsNow = now.fps;
      const durationSec = Math.max(0.2, measuredDuration ?? 5);
      const framesCount = Math.max(1, Math.round(durationSec * fpsNow));
      const playheadNow = Math.max(0, Math.min(Math.max(0, filmFrames(now) - 1), playhead));
      const outcome = addAudioClip(
        now,
        {
          id: newId('auclip'),
          label: source.label,
          srcUrl: source.srcUrl,
          sourceFps: fpsNow,
          sourceFrames: framesCount,
          inFrame: 0,
          phase: 0,
          frames: framesCount,
          speedNum: 1,
          speedDen: 1,
          startFrame: playheadNow,
          volume: 1,
          muted: false,
          origin: 'audio',
          assetId: source.id,
        },
        { maxOwnedAudio: maxOwnedAudioRef.current },
      );
      if (!outcome.ok) {
        sayAudioRefusal(outcome.reason);
        return false;
      }
      noteTrackOp();
      edit(() => outcome.sequence);
      setSelectedTitleId(null);
      setSelection([outcome.clipId]);
      setScopeMode('selected');
      if (tracksCopy) say(tracksCopy.audio.addedToast);
      return true;
    },
    [tracksOpen, tracksCopy, playhead, edit, say, sayAudioRefusal, noteTrackOp],
  );

  const uploadAudioFile = useCallback(
    async (file: File): Promise<boolean> => {
      const film = realRef.current;
      if (!tracksOpen || !film || isEditLocked() || uploadingAudio) return false;
      const check = precheckChatUploadFile(file);
      if (!check.ok || check.kind !== 'audio') {
        if (!check.ok && check.code === 'file_too_large' && options.audioUploadCopy) {
          say(studioUploadErrorLine(options.audioUploadCopy, 'file_too_large'));
        } else {
          say(tracksCopy?.audio.uploadUnsupported ?? copy.toast.full);
        }
        return false;
      }
      setUploadingAudio(true);
      const uploaded = await uploadChatAttachmentFile({
        organizationId: film.organizationId,
        file,
        brandProjectId: options.brandProjectId ?? null,
        client: options.audioUploadClient,
        measure: options.audioUploadMeasure,
      });
      setUploadingAudio(false);
      if (!uploaded.ok) {
        const msg =
          uploaded.code !== 'too_long' && options.audioUploadCopy
            ? studioUploadErrorLine(options.audioUploadCopy, uploaded.code, uploaded.reason)
            : (tracksCopy?.audio.uploadFailed ?? copy.toast.full);
        say(msg);
        return false;
      }
      savedIdsRef.current = [...savedIdsRef.current, uploaded.asset.id.toLowerCase()];
      const [source] = editorAudioSources(film.organizationId, [uploaded.asset]);
      if (!source) return false;
      setSavedAudioSources((current) => (current.some((entry) => entry.key === source.key) ? current : [source, ...current]));
      return addAudioSource(source);
    },
    [
      tracksOpen,
      uploadingAudio,
      tracksCopy,
      copy,
      options.audioUploadCopy,
      options.audioUploadClient,
      options.audioUploadMeasure,
      options.brandProjectId,
      say,
      addAudioSource,
    ],
  );

  const moveAudio = useCallback(
    (clipId: string, target: { kind: 'track'; trackIndex: number; startFrame: number } | { kind: 'new-track'; insertTrackIndex: number; startFrame: number }) => {
      if (!tracksOpen || isEditLocked()) return false;
      const outcome = moveAudioClip(docRef.current.sequence, clipId, target);
      if (!outcome.ok) {
        sayAudioRefusal(outcome.reason);
        return false;
      }
      noteTrackOp();
      edit(() => outcome.sequence);
      return true;
    },
    [tracksOpen, edit, sayAudioRefusal, noteTrackOp],
  );

  const trimAudio = useCallback(
    (clipId: string, edge: 'start' | 'end', deltaFrames: number) => {
      if (!tracksOpen || isEditLocked()) return;
      noteTrackOp();
      edit((current) => trimAudioClip(current, clipId, edge, deltaFrames).seq);
    },
    [tracksOpen, edit, noteTrackOp],
  );

  const setAudioClipVolume = useCallback(
    (clipId: string, volume: number, muted: boolean) => {
      if (!tracksOpen || isEditLocked()) return;
      edit((current) => setSequenceAudioClipVolume(current, clipId, volume, muted), undefined, 'clip-volume');
    },
    [tracksOpen, edit],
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
  const setAspect = useCallback((aspect: ComposeAspect) => edit((current) => setSequenceAspect(current, aspect)), [edit]);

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
      }, next.x !== undefined ? 'reframe' : undefined);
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
    (next: { strength?: number; detail?: Partial<GradeDetail> }) => {
      change((current) => {
        const looks = { ...current.looks };
        for (const id of targetIds) {
          const base = looks[id] ?? { source: 'manual' as const, detail: NEUTRAL_DETAIL, strength: 1 };
          looks[id] = {
            ...base,
            ...(next.detail ? { source: base.source === 'look' || base.source === 'manual' ? base.source : 'manual', detail: { ...base.detail, ...next.detail } } : {}),
            ...(next.strength !== undefined ? { strength: next.strength } : {}),
          };
        }
        return { ...current, looks };
      }, 'look');
    },
    [change, targetIds],
  );
  const resetLook = useCallback(() => {
    const looks: Record<string, null> = {};
    for (const id of targetIds) looks[id] = null;
    setLooks(looks);
  }, [targetIds, setLooks]);

  // ── Sound ──
  const setSound = useCallback(
    (next: Partial<SoundState>) =>
      change((current) => ({ ...current, sound: { ...current.sound, ...next } }), next.musicVolume !== undefined ? 'music-volume' : undefined),
    [change],
  );
  const setMusic = useCallback((track: MusicTrack | null) => change((current) => ({ ...current, music: track })), [change]);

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
  const makeCaptions = useCallback(
    (immediate = false) => {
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
    [sequence, captionsBusy, edit, captionDrafts, say, copy],
  );
  const updateCaptionText = useCallback((id: string, text: string) => edit((current) => updateSequenceCaption(current, id, { text })), [edit]);
  const removeCaption = useCallback((id: string | 'all') => edit((current) => removeCaptionFromSequence(current, id)), [edit]);
  const setCaptionSettings = useCallback(
    (next: Partial<CaptionSettings>) => change((current) => ({ ...current, captionSettings: { ...current.captionSettings, ...next } })),
    [change],
  );
  const setCaptionPosition = useCallback(
    (position: CaptionPosition) =>
      edit((current) => current.captions.reduce((next, caption) => updateSequenceCaption(next, caption.id, { position }), current)),
    [edit],
  );

  // ── Findings: what each workspace says before anyone touches a control ──
  // Measured on the sample film only. A real film shows none: they would be the sample's numbers.
  const findings = useMemo(
    () =>
      isReal
        ? NO_FINDINGS
        : {
            color: colorFindings(sequence, stats, doc.looks),
            sound: soundFindings(doc, FIXTURE_MEASURED_LUFS, FIXTURE_SPEECH),
            captions: captionFindings(doc, FIXTURE_SPEECH),
            croppedIds,
          },
    [isReal, sequence, stats, doc, croppedIds],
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
          if (intent.aspect === sequence.aspect) return none();
          return setProposal({
            ...base,
            note: null,
            lines: [fill(lines.aspect, { aspect: copy.aspectNames[ASPECT_KEYS[intent.aspect]] })],
            run: () => setAspect(intent.aspect),
          });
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
          return setProposal({ ...base, note: null, lines: [fill(lines.duck, { count: FIXTURE_SPEECH.length })], run: () => setSound({ duck: 'medium' }) });
        case 'loudness':
          if (doc.sound.loudness) return none();
          return setProposal({ ...base, note: null, lines: [fill(lines.loudness, { target: PLATFORM_LUFS })], run: () => setSound({ loudness: true }) });
        case 'speech_clear':
          if (doc.sound.speechClear) return none();
          return setProposal({ ...base, note: null, lines: [lines.speech], run: () => setSound({ speechClear: true }) });
        case 'make_captions':
          if (sequence.captions.length > 0) return none();
          return setProposal({ ...base, note: null, lines: [fill(lines.makeCaptions, { count: captionDrafts.length })], run: () => makeCaptions(true) });
        case 'lift_captions':
          if (sequence.captions.length === 0 || doc.captionSettings.lift) return none();
          return setProposal({ ...base, note: null, lines: [lines.lift], run: () => setCaptionSettings({ lift: true }) });
      }
    },
    [isReal, copy, sequence, fps, doc, setAspect, trimEdge, removeClips, applyAuto, applyMatch, setSound, makeCaptions, setCaptionSettings, captionDrafts],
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
    audioSources,
    /** An asset just saved from this screen's export: listed first among the clips (export-keep.tsx). */
    noteSavedAsset,
    addSource,
    busySource,
    busyAudioSource,
    uploadingAudio,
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
    maxOwnedAudio,
    sayTrackRefusal,
    sayAudioRefusal,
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
    toggleMainMute,
    toggleOverlayMute,
    toggleAudioMute,
    extractAudio,
    addAudioSource,
    uploadAudioFile,
    moveAudio,
    trimAudio,
    setAudioClipVolume,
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
    copyClips,
    cutClips,
    pasteClips,
    duplicateClips,
    setReframe,
    centerOnSubject,
    addTitle,
    updateTitle,
    removeTitle,
    applyAuto,
    applyMatch,
    applyLook,
    adjustLook,
    resetLook,
    setSound,
    setMusic,
    makeCaptions,
    updateCaptionText,
    removeCaption,
    setCaptionSettings,
    setCaptionPosition,
  };
}

export type EditorApi = ReturnType<typeof useEditor>;
