/**
 * Editing studio v2 — parallel audio tracks and audio extraction (pure).
 *
 * Whole-frame grid model for audio tracks below the main video track:
 * - Up to `MAX_AUDIO_TRACKS` (3) parallel audio tracks below captions.
 * - Track 0..N-1 hold sorted, strictly non-overlapping `AudioTrackClip` spans.
 * - Supports extracting audio from main/overlay video clips (muting the source video clip in the same step),
 *   adding standalone audio assets/uploads at the playhead, moving horizontally/across tracks, edge trimming,
 *   splitting at the playhead, per-clip and per-track muting, and magnetic snap targets.
 *
 * Pure: no DOM, no network, no storage.
 */
import { MAX_COMPOSE_SFX } from '@/lib/brand-studio/compose/timeline';
import {
  clipFrameAt,
  clipMaxFrames,
  clipMediaPosAt,
  mediaFramesOf,
  spansOf,
  totalFrames,
  type FrameClip,
  type FrameSequence,
  type OverlayLink,
  type SpeedCurve,
} from './frames';
import {
  cloneSpeedCurve,
  curveStartMedia,
  curveTotalFrames,
  isValidSpeedCurve,
  splitWindowedCurve,
  trimWindowedCurveEdge,
} from './speed-curve';

export const MAX_AUDIO_TRACKS = 3;
export const MAX_AUDIO_CLIPS = MAX_COMPOSE_SFX;
export const AUDIO_ROW_HEIGHT = 40;
export const EMPTY_AUDIO_TRACKS: readonly AudioTrack[] = Object.freeze([]);

export interface AudioTrackClip {
  readonly id: string;
  readonly label: string;
  readonly srcUrl: string;
  readonly sourceFps: number;
  readonly sourceFrames: number;
  readonly inFrame: number;
  readonly phase: number;
  readonly frames: number;
  readonly speedNum: number;
  readonly speedDen: number;
  readonly mediaSpan?: { readonly num: number; readonly den: number };
  readonly speedCurve?: SpeedCurve;
  readonly startFrame: number;
  readonly volume: number;
  readonly muted: boolean;
  readonly origin: 'audio' | 'extracted';
  readonly assetId?: string;
  readonly outputId?: string;
  readonly link: OverlayLink | null;
}

export interface AudioTrack {
  readonly id: string;
  readonly clips: readonly AudioTrackClip[];
  readonly muted?: boolean;
}

export interface ActiveAudioClip {
  readonly trackId: string;
  readonly trackIndex: number;
  readonly trackMuted: boolean;
  readonly clip: AudioTrackClip;
  readonly offset: number;
  readonly mediaFrame: number;
  readonly sourceFrame: number;
  readonly seekSec: number;
}

export type AudioTrackRefusal = 'track_limit' | 'clip_limit' | 'overlap' | 'not_found' | 'invalid';

export interface AudioTrackRowRect {
  readonly trackIndex: number;
  readonly top: number;
  readonly bottom: number;
}

export type AudioDropTarget =
  | { kind: 'audio-row'; trackIndex: number; startFrame: number }
  | { kind: 'new-audio-track'; insertTrackIndex: number; startFrame: number; lineY: number }
  | { kind: 'refused'; reason: 'track_limit' | 'overlap' };

const isWhole = (value: number) => Number.isInteger(value);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function spansOverlap(aStart: number, aFrames: number, bStart: number, bFrames: number): boolean {
  return aStart < bStart + bFrames && bStart < aStart + aFrames;
}

function nextAudioTrackId(existing: readonly AudioTrack[]): string {
  const used = new Set(existing.map((track) => track.id));
  for (let i = 1; i <= 99; i += 1) {
    const id = `au-${i}`;
    if (!used.has(id)) return id;
  }
  return `au-${Date.now().toString(36)}`;
}

function normalizedTrack(track: AudioTrack): AudioTrack {
  const clips = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
  return track.muted ? { id: track.id, clips, muted: true } : { id: track.id, clips };
}

export function audioTracksOf(seq: Pick<FrameSequence, 'audioTracks'>): readonly AudioTrack[] {
  return seq.audioTracks && seq.audioTracks.length > 0 ? seq.audioTracks : EMPTY_AUDIO_TRACKS;
}

