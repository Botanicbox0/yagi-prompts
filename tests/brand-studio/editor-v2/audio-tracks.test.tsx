import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_AUDIO_TRACKS,
  addAudioClip,
  allAudioClips,
  audioTracksOf,
  extractAudioFromClip,
  moveAudioClip,
  removeAudioClips,
  splitAllAudioClipsAt,
  splitAudioClipAt,
  timelineExtentFrames,
  toggleAudioTrackMute,
  toggleMainTrackMute,
  toggleOverlayTrackMute,
  trimAudioClip,
} from '@/lib/brand-studio/editor-v2/audio-tracks';
import { cutAnchor } from '@/lib/brand-studio/editor-v2/cut-anchor';
import { EXPORT_SAMPLE_RATE, audioPlan, audioTrackPlan, soundReads } from '@/lib/brand-studio/editor-v2/export-plan';
import { filmContents } from '@/lib/brand-studio/editor-v2/film-contents';
import { wholeFrameViolations, type FrameClip, type FrameSequence } from '@/lib/brand-studio/editor-v2/frames';
import { editorAudioSources } from '@/lib/brand-studio/editor-v2/sources';
import {
  fromStored,
  hasStoredOwnedAudio,
  legacySfxCountOf,
  ownedSignature,
  toStored,
} from '@/lib/brand-studio/editor-v2/stored';
import { liftMainCutToOverlay, overlayTracksOf } from '@/lib/brand-studio/editor-v2/tracks';
import {
  composeStorageKey,
  emptyComposerProject,
  normalizeSfxClip,
  parseStoredProject,
  sanitizeProjectForPersistence,
  serializeProjectForStorage,
  type ComposerProject,
} from '@/lib/brand-studio/compose/timeline';
import type { StudioAssetView } from '@/lib/brand-studio/contracts';
import type { ChatUploadClient } from '@/components/brand-studio/editor-v2/chat-upload';
import { scheduleCutSoundAsync, type SoundGraph } from '@/components/brand-studio/editor-v2/export-film';
import { exportBlockOf } from '@/components/brand-studio/editor-v2/export-sheet';
import { studioEditorKo } from '@/messages/studio-editor';
import { studioEditorTracksKo } from '@/messages/studio-editor-tracks';
import type { MountedDom } from '@/tests/brands/_dom-harness';

vi.mock('@/components/brand-studio/editor-v2/measure-fps', () => ({
  measureSource: vi.fn(async () => ({ fps: 24, frames: 120 })),
  measureAudioDuration: vi.fn(async () => 4),
}));
vi.mock('@/components/brand-studio/editor-v2/footage-facts', () => ({
  footageNotFound: () => false,
  readFootage: vi.fn(async () => ({ ok: false, answer: { ok: false, reason: 'unavailable' } })),
}));
vi.mock('@/components/brand-studio/editor-v2/frame-thumbs', () => ({
  FrameThumbs: class {
    subscribe() { return () => {}; }
    setTrackRatios() {}
    ratioOf() { return 16 / 9; }
    get() { return undefined; }
    fallback() { return undefined; }
    want() {}
    usage() { return { pictures: 0, bytes: 0 }; }
    dispose() {}
  },
}));

const ORG = 'org-audio-test';

let dom: MountedDom | null = null;

afterEach(async () => {
  await dom?.unmount();
  dom = null;
  vi.unstubAllGlobals();
  vi.resetModules();
});

function makeEvent(
  type: string,
  init: {
    bubbles?: boolean;
    cancelable?: boolean;
    clientX?: number;
    clientY?: number;
    button?: number;
    pointerId?: number;
    key?: string;
    code?: string;
    shiftKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
  } = {},
) {
  return {
    type,
    bubbles: init.bubbles ?? true,
    cancelable: init.cancelable ?? true,
    defaultPrevented: false,
    cancelBubble: false,
    target: null as unknown,
    currentTarget: null as unknown,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    button: init.button ?? 0,
    pointerId: init.pointerId ?? 1,
    key: init.key ?? '',
    code: init.code ?? init.key ?? '',
    shiftKey: Boolean(init.shiftKey),
    ctrlKey: Boolean(init.ctrlKey),
    metaKey: Boolean(init.metaKey),
    preventDefault() {
      if (this.cancelable) this.defaultPrevented = true;
    },
    stopPropagation() {
      this.cancelBubble = true;
    },
    stopImmediatePropagation() {
      this.cancelBubble = true;
    },
  };
}

