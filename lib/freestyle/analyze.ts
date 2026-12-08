import 'server-only';
import sharp from 'sharp';
import type { FilmSheet } from '@/lib/brand-studio/contracts';
import { probeMp4, readFilm } from '@/lib/brand-studio/film-sheet';
import { FREESTYLE_LIMITS, type FreestyleAssetKind } from './contracts';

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

export async function analyzeFreestyleVideo(input: {
  bytes: Uint8Array;
  mime: string;
  locale: 'ko' | 'en';
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}): Promise<FilmSheet | null> {
  return readFilm(
    {
      video: { bytes: input.bytes, mime: input.mime },
      locale: input.locale,
      depth: 'blueprint',
    },
    {
      fetch: input.fetchImpl ?? globalThis.fetch,
      env: input.env ?? process.env,
    },
  );
}