export function allAudioClips(seq: Pick<FrameSequence, 'audioTracks'>): AudioTrackClip[] {
  if (!seq.audioTracks || seq.audioTracks.length === 0) return [];
  return seq.audioTracks.flatMap((track) => track.clips);
}

export function hasOwnedAudioTracks(seq: Pick<FrameSequence, 'audioTracks'>): boolean {
  if (!seq.audioTracks || seq.audioTracks.length === 0) return false;
  return seq.audioTracks.some((track) => track.clips.length > 0);
}

export function audioClipCount(seq: Pick<FrameSequence, 'audioTracks'>): number {
  if (!seq.audioTracks || seq.audioTracks.length === 0) return 0;
  return seq.audioTracks.reduce((sum, track) => sum + track.clips.length, 0);
}

export function audioTrackExtent(seq: Pick<FrameSequence, 'audioTracks'>): number {
  if (!seq.audioTracks || seq.audioTracks.length === 0) return 0;
  let end = 0;
  for (const track of seq.audioTracks) {
    for (const clip of track.clips) {
      const clipEnd = clip.startFrame + clip.frames;
      if (clipEnd > end) end = clipEnd;
    }
  }
  return end;
}

/** Visible timeline ruler extent (frames): covers video + overlay extent + any extending audio clips. */
export function timelineExtentFrames(seq: FrameSequence): number {
  let end = totalFrames(seq);
  for (const track of seq.overlayTracks ?? []) {
    for (const clip of track.clips) {
      const clipEnd = clip.startFrame + clip.frames;
      if (clipEnd > end) end = clipEnd;
    }
  }
  return Math.max(end, audioTrackExtent(seq));
}

export function findAudioClip(
  seq: Pick<FrameSequence, 'audioTracks'>,
  clipId: string,
): { clip: AudioTrackClip; track: AudioTrack; trackIndex: number; clipIndex: number } | null {
  const tracks = audioTracksOf(seq);
  for (let t = 0; t < tracks.length; t += 1) {
    const track = tracks[t]!;
    for (let c = 0; c < track.clips.length; c += 1) {
      const clip = track.clips[c]!;
      if (clip.id === clipId) return { clip, track, trackIndex: t, clipIndex: c };
    }
  }
  return null;
}

function asFrameClip(clip: AudioTrackClip): FrameClip {
  return clip as unknown as FrameClip;
}

export function activeAudioClipsAt(seq: FrameSequence, frame: number): ActiveAudioClip[] {
  const at = Math.max(0, Math.round(frame));
  const tracks = audioTracksOf(seq);
  const out: ActiveAudioClip[] = [];
  for (let t = 0; t < tracks.length; t += 1) {
    const track = tracks[t]!;
    for (const clip of track.clips) {
      if (at >= clip.startFrame && at < clip.startFrame + clip.frames) {
        const offset = at - clip.startFrame;
        const frameInfo = clipFrameAt(asFrameClip(clip), offset, seq.fps);
        out.push({
          trackId: track.id,
          trackIndex: t,
          trackMuted: Boolean(track.muted),
          clip,
          offset,
          mediaFrame: frameInfo.mediaFrame,
          sourceFrame: frameInfo.sourceFrame,
          seekSec: clipMediaPosAt(asFrameClip(clip), offset) / seq.fps,
        });
        break;
      }
    }
  }
  return out;
}

export function audioTrackNearFrame(track: AudioTrack, frame: number, marginFrames = 0): AudioTrackClip | null {
  const at = Math.max(0, Math.round(frame));
  for (const clip of track.clips) {
    if (at >= clip.startFrame && at < clip.startFrame + clip.frames) return clip;
  }
  if (marginFrames <= 0) return null;
  let nearest: AudioTrackClip | null = null;
  let bestDist = marginFrames + 1;
  for (const clip of track.clips) {
    const dist = at < clip.startFrame ? clip.startFrame - at : at - (clip.startFrame + clip.frames - 1);
    if (dist <= marginFrames && dist < bestDist) {
      bestDist = dist;
      nearest = clip;
    }
  }
  return nearest;
}