function makeClip(id: string, frames = 48): FrameClip {
  return {
    id,
    label: `Cut ${id}`,
    srcUrl: `https://media.example.invalid/${id}.mp4`,
    thumbUrl: null,
    sourceFps: 24,
    sourceFrames: 240,
    inFrame: 0,
    phase: 0,
    frames,
    speedNum: 1,
    speedDen: 1,
    volume: 1,
    muted: false,
  };
}

function makeSeq(clipsCount = 2): FrameSequence {
  return {
    fps: 24,
    aspect: '9:16',
    clips: Array.from({ length: clipsCount }, (_, i) => makeClip(`c${i + 1}`)),
    captions: [],
  };
}

function makeSeedProject(clipsCount = 3): ComposerProject {
  return {
    ...emptyComposerProject('9:16'),
    clips: Array.from({ length: clipsCount }, (_, i) => ({
      id: `c${i + 1}`,
      label: `Cut ${i + 1}`,
      sourceKind: 'asset' as const,
      assetId: `a${i + 1}`,
      srcUrl: `https://media.example.invalid/c${i + 1}.mp4`,
      thumbUrl: null,
      durationSec: 5,
      trimStartSec: 0,
      trimEndSec: 3,
      volume: 1,
      muted: false,
    })),
  };
}

function makeAudioAsset(id: string, name: string, seconds = 6): StudioAssetView {
  return {
    id,
    kind: 'audio',
    role: null,
    name,
    tags: [],
    url: `https://media.example.invalid/${id}.mp3`,
    thumbUrl: null,
    width: null,
    height: null,
    seconds,
    durationMs: seconds * 1000,
    source: 'upload',
    createdAt: '2026-12-01T00:00:00Z',
  };
}

function fakeGraph(): {
  graph: SoundGraph;
  calls: Array<{ buffer: unknown; gain: number; start: [number, number]; stop: number }>;
} {
  const calls: Array<{ buffer: unknown; gain: number; start: [number, number]; stop: number }> = [];
  const destination = { kind: 'destination' };
  const graph = {
    destination,
    createGain() {
      return { gain: { value: 1 }, connect: (next: unknown) => next };
    },
    createBufferSource() {
      const call = { buffer: null as unknown, gain: 1, start: [Number.NaN, Number.NaN] as [number, number], stop: Number.NaN };
      calls.push(call);
      return {
        set buffer(value: unknown) {
          call.buffer = value;
        },
        playbackRate: {
          set value(_v: number) {},
        },
        connect(next: { gain?: { value: number } }) {
          call.gain = next.gain?.value ?? 1;
          return next;
        },
        start(when: number, offset: number) {
          call.start = [when, offset];
        },
        stop(when: number) {
          call.stop = when;
        },
      };
    },
  };
  return { graph: graph as unknown as SoundGraph, calls };
}

