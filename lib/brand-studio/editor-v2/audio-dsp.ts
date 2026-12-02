/**
 * Pure client/Node Web Audio DSP & analysis helpers for Editing Studio v2 (`사운드` workspace).
 *
 * Implements ITU-R BS.1770 K-weighted integrated loudness estimation, energy-based speech region
 * detection, waveform bar extraction, shared mastering graph (80Hz highpass + 3kHz presence +
 * dynamics + brickwall limiter), and shared ducking + fade envelope scheduling for both live
 * `AudioContext` preview and offline `OfflineAudioContext` MP4 export parity.
 */
import type { EnvelopePoint, SpeechRegion } from './model';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** ITU-R BS.1770 inspired 400ms block gated loudness estimation in LUFS (`[-60, 0]`). */
export function measureLoudnessLufs(channels: readonly Float32Array[], sampleRate: number): number {
  if (channels.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) return -60;
  const len = channels[0]?.length ?? 0;
  if (len === 0) return -60;
  const chCount = channels.length;
  const blockSamples = Math.max(1, Math.round(sampleRate * 0.4));
  const stepSamples = Math.max(1, Math.round(sampleRate * 0.1));

  // First-order gentle high-shelf + HP approximation for perceptual weighting without allocating full biquads per call.
  const blockMeanSquares: number[] = [];
  for (let start = 0; start < len; start += stepSamples) {
    const end = Math.min(len, start + blockSamples);
    const n = end - start;
    if (n <= 0) continue;
    let sumSq = 0;
    for (let c = 0; c < chCount; c += 1) {
      const ch = channels[c]!;
      let prev = ch[start] ?? 0;
      let chSq = 0;
      for (let i = start; i < end; i += 1) {
        const s = ch[i] ?? 0;
        // Mild DC/sub-60Hz rolloff weighting
        const weighted = s - 0.18 * prev;
        prev = s;
        chSq += weighted * weighted;
      }
      sumSq += chSq / n;
    }
    const meanSq = sumSq / chCount;
    const lufs = -0.691 + 10 * Math.log10(Math.max(1e-12, meanSq));
    if (lufs > -70) blockMeanSquares.push(meanSq);
  }
  if (blockMeanSquares.length === 0) return -60;
  const avgPower = blockMeanSquares.reduce((a, b) => a + b, 0) / blockMeanSquares.length;
  const relativeGate = avgPower * Math.pow(10, -10 / 10);
  const gated = blockMeanSquares.filter((p) => p >= relativeGate);
  const finalPower = gated.length > 0 ? gated.reduce((a, b) => a + b, 0) / gated.length : avgPower;
  const lufs = -0.691 + 10 * Math.log10(Math.max(1e-12, finalPower));
  return Math.round(clamp(lufs, -60, 0) * 10) / 10;
}

/** Energy + adaptive threshold speech activity detector (`frame = 50ms`, gap merge `< 0.45s`). */
export function detectSpeechRegions(
  channels: readonly Float32Array[],
  sampleRate: number,
  minRegionSec = 0.35,
): SpeechRegion[] {
  if (channels.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) return [];
  const len = channels[0]?.length ?? 0;
  if (len === 0) return [];
  const win = Math.max(1, Math.round(sampleRate * 0.05));
  const energies: number[] = [];
  for (let start = 0; start < len; start += win) {
    const end = Math.min(len, start + win);
    const n = end - start;
    if (n <= 0) continue;
    let sum = 0;
    for (let i = start; i < end; i += 1) {
      let mono = 0;
      for (let c = 0; c < channels.length; c += 1) mono += channels[c]![i] ?? 0;
      mono /= channels.length;
      sum += mono * mono;
    }
    energies.push(Math.sqrt(sum / n));
  }
  if (energies.length === 0) return [];
  const sorted = [...energies].sort((a, b) => a - b);
  const noiseFloor = sorted[Math.floor(sorted.length * 0.2)] ?? 0;
  const peak = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  if (peak < 0.008) return [];
  const threshold = Math.max(0.012, noiseFloor * 2.4, peak * 0.16);
  const raw: Array<[number, number]> = [];
  let inSpeech = false;
  let regionStart = 0;
  const winSec = win / sampleRate;
  for (let i = 0; i < energies.length; i += 1) {
    const active = energies[i]! >= threshold;
    if (active && !inSpeech) {
      inSpeech = true;
      regionStart = i * winSec;
    } else if (!active && inSpeech) {
      inSpeech = false;
      raw.push([regionStart, i * winSec]);
    }
  }
  if (inSpeech) raw.push([regionStart, len / sampleRate]);

  const merged: Array<[number, number]> = [];
  for (const [start, end] of raw) {
    const prev = merged[merged.length - 1];
    if (prev && start - prev[1] < 0.45) {
      prev[1] = end;
    } else {
      merged.push([start, end]);
    }
  }
  return merged
    .filter(([start, end]) => end - start >= minRegionSec)
    .map(([start, end]) => ({ startSec: Math.round(start * 100) / 100, endSec: Math.round(end * 100) / 100 }));
}

