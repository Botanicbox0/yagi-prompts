'use client';

import { useEffect, useRef, useState } from 'react';
import { observePreviewPlayback } from '@/lib/media/preview-playback';

export interface CampaignReelPreviewProps {
  videoSrc: string;
  posterSrc: string;
  title: string;
  ratio?: string;
  badge?: string;
  autoPlay?: boolean;
  className?: string;
}

/**
 * Muted viewport-observed reel loop for `/[locale]/campaigns` (pattern: `direct/hero-video.tsx`).
 * Caps simultaneous observers via `autoPlay` and falls back to hover/tap playback when paused.
 */
export function CampaignReelPreview({
  videoSrc,
  posterSrc,
  title,
  ratio = '9 / 16',
  badge,
  autoPlay = true,
  className = '',
}: CampaignReelPreviewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [manualPlaying, setManualPlaying] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    const video = videoRef.current;
    if (!root || !video) return;
    if (autoPlay) {
      const playback = observePreviewPlayback(video, root);
      return () => playback.dispose();
    }
    video.pause();
    return undefined;
  }, [autoPlay, videoSrc]);

  const toggleManualPlay = () => {
    if (autoPlay) return;
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      setManualPlaying(true);
      void video.play().catch(() => setManualPlaying(false));
    } else {
      video.pause();
      setManualPlaying(false);
    }
  };

  return (
    <div
      ref={rootRef}
      onMouseEnter={() => {
        if (autoPlay) return;
        const video = videoRef.current;
        if (!video || !video.paused) return;
        setManualPlaying(true);
        void video.play().catch(() => setManualPlaying(false));
      }}
      onMouseLeave={() => {
        if (autoPlay) return;
        const video = videoRef.current;
        if (!video) return;
        video.pause();
        setManualPlaying(false);
      }}
      onClick={toggleManualPlay}
      className={`relative w-full overflow-hidden rounded-[16px] bg-[#F4F4F5] ${autoPlay ? '' : 'cursor-pointer'} ${className}`.trim()}
      style={{ aspectRatio: ratio }}
    >
      <video
        ref={videoRef}
        src={videoSrc}
        poster={posterSrc}
        muted
        loop
        playsInline
        preload="none"
        aria-label={title}
        className="h-full w-full object-cover object-[50%_18%]"
      />
      {badge ? (
        <span className="pointer-events-none absolute top-3 left-3 rounded-full bg-[#09090B]/75 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
          {badge}
        </span>
      ) : null}
      {!autoPlay && !manualPlaying ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-3 bottom-3 inline-flex size-7 items-center justify-center rounded-full bg-[#09090B]/70 text-[10px] text-white backdrop-blur-sm"
        >
          ▶
        </span>
      ) : null}
    </div>
  );
}