export function pruneEmptyAudioTracks(tracks: readonly AudioTrack[]): AudioTrack[] {
  return tracks.filter((track) => track.clips.length > 0).map(normalizedTrack);
}

export function withAudioTracks(seq: FrameSequence, tracks: readonly AudioTrack[]): FrameSequence {
  const cleaned = pruneEmptyAudioTracks(tracks);
  if (cleaned.length === 0) {
    if (!seq.audioTracks || seq.audioTracks.length === 0) return seq;
    const { audioTracks: _dropped, ...rest } = seq;
    return rest;
  }
  return { ...seq, audioTracks: cleaned };
}

export function audioTrackOverlaps(
  track: AudioTrack,
  startFrame: number,
  frames: number,
  excludeClipId?: string,
): boolean {
  if (startFrame < 0 || frames < 1) return true;
  for (const other of track.clips) {
    if (other.id === excludeClipId) continue;
    if (spansOverlap(startFrame, frames, other.startFrame, other.frames)) return true;
  }
  return false;
}

export function findAvailableAudioTrackIndex(
  tracks: readonly AudioTrack[],
  startFrame: number,
  frames: number,
  preferredIndex = 0,
): number | null {
  const start = Math.max(0, Math.round(startFrame));
  const len = Math.max(1, Math.round(frames));
  if (preferredIndex >= 0 && preferredIndex < tracks.length) {
    if (!audioTrackOverlaps(tracks[preferredIndex]!, start, len)) return preferredIndex;
  }
  for (let i = 0; i < tracks.length; i += 1) {
    if (!audioTrackOverlaps(tracks[i]!, start, len)) return i;
  }
  if (tracks.length < MAX_AUDIO_TRACKS) return tracks.length;
  return null;
}

export interface AddAudioClipInput {
  id?: string;
  label: string;
  srcUrl: string;
  sourceFps: number;
  sourceFrames: number;
  inFrame?: number;
  phase?: number;
  frames: number;
  speedNum?: number;
  speedDen?: number;
  mediaSpan?: { num: number; den: number };
  speedCurve?: SpeedCurve;
  startFrame: number;
  volume?: number;
  muted?: boolean;
  origin: 'audio' | 'extracted';
  assetId?: string;
  outputId?: string;
  preferredTrackIndex?: number;
}

export function addAudioClip(
  seq: FrameSequence,
  input: AddAudioClipInput,
  options: { maxOwnedAudio?: number } = {},
): { ok: true; sequence: FrameSequence; clipId: string; trackIndex: number } | { ok: false; reason: 'track_limit' | 'clip_limit' } {
  const maxOwned = options.maxOwnedAudio ?? MAX_AUDIO_CLIPS;
  if (audioClipCount(seq) >= maxOwned) return { ok: false, reason: 'clip_limit' };

  const tracks = audioTracksOf(seq).map((track) => ({ ...track, clips: [...track.clips] }));
  const startFrame = Math.max(0, Math.round(input.startFrame));
  const frames = Math.max(1, Math.round(input.frames));
  const targetIdx = findAvailableAudioTrackIndex(tracks, startFrame, frames, input.preferredTrackIndex ?? 0);
  if (targetIdx === null) return { ok: false, reason: 'track_limit' };

  const clipId = input.id ?? `au-${Date.now().toString(36)}-${audioClipCount(seq) + 1}`;
  const newClip: AudioTrackClip = {
    id: clipId,
    label: input.label,
    srcUrl: input.srcUrl,
    sourceFps: input.sourceFps,
    sourceFrames: Math.max(1, Math.round(input.sourceFrames)),
    inFrame: Math.max(0, Math.round(input.inFrame ?? 0)),
    phase: Math.max(0, Math.round(input.phase ?? 0)),
    frames,
    speedNum: Math.max(1, Math.round(input.speedNum ?? 1)),
    speedDen: Math.max(1, Math.round(input.speedDen ?? 1)),
    ...(input.mediaSpan ? { mediaSpan: { ...input.mediaSpan } } : {}),
    ...(input.speedCurve ? { speedCurve: cloneSpeedCurve(input.speedCurve) } : {}),
    startFrame,
    volume: clamp(input.volume ?? 1, 0, 1),
    muted: Boolean(input.muted),
    origin: input.origin,
    ...(input.assetId ? { assetId: input.assetId } : {}),
    ...(input.outputId ? { outputId: input.outputId } : {}),
    link: null,
  };

  if (targetIdx < tracks.length) {
    tracks[targetIdx]!.clips.push(newClip);
  } else {
    tracks.push({ id: nextAudioTrackId(tracks), clips: [newClip] });
  }
  return { ok: true, sequence: withAudioTracks(seq, tracks), clipId, trackIndex: targetIdx };
}