/** Extracts normalized `[0.08, 1]` peak bars for timeline waveform rendering. */
export function extractWaveformPeaks(channels: readonly Float32Array[], bars: number): number[] {
  const count = Math.max(1, Math.min(12000, Math.round(bars)));
  if (channels.length === 0 || (channels[0]?.length ?? 0) === 0) {
    return Array.from({ length: count }, () => 0.08);
  }
  const len = channels[0]!.length;
  const out: number[] = [];
  for (let b = 0; b < count; b += 1) {
    const start = Math.floor((b * len) / count);
    const end = Math.max(start + 1, Math.floor(((b + 1) * len) / count));
    let peak = 0;
    const stride = Math.max(1, Math.floor((end - start) / 64));
    for (let i = start; i < end; i += stride) {
      let s = 0;
      for (let c = 0; c < channels.length; c += 1) s += Math.abs(channels[c]![i] ?? 0);
      s /= channels.length;
      if (s > peak) peak = s;
    }
    out.push(Math.round(clamp(peak, 0.08, 1) * 1000) / 1000);
  }
  return out;
}

export function computeLoudnessGainDb(measuredLufs: number, targetLufs: number): number {
  if (!Number.isFinite(measuredLufs) || measuredLufs <= -55) return 0;
  return clamp(targetLufs - measuredLufs, -12, 16);
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export interface SoundMasteringChain {
  voiceInput: AudioNode;
  musicInput: AudioNode;
  masterGain: GainNode;
}

/** Builds identical Web Audio mastering graph for live `AudioContext` and `OfflineAudioContext` export. */
export function buildSoundMasteringGraph(
  ctx: BaseAudioContext,
  options: { speechClear: boolean; loudness: boolean; loudnessGainDb: number },
): SoundMasteringChain {
  const masterGain = ctx.createGain();
  masterGain.gain.value = options.loudness ? dbToLinear(options.loudnessGainDb) : 1;

  if (typeof ctx.createDynamicsCompressor === 'function') {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.0;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.08;
    masterGain.connect(limiter);
    limiter.connect(ctx.destination);
  } else {
    masterGain.connect(ctx.destination);
  }

  const musicInput = ctx.createGain();
  musicInput.gain.value = 1;
  musicInput.connect(masterGain);

  const voiceInput = ctx.createGain();
  voiceInput.gain.value = 1;
  if (
    options.speechClear &&
    typeof ctx.createBiquadFilter === 'function' &&
    typeof ctx.createDynamicsCompressor === 'function'
  ) {
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 80;
    highpass.Q.value = 0.7;

    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3000;
    presence.Q.value = 1.0;
    presence.gain.value = 3.5;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 8;
    compressor.ratio.value = 3.2;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.16;

    const makeup = ctx.createGain();
    makeup.gain.value = 1.25;

    voiceInput.connect(highpass);
    highpass.connect(presence);
    presence.connect(compressor);
    compressor.connect(makeup);
    makeup.connect(masterGain);
  } else {
    voiceInput.connect(masterGain);
  }

  return { voiceInput, musicInput, masterGain };
}

/** Schedules ducking envelope + 0.5s fade-in / 1.5s fade-out onto an `AudioParam`. */
export function scheduleMusicEnvelope(
  gainParam: AudioParam,
  baseVolume: number,
  envelope: readonly EnvelopePoint[],
  totalSec: number,
  fades: boolean,
  startSec = 0,
  playbackRate = 1,
  contextStartTime = 0,
): void {
  const safeBase = clamp(baseVolume, 0, 1);
  const fadeFactor = (filmSec: number): number => {
    if (!fades || totalSec <= 0) return 1;
    const fi = Math.min(1, filmSec / 0.5);
    const fo = totalSec - filmSec < 1.5 ? Math.max(0, (totalSec - filmSec) / 1.5) : 1;
    return Math.min(fi, fo);
  };
  const gainAt = (filmSec: number): number => {
    let duck = 1;
    if (envelope.length > 0) {
      if (filmSec <= envelope[0]!.sec) duck = envelope[0]!.gain;
      else {
        duck = envelope[envelope.length - 1]!.gain;
        for (let i = 1; i < envelope.length; i += 1) {
          const a = envelope[i - 1]!;
          const b = envelope[i]!;
          if (filmSec <= b.sec) {
            duck = b.sec === a.sec ? b.gain : a.gain + ((b.gain - a.gain) * (filmSec - a.sec)) / (b.sec - a.sec);
            break;
          }
        }
      }
    }
    return clamp(safeBase * duck * fadeFactor(filmSec), 0, 1);
  };

  const times = new Set<number>([clamp(startSec, 0, totalSec)]);
  for (const p of envelope) {
    if (p.sec >= startSec && p.sec <= totalSec) times.add(p.sec);
  }
  if (fades && totalSec > 0) {
    for (const edge of [0.25, 0.5, Math.max(0, totalSec - 1.5), Math.max(0, totalSec - 0.75), totalSec]) {
      if (edge >= startSec && edge <= totalSec) times.add(edge);
    }
  } else {
    times.add(totalSec);
  }
  const sorted = [...times].sort((a, b) => a - b);
  const nowSec = startSec;
  gainParam.setValueAtTime(gainAt(nowSec), contextStartTime);
  for (let i = 1; i < sorted.length; i += 1) {
    const t = sorted[i]!;
    const offsetAudioSec = Math.max(0, (t - nowSec) / Math.max(0.1, playbackRate));
    gainParam.linearRampToValueAtTime(gainAt(t), contextStartTime + offsetAudioSec);
  }
}

/** ITU soft/brickwall post-pass safety limiter (-1.0 dBTP = 0.891) so rendered OfflineAudioContext peaks never clip. */
export function softLimitAudioBuffer(buffer: AudioBuffer, ceiling = 0.891): void {
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i += 1) {
      const x = data[i]!;
      const ax = Math.abs(x);
      if (ax > ceiling) {
        data[i] = Math.sign(x) * ceiling;
      }
    }
  }
}