async function mountAudioEditor(opts: {
  tracksOpen?: boolean;
  audioSources?: readonly StudioAssetView[];
  uploadClient?: ChatUploadClient;
  seedOverride?: ComposerProject;
} = {}) {
  const storageMap = new Map<string, string>();
  storageMap.set(composeStorageKey(ORG), serializeProjectForStorage(opts.seedOverride ?? makeSeedProject(3)));
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storageMap.get(key) ?? null,
    setItem: (key: string, val: string) => { storageMap.set(key, val); },
    removeItem: (key: string) => { storageMap.delete(key); },
    clear: () => storageMap.clear(),
  });
  let nextRaf = 1;
  const rafQueue = new Map<number, FrameRequestCallback>();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = nextRaf++;
    rafQueue.set(id, cb);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    rafQueue.delete(id);
  });
  vi.stubGlobal('HTMLVideoElement', class { requestVideoFrameCallback() { return 1; } });
  vi.stubGlobal('VideoEncoder', class {});
  vi.stubGlobal('VideoFrame', class {});
  vi.stubGlobal('AudioEncoder', class {});
  vi.stubGlobal('AudioData', class {});
  vi.stubGlobal('OfflineAudioContext', class {});
  vi.stubGlobal('Image', class {
    onerror: (() => void) | null = null;
    set src(_value: string) {
      Promise.resolve().then(() => this.onerror?.());
    }
  });

  const { mountDom } = await import('@/tests/brands/_dom-harness');
  const { act } = await import('react');
  const { EditorV2 } = await import('@/components/brand-studio/editor-v2/editor-v2');
  dom = await mountDom(null);

  const select = Object.getPrototypeOf(dom.document.createElement('select')) as object;
  const element = Object.getPrototypeOf(select) as Record<string, unknown>;
  if (!('dataset' in element)) {
    Object.defineProperty(element, 'dataset', {
      get(this: { attributes: Record<string, string> }) {
        const attributes = this.attributes;
        const name = (key: string) => `data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
        return new Proxy(
          {},
          {
            get: (_t, key) => attributes[name(String(key))],
            set: (_t, key, value) => ((attributes[name(String(key))] = String(value)), true),
          },
        );
      },
    });
  }
  for (const prop of ['scrollTop', 'scrollLeft', 'scrollHeight', 'clientHeight', 'offsetHeight', 'scrollWidth', 'clientWidth'] as const) {
    if (!(prop in element)) {
      const store = new WeakMap<object, number>();
      const fallback = prop === 'clientWidth' ? 960 : 0;
      Object.defineProperty(element, prop, {
        configurable: true,
        get(this: object) { return store.get(this) ?? fallback; },
        set(this: object, val: number) { store.set(this, val); },
      });
    }
  }
  if (!('getAttributeNames' in element)) {
    element.getAttributeNames = function (this: { attributes?: Record<string, string> }) {
      return Object.keys(this.attributes ?? {});
    };
  }
  const textareaProto = Object.getPrototypeOf(dom.document.createElement('textarea')) as Record<string, unknown>;
  if (!('defaultValue' in textareaProto)) {
    const defaults = new WeakMap<object, string>();
    Object.defineProperty(textareaProto, 'defaultValue', {
      configurable: true,
      get(this: object) { return defaults.get(this) ?? ''; },
      set(this: { _value?: string }, val: string) {
        const next = String(val ?? '');
        defaults.set(this, next);
        this._value = next;
      },
    });
  }

  const mappedAudio = opts.audioSources ? editorAudioSources(ORG, opts.audioSources) : [];

  await dom.rerender(
    h(EditorV2, {
      copy: studioEditorKo,
      currentEditorHref: '/brand/studio/compose?classic=1',
      real: {
        organizationId: ORG,
        organizationName: '오디오 테스트',
        canEdit: true,
        sources: [],
        assets: { ids: ['a1', 'a2', 'a3'], complete: true },
        sampleBase: null,
      },
      tracksOpen: opts.tracksOpen ?? true,
      tracksCopy: opts.tracksOpen === false ? null : studioEditorTracksKo,
      ...(opts.audioSources ? { audioSources: mappedAudio } : {}),
      ...(opts.uploadClient
        ? {
            audioUploadClient: opts.uploadClient,
            audioUploadMeasure: async () => ({ seconds: 4 }),
          }
        : {}),
    }),
  );

  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }

  const fireWindowKey = async (init: Parameters<typeof makeEvent>[1]) => {
    await act(async () => {
      (window as unknown as { dispatchEvent: (e: unknown) => boolean }).dispatchEvent(makeEvent('keydown', init));
    });
  };

  return { dom, act, fireWindowKey, storageMap };
}

describe('separate audio tracks, track mute & extract audio', () => {
  it('pure audio-tracks: extractAudioFromClip atomically extracts aligned audio and mutes source video', () => {
    const seq = makeSeq(2);
    const mainExtracted = extractAudioFromClip(seq, 'c2', { label: 'Cut c2 (오디오)', newClipId: 'au-main' });
    expect(mainExtracted.ok).toBe(true);
    if (!mainExtracted.ok) return;

    expect(mainExtracted.sequence.clips[0]!.muted).toBe(false);
    expect(mainExtracted.sequence.clips[1]!.muted).toBe(true);
    const clips = allAudioClips(mainExtracted.sequence);
    expect(clips).toHaveLength(1);
    expect(clips[0]!.origin).toBe('extracted');
    expect(clips[0]!.startFrame).toBe(48);
    expect(clips[0]!.frames).toBe(48);
    expect(clips[0]!.srcUrl).toBe(seq.clips[1]!.srcUrl);
    expect(wholeFrameViolations(mainExtracted.sequence)).toEqual([]);

    // Also works for an overlay video cut
    const lifted = liftMainCutToOverlay(seq, 1, { kind: 'new-track', insertTrackIndex: 0 }, 12).seq;
    const ovExtracted = extractAudioFromClip(lifted, 'c2', { label: 'OV (오디오)', newClipId: 'au-ov' });
    expect(ovExtracted.ok).toBe(true);
    if (!ovExtracted.ok) return;
    expect(overlayTracksOf(ovExtracted.sequence)[0]!.clips[0]!.muted).toBe(true);
    expect(allAudioClips(ovExtracted.sequence)[0]!.startFrame).toBe(12);
    expect(wholeFrameViolations(ovExtracted.sequence)).toEqual([]);
  });

  it('pure audio-tracks: track mute toggles, track overflow up to MAX_AUDIO_TRACKS, move/trim/split/remove', () => {
    let seq = makeSeq(2);
    seq = toggleMainTrackMute(seq);
    expect(seq.mainMuted).toBe(true);
    seq = toggleMainTrackMute(seq);
    expect(seq.mainMuted).toBeUndefined();

    seq = liftMainCutToOverlay(seq, 1, { kind: 'new-track', insertTrackIndex: 0 }, 0).seq;
    const ovTrackId = overlayTracksOf(seq)[0]!.id;
    seq = toggleOverlayTrackMute(seq, ovTrackId);
    expect(overlayTracksOf(seq)[0]!.muted).toBe(true);

    // Overflow across up to 3 audio tracks
    for (let i = 0; i < MAX_AUDIO_TRACKS; i += 1) {
      const res = addAudioClip(seq, {
        id: `au-${i + 1}`,
        label: `BGM ${i + 1}`,
        srcUrl: `https://media.example.invalid/bgm${i + 1}.mp3`,
        sourceFps: 24,
        sourceFrames: 120,
        frames: 72,
        startFrame: 0,
        origin: 'audio',
      });
      expect(res.ok).toBe(true);
      if (res.ok) seq = res.sequence;
    }
    expect(audioTracksOf(seq)).toHaveLength(MAX_AUDIO_TRACKS);
    expect(timelineExtentFrames(seq)).toBe(72);

    // 4th overlapping track refuses with track_limit
    const fourth = addAudioClip(seq, {
      id: 'au-4',
      label: 'BGM 4',
      srcUrl: 'https://media.example.invalid/bgm4.mp3',
      sourceFps: 24,
      sourceFrames: 120,
      frames: 72,
      startFrame: 0,
      origin: 'audio',
    });
    expect(fourth).toEqual({ ok: false, reason: 'track_limit' });

    const auTrackId = audioTracksOf(seq)[0]!.id;
    seq = toggleAudioTrackMute(seq, auTrackId);
    expect(audioTracksOf(seq)[0]!.muted).toBe(true);

    // Trim end, move non-overlapping onto track 1, split at frame, and remove
    seq = trimAudioClip(seq, 'au-1', 'end', -24).seq;
    expect(allAudioClips(seq).find((c) => c.id === 'au-1')!.frames).toBe(48);

    const moved = moveAudioClip(seq, 'au-1', { kind: 'track', trackIndex: 1, startFrame: 96 });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    seq = moved.sequence;
    expect(audioTracksOf(seq)).toHaveLength(2); // vacated track pruned automatically

    const split = splitAudioClipAt(seq, 'au-1', 120, 'au-1b');
    expect(split).not.toBeNull();
    if (!split) return;
    seq = split.sequence;

    let splitSeq = 0;
    const splitAll = splitAllAudioClipsAt(seq, 24, () => `au-all-${(splitSeq += 1)}`);
    expect(splitAll.splitIds.length).toBeGreaterThan(0);
    seq = splitAll.sequence;
    expect(wholeFrameViolations(seq)).toEqual([]);

    seq = removeAudioClips(seq, ['au-1', 'au-1b', 'au-2', 'au-3', ...splitAll.splitIds]);
    expect(audioTracksOf(seq)).toHaveLength(0);
  });

  it('storage & normalization: round-trips mainMuted, overlay trackMuted, and >60s audioTracks while preserving legacy sfxClips', () => {
    const legacy: ComposerProject = {
      ...makeSeedProject(2),
      sfxClips: [
        {
          id: 'legacy-sfx',
          label: 'Whoosh',
          sourceKind: 'asset',
          assetId: 'a-sfx',
          srcUrl: 'https://media.example.invalid/whoosh.mp3',
          startSec: 1,
          durationSec: 120, // legacy without frameV2 clamps to 60s
          volume: 0.7,
        },
      ],
    };
    const measured = {
      'https://media.example.invalid/c1.mp4': { fps: 24, frames: 120 },
      'https://media.example.invalid/c2.mp4': { fps: 24, frames: 120 },
      'https://media.example.invalid/long-bgm.mp3': { fps: 24, frames: 2880 },
    };

    const opened = fromStored(legacy, measured, { loadOverlays: true });
    let seq = liftMainCutToOverlay(opened.sequence, 1, { kind: 'new-track', insertTrackIndex: 0 }, 0).seq;
    const ovTrackId = overlayTracksOf(seq)[0]!.id;
    seq = toggleOverlayTrackMute(seq, ovTrackId);
    seq = toggleMainTrackMute(seq);

    const added = addAudioClip(seq, {
      id: 'long-bgm',
      label: 'Long BGM',
      srcUrl: 'https://media.example.invalid/long-bgm.mp3',
      sourceFps: 24,
      sourceFrames: 2880,
      frames: 2880, // 120 seconds (> 60s!)
      startFrame: 0,
      origin: 'audio',
      assetId: 'asset-bgm',
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    seq = toggleAudioTrackMute(added.sequence, audioTracksOf(added.sequence)[0]!.id);

    const saved = toStored(seq, legacy, { writeOverlays: true });
    expect(hasStoredOwnedAudio(saved)).toBe(true);
    expect(legacySfxCountOf(saved)).toBe(1);

    const serialized = serializeProjectForStorage(saved);
    const reparsed = parseStoredProject(serialized)!;
    const cleaned = sanitizeProjectForPersistence(reparsed);
    const ownedSfx = cleaned.sfxClips!.find((s) => s.id === 'long-bgm')!;
    expect(ownedSfx.durationSec).toBe(120); // >60s preserved when frameV2 is present
    const legacyNormalized = normalizeSfxClip(cleaned.sfxClips![0]!);
    expect(legacyNormalized.durationSec).toBe(60); // legacy clamped to 60s

    const reloaded = fromStored(cleaned, measured, { loadOverlays: true });
    expect(reloaded.sequence.mainMuted).toBe(true);
    expect(overlayTracksOf(reloaded.sequence)[0]!.muted).toBe(true);
    expect(audioTracksOf(reloaded.sequence)[0]!.muted).toBe(true);
    expect(allAudioClips(reloaded.sequence)[0]!.frames).toBe(2880);
    expect(wholeFrameViolations(reloaded.sequence)).toEqual([]);

    const contents = filmContents(reloaded.sequence, cleaned, cutAnchor(saved, reloaded.sequence));
    expect(contents.effects).toBe(1); // only legacy-sfx counted as legacy effect, not audio-track clip
  });

  it('export plan & mixing: honors mainMuted/trackMuted, schedules audio tracks, and does not block export', () => {
    let seq = makeSeq(2);
    const a1 = addAudioClip(seq, {
      id: 'au-a',
      label: 'Audible Track',
      srcUrl: 'https://media.example.invalid/a.mp3',
      sourceFps: 24,
      sourceFrames: 120,
      frames: 48,
      startFrame: 12,
      volume: 0.8,
      origin: 'audio',
    });
    expect(a1.ok).toBe(true);
    if (!a1.ok) return;
    const a2 = addAudioClip(a1.sequence, {
      id: 'au-b',
      label: 'Muted Track',
      srcUrl: 'https://media.example.invalid/b.mp3',
      sourceFps: 24,
      sourceFrames: 120,
      frames: 48,
      startFrame: 12,
      volume: 1,
      origin: 'audio',
    });
    expect(a2.ok).toBe(true);
    if (!a2.ok) return;
    seq = toggleMainTrackMute(a2.sequence);
    const track2Id = audioTracksOf(seq)[1]!.id;
    seq = toggleAudioTrackMute(seq, track2Id);

    // Export must NOT be blocked merely for having audio tracks
    expect(
      exportBlockOf({
        real: true,
        readOnly: false,
        empty: false,
        supported: true,
        sequence: seq,
        unknownRates: {},
        missingSources: {},
      }),
    ).toBeNull();

    expect(audioPlan(seq).segments.every((seg) => seg.gain === 0)).toBe(true);
    const trackPlan = audioTrackPlan(seq);
    expect(trackPlan.segments).toHaveLength(2);
    expect(trackPlan.segments[0]!.clipId).toBe('au-a');
    expect(trackPlan.segments[0]!.gain).toBe(0.8);
    expect(trackPlan.segments[0]!.startSample).toBe(EXPORT_SAMPLE_RATE * 0.5);
    expect(trackPlan.segments[0]!.sampleCount).toBe(EXPORT_SAMPLE_RATE * 2);
    expect(trackPlan.segments[1]!.clipId).toBe('au-b');
    expect(trackPlan.segments[1]!.gain).toBe(0);

    const saved = toStored(seq, makeSeedProject(2), { writeOverlays: true });
    const reads = soundReads(seq, saved);
    expect(reads).toEqual(['https://media.example.invalid/a.mp3']);

    const { graph, calls } = fakeGraph();
    return scheduleCutSoundAsync(
      graph,
      trackPlan,
      new Map([['https://media.example.invalid/a.mp3', { sampleRate: EXPORT_SAMPLE_RATE } as unknown as AudioBuffer]]),
    ).then((placed) => {
      expect(placed).toBe(1);
      expect(calls).toHaveLength(1);
      expect(calls[0]!.gain).toBe(0.8);
      expect(calls[0]!.start).toEqual([0.5, 0]);
      expect(Math.ceil(calls[0]!.stop * EXPORT_SAMPLE_RATE)).toBe(trackPlan.segments[0]!.startSample + trackPlan.segments[0]!.sampleCount);
      expect(Math.floor(calls[0]!.stop * EXPORT_SAMPLE_RATE)).toBe(trackPlan.segments[0]!.startSample + trackPlan.segments[0]!.sampleCount - 1);
    });
  });

  it('mounted EditorV2: per-track mute toggle, extract audio + single undo, audio library add, upload & audio tag mounting', async () => {
    const uploadFn = vi.fn<ChatUploadClient['upload']>(async () => ({
      ok: true as const,
      asset: makeAudioAsset('a-up', 'Uploaded Beat.mp3', 4),
    }));
    const uploadClient: ChatUploadClient = { upload: uploadFn };
    const { dom: mounted, act, fireWindowKey } = await mountAudioEditor({
      tracksOpen: true,
      audioSources: [makeAudioAsset('a-lib', 'Library Track.mp3', 6)],
      uploadClient,
    });

    // No audio tracks yet -> <audio data-audio-track-player> stays unmounted
    expect(mounted.document.querySelectorAll('[data-audio-track-player]')).toHaveLength(0);

    // Toggle Main track mute button and undo with Ctrl+Z
    const mainMuteBtn = mounted.document.querySelector('[data-track-mute="main"]');
    expect(mainMuteBtn).not.toBeNull();
    expect(mainMuteBtn!.getAttribute('aria-pressed')).toBe('false');
    await mounted.click('[data-track-mute="main"]');
    expect(mainMuteBtn!.getAttribute('aria-pressed')).toBe('true');
    expect(mounted.document.querySelector('[data-lane="video"][data-track-muted]')).not.toBeNull();

    await fireWindowKey({ key: 'z', code: 'KeyZ', ctrlKey: true });
    expect(mainMuteBtn!.getAttribute('aria-pressed')).toBe('false');
    expect(mounted.document.querySelector('[data-lane="video"][data-track-muted]')).toBeNull();

    // Select first main cut (pointerdown + window pointerup commits non-drag click selection) and click Extract Audio
    const firstClip = mounted.document.querySelector('[data-editor-clip="1"]')!;
    await act(async () => {
      firstClip.dispatchEvent(makeEvent('pointerdown', { bubbles: true, button: 0 }) as never);
    });
    await act(async () => {
      (window as unknown as { dispatchEvent: (e: unknown) => boolean }).dispatchEvent(makeEvent('pointerup', { button: 0 }));
    });
    expect(mounted.document.querySelector('[data-editor-extract-audio]')).not.toBeNull();
    await mounted.click('[data-editor-extract-audio]');

    expect(mounted.document.querySelectorAll('[data-audio-clip]')).toHaveLength(1);
    expect(mounted.document.querySelectorAll('[data-audio-track-player]')).toHaveLength(1);
    expect(mounted.document.querySelector('[data-audio-lane-name="0"] [data-track-mute]')).not.toBeNull();

    // Toggle audio track mute and undo once
    await mounted.click('[data-audio-lane-name="0"] [data-track-mute]');
    expect(mounted.document.querySelector('[data-audio-track="0"][data-track-muted]')).not.toBeNull();
    await fireWindowKey({ key: 'z', code: 'KeyZ', ctrlKey: true });
    expect(mounted.document.querySelector('[data-audio-track="0"][data-track-muted]')).toBeNull();

    // Single Ctrl+Z undoes BOTH extracted audio clip creation AND source video mute atomically
    await fireWindowKey({ key: 'z', code: 'KeyZ', ctrlKey: true });
    expect(mounted.document.querySelectorAll('[data-audio-clip]')).toHaveLength(0);
    expect(mounted.document.querySelectorAll('[data-audio-track-player]')).toHaveLength(0);

    // Move cut 2 onto overlay track 1 -> verify overlay track mute toggle & Extract Audio on overlay cut
    const secondClip = mounted.document.querySelector('[data-editor-clip="2"]')!;
    await act(async () => {
      secondClip.dispatchEvent(makeEvent('pointerdown', { bubbles: true, button: 0 }) as never);
    });
    await act(async () => {
      (window as unknown as { dispatchEvent: (e: unknown) => boolean }).dispatchEvent(makeEvent('pointerup', { button: 0 }));
    });
    await mounted.click('[data-editor-move-track-up]');
    await mounted.click('[data-overlay-lane-name="0"] [data-track-mute]');
    expect(mounted.document.querySelector('[data-overlay-track="0"][data-track-muted]')).not.toBeNull();
    await fireWindowKey({ key: 'z', code: 'KeyZ', ctrlKey: true });
    expect(mounted.document.querySelector('[data-overlay-track="0"][data-track-muted]')).toBeNull();
    await mounted.click('[data-editor-extract-audio]');
    expect(mounted.document.querySelectorAll('[data-audio-clip]')).toHaveLength(1);
    await fireWindowKey({ key: 'z', code: 'KeyZ', ctrlKey: true });
    await fireWindowKey({ key: 'z', code: 'KeyZ', ctrlKey: true });
    expect(mounted.document.querySelectorAll('[data-audio-clip]')).toHaveLength(0);
    expect(mounted.document.querySelectorAll('[data-overlay-clip]')).toHaveLength(0);

    // Switch to Audio tab in RealBin and add existing audio asset
    const audioTab = mounted.document.querySelectorAll('[role="tab"]')[1]!;
    await mounted.click(audioTab);
    await mounted.click('[data-editor-audio-source="a:a-lib"]');
    expect(mounted.document.querySelectorAll('[data-audio-clip]')).toHaveLength(1);

    // Reject non-audio file without calling upload client
    const uploadInput = mounted.document.querySelector('[data-editor-audio-upload-input]')!;
    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    Object.defineProperty(uploadInput, 'files', { configurable: true, value: [badFile] });
    await act(async () => {
      uploadInput.dispatchEvent(makeEvent('change', { bubbles: true }) as never);
      await Promise.resolve();
    });
    expect(uploadFn).not.toHaveBeenCalled();

    // Upload valid MP3 via uploadAudioFile pipeline
    const mp3File = new File([new Uint8Array([1, 2, 3])], 'beat.mp3', { type: 'audio/mpeg' });
    Object.defineProperty(uploadInput, 'files', { configurable: true, value: [mp3File] });
    await act(async () => {
      uploadInput.dispatchEvent(makeEvent('change', { bubbles: true }) as never);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(uploadFn).toHaveBeenCalledTimes(1);
    expect(mounted.document.querySelectorAll('[data-audio-clip]')).toHaveLength(2);
    expect(JSON.parse(ownedSignature(serializeProjectForStorage(makeSeedProject(2))))).toHaveLength(2);
  });
});