function findSourceClipForExtract(
  seq: FrameSequence,
  sourceClipId: string,
):
  | { kind: 'main'; index: number; clip: FrameClip; startFrame: number }
  | { kind: 'overlay'; trackIndex: number; clipIndex: number; clip: FrameClip; startFrame: number }
  | null {
  for (const span of spansOf(seq)) {
    if (span.clip.id === sourceClipId) {
      return { kind: 'main', index: span.index, clip: span.clip, startFrame: span.start };
    }
  }
  const ovTracks = seq.overlayTracks ?? [];
  for (let t = 0; t < ovTracks.length; t += 1) {
    const track = ovTracks[t]!;
    for (let c = 0; c < track.clips.length; c += 1) {
      const ov = track.clips[c]!;
      if (ov.id === sourceClipId) {
        return { kind: 'overlay', trackIndex: t, clipIndex: c, clip: ov, startFrame: ov.startFrame };
      }
    }
  }
  return null;
}

/**
 * Extracts audio from a main or overlay video clip onto an audio track below captions,
 * and mutes the source video clip atomically in the same sequence step.
 */
export function extractAudioFromClip(
  seq: FrameSequence,
  sourceClipId: string,
  options: { label: string; maxOwnedAudio?: number; newClipId?: string },
): { ok: true; sequence: FrameSequence; clipId: string; trackIndex: number } | { ok: false; reason: AudioTrackRefusal } {
  const found = findSourceClipForExtract(seq, sourceClipId);
  if (!found) return { ok: false, reason: 'not_found' };

  const added = addAudioClip(
    seq,
    {
      id: options.newClipId,
      label: options.label,
      srcUrl: found.clip.srcUrl,
      sourceFps: found.clip.sourceFps,
      sourceFrames: found.clip.sourceFrames,
      inFrame: found.clip.inFrame,
      phase: found.clip.phase,
      frames: found.clip.frames,
      speedNum: found.clip.speedNum,
      speedDen: found.clip.speedDen,
      ...(found.clip.mediaSpan ? { mediaSpan: found.clip.mediaSpan } : {}),
      ...(found.clip.speedCurve ? { speedCurve: found.clip.speedCurve } : {}),
      startFrame: found.startFrame,
      volume: found.clip.volume > 0 ? found.clip.volume : 1,
      muted: false,
      origin: 'extracted',
    },
    { maxOwnedAudio: options.maxOwnedAudio },
  );
  if (!added.ok) return added;

  let nextSeq = added.sequence;
  if (found.kind === 'main') {
    const nextClips = nextSeq.clips.map((clip, index) => (index === found.index ? { ...clip, muted: true } : clip));
    nextSeq = { ...nextSeq, clips: nextClips };
  } else if (nextSeq.overlayTracks) {
    const nextOverlayTracks = nextSeq.overlayTracks.map((track, tIdx) =>
      tIdx === found.trackIndex
        ? {
            ...track,
            clips: track.clips.map((clip, cIdx) => (cIdx === found.clipIndex ? { ...clip, muted: true } : clip)),
          }
        : track,
    );
    nextSeq = { ...nextSeq, overlayTracks: nextOverlayTracks };
  }

  return { ok: true, sequence: nextSeq, clipId: added.clipId, trackIndex: added.trackIndex };
}

