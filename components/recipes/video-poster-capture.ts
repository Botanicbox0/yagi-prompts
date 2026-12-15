'use client';

/**
 * Browser-only client video frame capture for generating a default main poster
 * immediately when an example video is dropped or imported, without forcing an
 * extra manual upload step. Returns null gracefully in SSR or non-canvas environments.
 */
export async function captureVideoFrameDataUrl(
  source: File | Blob | string,
  seekSeconds = 0.15,
): Promise<{ blob: Blob; dataUrl: string } | null> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return null;
  }

  let objectUrl: string | null = null;
  const srcUrl =
    typeof source === 'string'
      ? source
      : (() => {
          objectUrl = URL.createObjectURL(source);
          return objectUrl;
        })();

  const cleanup = () => {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  };

  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    if (typeof source === 'string' && !source.startsWith('/') && !source.startsWith('blob:') && !source.startsWith('data:')) {
      video.crossOrigin = 'anonymous';
    }
    video.src = srcUrl;

    await new Promise<void>((resolve, reject) => {
      const onError = () => reject(new Error('video_load_failed'));
      video.addEventListener('loadeddata', () => resolve(), { once: true });
      video.addEventListener('error', onError, { once: true });
      window.setTimeout(() => reject(new Error('video_load_timeout')), 8000);
    });

    const targetTime =
      Number.isFinite(video.duration) && video.duration > 0
        ? Math.min(Math.max(0.05, seekSeconds), Math.max(0.05, video.duration * 0.25))
        : 0;

    if (targetTime > 0) {
      await new Promise<void>((resolve) => {
        video.addEventListener('seeked', () => resolve(), { once: true });
        video.currentTime = targetTime;
        window.setTimeout(() => resolve(), 2000);
      });
    }

    const width = video.videoWidth || 720;
    const height = video.videoHeight || 1280;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      cleanup();
      return null;
    }
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9));
    cleanup();
    if (!blob) return null;
    return { blob, dataUrl };
  } catch {
    cleanup();
    return null;
  }
}

/**
 * Compresses a creator-picked poster image into a clean JPEG data URL (max 1600px) so
 * publish/update requests stay compact and well under serverless body limits. Falls back
 * to a direct FileReader data URL when canvas decoding is unavailable.
 */
export async function compressPosterImageDataUrl(file: File, maxEdge = 1600): Promise<string | null> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) return null;

  const readDirect = () =>
    new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return readDirect();
  }

  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.src = objectUrl;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('poster_decode_failed'));
      window.setTimeout(() => reject(new Error('poster_decode_timeout')), 5000);
    });
    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    if (!naturalW || !naturalH) return readDirect();
    const scale = Math.min(1, maxEdge / Math.max(naturalW, naturalH));
    const width = Math.max(1, Math.round(naturalW * scale));
    const height = Math.max(1, Math.round(naturalH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return readDirect();
    ctx.drawImage(img, 0, 0, width, height);
    const compressed = canvas.toDataURL('image/jpeg', 0.88);
    return compressed && compressed.startsWith('data:image/') ? compressed : readDirect();
  } catch {
    return readDirect();
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
