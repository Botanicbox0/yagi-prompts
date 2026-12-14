'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import s from './duration-slider.module.css';

export interface DurationSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  ticks?: readonly number[];
  label: string;
  formatValue?: (seconds: number) => string;
  onChange: (seconds: number) => void;
  variant?: 'inline' | 'popover';
  tone?: 'auto' | 'light' | 'dark';
  disabled?: boolean;
  initialOpen?: boolean;
  className?: string;
  'data-control'?: string;
  'data-testid'?: string;
}

function clampAndStep(raw: number, min: number, max: number, step: number): number {
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const clamped = Math.min(max, Math.max(min, Number.isFinite(raw) ? raw : min));
  const stepped = min + Math.round((clamped - min) / safeStep) * safeStep;
  return Math.min(max, Math.max(min, stepped));
}

export function buildDefaultDurationTicks(min: number, max: number): number[] {
  if (min >= max) return [min];
  if (min <= 2 && max === 45) return [2, 10, 15, 20, 30, 45];
  if (min === 3 && max === 45) return [3, 10, 15, 20, 30, 45];
  if (min === 4 && max === 15) return [4, 8, 12, 15];
  if (max - min <= 6) {
    return Array.from({ length: max - min + 1 }, (_, i) => min + i);
  }
  const span = max - min;
  const candidateStep = span <= 20 ? 5 : span <= 50 ? 10 : 15;
  const out = new Set<number>([min]);
  const firstMult = Math.ceil((min + 1) / candidateStep) * candidateStep;
  for (let t = firstMult; t < max; t += candidateStep) {
    if (t - min >= 2 && max - t >= 2) out.add(t);
  }
  out.add(max);
  return [...out].sort((a, b) => a - b);
}

/**
 * Canonical TWINGS v2.4 DurationSlider primitive (`docs/design/DESIGN_SYSTEM.md` §4).
 * Scrubbable pill track with milestone dots, clickable ticks, keyboard slider support,
 * and optional compact popover chip trigger.
 */