/** Computes pointer Y + frame drop target for moving an audio clip across audio tracks. */
export function computeAudioDropTarget(input: {
  sequence: FrameSequence;
  clipId: string;
  trackIndex: number;
  clientY: number;
  dropFrame: number;
  rows: readonly AudioTrackRowRect[];
}): AudioDropTarget {
  const { sequence, clipId, trackIndex, clientY, dropFrame, rows } = input;
  const tracks = audioTracksOf(sequence);
  const clip = tracks[trackIndex]?.clips.find((entry) => entry.id === clipId);
  const startFrame = Math.max(0, Math.round(dropFrame));
  const frames = clip?.frames ?? 1;
  const sourceAlone = (tracks[trackIndex]?.clips.length ?? 0) <= 1;
  const effectiveTrackCount = sourceAlone ? Math.max(0, tracks.length - 1) : tracks.length;
  const sortedRows = [...rows].sort((a, b) => a.top - b.top);

  if (sortedRows.length === 0) {
    return { kind: 'audio-row', trackIndex: 0, startFrame };
  }

  const lastRow = sortedRows[sortedRows.length - 1]!;
  if (clientY > lastRow.bottom) {
    if (effectiveTrackCount >= MAX_AUDIO_TRACKS) return { kind: 'refused', reason: 'track_limit' };
    return { kind: 'new-audio-track', insertTrackIndex: tracks.length, startFrame, lineY: lastRow.bottom + 2 };
  }

  for (let i = 0; i < sortedRows.length; i += 1) {
    const row = sortedRows[i]!;
    if (clientY <= row.bottom) {
      const destTrack = tracks[row.trackIndex];
      if (destTrack && !audioTrackOverlaps(destTrack, startFrame, frames, clipId)) {
        return { kind: 'audio-row', trackIndex: row.trackIndex, startFrame };
      }
      if (effectiveTrackCount < MAX_AUDIO_TRACKS) {
        return { kind: 'new-audio-track', insertTrackIndex: row.trackIndex + 1, startFrame, lineY: row.bottom + 2 };
      }
      return { kind: 'refused', reason: 'overlap' };
    }
  }

  return { kind: 'refused', reason: 'overlap' };
}

export function moveAudioClip(
  seq: FrameSequence,
  clipId: string,
  target: { kind: 'track'; trackIndex: number; startFrame: number } | { kind: 'new-track'; insertTrackIndex: number; startFrame: number },
): { ok: true; sequence: FrameSequence } | { ok: false; reason: AudioTrackRefusal } {
  const found = findAudioClip(seq, clipId);
  if (!found) return { ok: false, reason: 'not_found' };

  const startFrame = Math.max(0, Math.round(target.startFrame));
  const rawTracks = audioTracksOf(seq).map((track) => ({ ...track, clips: [...track.clips] }));
  const sourceAlone = rawTracks[found.trackIndex]!.clips.length <= 1;
  const effectiveTrackCount = sourceAlone ? Math.max(0, rawTracks.length - 1) : rawTracks.length;
  const moved: AudioTrackClip = { ...found.clip, startFrame };

  rawTracks[found.trackIndex]!.clips = rawTracks[found.trackIndex]!.clips.filter((c) => c.id !== clipId);

  if (target.kind === 'track') {
    const dest = rawTracks[target.trackIndex];
    if (!dest) return { ok: false, reason: 'not_found' };
    if (!audioTrackOverlaps(dest, startFrame, moved.frames)) {
      dest.clips.push(moved);
      return { ok: true, sequence: withAudioTracks(seq, rawTracks) };
    }
    if (effectiveTrackCount >= MAX_AUDIO_TRACKS) return { ok: false, reason: 'track_limit' };
    rawTracks.splice(target.trackIndex + 1, 0, { id: nextAudioTrackId(rawTracks), clips: [moved] });
    return { ok: true, sequence: withAudioTracks(seq, rawTracks) };
  }

  if (effectiveTrackCount >= MAX_AUDIO_TRACKS) return { ok: false, reason: 'track_limit' };
  const insertAt = clamp(Math.round(target.insertTrackIndex), 0, rawTracks.length);
  rawTracks.splice(insertAt, 0, { id: nextAudioTrackId(rawTracks), clips: [moved] });
  return { ok: true, sequence: withAudioTracks(seq, rawTracks) };
}

