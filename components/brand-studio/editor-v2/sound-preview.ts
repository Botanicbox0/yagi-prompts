'use client';

/**
 * Real Web Audio analysis and synchronized live mastering preview for Editing Studio v2
 * (`사운드` workspace). Isolated here for static network scanning (`flag-gate.test.ts`).
 */
import { corsMediaUrl } from '@/lib/brand-studio/cors-media-url';
import {
  buildSoundMasteringGraph,
  computeLoudnessGainDb,
  detectSpeechRegions,
  extractWaveformPeaks,
  measureLoudnessLufs,
  scheduleMusicEnvelope,
} from '@/lib/brand-studio/editor-v2/audio-dsp';
import { totalFrames, type FrameClip, type FrameSequence } from '@/lib/brand-studio/editor-v2/frames';
import { duckEnvelope, targetLufsOf, type MusicTrack, type SoundState, type SpeechRegion } from '@/lib/brand-studio/editor-v2/model';

const MAX_CACHE_ENTRIES = 16;
const ANALYSIS_SAMPLE_RATE = 24_000;
const BARS_COUNT = 120;

export interface SoundAnalysisSnapshot {
  measuredLufs: number | null;
  speechRegions: SpeechRegion[];
  voiceWaveform: number[];
  musicWaveform: number[];
}

export interface PlaybackSyncInput {
  playing: boolean;
  currentSec: number;
  totalSec: number;
  playbackRate: number;
  clips: readonly FrameClip[];
  fps: number;
  music: MusicTrack | null;
  sound: SoundState;
  speechRegions: readonly SpeechRegion[];
  measuredLufs: number | null;
  bypass: boolean;
}

export interface MixedVoiceAudio {
  channels: Float32Array[];
  sampleRate: number;
  durationSec: number;
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function mixTrimmedClipsToMono(
  clips: readonly FrameClip[],
  fps: number,
  buffers: ReadonlyMap<string, AudioBuffer | null>,
): { mono: Float32Array; sampleRate: number; durationSec: number; hasAnyAudio: boolean } {
  const frames = totalFrames({ fps, aspect: '9:16', clips: [...clips], captions: [] });
  const durationSec = Math.max(0.25, frames / Math.max(1, fps));
  const outSamples = Math.max(1, Math.min(ANALYSIS_SAMPLE_RATE * 300, Math.round(durationSec * ANALYSIS_SAMPLE_RATE)));
  const mono = new Float32Array(outSamples);
  let hasAnyAudio = false;
  let timelineCursorSec = 0;

  for (const clip of clips) {
    const clipSec = Math.max(0, clip.frames / Math.max(1, fps));
    const buf = buffers.get(clip.srcUrl);
    if (buf && !clip.muted && clip.volume > 0 && buf.numberOfChannels > 0) {
      hasAnyAudio = true;
      const srcInSec = Math.max(0, clip.inFrame / Math.max(1, fps));
      const rate = Math.max(0.25, Math.min(4, clip.speedNum / Math.max(1, clip.speedDen)));
      const dstStart = Math.max(0, Math.round(timelineCursorSec * ANALYSIS_SAMPLE_RATE));
      const dstEnd = Math.min(outSamples, Math.round((timelineCursorSec + clipSec) * ANALYSIS_SAMPLE_RATE));
      const srcCh0 = buf.getChannelData(0);
      const srcCh1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
      const chWeight = srcCh1 ? 0.5 : 1;

      for (let dst = dstStart; dst < dstEnd; dst += 1) {
        const localSec = (dst - dstStart) / ANALYSIS_SAMPLE_RATE;
        const srcSec = srcInSec + localSec * rate;
        const srcIdx = Math.floor(srcSec * buf.sampleRate);
        if (srcIdx < 0 || srcIdx >= srcCh0.length) continue;
        const sample = ((srcCh0[srcIdx] ?? 0) + (srcCh1 ? (srcCh1[srcIdx] ?? 0) : 0)) * chWeight * clip.volume;
        mono[dst] = Math.max(-1, Math.min(1, mono[dst]! + sample));
      }
    }
    timelineCursorSec += clipSec;
  }

  return { mono, sampleRate: ANALYSIS_SAMPLE_RATE, durationSec, hasAnyAudio };
}

export function createSoundPreviewEngine() {
  const decodedCache = new Map<string, AudioBuffer | null>();
  const pendingDecodes = new Map<string, Promise<AudioBuffer | null>>();
  let ctx: AudioContext | null = null;
  let activeSource: AudioBufferSourceNode | null = null;
  let activeUrl: string | null = null;
  let activeStartSec = 0;
  let activePlaybackRate = 1;
  let activeGainNode: GainNode | null = null;
  let lastSettingKey = '';

  function ensureContext(): AudioContext | null {
    if (ctx) return ctx;
    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      return ctx;
    } catch {
      return null;
    }
  }

