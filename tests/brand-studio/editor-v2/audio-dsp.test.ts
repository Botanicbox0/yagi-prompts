import { describe, expect, it, vi } from 'vitest';
import {
  buildSoundMasteringGraph,
  computeLoudnessGainDb,
  detectSpeechRegions,
  extractWaveformPeaks,
  measureLoudnessLufs,
  scheduleMusicEnvelope,
  softLimitAudioBuffer,
} from '@/lib/brand-studio/editor-v2/audio-dsp';

function makeSine(sampleRate: number, durationSec: number, amplitude: number, freq = 440): Float32Array {
  const n = Math.round(sampleRate * durationSec);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    out[i] = amplitude * Math.sin((2 * Math.PI * freq * i) / sampleRate);
  }
  return out;
}

describe('editor-v2 Web Audio DSP & loudness helpers', () => {
  it('estimates silent audio as -60 LUFS and higher-amplitude audio louder than lower-amplitude audio', () => {
    const sr = 24000;
    const silent = new Float32Array(sr);
    expect(measureLoudnessLufs([silent], sr)).toBe(-60);
    expect(measureLoudnessLufs([], sr)).toBe(-60);

    const quiet = makeSine(sr, 1.5, 0.05);
    const loud = makeSine(sr, 1.5, 0.5);
    const quietLufs = measureLoudnessLufs([quiet], sr);
    const loudLufs = measureLoudnessLufs([loud], sr);
    expect(quietLufs).toBeGreaterThan(-60);
    expect(loudLufs).toBeGreaterThan(quietLufs + 15);
    expect(loudLufs).toBeLessThanOrEqual(0);
  });

  it('detects distinct speech segments separated by pauses and ignores brief noise clicks', () => {
    const sr = 16000;
    const total = sr * 4;
    const ch = new Float32Array(total);
    // 0.05s brief click at 0.1s (below minRegionSec = 0.35, gap to speech > 0.45s so never merges)
    for (let i = Math.round(0.1 * sr); i < Math.round(0.15 * sr); i += 1) ch[i] = 0.4;
    // Speech burst 1: 0.7s .. 1.5s
    for (let i = Math.round(0.7 * sr); i < Math.round(1.5 * sr); i += 1) ch[i] = 0.35 * Math.sin((2 * Math.PI * 220 * i) / sr);
    // Speech burst 2: 2.3s .. 3.4s (gap = 0.8s >= 0.45s so separate region)
    for (let i = Math.round(2.3 * sr); i < Math.round(3.4 * sr); i += 1) ch[i] = 0.32 * Math.sin((2 * Math.PI * 260 * i) / sr);

    const regions = detectSpeechRegions([ch], sr);
    expect(regions).toHaveLength(2);
    expect(regions[0]!.startSec).toBeGreaterThanOrEqual(0.65);
    expect(regions[0]!.endSec).toBeLessThanOrEqual(1.6);
    expect(regions[1]!.startSec).toBeGreaterThanOrEqual(2.2);
    expect(regions[1]!.endSec).toBeLessThanOrEqual(3.5);
  });

  it('extracts normalized waveform bars clamped within [0.08, 1]', () => {
    const sr = 8000;
    const ch = new Float32Array(sr);
    for (let i = 0; i < sr / 2; i += 1) ch[i] = 0.8;
    const bars = extractWaveformPeaks([ch], 16);
    expect(bars).toHaveLength(16);
    expect(bars[0]!).toBeCloseTo(0.8, 1);
    expect(bars[15]!).toBe(0.08);
    expect(extractWaveformPeaks([], 10)).toHaveLength(10);
  });

  it('computes safe bounded loudness compensation gain', () => {
    expect(computeLoudnessGainDb(-20, -14)).toBe(6);
    expect(computeLoudnessGainDb(-5, -14)).toBe(-9);
    expect(computeLoudnessGainDb(-58, -14)).toBe(0);
    expect(computeLoudnessGainDb(-40, -9)).toBe(16);
  });

  it('builds Web Audio mastering graph with 80Hz highpass, 3kHz presence, compressor, and brickwall limiter', () => {
    const connections: Array<[unknown, unknown]> = [];
    const makeGain = () => ({ gain: { value: 1 }, connect: (dest: unknown) => connections.push(['gain', dest]) });
    const filters: Array<{ type: string; frequency: { value: number }; gain: { value: number } }> = [];
    const comps: Array<{ threshold: { value: number }; ratio: { value: number } }> = [];
    const fakeCtx = {
      destination: { kind: 'dest' },
      createGain: makeGain,
      createBiquadFilter: () => {
        const f = { type: 'lowpass', frequency: { value: 0 }, Q: { value: 0 }, gain: { value: 0 }, connect: (dest: unknown) => connections.push([f, dest]) };
        filters.push(f);
        return f;
      },
      createDynamicsCompressor: () => {
        const c = { threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 1 }, attack: { value: 0 }, release: { value: 0 }, connect: (dest: unknown) => connections.push([c, dest]) };
        comps.push(c);
        return c;
      },
    } as unknown as BaseAudioContext;

    const chain = buildSoundMasteringGraph(fakeCtx, { speechClear: true, loudness: true, loudnessGainDb: 4 });
    expect(chain.masterGain.gain.value).toBeCloseTo(Math.pow(10, 4 / 20), 4);
    expect(filters.map((f) => [f.type, f.frequency.value])).toEqual([
      ['highpass', 80],
      ['peaking', 3000],
    ]);
    expect(comps).toHaveLength(2);
    expect(comps[0]!.threshold.value).toBe(-1);
    expect(comps[0]!.ratio.value).toBe(20);
    expect(comps[1]!.threshold.value).toBe(-20);
  });

  it('schedules music envelope with live contextStartTime offset, fades, and playbackRate scaling', () => {
    const events: Array<{ op: 'set' | 'ramp'; val: number; time: number }> = [];
    const param = {
      setValueAtTime: vi.fn((val: number, time: number) => events.push({ op: 'set', val, time })),
      linearRampToValueAtTime: vi.fn((val: number, time: number) => events.push({ op: 'ramp', val, time })),
    } as unknown as AudioParam;

    scheduleMusicEnvelope(
      param,
      0.8,
      [
        { sec: 0, gain: 1 },
        { sec: 2, gain: 0.3 },
        { sec: 4, gain: 1 },
      ],
      6,
      true,
      1,
      2,
      100,
    );

    expect(events[0]!).toMatchObject({ op: 'set', time: 100 });
    // At sec = 1 between (0, 1) and (2, 0.3), linear duck gain is 0.65 -> 0.8 * 0.65 = 0.52
    expect(events[0]!.val).toBeCloseTo(0.8 * 0.65, 3);
    const rampAt2 = events.find((e) => e.op === 'ramp' && Math.abs(e.time - 100.5) < 0.01);
    expect(rampAt2?.val).toBeCloseTo(0.8 * 0.3, 3);
    const tail = events[events.length - 1]!;
    expect(tail.time).toBeCloseTo(102.5, 3);
    expect(tail.val).toBe(0);
  });

  it('soft-limits rendered audio peaks to -1.0 dBTP (0.891) without clipping', () => {
    const ch = new Float32Array([0.5, 1.3, -1.4, -0.2]);
    const buf = {
      numberOfChannels: 1,
      getChannelData: () => ch,
    } as unknown as AudioBuffer;
    softLimitAudioBuffer(buf, 0.891);
    expect(ch[0]).toBeCloseTo(0.5, 5);
    expect(ch[1]).toBeCloseTo(0.891, 5);
    expect(ch[2]).toBeCloseTo(-0.891, 5);
    expect(ch[3]).toBeCloseTo(-0.2, 5);
  });
});
