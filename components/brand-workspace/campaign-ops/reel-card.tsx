'use client';

import { useEffect, useRef, useState } from 'react';
import s from './campaign-ops.module.css';

export interface ReelCardProps {
  poster: string;
  video?: string;
  alt: string;
  ratio?: '4 / 5' | '16 / 9';
  portrait?: boolean;
  label?: string;
  autoPlay?: boolean;
  eager?: boolean;
  playLabel?: string;
  pauseLabel?: string;
  className?: string;
}

export function ReelCard({
  poster,
  video,
  alt,
  ratio = '4 / 5',
  portrait = true,
  label,
  autoPlay = false,
  eager = false,
  playLabel = 'Play preview',
  pauseLabel = 'Pause preview',
  className,
}: ReelCardProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [progress, setProgress] = useState(0);
  const active = Boolean(video) && (pinned || hovered);

  useEffect(() => {
    if (!video || !autoPlay) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    setPinned(true);
  }, [autoPlay, video]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !video) return;
    if (active) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [active, video]);

  const togglePlayback = () => {
    if (!video) return;
    if (active) {
      setPinned(false);
      setHovered(false);
    } else {
      setPinned(true);
    }
  };

  return (
    <div
      className={`${s.reelFrame} ${portrait ? s.reelPortrait : ''} ${ratio === '16 / 9' ? s.reelWide : ''} ${video ? s.reelFrameInteractive : ''} ${className ?? ''}`}
      onMouseEnter={video ? () => setHovered(true) : undefined}
      onMouseLeave={video ? () => setHovered(false) : undefined}
      onClick={video ? togglePlayback : undefined}
      data-reel-card=""
      data-reel-playing={active ? 'true' : 'false'}
    >
      <img
        src={poster}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className={s.reelPoster}
      />
      {video ? (
        <video
          ref={videoRef}
          src={video}
          poster={poster}
          muted
          loop
          playsInline
          preload={active ? 'metadata' : 'none'}
          aria-hidden="true"
          className={`${s.reelVideo} ${active ? s.reelVideoVisible : ''}`}
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            if (el.duration > 0) {
              setProgress(Math.min(100, Math.round((el.currentTime / el.duration) * 100)));
            }
          }}
        />
      ) : null}
      {video ? (
        <button
          type="button"
          className={s.reelPlayChip}
          aria-pressed={pinned}
          aria-label={active ? pauseLabel : playLabel}
          data-reel-play-chip=""
          onClick={(e) => {
            e.stopPropagation();
            togglePlayback();
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            {active ? (
              <path d="M5 3.5h2.2v9H5v-9Zm3.8 0H11v9H8.8v-9Z" />
            ) : (
              <path d="M5.5 3.6v8.8l7-4.4-7-4.4Z" />
            )}
          </svg>
        </button>
      ) : null}
      {label ? <span className={s.reelBadge}>{label}</span> : null}
      {video && active ? (
        <span className={s.reelProgress} aria-hidden="true">
          <span className={s.reelProgressFill} style={{ width: `${progress}%` }} />
        </span>
      ) : null}
    </div>
  );
}
