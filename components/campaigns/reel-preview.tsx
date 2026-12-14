'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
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

/** The server renders each frame. Only the rail position and arrow controls need JS. */
export function CampaignExampleRail({
  children,
  label,
  previous,
  next,
  count,
}: {
  children: ReactNode;
  label: string;
  previous: string;
  next: string;
  count: number;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  function step(delta: number) {
    const el = rail.current;
    const target = el?.children[current + delta] as HTMLElement | undefined;
    if (!el || !target) return;
    el.scrollTo({
      left: target.offsetLeft,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }
  return (
    <div className="relative min-w-0" data-campaign-showcase>
      <div
        ref={rail}
        role="region"
        aria-label={label}
        tabIndex={count > 1 ? 0 : undefined}
        className="relative flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain rounded-[20px] [scrollbar-width:none]"
        onScroll={(event) => {
          const el = event.currentTarget;
          const stride = (el.children[1] as HTMLElement | undefined)?.offsetLeft;
          if (!stride) return;
          setCurrent(
            el.scrollLeft + el.clientWidth >= el.scrollWidth - 2
              ? count - 1
              : Math.max(0, Math.round(el.scrollLeft / stride)),
          );
        }}
      >
        {children}
      </div>
      {count > 1 && (
        <div className="mt-2 flex items-center justify-end gap-1">
          <span
            role="status"
            className="pointer-events-none absolute top-3 left-3 rounded-full bg-zinc-950/75 px-3 py-1.5 text-[13px] font-semibold text-white tabular-nums backdrop-blur-sm"
          >
            {String(current + 1).padStart(2, '0')}{' '}
            <span className="font-normal text-white/85">/ {String(count).padStart(2, '0')}</span>
          </span>
          <button
            type="button"
            aria-label={previous}
            onClick={() => step(-1)}
            disabled={!current}
            className="size-10 rounded-full text-lg transition-colors hover:bg-zinc-100 disabled:opacity-30"
          >
            ←
          </button>
          <button
            type="button"
            aria-label={next}
            onClick={() => step(1)}
            disabled={current === count - 1}
            className="size-10 rounded-full text-lg transition-colors hover:bg-zinc-100 disabled:opacity-30"
          >
            →
          </button>
        </div>
      )}
    </div>
  );
}