  async function decodeUrl(url: string, signal?: AbortSignal): Promise<AudioBuffer | null> {
    if (!url) return null;
    if (decodedCache.has(url)) {
      const hit = decodedCache.get(url) ?? null;
      decodedCache.delete(url);
      decodedCache.set(url, hit);
      return hit;
    }
    const existing = pendingDecodes.get(url);
    if (existing) return existing;

    const task = (async () => {
      try {
        const context = ensureContext();
        if (!context || typeof fetch !== 'function') return null;
        const res = await fetch(corsMediaUrl(url), { credentials: 'same-origin', signal });
        if (!res.ok) return null;
        const bytes = await res.arrayBuffer();
        if (signal?.aborted) return null;
        const buffer = await context.decodeAudioData(bytes.slice(0));
        if (decodedCache.size >= MAX_CACHE_ENTRIES) {
          const oldest = decodedCache.keys().next().value;
          if (oldest !== undefined) decodedCache.delete(oldest);
        }
        decodedCache.set(url, buffer);
        return buffer;
      } catch {
        return null;
      } finally {
        pendingDecodes.delete(url);
      }
    })();

    pendingDecodes.set(url, task);
    return task;
  }

  async function analyze(sequence: FrameSequence, music: MusicTrack | null, signal?: AbortSignal): Promise<SoundAnalysisSnapshot> {
    const clipUrls = [...new Set(sequence.clips.map((c) => c.srcUrl).filter(Boolean))];
    const musicUrl = music?.srcUrl ?? null;

    await Promise.all([
      ...clipUrls.map((url) => decodeUrl(url, signal)),
      ...(musicUrl ? [decodeUrl(musicUrl, signal)] : []),
    ]);

    if (signal?.aborted) {
      return { measuredLufs: null, speechRegions: [], voiceWaveform: [], musicWaveform: [] };
    }

    const mixed = mixTrimmedClipsToMono(sequence.clips, sequence.fps, decodedCache);
    const measuredLufs = mixed.hasAnyAudio ? measureLoudnessLufs([mixed.mono], mixed.sampleRate) : null;
    const speechRegions = mixed.hasAnyAudio ? detectSpeechRegions([mixed.mono], mixed.sampleRate) : [];
    const voiceWaveform = mixed.hasAnyAudio ? extractWaveformPeaks([mixed.mono], BARS_COUNT) : [];

    let musicWaveform: number[] = [];
    if (musicUrl) {
      const musicBuf = decodedCache.get(musicUrl) ?? null;
      if (musicBuf && musicBuf.numberOfChannels > 0) {
        const channels: Float32Array[] = [];
        for (let c = 0; c < Math.min(2, musicBuf.numberOfChannels); c += 1) {
          channels.push(musicBuf.getChannelData(c));
        }
        musicWaveform = extractWaveformPeaks(channels, BARS_COUNT);
      }
    }

    return {
      measuredLufs,
      speechRegions,
      voiceWaveform,
      musicWaveform,
    };
  }

