'use client';

/**
 * Pixel sampling helpers (`FrameStats`) for Editing Studio v2 (`색` workspace auto-balance &
 * reference matching). Zero network calls — draws CORS-safe `<img>` / active `<video>` onto a 64x64 canvas.
 */
import { corsMediaUrl } from '@/lib/brand-studio/cors-media-url';
import { statsFromPixels, type FrameStats } from '@/lib/brand-studio/editor-v2/model';

const SAMPLE_SIZE = 64;
const MAX_CACHED_STATS = 64;
const imageStatsCache = new Map<string, FrameStats>();

export function sampleImageStats(url: string): Promise<FrameStats | null> {
  if (!url || typeof document === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  const cached = imageStatsCache.get(url);
  if (cached) {
    imageStatsCache.delete(url);
    imageStatsCache.set(url, cached);
    return Promise.resolve(cached);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
    };

    img.onload = () => {
      cleanup();
      try {
        const canvas = document.createElement('canvas');
        canvas.width = SAMPLE_SIZE;
        canvas.height = SAMPLE_SIZE;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        const stats = statsFromPixels(ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data);
        if (imageStatsCache.size >= MAX_CACHED_STATS) {
          const oldest = imageStatsCache.keys().next().value;
          if (oldest !== undefined) imageStatsCache.delete(oldest);
        }
        imageStatsCache.set(url, stats);
        resolve(stats);
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      cleanup();
      resolve(null);
    };

    img.src = corsMediaUrl(url);
  });
}

export function sampleVideoFrameStats(videoEl: HTMLVideoElement | null): FrameStats | null {
  if (!videoEl || typeof document === 'undefined' || videoEl.readyState < 2 || videoEl.videoWidth <= 0) {
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_SIZE;
    canvas.height = SAMPLE_SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(videoEl, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    return statsFromPixels(ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data);
  } catch {
    return null;
  }
}