export function DurationSlider({
  value,
  min,
  max,
  step = 1,
  ticks,
  label,
  formatValue,
  onChange,
  variant = 'inline',
  tone = 'auto',
  disabled = false,
  initialOpen = false,
  className,
  'data-control': dataControl,
  'data-testid': dataTestId,
}: DurationSliderProps) {
  const safeMin = Math.min(min, max);
  const safeMax = Math.max(min, max);
  const current = clampAndStep(value, safeMin, safeMax, step);
  const formatted = formatValue ? formatValue(current) : `${current}s`;
  const [open, setOpen] = useState(initialOpen);
  const [dragging, setDragging] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const labelId = useId();

  const resolvedTicks = useMemo(() => {
    const raw = ticks && ticks.length > 0 ? ticks : buildDefaultDurationTicks(safeMin, safeMax);
    const dedup = new Set<number>();
    for (const t of raw) {
      if (Number.isFinite(t) && t >= safeMin && t <= safeMax) {
        dedup.add(clampAndStep(t, safeMin, safeMax, step));
      }
    }
    if (dedup.size === 0) dedup.add(safeMin);
    return [...dedup].sort((a, b) => a - b);
  }, [ticks, safeMin, safeMax, step]);

  const span = Math.max(1, safeMax - safeMin);
  const pctOf = useCallback(
    (n: number) => Math.max(0, Math.min(100, ((n - safeMin) / span) * 100)),
    [safeMin, span],
  );
  const fillPct = pctOf(current);

  const emit = useCallback(
    (next: number) => {
      if (disabled) return;
      const clamped = clampAndStep(next, safeMin, safeMax, step);
      if (clamped !== current) onChange(clamped);
    },
    [disabled, safeMin, safeMax, step, current, onChange],
  );

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      emit(safeMin + ratio * span);
    },
    [emit, safeMin, span],
  );

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    updateFromClientX(event.clientX);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging || disabled) return;
    updateFromClientX(event.clientX);
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture may already be released.
    }
  };

  const handleTrackKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        event.preventDefault();
        emit(current - step);
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        event.preventDefault();
        emit(current + step);
        break;
      case 'PageDown':
        event.preventDefault();
        emit(current - step * 5);
        break;
      case 'PageUp':
        event.preventDefault();
        emit(current + step * 5);
        break;
      case 'Home':
        event.preventDefault();
        emit(safeMin);
        break;
      case 'End':
        event.preventDefault();
        emit(safeMax);
        break;
      default:
        break;
    }
  };

  useEffect(() => {
    if (variant !== 'popover' || !open) return;
    const onDocPointerDown = (event: globalThis.PointerEvent) => {
      if (wrapRef.current && event.target instanceof Node && !wrapRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const onDocKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        const focusTrigger = () => btnRef.current?.focus({ preventScroll: true });
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focusTrigger);
        else focusTrigger();
      }
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    document.addEventListener('keydown', onDocKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown);
      document.removeEventListener('keydown', onDocKeyDown);
    };
  }, [variant, open]);

  const sliderBody = (
    <div className={s.inlineBody}>
      <div className={s.header}>
        <span id={labelId} className={s.label}>
          {label}
        </span>
        <span className={s.readout} data-duration-readout>
          {formatted}
        </span>
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-labelledby={labelId}
        aria-valuemin={safeMin}
        aria-valuemax={safeMax}
        aria-valuenow={current}
        aria-valuetext={formatted}
        aria-disabled={disabled ? 'true' : undefined}
        data-duration-track
        data-dragging={dragging ? 'true' : undefined}
        className={s.track}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleTrackKeyDown}
      >
        <div className={s.fill} style={{ width: `${fillPct}%` }}>
          <span className={s.scrubberBar} aria-hidden="true" />
        </div>
        {resolvedTicks.map((tick) => {
          const tickPct = pctOf(tick);
          if (tickPct <= 3 || tickPct >= 97) return null;
          return (
            <span
              key={tick}
              className={s.dot}
              data-passed={tick <= current ? 'true' : 'false'}
              style={{ left: `${tickPct}%` }}
              aria-hidden="true"
            />
          );
        })}
      </div>

      <div className={s.ticks} role="group" aria-label={label}>
        {resolvedTicks.map((tick) => (
          <button
            key={tick}
            type="button"
            disabled={disabled}
            data-duration-tick={tick}
            data-active={tick === current ? 'true' : 'false'}
            aria-pressed={tick === current}
            className={s.tickBtn}
            onClick={() => emit(tick)}
          >
            {tick}
          </button>
        ))}
      </div>
    </div>
  );

  if (variant === 'inline') {
    return (
      <div
        ref={wrapRef}
        className={[s.wrapper, className].filter(Boolean).join(' ')}
        data-duration-slider=""
        data-variant="inline"
        data-tone={tone}
        data-control={dataControl}
        data-testid={dataTestId}
      >
        {sliderBody}
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      className={[s.wrapper, className].filter(Boolean).join(' ')}
      data-duration-slider=""
      data-variant="popover"
      data-tone={tone}
      data-control={dataControl}
      data-mono=""
      data-testid={dataTestId}
      onBlur={(event) => {
        if (open && event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
        }
      }}
    >
      <button
        ref={btnRef}
        type="button"
        className={s.chipTrigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`${label}: ${formatted}`}
        disabled={disabled}
        data-duration-chip-trigger
        onClick={() => setOpen((cur) => !cur)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 4.75V8L10.25 9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className={s.chipValue}>{formatted}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
          <path d="M2.5 3.75L5 6.25L7.5 3.75" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={label}
          data-duration-popover=""
          className={s.popoverPanel}
        >
          {sliderBody}
        </div>
      )}
    </div>
  );
}