function shiftedMedia(clip: AudioTrackClip, delta: number): Pick<AudioTrackClip, 'inFrame' | 'phase'> {
  const position = clip.inFrame * clip.speedDen + clip.phase + delta * clip.speedNum;
  return {
    inFrame: Math.floor(position / clip.speedDen),
    phase: ((position % clip.speedDen) + clip.speedDen) % clip.speedDen,
  };
}

export function trimAudioClip(
  seq: FrameSequence,
  clipId: string,
  edge: 'start' | 'end',
  deltaFrames: number,
): { seq: FrameSequence; applied: number } {
  const found = findAudioClip(seq, clipId);
  if (!found) return { seq, applied: 0 };
  const { track, trackIndex, clip, clipIndex } = found;
  let applied = Math.round(deltaFrames);
  if (applied === 0) return { seq, applied: 0 };

  const prevEnd = clipIndex > 0 ? track.clips[clipIndex - 1]!.startFrame + track.clips[clipIndex - 1]!.frames : 0;
  const nextStart = clipIndex + 1 < track.clips.length ? track.clips[clipIndex + 1]!.startFrame : Infinity;
  const { mediaSpan: _dropSpan, ...cleanClip } = clip;

  if (cleanClip.speedCurve) {
    let bounded = applied;
    if (edge === 'start') {
      bounded = clamp(bounded, prevEnd - clip.startFrame, clip.frames - 1);
    } else {
      const maxDelta = Number.isFinite(nextStart) ? nextStart - (clip.startFrame + clip.frames) : Infinity;
      bounded = clamp(bounded, 1 - clip.frames, maxDelta);
    }
    const res = trimWindowedCurveEdge(cleanClip.speedCurve, edge, bounded, mediaFramesOf(cleanClip, seq.fps));
    if (res.applied === 0) return { seq, applied: 0 };
    const nextClip: AudioTrackClip = {
      ...cleanClip,
      startFrame: edge === 'start' ? clip.startFrame + res.applied : clip.startFrame,
      inFrame: Math.max(0, Math.floor(curveStartMedia(res.curve) + 1e-9)),
      phase: 0,
      frames: curveTotalFrames(res.curve),
      speedCurve: res.curve,
    };
    const tracks = audioTracksOf(seq).map((t, idx) =>
      idx === trackIndex ? { ...t, clips: t.clips.map((c, ci) => (ci === clipIndex ? nextClip : c)) } : t,
    );
    return { seq: withAudioTracks(seq, tracks), applied: res.applied };
  }

  if (edge === 'start') {
    const sourceBack = Math.floor((cleanClip.inFrame * cleanClip.speedDen + cleanClip.phase) / cleanClip.speedNum);
    const trackBack = clip.startFrame - prevEnd;
    applied = clamp(applied, -Math.min(sourceBack, trackBack), cleanClip.frames - 1);
  } else {
    const sourceForward = clipMaxFrames(asFrameClip(cleanClip), seq.fps) - cleanClip.frames;
    const trackForward = Number.isFinite(nextStart) ? nextStart - (clip.startFrame + clip.frames) : Infinity;
    applied = clamp(applied, 1 - cleanClip.frames, Math.min(sourceForward, trackForward));
  }
  if (applied === 0) return { seq, applied: 0 };

  const nextClip: AudioTrackClip =
    edge === 'start'
      ? { ...cleanClip, startFrame: clip.startFrame + applied, ...shiftedMedia(cleanClip, applied), frames: cleanClip.frames - applied }
      : { ...cleanClip, frames: cleanClip.frames + applied };
  const tracks = audioTracksOf(seq).map((t, idx) =>
    idx === trackIndex ? { ...t, clips: t.clips.map((c, ci) => (ci === clipIndex ? nextClip : c)) } : t,
  );
  return { seq: withAudioTracks(seq, tracks), applied };
}

