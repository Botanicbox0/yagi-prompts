import { describe, expect, it } from 'vitest';
import { MAX_COMPOSE_CLIPS } from '@/lib/brand-studio/compose/timeline';
import { totalFrames, wholeFrameViolations, type FrameClip, type FrameSequence } from '@/lib/brand-studio/editor-v2/frames';
import type { TitleItem } from '@/lib/brand-studio/editor-v2/model';
import {
  applyKeepIntervalsToSequence,
  computeRmsEnvelopeDb,
  detectSilenceKeepIntervals,
  remapTitlesForKeepIntervals,
} from '@/lib/brand-studio/editor-v2/silence-cut';

const SAMPLE_RATE = 16000;

function makeAudioBuffer(durationSec: number, fillFn: (sec: number) => number): Float32Array {
  const len = Math.round(durationSec * SAMPLE_RATE);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = fillFn(i / SAMPLE_RATE);
  }
  return out;
}

const sineAt = (sec: number, amp = 0.35, hz = 220) => amp * Math.sin(2 * Math.PI * hz * sec);

function clip(id: string, sourceFrames: number, extra: Partial<FrameClip> = {}): FrameClip {
  return {
    id,
    label: id,
    srcUrl: `/reel/${id}.mp4`,
    thumbUrl: null,
    sourceFps: 30,
    sourceFrames,
    inFrame: 0,
    phase: 0,
    frames: sourceFrames,
    speedNum: 1,
    speedDen: 1,
    volume: 1,
    muted: false,
    ...extra,
  };
}

describe('silence-cut DSP & boundary snapping', () => {
  it('computes 10ms RMS dBFS envelopes and handles invalid inputs', () => {
    expect(computeRmsEnvelopeDb([], SAMPLE_RATE)).toEqual([]);
    expect(computeRmsEnvelopeDb([new Float32Array(160)], 0)).toEqual([]);

    const mono = makeAudioBuffer(0.1, (t) => (t < 0.05 ? 0 : sineAt(t, 0.5)));
    const env = computeRmsEnvelopeDb([mono], SAMPLE_RATE, 10);
    expect(env).toHaveLength(10);
    expect(env[0]!).toBeLessThan(-170);
    expect(env[7]!).toBeGreaterThan(-12);
    expect(env[7]!).toBeLessThan(0);

    // Stereo average: inverse-phase channels cancel, matching-phase preserves level
    const inv = mono.map((v) => -v);
    const canceled = computeRmsEnvelopeDb([mono, inv], SAMPLE_RATE, 10);
    expect(canceled[7]!).toBeLessThan(-170);
  });

  it('returns empty keepIntervals on silent audio', () => {
    const silent = new Float32Array(SAMPLE_RATE * 3);
    const res = detectSilenceKeepIntervals([silent], SAMPLE_RATE);
    expect(res.keepIntervals).toEqual([]);
    expect(res.removedSec).toBe(0);
    expect(res.pauseCount).toBe(0);
  });

  it('removes >0.45s pauses while snapping cut edges to quiet RMS valleys', () => {
    // 10s track: silence [0..1.0), speech1 [1.0..3.0), decay tail [3.0..3.18),
    // long pause [3.18..5.0), speech2 [5.0..7.5), short 90ms dip [6.0..6.09), silence [7.5..10.0)
    const audio = makeAudioBuffer(10, (t) => {
      if (t >= 1.0 && t < 3.0) return sineAt(t, 0.35);
      if (t >= 3.0 && t < 3.18) return sineAt(t, 0.02); // low tail/reverb floor
      if (t >= 5.0 && t < 6.0) return sineAt(t, 0.35);
      if (t >= 6.0 && t < 6.09) return 0; // <= 150ms intra-clause breath dip should bridge
      if (t >= 6.09 && t < 7.5) return sineAt(t, 0.35);
      return 0;
    });

    const res = detectSilenceKeepIntervals([audio], SAMPLE_RATE);
    expect(res.keepIntervals).toHaveLength(2);
    expect(res.pauseCount).toBeGreaterThanOrEqual(3); // leading + middle + trailing
    expect(res.removedSec).toBeGreaterThan(3.5);

    const [first, second] = res.keepIntervals;
    // Start snaps into [-350ms, -40ms] before onset -> does not clip t=1.0
    expect(first!.fromSec).toBeLessThanOrEqual(0.96);
    expect(first!.fromSec).toBeGreaterThanOrEqual(0.64);
    // End waits at least +120ms past speech end to preserve release/reverb tail
    expect(first!.toSec).toBeGreaterThanOrEqual(3.1);
    expect(first!.toSec).toBeLessThan(4.2);

    // 90ms dip inside [5.0..7.5] was bridged into one kept clause
    expect(second!.fromSec).toBeLessThanOrEqual(4.96);
    expect(second!.toSec).toBeGreaterThanOrEqual(7.6);
  });

  it('respects explicit wordSpans to protect quiet syllables', () => {
    // Word 2 has very quiet energy that pure RMS thresholding would otherwise treat as pause
    const audio = makeAudioBuffer(6, (t) => {
      if (t >= 0.8 && t < 1.6) return sineAt(t, 0.4);
      if (t >= 1.7 && t < 2.2) return sineAt(t, 0.008); // very quiet consonant/tail
      if (t >= 4.0 && t < 4.9) return sineAt(t, 0.4);
      return 0;
    });

    const res = detectSilenceKeepIntervals([audio], SAMPLE_RATE, {
      wordSpans: [
        { fromSec: 0.8, toSec: 1.6 },
        { fromSec: 1.7, toSec: 2.2 },
        { fromSec: 4.0, toSec: 4.9 },
      ],
    });

    expect(res.keepIntervals).toHaveLength(2);
    expect(res.keepIntervals[0]!.toSec).toBeGreaterThanOrEqual(2.3);
    expect(res.keepIntervals[1]!.fromSec).toBeLessThanOrEqual(3.96);
  });
});

