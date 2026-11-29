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
  className,
}: ReelCardProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!video || !autoPlay) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    setActive(true);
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

  return (
    <div
      className={`${s.reelFrame} ${portrait ? s.reelPortrait : ''} ${ratio === '16 / 9' ? s.reelWide : ''} ${className ?? ''}`}
      onMouseEnter={video ? () => setActive(true) : undefined}
      onMouseLeave={video && !autoPlay ? () => setActive(false) : undefined}
      onFocus={video ? () => setActive(true) : undefined}
      onBlur={video && !autoPlay ? () => setActive(false) : undefined}
      data-reel-card=""
    >
      <img
        src={poster}
        alt={alt}
        loading="lazy"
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
        />
      ) : null}
      {video && !active ? (
        <span className={s.reelPlayChip} aria-hidden="true" data-reel-play-chip="">
          <svg viewBox="0 0 16 16">
            <path d="M5.5 3.6v8.8l7-4.4-7-4.4Z" />
          </svg>
        </span>
      ) : null}
      {label ? <span className={s.reelBadge}>{label}</span> : null}
    </div>
  );
}