  async function getMixedVoiceAudio(sequence: FrameSequence, signal?: AbortSignal): Promise<MixedVoiceAudio | null> {
    const clipUrls = [...new Set(sequence.clips.map((c) => c.srcUrl).filter(Boolean))];
    await Promise.all(clipUrls.map((url) => decodeUrl(url, signal)));
    if (signal?.aborted) return null;
    const mixed = mixTrimmedClipsToMono(sequence.clips, sequence.fps, decodedCache);
    if (!mixed.hasAnyAudio) return null;
    return {
      channels: [mixed.mono],
      sampleRate: mixed.sampleRate,
      durationSec: mixed.durationSec,
    };
  }

  function stop(): void {
    if (activeSource) {
      try {
        activeSource.stop();
        activeSource.disconnect();
      } catch {
        // Ignore already-stopped source errors.
      }
      activeSource = null;
    }
    if (activeGainNode) {
      try {
        activeGainNode.disconnect();
      } catch {
        // Ignore disconnect errors.
      }
      activeGainNode = null;
    }
    activeUrl = null;
  }

  function syncPlayback(input: PlaybackSyncInput): void {
    const { playing, currentSec, totalSec, playbackRate, music, sound, speechRegions, measuredLufs, bypass } = input;
    if (!playing || !music?.srcUrl || sound.musicVolume <= 0) {
      stop();
      return;
    }

    const buffer = decodedCache.get(music.srcUrl) ?? null;
    const context = ensureContext();
    if (!buffer || !context) return;

    if (context.state === 'suspended') {
      void context.resume().catch(() => {});
    }

    const settingKey = JSON.stringify([
      music.srcUrl,
      sound.musicVolume,
      sound.duck,
      sound.fades,
      sound.loudness,
      sound.loudnessTier ?? 'speech',
      sound.speechClear,
      bypass,
    ]);
    const drift = Math.abs(currentSec - activeStartSec);
    if (activeSource && activeUrl === music.srcUrl && activePlaybackRate === playbackRate && settingKey === lastSettingKey && drift < 0.35) {
      activeStartSec = currentSec;
      return;
    }

    stop();
    lastSettingKey = settingKey;
    activeUrl = music.srcUrl;
    activeStartSec = currentSec;
    activePlaybackRate = playbackRate;

    try {
      const targetLufs = targetLufsOf(sound);
      const gainDb = sound.loudness && measuredLufs !== null ? computeLoudnessGainDb(measuredLufs, targetLufs) : 0;
      const chain = buildSoundMasteringGraph(context, {
        speechClear: !bypass && sound.speechClear,
        loudness: !bypass && sound.loudness,
        loudnessGainDb: gainDb,
      });

      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = 0;
      source.loopEnd = Math.max(0.1, buffer.duration);
      source.playbackRate.value = Math.max(0.25, Math.min(4, playbackRate));

      const musicGain = context.createGain();
      const offset = buffer.duration > 0 ? currentSec % buffer.duration : 0;
      const env = !bypass ? duckEnvelope(speechRegions, totalSec, sound.duck) : [];
      scheduleMusicEnvelope(
        musicGain.gain,
        sound.musicVolume,
        env,
        totalSec,
        !bypass && sound.fades,
        currentSec,
        playbackRate,
        context.currentTime,
      );

      source.connect(musicGain);
      musicGain.connect(chain.musicInput);
      source.start(context.currentTime, Math.max(0, offset));

      activeSource = source;
      activeGainNode = musicGain;
    } catch {
      stop();
    }
  }

  function dispose(): void {
    stop();
    if (ctx) {
      try {
        void ctx.close();
      } catch {
        // Ignore close failure.
      }
      ctx = null;
    }
    decodedCache.clear();
    pendingDecodes.clear();
  }

  return {
    analyze,
    getMixedVoiceAudio,
    syncPlayback,
    stop,
    dispose,
  };
}
