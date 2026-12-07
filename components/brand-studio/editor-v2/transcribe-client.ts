'use client';

/**
 * Client-side WAV audio encoder (16kHz mono PCM) and STT request helper for AI captions
 * (`자막` workspace -> `POST /api/brand-studio/editor-transcribe`). Isolated for `flag-gate.test.ts`.
 */

const TARGET_SAMPLE_RATE = 16_000;
const MAX_DURATION_SEC = 180;

export interface TranscriptionWord {
  text: string;
  startSec: number;
  endSec: number;
}

export interface TranscriptionSegment {
  startSec: number;
  endSec: number;
  text: string;
  words?: TranscriptionWord[];
}

export type TranscriptionOutcome =
  | { ok: true; segments: TranscriptionSegment[] }
  | { ok: false; code: string };

/** Resamples multi-channel Float32 PCM audio into a compact 16kHz 16-bit mono WAV Blob (`<= ~5.7MB`). */
export function encodeMono16kWav(channels: readonly Float32Array[], sampleRate: number): Blob {
  const srcLen = channels[0]?.length ?? 0;
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : TARGET_SAMPLE_RATE;
  const srcDurationSec = Math.min(MAX_DURATION_SEC, srcLen / safeRate);
  const outSamples = Math.max(1, Math.round(srcDurationSec * TARGET_SAMPLE_RATE));
  const dataBytes = outSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, TARGET_SAMPLE_RATE, true);
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  if (srcLen > 0 && channels.length > 0) {
    const chCount = channels.length;
    for (let i = 0; i < outSamples; i += 1) {
      const srcIdx = Math.min(srcLen - 1, Math.floor((i * safeRate) / TARGET_SAMPLE_RATE));
      let sample = 0;
      for (let c = 0; c < chCount; c += 1) sample += channels[c]![srcIdx] ?? 0;
      sample = Math.max(-1, Math.min(1, sample / chCount));
      view.setInt16(44 + i * 2, sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff), true);
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function requestAutoTranscription(
  organizationId: string,
  wavBlob: Blob,
  locale: 'ko' | 'en',
  durationSec: number,
  signal?: AbortSignal,
): Promise<TranscriptionOutcome> {
  try {
    const form = new FormData();
    form.append('organizationId', organizationId);
    form.append('locale', locale);
    form.append('durationSec', String(Math.max(0.5, durationSec)));
    form.append('audio', wavBlob, 'timeline-voice.wav');

    const res = await fetch('/api/brand-studio/editor-transcribe', {
      method: 'POST',
      credentials: 'same-origin',
      body: form,
      signal,
    });
    const body = (await res.json().catch(() => null)) as
      | { ok: true; segments?: TranscriptionSegment[] }
      | { ok: false; code?: string }
      | null;
    if (!res.ok || !body || !body.ok || !Array.isArray(body.segments)) {
      return { ok: false, code: body && !body.ok && body.code ? body.code : 'failed' };
    }
    return { ok: true, segments: body.segments };
  } catch (error) {
    return { ok: false, code: error instanceof DOMException && error.name === 'AbortError' ? 'aborted' : 'network' };
  }
}