export function splitAudioClipAt(
  seq: FrameSequence,
  clipId: string,
  playhead: number,
  newId: string,
  maxOwnedAudio = MAX_AUDIO_CLIPS,
): { sequence: FrameSequence; rightId: string } | null {
  if (!isWhole(playhead) || audioClipCount(seq) >= maxOwnedAudio) return null;
  const found = findAudioClip(seq, clipId);
  if (!found) return null;
  const { trackIndex, clip, clipIndex } = found;
  if (playhead <= clip.startFrame || playhead >= clip.startFrame + clip.frames) return null;

  const offset = playhead - clip.startFrame;
  const { mediaSpan: _dropSpan, ...cleanClip } = clip;
  let left: AudioTrackClip;
  let right: AudioTrackClip;

  if (cleanClip.speedCurve) {
    const split = splitWindowedCurve(cleanClip.speedCurve, offset);
    if (!split) return null;
    left = {
      ...cleanClip,
      inFrame: Math.max(0, Math.floor(curveStartMedia(split.left) + 1e-9)),
      frames: offset,
      speedCurve: split.left,
    };
    right = {
      ...cleanClip,
      id: newId,
      startFrame: playhead,
      inFrame: Math.max(0, Math.floor(curveStartMedia(split.right) + 1e-9)),
      phase: 0,
      frames: cleanClip.frames - offset,
      speedNum: 1,
      speedDen: 1,
      speedCurve: split.right,
    };
  } else {
    left = { ...cleanClip, frames: offset };
    right = {
      ...cleanClip,
      id: newId,
      startFrame: playhead,
      ...shiftedMedia(cleanClip, offset),
      frames: cleanClip.frames - offset,
    };
  }

  const tracks = audioTracksOf(seq).map((track, idx) => {
    if (idx !== trackIndex) return track;
    const clips = [...track.clips];
    clips.splice(clipIndex, 1, left, right);
    return { ...track, clips };
  });
  return { sequence: withAudioTracks(seq, tracks), rightId: newId };
}

export function splitAllAudioClipsAt(
  seq: FrameSequence,
  playhead: number,
  makeId: () => string,
  maxOwnedAudio = MAX_AUDIO_CLIPS,
): { sequence: FrameSequence; splitIds: string[] } {
  if (!isWhole(playhead)) return { sequence: seq, splitIds: [] };
  const targetIds = audioTracksOf(seq)
    .flatMap((track) => track.clips)
    .filter((clip) => playhead > clip.startFrame && playhead < clip.startFrame + clip.frames)
    .map((clip) => clip.id);
  let working = seq;
  const splitIds: string[] = [];
  for (const clipId of targetIds) {
    if (audioClipCount(working) >= maxOwnedAudio) break;
    const res = splitAudioClipAt(working, clipId, playhead, makeId(), maxOwnedAudio);
    if (res) {
      working = res.sequence;
      splitIds.push(res.rightId);
    }
  }
  return { sequence: working, splitIds };
}

export function removeAudioClips(seq: FrameSequence, ids: readonly string[]): FrameSequence {
  const tracks = audioTracksOf(seq);
  if (tracks.length === 0 || ids.length === 0) return seq;
  const idSet = new Set(ids);
  let removed = false;
  const next = tracks.map((track) => {
    const kept = track.clips.filter((clip) => {
      if (idSet.has(clip.id)) {
        removed = true;
        return false;
      }
      return true;
    });
    return kept.length === track.clips.length ? track : { ...track, clips: kept };
  });
  return removed ? withAudioTracks(seq, next) : seq;
}

export function setAudioClipVolume(seq: FrameSequence, clipId: string, volume: number, muted: boolean): FrameSequence {
  const found = findAudioClip(seq, clipId);
  if (!found) return seq;
  const { trackIndex, clip, clipIndex } = found;
  const nextVol = clamp(volume, 0, 1);
  if (nextVol === clip.volume && muted === clip.muted) return seq;
  const tracks = audioTracksOf(seq).map((track, idx) =>
    idx === trackIndex
      ? { ...track, clips: track.clips.map((entry, ci) => (ci === clipIndex ? { ...entry, volume: nextVol, muted } : entry)) }
      : track,
  );
  return withAudioTracks(seq, tracks);
}

export function toggleMainTrackMute(seq: FrameSequence): FrameSequence {
  if (seq.mainMuted) {
    const { mainMuted: _dropped, ...rest } = seq;
    return rest;
  }
  return { ...seq, mainMuted: true };
}

