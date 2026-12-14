'use client';

import { useEffect, useRef, useState } from 'react';
import { DEFAULT_CHROME, ratioOf } from './media-aspect';

/**
 * The finished object, framed at its own aspect so the page does not jump when it loads. A film
 * plays muted and looped like the template's example does; an image sits on black at its full
 * size. Both take the gateway URL (`/api/renders/media/{id}…`), which redirects or streams.
 *
 * docs/PLATFORM-2.0.md §3.2-5 — the result comes first, and a portrait film should be seen whole
 * without scrolling: the width is derived from the screen height (`100svh` minus
 * `--result-chrome`, which the page sets to what sits above and below the object), capped at the
 * column — or at `--result-cap` where the page lays the object out beside its actions and a
 * percentage would have nothing definite to resolve against. A wide object simply takes the cap.
 */
export function ResultMedia({
  src,
  mime,
  aspect,
  poster,
  alt = '',
  retryLabel,
  errorHint,
}: {
  src: string;
  mime: string;
  aspect: string;
  poster?: string | null;
  alt?: string;
  retryLabel?: string;
  errorHint?: string;
}) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retryKey, setRetryKey] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const ratio = ratioOf(aspect);
  const isVideo = mime.startsWith('video/');
  const style = {
    aspectRatio: ratio.css,
    width: `min(var(--result-cap, 100%), max(13rem, calc((100svh - var(--result-chrome, ${DEFAULT_CHROME})) * ${ratio.w} / ${ratio.h})))`,
  };

  useEffect(() => {
    if (isVideo) {
      const video = videoRef.current;
      if (!video) return;
      if (video.error || video.networkState === 3) setStatus('error');
      else if (video.readyState >= 2) setStatus('ready');
    } else {
      const img = imgRef.current;
      if (!img || !img.complete) return;
      setStatus(img.naturalWidth > 0 ? 'ready' : 'error');
    }
  }, [isVideo, src, retryKey]);

  if (status === 'error') {
    return (
      <div
        data-result-media-error={isVideo ? 'video' : 'image'}
        style={style}
        className="mx-auto flex flex-col items-center justify-center rounded-[20px] bg-[#F6F6F7] p-6 text-center"
      >
        {errorHint && (
          <p data-result-media-error-hint className="mb-3 max-w-[26ch] text-xs leading-relaxed text-[#63636B]">
            {errorHint}
          </p>
        )}
        <button
          type="button"
          data-result-media-retry
          onClick={() => {
            setStatus('loading');
            setRetryKey((prev) => prev + 1);
          }}
          className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#ECECEF] bg-white px-5 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:border-[#D4D4D8] hover:bg-[#F6F6F7]"
        >
          {retryLabel ?? 'Retry'}
        </button>
      </div>
    );
  }

  const surfaceClass = `mx-auto block rounded-[20px] object-contain ${status === 'ready' ? 'bg-black' : 'bg-[#F6F6F7]'}`;

  if (isVideo) {
    return (
      <video
        ref={videoRef}
        key={`${src}:${retryKey}`}
        src={src}
        {...(poster ? { poster } : {})}
        controls
        autoPlay
        muted
        loop
        playsInline
        data-result-media="video"
        data-media-state={status}
        style={style}
        onLoadedData={() => setStatus('ready')}
        onCanPlay={() => setStatus('ready')}
        onError={() => setStatus('error')}
        className={surfaceClass}
      />
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a gateway URL, never a static import
    <img
      ref={imgRef}
      key={`${src}:${retryKey}`}
      src={src}
      alt={alt}
      data-result-media="image"
      data-media-state={status}
      style={style}
      onLoad={() => setStatus('ready')}
      onError={() => setStatus('error')}
      className={surfaceClass}
    />
  );
}
