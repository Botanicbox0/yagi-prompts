'use client';

import { useEffect, useRef } from 'react';
import { observePreviewPlayback } from '@/lib/media/preview-playback';

export interface CampaignReelPreviewProps {
  videoSrc: string;
  posterSrc: string;
  title: string;
  ratio?: string;
  badge?: string;
  className?: string;
}

/**
 * Muted viewport-observed reel loop for `/[locale]/campaigns` (pattern: `direct/hero-video.tsx`).
 */
export function CampaignReelPreview({
  videoSrc,
  posterSrc,
  title,
  ratio = '9 / 16',
  badge,
  className = '',
}: CampaignReelPreviewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const video = videoRef.current;
    if (!root || !video) return;
    const playback = observePreviewPlayback(video, root);
    return () => playback.dispose();
  }, [videoSrc]);

  return (
    <div
      ref={rootRef}
      className={`relative w-full overflow-hidden rounded-[18px] bg-[#F4F4F5] ${className}`.trim()}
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
        className="h-full w-full object-cover"
      />
      {badge ? (
        <span className="pointer-events-none absolute top-3 left-3 rounded-full bg-[#09090B]/75 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
          {badge}
        </span>
      ) : null}
    </div>
  );
}