export function toggleOverlayTrackMute(seq: FrameSequence, trackId: string): FrameSequence {
  const tracks = seq.overlayTracks;
  if (!tracks || tracks.length === 0) return seq;
  let changed = false;
  const next = tracks.map((track) => {
    if (track.id !== trackId) return track;
    changed = true;
    if (track.muted) {
      const { muted: _dropped, ...rest } = track;
      return rest;
    }
    return { ...track, muted: true };
  });
  return changed ? { ...seq, overlayTracks: next } : seq;
}

export function toggleAudioTrackMute(seq: FrameSequence, trackId: string): FrameSequence {
  const tracks = seq.audioTracks;
  if (!tracks || tracks.length === 0) return seq;
  let changed = false;
  const next = tracks.map((track) => {
    if (track.id !== trackId) return track;
    changed = true;
    if (track.muted) {
      const { muted: _dropped, ...rest } = track;
      return rest;
    }
    return { ...track, muted: true };
  });
  return changed ? { ...seq, audioTracks: next } : seq;
}

export function audioSnapEdges(seq: Pick<FrameSequence, 'audioTracks'>, excludeClipId?: string): number[] {
  const edges: number[] = [];
  for (const track of audioTracksOf(seq)) {
    for (const clip of track.clips) {
      if (excludeClipId && clip.id === excludeClipId) continue;
      edges.push(clip.startFrame, clip.startFrame + clip.frames);
    }
  }
  return edges;
}

/** Validates audio track invariants (called by `wholeFrameViolations`). */
export function audioTrackViolations(seq: FrameSequence): string[] {
  const out: string[] = [];
  const tracks = audioTracksOf(seq);
  if (tracks.length > MAX_AUDIO_TRACKS) out.push(`audio track count ${tracks.length} exceeds ${MAX_AUDIO_TRACKS}`);
  const seenIds = new Set<string>([
    ...seq.clips.map((clip) => clip.id),
    ...(seq.overlayTracks ?? []).flatMap((track) => track.clips.map((clip) => clip.id)),
  ]);
  tracks.forEach((track, tIdx) => {
    if (track.clips.length === 0) out.push(`audio track ${tIdx + 1} is empty`);
    let prevEnd = 0;
    track.clips.forEach((clip, cIdx) => {
      if (seenIds.has(clip.id)) out.push(`duplicate clip id ${clip.id}`);
      seenIds.add(clip.id);
      for (const key of ['startFrame', 'inFrame', 'phase', 'frames', 'speedNum', 'speedDen', 'sourceFrames'] as const) {
        if (!isWhole(clip[key])) out.push(`audio ${tIdx + 1}.${cIdx + 1} ${key} ${clip[key]}`);
      }
      if (clip.startFrame < 0) out.push(`audio ${tIdx + 1}.${cIdx + 1} starts before 0`);
      if (clip.frames < 1) out.push(`audio ${tIdx + 1}.${cIdx + 1} is shorter than a frame`);
      if (clip.inFrame < 0) out.push(`audio ${tIdx + 1}.${cIdx + 1} starts before its footage`);
      if (clip.speedNum < 1 || clip.speedDen < 1) out.push(`audio ${tIdx + 1}.${cIdx + 1} speed ${clip.speedNum}/${clip.speedDen}`);
      if (clip.phase < 0 || clip.phase >= clip.speedDen) out.push(`audio ${tIdx + 1}.${cIdx + 1} phase ${clip.phase}`);
      if (cIdx > 0 && clip.startFrame < prevEnd) out.push(`audio ${tIdx + 1}.${cIdx + 1} overlaps previous clip`);
      prevEnd = clip.startFrame + clip.frames;
      if (clip.speedCurve) {
        if (!isValidSpeedCurve(clip.speedCurve)) out.push(`audio ${tIdx + 1}.${cIdx + 1} speedCurve is invalid`);
        else if (clip.frames !== curveTotalFrames(clip.speedCurve)) {
          out.push(`audio ${tIdx + 1}.${cIdx + 1} frames mismatches curve`);
        }
      }
      if (isWhole(seq.fps) && clip.frames > clipMaxFrames(asFrameClip(clip), seq.fps)) {
        out.push(`audio ${tIdx + 1}.${cIdx + 1} runs past its source`);
      }
    });
  });
  return out;
}
