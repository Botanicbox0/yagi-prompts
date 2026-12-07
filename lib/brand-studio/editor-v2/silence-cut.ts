/**
 * Editing studio v2 — pure frame-exact silence auto-cut with RMS-valley boundary snapping.
 *
 * Uses adaptive energy thresholding + word-span coalescing and snaps cut boundaries to the
 * quietest local 10ms RMS valley so speech onsets and word tails/reverb never clip.
 * Reuses `trimClipEdge` from `./frames.ts` so phase, retiming, and `speedCurve` invariants remain exact.
 */
import { MAX_COMPOSE_CLIPS } from '@/lib/brand-studio/compose/timeline';
import {
  filmFrames,
  spansOf,
  trimClipEdge,
  type FrameCaption,
  type FrameClip,
  type FrameSequence,
} from './frames';
import type { TitleItem } from './model';

export interface SilenceSpanSec {
  fromSec: number;
  toSec: number;
}

export interface DetectSilenceKeepOptions {
  minSilenceSec?: number;
  wordSpans?: ReadonlyArray<SilenceSpanSec>;
}

export interface DetectSilenceKeepResult {
  keepIntervals: SilenceSpanSec[];
  removedSec: number;
  pauseCount: number;
  threshDb: number;
}

export type SilenceCutResult =
  | {
      ok: true;
      sequence: FrameSequence;
      inherit: Array<[string, string]>;
      removedFrames: number;
      pauseCount: number;
      keepFrameIntervals: Array<[number, number]>;
    }
  | { ok: false; reason: 'no_silence' | 'clip_limit' };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function percentileSorted(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return -60;
  const idx = (sorted.length - 1) * clamp(p, 0, 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (idx - lo);
}

/** Computes 10ms (default) RMS loudness envelope in dBFS across normalized Float32 channels. */
export function computeRmsEnvelopeDb(
  channels: readonly Float32Array[],
  sampleRate: number,
  frameMs = 10,
): number[] {
  if (channels.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) return [];
  const len = channels[0]?.length ?? 0;
  if (len === 0) return [];
  const win = Math.max(1, Math.round(sampleRate * (frameMs / 1000)));
  const dbs: number[] = [];
  for (let i = 0; i + win <= len; i += win) {
    let ss = 0;
    for (let j = i; j < i + win; j += 1) {
      let mono = 0;
      for (let c = 0; c < channels.length; c += 1) mono += channels[c]![j] ?? 0;
      mono /= channels.length;
      ss += mono * mono;
    }
    const rms = Math.sqrt(ss / win);
    dbs.push(20 * Math.log10(rms + 1e-9));
  }
  return dbs;
}

function coalesceSpans(spans: readonly SilenceSpanSec[], maxGapSec = 0.35): SilenceSpanSec[] {
  if (spans.length === 0) return [];
  const sorted = [...spans]
    .filter((s) => Number.isFinite(s.fromSec) && Number.isFinite(s.toSec) && s.toSec > s.fromSec)
    .sort((a, b) => a.fromSec - b.fromSec);
  if (sorted.length === 0) return [];
  const merged: SilenceSpanSec[] = [{ ...sorted[0]! }];
  for (const item of sorted.slice(1)) {
    const prev = merged[merged.length - 1]!;
    if (item.fromSec - prev.toSec <= maxGapSec) {
      prev.toSec = Math.max(prev.toSec, item.toSec);
    } else {
      merged.push({ ...item });
    }
  }
  return merged;
}

/**
 * Detects speech keep-intervals bordered by pauses longer than `minSilenceSec` (`0.45s`),
 * snapping boundaries to the lowest local 10ms RMS floor inside `[-350ms, -40ms]` and `[+120ms, +950ms]`.
 */
export function detectSilenceKeepIntervals(
  channels: readonly Float32Array[],
  sampleRate: number,
  options: DetectSilenceKeepOptions = {},
): DetectSilenceKeepResult {
  const minSilenceSec = Math.max(0.2, options.minSilenceSec ?? 0.45);
  const frameStepSec = 0.01;
  const dbs = computeRmsEnvelopeDb(channels, sampleRate, 10);
  const len = channels[0]?.length ?? 0;
  const durationSec = sampleRate > 0 ? len / sampleRate : 0;
  if (dbs.length === 0 || durationSec <= 0) {
    return { keepIntervals: [], removedSec: 0, pauseCount: 0, threshDb: -60 };
  }

  const sorted = [...dbs].sort((a, b) => a - b);
  const p15 = percentileSorted(sorted, 0.15);
  const p95 = percentileSorted(sorted, 0.95);
  if (p95 <= -55) {
    return { keepIntervals: [], removedSec: 0, pauseCount: 0, threshDb: Math.round(p95 * 100) / 100 };
  }

  const threshDb = clamp(Math.max(Math.min(p15 + 11, p95 - 12), p95 - 26), -48, -22);

  let speechChunks: SilenceSpanSec[];
  if (options.wordSpans && options.wordSpans.length > 0) {
    speechChunks = coalesceSpans(options.wordSpans, 0.35);
  } else {
    const active = dbs.map((db) => db >= threshDb);
    // Bridge short dips <= 150ms (15 frames) inside speech
    let i = 0;
    while (i < active.length) {
      if (!active[i]) {
        let j = i;
        while (j < active.length && !active[j]) j += 1;
        if (i > 0 && j < active.length && j - i <= 15) {
          for (let k = i; k < j; k += 1) active[k] = true;
        }
        i = j;
      } else {
        i += 1;
      }
    }
    const bursts: SilenceSpanSec[] = [];
    i = 0;
    while (i < active.length) {
      if (active[i]) {
        let j = i;
        while (j < active.length && active[j]) j += 1;
        if (j - i >= 8) {
          bursts.push({ fromSec: i * frameStepSec, toSec: j * frameStepSec });
        }
        i = j;
      } else {
        i += 1;
      }
    }
    speechChunks = coalesceSpans(bursts, 0.35);
  }

  if (speechChunks.length === 0) {
    return { keepIntervals: [], removedSec: 0, pauseCount: 0, threshDb: Math.round(threshDb * 100) / 100 };
  }

  const snapped: SilenceSpanSec[] = speechChunks.map((ch) => {
    const sLo = clamp(Math.floor(Math.max(0, ch.fromSec - 0.35) / frameStepSec), 0, dbs.length - 1);
    const sHi = clamp(Math.ceil(Math.max(0, ch.fromSec - 0.04) / frameStepSec), sLo, dbs.length - 1);
    let bestStartIdx = sLo;
    for (let k = sLo + 1; k <= sHi; k += 1) {
      if (dbs[k]! < dbs[bestStartIdx]!) bestStartIdx = k;
    }

    const eLo = clamp(Math.floor(Math.min(durationSec, ch.toSec + 0.12) / frameStepSec), 0, dbs.length - 1);
    const eHi = clamp(Math.ceil(Math.min(durationSec, ch.toSec + 0.95) / frameStepSec), eLo, dbs.length - 1);
    let bestEndIdx = -1;
    for (let k = eLo; k <= eHi; k += 1) {
      if (dbs[k]! <= threshDb - 2) {
        bestEndIdx = k;
        break;
      }
    }
    if (bestEndIdx === -1) {
      bestEndIdx = eLo;
      for (let k = eLo + 1; k <= eHi; k += 1) {
        if (dbs[k]! < dbs[bestEndIdx]!) bestEndIdx = k;
      }
    }

    const fromSec = Math.round(clamp(bestStartIdx * frameStepSec, 0, Math.max(0, durationSec - 0.05)) * 1000) / 1000;
    const toSec = Math.round(clamp(bestEndIdx * frameStepSec, Math.min(durationSec, fromSec + 0.15), durationSec) * 1000) / 1000;
    return { fromSec, toSec };
  });

  // Merge spans that overlap or leave gaps <= minSilenceSec
  const merged: SilenceSpanSec[] = [{ ...snapped[0]! }];
  for (const cur of snapped.slice(1)) {
    const prev = merged[merged.length - 1]!;
    if (cur.fromSec <= prev.toSec || cur.fromSec - prev.toSec <= minSilenceSec) {
      prev.toSec = Math.max(prev.toSec, cur.toSec);
    } else {
      merged.push({ ...cur });
    }
  }

  const keepIntervals = merged.filter((s) => s.toSec - s.fromSec >= 0.15);
  if (keepIntervals.length === 0) {
    return { keepIntervals: [], removedSec: 0, pauseCount: 0, threshDb: Math.round(threshDb * 100) / 100 };
  }

  const keptTotal = keepIntervals.reduce((sum, s) => sum + (s.toSec - s.fromSec), 0);
  const removedSec = Math.round(Math.max(0, durationSec - keptTotal) * 1000) / 1000;
  let pauseCount = Math.max(0, keepIntervals.length - 1);
  if (keepIntervals[0]!.fromSec > minSilenceSec) pauseCount += 1;
  if (durationSec - keepIntervals[keepIntervals.length - 1]!.toSec > minSilenceSec) pauseCount += 1;
  if (pauseCount === 0 && removedSec > minSilenceSec) pauseCount = 1;

  return {
    keepIntervals,
    removedSec,
    pauseCount,
    threshDb: Math.round(threshDb * 100) / 100,
  };
}

function remapFrameSpan(
  origStart: number,
  origEnd: number,
  keptSpans: ReadonlyArray<readonly [number, number]>,
  compactedTotal: number,
): { start: number; end: number } | null {
  let cursor = 0;
  let mappedStart: number | null = null;
  let mappedEnd: number | null = null;
  for (const [ks, ke] of keptSpans) {
    const ovStart = Math.max(origStart, ks);
    const ovEnd = Math.min(origEnd, ke);
    if (ovEnd > ovStart) {
      const localS = cursor + (ovStart - ks);
      const localE = cursor + (ovEnd - ks);
      if (mappedStart === null) mappedStart = localS;
      mappedEnd = localE;
    }
    cursor += ke - ks;
  }
  if (mappedStart === null || mappedEnd === null || mappedEnd <= mappedStart) return null;
  const start = clamp(mappedStart, 0, Math.max(0, compactedTotal - 1));
  const end = clamp(mappedEnd, start + 1, Math.max(start + 1, compactedTotal));
  return { start, end };
}

/** Compacts `sequence` to the speech spans in `keepIntervalsSec` on whole film frames. */
export function applyKeepIntervalsToSequence(
  sequence: FrameSequence,
  keepIntervalsSec: ReadonlyArray<SilenceSpanSec>,
  makeId: (prefix: string) => string,
): SilenceCutResult {
  const total = filmFrames(sequence);
  const fps = Math.max(1, sequence.fps);
  if (total === 0 || sequence.clips.length === 0 || keepIntervalsSec.length === 0) {
    return { ok: false, reason: 'no_silence' };
  }

  const minKeepFrames = Math.max(2, Math.round(fps * 0.15));
  const minCutDeltaFrames = Math.max(2, Math.round(fps * 0.35));

  const sortedFrames = keepIntervalsSec
    .map((s): [number, number] => [
      clamp(Math.round(s.fromSec * fps), 0, Math.max(0, total - 1)),
      clamp(Math.round(s.toSec * fps), 1, total),
    ])
    .filter(([s, e]) => e - s >= minKeepFrames)
    .sort((a, b) => a[0] - b[0]);

  if (sortedFrames.length === 0) return { ok: false, reason: 'no_silence' };

  const frameSpans: Array<[number, number]> = [[...sortedFrames[0]!]];
  for (const [s, e] of sortedFrames.slice(1)) {
    const prev = frameSpans[frameSpans.length - 1]!;
    if (s <= prev[1] + 1) prev[1] = Math.max(prev[1], e);
    else frameSpans.push([s, e]);
  }

  const nextClips: FrameClip[] = [];
  const inherit: Array<[string, string]> = [];
  const keptFrameIntervals: Array<[number, number]> = [];
  const seenClipIds = new Set<string>();

  for (const span of spansOf(sequence)) {
    for (const [ks, ke] of frameSpans) {
      const ovStart = Math.max(span.start, ks);
      const ovEnd = Math.min(span.end, ke);
      if (ovEnd - ovStart < 1) continue;

      let single: FrameSequence = { fps: sequence.fps, aspect: sequence.aspect, clips: [span.clip], captions: [] };
      if (ovEnd < span.end) {
        single = trimClipEdge(single, 0, 'end', ovEnd - span.end).seq;
      }
      let actualStart = span.start;
      if (ovStart > span.start && single.clips[0] && single.clips[0].frames > 1) {
        const res = trimClipEdge(single, 0, 'start', ovStart - span.start);
        single = res.seq;
        actualStart = span.start + res.applied;
      }
      const sliced = single.clips[0];
      if (!sliced || sliced.frames < 1) continue;

      let nextId = sliced.id;
      if (seenClipIds.has(nextId)) {
        nextId = makeId('cut');
        inherit.push([nextId, span.clip.id]);
      }
      seenClipIds.add(nextId);

      nextClips.push({ ...sliced, id: nextId });
      keptFrameIntervals.push([actualStart, actualStart + sliced.frames]);
    }
  }

  if (nextClips.length === 0) return { ok: false, reason: 'no_silence' };
  if (nextClips.length > MAX_COMPOSE_CLIPS) return { ok: false, reason: 'clip_limit' };

  const compactedTotal = nextClips.reduce((sum, c) => sum + c.frames, 0);
  if (compactedTotal >= total - minCutDeltaFrames) {
    return { ok: false, reason: 'no_silence' };
  }

  const nextCaptions: FrameCaption[] = [];
  for (const caption of sequence.captions) {
    const mapped = remapFrameSpan(caption.start, caption.end, keptFrameIntervals, compactedTotal);
    if (!mapped) continue;
    const words = caption.words
      ?.map((w) => {
        const wm = remapFrameSpan(w.start, w.end, keptFrameIntervals, compactedTotal);
        if (!wm) return null;
        return {
          text: w.text,
          start: clamp(wm.start, mapped.start, Math.max(mapped.start, mapped.end - 1)),
          end: clamp(wm.end, Math.min(mapped.end, wm.start + 1), mapped.end),
        };
      })
      .filter((w): w is NonNullable<typeof w> => Boolean(w));

    nextCaptions.push({
      ...caption,
      start: mapped.start,
      end: mapped.end,
      ...(words && words.length > 0 ? { words } : {}),
    });
    if (words && words.length === 0) delete nextCaptions[nextCaptions.length - 1]!.words;
  }

  let pauseCount = Math.max(0, keptFrameIntervals.length - 1);
  if (keptFrameIntervals[0]![0] > minCutDeltaFrames) pauseCount += 1;
  if (total - keptFrameIntervals[keptFrameIntervals.length - 1]![1] > minCutDeltaFrames) pauseCount += 1;
  if (pauseCount === 0) pauseCount = 1;

  return {
    ok: true,
    sequence: { ...sequence, clips: nextClips, captions: nextCaptions },
    inherit,
    removedFrames: total - compactedTotal,
    pauseCount,
    keepFrameIntervals: keptFrameIntervals,
  };
}

/** Remaps whole-frame `titles` through the kept frame spans of a silence-cut edit. */
export function remapTitlesForKeepIntervals(
  titles: readonly TitleItem[],
  keptFrameIntervals: ReadonlyArray<readonly [number, number]>,
  compactedTotal: number,
): TitleItem[] {
  const out: TitleItem[] = [];
  for (const title of titles) {
    const mapped = remapFrameSpan(title.start, title.end, keptFrameIntervals, compactedTotal);
    if (!mapped) continue;
    out.push({ ...title, start: mapped.start, end: mapped.end });
  }
  return out;
}