describe('applyKeepIntervalsToSequence & title/caption remapping', () => {
  it('compacts sequence on whole frames, preserves clip lineage, and remaps captions + words + titles', () => {
    const seq: FrameSequence = {
      fps: 30,
      aspect: '9:16',
      clips: [clip('c1', 300)], // 10.0s @ 30fps
      captions: [
        {
          id: 'cap-silent',
          text: '삭제되는 무음 구간 자막',
          start: 95,
          end: 130,
          position: 'bottom',
          size: 'md',
        },
        {
          id: 'cap-keep-1',
          text: '첫 번째 문장',
          start: 30,
          end: 90,
          position: 'bottom',
          size: 'md',
          words: [
            { text: '첫', start: 30, end: 48 },
            { text: '번째', start: 50, end: 70 },
            { text: '문장', start: 72, end: 90 },
          ],
        },
        {
          id: 'cap-keep-2',
          text: '두 번째',
          start: 165,
          end: 210,
          position: 'bottom',
          size: 'md',
          words: [
            { text: '두', start: 165, end: 185 },
            { text: '번째', start: 186, end: 210 },
          ],
        },
      ],
    };

    let seqIdx = 0;
    const result = applyKeepIntervalsToSequence(
      seq,
      [
        { fromSec: 1.0, toSec: 3.0 }, // frames [30, 90) -> length 60
        { fromSec: 5.0, toSec: 7.5 }, // frames [150, 225) -> length 75
      ],
      (prefix) => `${prefix}-${++seqIdx}`,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');

    expect(wholeFrameViolations(result.sequence)).toEqual([]);
    expect(totalFrames(result.sequence)).toBe(135);
    expect(result.removedFrames).toBe(165);
    expect(result.pauseCount).toBe(3); // leading [0..30), middle [90..150), trailing [225..300)
    expect(result.sequence.clips.map((c) => c.id)).toEqual(['c1', 'cut-1']);
    expect(result.inherit).toEqual([['cut-1', 'c1']]);
    expect(result.keepFrameIntervals).toEqual([
      [30, 90],
      [150, 225],
    ]);

    // Deleted caption dropped; surviving captions compacted seamlessly
    expect(result.sequence.captions.map((c) => c.id)).toEqual(['cap-keep-1', 'cap-keep-2']);
    expect(result.sequence.captions[0]).toMatchObject({
      start: 0,
      end: 60,
      words: [
        { text: '첫', start: 0, end: 18 },
        { text: '번째', start: 20, end: 40 },
        { text: '문장', start: 42, end: 60 },
      ],
    });
    expect(result.sequence.captions[1]).toMatchObject({
      start: 75, // 60 + (165 - 150)
      end: 120, // 60 + (210 - 150)
      words: [
        { text: '두', start: 75, end: 95 },
        { text: '번째', start: 96, end: 120 },
      ],
    });

    const titles: TitleItem[] = [
      { id: 't-dropped', text: '무음 구간', start: 95, end: 140, preset: 'big' },
      { id: 't-kept', text: '핵심 포인트', start: 155, end: 220, preset: 'lower' },
    ];
    expect(remapTitlesForKeepIntervals(titles, result.keepFrameIntervals, totalFrames(result.sequence))).toEqual([
      { id: 't-kept', text: '핵심 포인트', start: 65, end: 130, preset: 'lower' },
    ]);
  });

  it('returns no_silence when intervals are empty or cut delta is negligible', () => {
    const seq: FrameSequence = { fps: 30, aspect: '9:16', clips: [clip('c1', 150)], captions: [] };
    expect(applyKeepIntervalsToSequence(seq, [], (p) => p)).toEqual({ ok: false, reason: 'no_silence' });
    // Keeping [0.05s .. 4.95s] of a 5.0s clip leaves < minCutDeltaFrames (0.35s) removed
    expect(applyKeepIntervalsToSequence(seq, [{ fromSec: 0.05, toSec: 4.95 }], (p) => p)).toEqual({
      ok: false,
      reason: 'no_silence',
    });
  });

  it('returns clip_limit when silence slicing would exceed MAX_COMPOSE_CLIPS', () => {
    const needed = MAX_COMPOSE_CLIPS + 2;
    const seq: FrameSequence = { fps: 30, aspect: '9:16', clips: [clip('long', (needed + 2) * 30)], captions: [] };
    const manyIntervals = Array.from({ length: needed }, (_, i) => ({
      fromSec: i * 1.0,
      toSec: i * 1.0 + 0.4,
    }));
    let n = 0;
    expect(applyKeepIntervalsToSequence(seq, manyIntervals, (p) => `${p}-${++n}`)).toEqual({
      ok: false,
      reason: 'clip_limit',
    });
  });
});
