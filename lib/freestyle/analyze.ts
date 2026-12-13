import 'server-only';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { FilmSheet } from '@/lib/brand-studio/contracts';
import { studioGeminiConfig } from '@/lib/brand-studio/enhancer/gemini';
import { probeMp4, readFilm } from '@/lib/brand-studio/film-sheet';
import { GEMINI_DIRECTOR_DEFAULT_MODEL } from '@/lib/template-director/schema';
import { freestyleAstraConfig, readFilmWithAstra } from './astra-video';
import { FREESTYLE_LIMITS, type FreestyleAssetKind } from './contracts';

export const FREESTYLE_CARBON_DEFAULT_MODEL = 'gemini-4-carbon';
const FREESTYLE_INTERACTIVE_FPS_CAP = 4;
const DEFAULT_CACHE_MAX_ENTRIES = 128;
const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export type FreestyleVideoAnalyzerTier = 'astra' | 'carbon' | 'hydrogen';
export type FreestyleVideoAnalysisMode = 'auto' | 'visual_fast' | 'audio_precision';

export type FreestyleVideoTierStep =
  | {
      provider: 'gemini';
      tier: 'carbon' | 'hydrogen';
      model: string;
      thinking: 'MEDIUM' | 'HIGH';
      maxFps?: number;
    }
  | {
      provider: 'openai';
      tier: 'astra';
      effort: 'medium' | 'high';
    };

export type SniffedFreestyleMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'video/mp4'
  | 'video/quicktime'
  | 'application/pdf'
  | 'audio/mpeg'
  | 'audio/wav';

export function sniffFreestyleMime(bytes: Uint8Array): SniffedFreestyleMime | null {
  if (bytes.byteLength < 8) return null;
  const asciiAt = (offset: number, expected: string) =>
    offset + expected.length <= bytes.byteLength &&
    expected.split('').every((ch, i) => bytes[offset + i] === ch.charCodeAt(0));

  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && asciiAt(1, 'PNG')) return 'image/png';
  if (bytes.byteLength >= 12 && asciiAt(0, 'RIFF') && asciiAt(8, 'WEBP')) return 'image/webp';
  if (bytes.byteLength >= 12 && asciiAt(0, 'RIFF') && asciiAt(8, 'WAVE')) return 'audio/wav';
  if (asciiAt(0, '%PDF-')) return 'application/pdf';
  if (asciiAt(0, 'ID3')) return 'audio/mpeg';
  if (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) {
    const layer = (bytes[1]! & 0x06) >> 1;
    const versionBits = (bytes[1]! & 0x18) >> 3;
    if (layer !== 0 && versionBits !== 1) return 'audio/mpeg';
  }
  if (bytes.byteLength >= 12 && asciiAt(4, 'ftyp')) {
    return asciiAt(8, 'qt  ') ? 'video/quicktime' : 'video/mp4';
  }
  return null;
}

export function assetKindFromMime(mime: SniffedFreestyleMime): FreestyleAssetKind {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime === 'application/pdf') return 'pdf';
  return 'audio';
}

export function maxBytesForAssetKind(kind: FreestyleAssetKind): number {
  switch (kind) {
    case 'image':
      return FREESTYLE_LIMITS.imageBytesMax;
    case 'video':
      return FREESTYLE_LIMITS.videoBytesMax;
    case 'pdf':
      return FREESTYLE_LIMITS.pdfBytesMax;
    case 'audio':
      return FREESTYLE_LIMITS.audioBytesMax;
  }
}

export async function sanitizeFreestyleImage(
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; mime: 'image/jpeg' | 'image/png' }> {
  const img = sharp(bytes, { limitInputPixels: 60_000_000, failOn: 'warning' });
  const meta = await img.metadata();
  if (!['jpeg', 'png', 'webp'].includes(meta.format ?? '') || (meta.pages ?? 1) > 1 || !meta.width || !meta.height) {
    throw new Error('bad_file');
  }
  const resized = img
    .rotate()
    .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true });
  const keepAlpha = meta.format === 'png' && meta.hasAlpha === true;
  const out = keepAlpha
    ? await resized.png().toBuffer()
    : await resized.jpeg({ quality: 92, mozjpeg: true }).toBuffer();
  if (out.byteLength > FREESTYLE_LIMITS.imageBytesMax) {
    throw new Error('too_large');
  }
  return {
    bytes: new Uint8Array(out),
    mime: keepAlpha ? 'image/png' : 'image/jpeg',
  };
}

export function probeFreestyleVideoSeconds(bytes: Uint8Array): number | null {
  const probed = probeMp4(bytes);
  if (!probed.seconds || !Number.isFinite(probed.seconds)) return null;
  return Math.round(probed.seconds * 100) / 100;
}

export function freestyleVideoSha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

interface IsoBox {
  type: string;
  body: number;
  end: number;
}

