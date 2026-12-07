'use client';

import { useEffect, useRef, useState } from 'react';
import { observePreviewPlayback } from '@/lib/media/preview-playback';

export interface CampaignReelPreviewProps {
  videoSrc: string;
  posterSrc: string;
  title: string;
  ratio?: string;
  autoPlay?: boolean;
  className?: string;
  objectPosition?: string;
}

/**
 * Muted viewport-observed video preview for `/[locale]/campaigns`.
 * Autoplaying stage slots observe intersection & reduced-motion; grid tiles play smoothly on hover/tap
 * with zero floating category pills over the imagery.
 */
export function CampaignReelPreview({
  videoSrc,
  posterSrc,
  title,
  ratio = '4 / 5',
  autoPlay = true,
  className = '',
  objectPosition = '50% 20%',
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
      className={`group relative w-full overflow-hidden rounded-[12px] bg-[#F4F4F5] ${autoPlay ? '' : 'cursor-pointer'} ${className}`.trim()}
      style={{ aspectRatio: ratio }}
    >
      <video
        ref={videoRef}
        src={videoSrc}
        poster={posterSrc}
        muted
        loop
        playsInline
        preload={autoPlay ? 'metadata' : 'none'}
        aria-label={title}
        style={{ objectPosition }}
        className="h-full w-full object-cover transition-transform duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.015] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
      />
      {!autoPlay && !manualPlaying ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-3 bottom-3 inline-flex size-8 items-center justify-center rounded-full bg-[#09090B]/70 text-white backdrop-blur-sm transition-opacity duration-[160ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:opacity-0 motion-reduce:transition-none"
        >
          <svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor" aria-hidden="true">
            <path d="M1.5 1.2L9 6L1.5 10.8V1.2Z" />
          </svg>
        </span>
      ) : null}
    </div>
  );
}
