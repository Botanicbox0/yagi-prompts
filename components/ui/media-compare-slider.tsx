'use client';

import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import styles from './tokens.module.css';

export interface MediaCompareSliderProps {
  beforeSrc: string;
  afterSrc: string;
  beforeAlt?: string;
  afterAlt?: string;
  beforeLabel?: string;
  afterLabel?: string;
  aspectRatio?: string;
  initialPosition?: number;
  className?: string;
}

/**
 * Canonical TWINGS v2.1 Before/After Comparison Slider (`docs/design/DESIGN_SYSTEM.md` §4).
 * Uses hardware-friendly `clip-path: inset(...)` with pointer capture dragging and full keyboard support.
 */
export function MediaCompareSlider({
  beforeSrc,
  afterSrc,
  beforeAlt = 'Before comparison frame',
  afterAlt = 'After comparison frame',
  beforeLabel = 'Before',
  afterLabel = 'After',
  aspectRatio = '16 / 9',
  initialPosition = 50,
  className,
}: MediaCompareSliderProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(() => Math.max(5, Math.min(95, initialPosition)));
  const [dragging, setDragging] = useState(false);

  const updateFromClientX = useCallback((clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.max(4, Math.min(96, Math.round(pct * 10) / 10)));
  }, []);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    updateFromClientX(event.clientX);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientX(event.clientX);
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore if pointer capture already ended.
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setPosition((p) => Math.max(4, p - 5));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setPosition((p) => Math.min(96, p + 5));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setPosition(10);
    } else if (event.key === 'End') {
      event.preventDefault();
      setPosition(90);
    }
  };

  const rounded = Math.round(position);

  return (
    <div
      ref={stageRef}
      role="slider"
      tabIndex={0}
      aria-label={`${beforeLabel} / ${afterLabel}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={rounded}
      data-compare-slider
      data-compare-position={rounded}
      data-dragging={dragging ? 'true' : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
      className={[styles.compareStage, className].filter(Boolean).join(' ')}
      style={{ aspectRatio }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={afterSrc} alt={afterAlt} draggable={false} className={styles.compareImg} />

      {/* Clipped Before overlay */}
      <div
        className={styles.compareClipLayer}
        style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={beforeSrc} alt={beforeAlt} draggable={false} className={styles.compareImg} />
      </div>

      <span className={styles.compareLabel} data-side="left">
        {beforeLabel}
      </span>
      <span className={styles.compareLabel} data-side="right">
        {afterLabel} · {rounded}%
      </span>

      <div
        className={styles.compareDivider}
        style={{ left: `${position}%` }}
        aria-hidden="true"
      >
        <div className={styles.compareHandle} data-compare-handle>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M5.5 4.5L2.5 8l3 3.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M10.5 4.5L13.5 8l-3 3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </div>
    </div>
  );
}