function* iterIsoBoxes(view: DataView, start: number, end: number): Generator<IsoBox> {
  let at = start;
  while (at + 8 <= end) {
    let size = view.getUint32(at);
    const type = String.fromCharCode(
      view.getUint8(at + 4),
      view.getUint8(at + 5),
      view.getUint8(at + 6),
      view.getUint8(at + 7),
    );
    let header = 8;
    if (size === 1) {
      if (at + 16 > end) return;
      const big = view.getBigUint64(at + 8);
      if (big > BigInt(end - at)) return;
      size = Number(big);
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) return;
    yield { type, body: at + header, end: at + size };
    at += size;
  }
}

function findChildBox(view: DataView, parent: IsoBox, type: string): IsoBox | null {
  for (const box of iterIsoBoxes(view, parent.body, parent.end)) {
    if (box.type === type) return box;
  }
  return null;
}

/**
 * Checks ISO-BMFF `moov -> trak -> mdia -> hdlr` boxes for `'soun'` tracks.
 * Returns `false` only when `moov` cleanly parses with video track(s) and zero audio tracks;
 * returns `true` for audio-bearing clips or non-MP4/unknown containers so audio is never missed.
 */
export function hasMp4AudioTrack(bytes: Uint8Array): boolean {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (const top of iterIsoBoxes(view, 0, bytes.byteLength)) {
      if (top.type !== 'moov') continue;
      let videoTracks = 0;
      let audioTracks = 0;
      for (const trak of iterIsoBoxes(view, top.body, top.end)) {
        if (trak.type !== 'trak') continue;
        const mdia = findChildBox(view, trak, 'mdia');
        const hdlr = mdia ? findChildBox(view, mdia, 'hdlr') : null;
        if (!hdlr || hdlr.body + 12 > hdlr.end) continue;
        const at = hdlr.body + 8;
        const handler = String.fromCharCode(
          view.getUint8(at),
          view.getUint8(at + 1),
          view.getUint8(at + 2),
          view.getUint8(at + 3),
        );
        if (handler === 'vide') videoTracks++;
        if (handler === 'soun') audioTracks++;
      }
      if (audioTracks > 0) return true;
      if (videoTracks > 0) return false;
      return true;
    }
    return true;
  } catch {
    return true;
  }
}

interface VideoCacheEntry {
  sheet: FilmSheet;
  tier: FreestyleVideoAnalyzerTier;
  expiresAt: number;
}

const memoryVideoCache = new Map<string, VideoCacheEntry>();

function videoCacheKey(sha256: string, locale: 'ko' | 'en'): string {
  return `${sha256}:${locale}`;
}

export function readFreestyleVideoMemoryCache(
  sha256: string,
  locale: 'ko' | 'en',
  nowMs = Date.now(),
): { sheet: FilmSheet; tier: FreestyleVideoAnalyzerTier } | null {
  const key = videoCacheKey(sha256, locale);
  const hit = memoryVideoCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= nowMs) {
    memoryVideoCache.delete(key);
    return null;
  }
  memoryVideoCache.delete(key);
  memoryVideoCache.set(key, hit);
  return { sheet: hit.sheet, tier: hit.tier };
}

export function writeFreestyleVideoMemoryCache(
  sha256: string,
  locale: 'ko' | 'en',
  sheet: FilmSheet,
  tier: FreestyleVideoAnalyzerTier,
  nowMs = Date.now(),
): void {
  const key = videoCacheKey(sha256, locale);
  if (memoryVideoCache.has(key)) {
    memoryVideoCache.delete(key);
  } else if (memoryVideoCache.size >= DEFAULT_CACHE_MAX_ENTRIES) {
    const oldest = memoryVideoCache.keys().next().value;
    if (oldest) memoryVideoCache.delete(oldest);
  }
  memoryVideoCache.set(key, {
    sheet,
    tier,
    expiresAt: nowMs + DEFAULT_CACHE_TTL_MS,
  });
}

export function clearFreestyleVideoCache(): void {
  memoryVideoCache.clear();
}

export function selectFreestyleVideoTiers(input: {
  mode: FreestyleVideoAnalysisMode;
  hasAudio: boolean;
  hasGemini: boolean;
  hasAstra: boolean;
  env: Record<string, string | undefined>;
}): FreestyleVideoTierStep[] {
  const rawCarbon = input.env.FREESTYLE_VIDEO_CARBON_MODEL?.trim();
  const carbonModel =
    rawCarbon && /^[a-z0-9.-]{1,60}$/i.test(rawCarbon) ? rawCarbon : FREESTYLE_CARBON_DEFAULT_MODEL;
  const hydrogenModel = GEMINI_DIRECTOR_DEFAULT_MODEL;

  const carbonStep: FreestyleVideoTierStep = {
    provider: 'gemini',
    tier: 'carbon',
    model: carbonModel,
    thinking: 'MEDIUM',
    maxFps: FREESTYLE_INTERACTIVE_FPS_CAP,
  };
  const hydrogenStep: FreestyleVideoTierStep = {
    provider: 'gemini',
    tier: 'hydrogen',
    model: hydrogenModel,
    thinking: 'MEDIUM',
    maxFps: FREESTYLE_INTERACTIVE_FPS_CAP,
  };
  const astraStep = (effort: 'medium' | 'high'): FreestyleVideoTierStep => ({
    provider: 'openai',
    tier: 'astra',
    effort,
  });

  const forced = input.env.FREESTYLE_VIDEO_ANALYZER?.trim().toLowerCase();
  if (forced === 'astra') {
    const out: FreestyleVideoTierStep[] = [];
    if (input.hasAstra) out.push(astraStep(input.mode === 'audio_precision' ? 'high' : 'medium'));
    if (input.hasGemini) out.push(carbonStep, hydrogenStep);
    return out;
  }
  if (forced === 'carbon') {
    const out: FreestyleVideoTierStep[] = [];
    if (input.hasGemini) out.push(carbonStep, hydrogenStep);
    if (input.hasAstra && (input.hasAudio || !input.hasGemini)) out.push(astraStep('medium'));
    return out;
  }
  if (forced === 'hydrogen') {
    const out: FreestyleVideoTierStep[] = [];
    if (input.hasGemini) out.push(hydrogenStep, carbonStep);
    if (input.hasAstra && (input.hasAudio || !input.hasGemini)) out.push(astraStep('medium'));
    return out;
  }

  const out: FreestyleVideoTierStep[] = [];
  if (input.mode === 'audio_precision') {
    if (input.hasAudio && input.hasAstra) {
      out.push(astraStep('high'));
      if (input.hasGemini) out.push(carbonStep, hydrogenStep);
      return out;
    }
    if (input.hasGemini) out.push(carbonStep, hydrogenStep);
    else if (input.hasAstra) out.push(astraStep('medium'));
    return out;
  }

  if (input.hasGemini) out.push(carbonStep);
  if (input.mode === 'auto' && input.hasAstra && (input.hasAudio || !input.hasGemini)) {
    out.push(astraStep('medium'));
  }
  if (input.hasGemini) out.push(hydrogenStep);
  return out;
}

export async function analyzeFreestyleVideo(input: {
  bytes: Uint8Array;
  mime: string;
  locale: 'ko' | 'en';
  mode?: FreestyleVideoAnalysisMode;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}): Promise<FilmSheet | null> {
  const env = input.env ?? process.env;
  const fetchImpl = input.fetchImpl ?? globalThis.fetch;
  const mode = input.mode ?? 'auto';
  const sha256 = freestyleVideoSha256(input.bytes);
  const hasAudio = hasMp4AudioTrack(input.bytes);
  const hasGemini = Boolean(studioGeminiConfig(env));
  const hasAstra = Boolean(freestyleAstraConfig(env));

  const cached = readFreestyleVideoMemoryCache(sha256, input.locale);
  const needsAstraUpgrade =
    Boolean(cached) &&
    cached!.tier !== 'astra' &&
    mode === 'audio_precision' &&
    hasAudio &&
    hasAstra;

  if (cached && !needsAstraUpgrade) {
    return cached.sheet;
  }

  if (needsAstraUpgrade) {
    const upgraded = await readFilmWithAstra(
      {
        bytes: input.bytes,
        mime: input.mime,
        locale: input.locale,
        effort: 'high',
        timeoutMs: input.timeoutMs,
      },
      { fetch: fetchImpl, env },
    ).catch(() => null);
    if (upgraded) {
      writeFreestyleVideoMemoryCache(sha256, input.locale, upgraded, 'astra');
      return upgraded;
    }
    return cached!.sheet;
  }

  const steps = selectFreestyleVideoTiers({ mode, hasAudio, hasGemini, hasAstra, env });
  for (const step of steps) {
    const sheet =
      step.provider === 'openai'
        ? await readFilmWithAstra(
            {
              bytes: input.bytes,
              mime: input.mime,
              locale: input.locale,
              effort: step.effort,
              timeoutMs: input.timeoutMs,
            },
            { fetch: fetchImpl, env },
          ).catch(() => null)
        : await readFilm(
            {
              video: { bytes: input.bytes, mime: input.mime },
              locale: input.locale,
              depth: 'blueprint',
              model: step.model,
              thinking: step.thinking,
              maxFps: step.maxFps,
              timeoutMs: input.timeoutMs,
            },
            { fetch: fetchImpl, env },
          ).catch(() => null);

    if (sheet) {
      writeFreestyleVideoMemoryCache(sha256, input.locale, sheet, step.tier);
      return sheet;
    }
  }

  return null;
}
