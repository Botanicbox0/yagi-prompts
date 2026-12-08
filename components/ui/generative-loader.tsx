'use client';

import styles from './tokens.module.css';

export interface GenerativeLoaderProps {
  thumbnailSrc: string;
  thumbnailAlt?: string;
  aspectRatio?: string;
  stages?: ReadonlyArray<string>;
  activeStage?: number;
  etaLabel?: string;
  reducedMotion?: boolean;
  className?: string;
}

const DEFAULT_STAGES: readonly string[] = ['얼굴 매핑', '장면 합성', '영상 렌더링'];

/**
 * Canonical TWINGS v2.1 Generative Wait UI (`docs/design/DESIGN_SYSTEM.md` §4).
 * Replaces flat grey placeholders with source-thumbnail Latent Blur, a directional light scan shimmer,
 * and progressive generation stage telemetry.
 */
export function GenerativeLoader({
  thumbnailSrc,
  thumbnailAlt = 'Generative preview blur backdrop',
  aspectRatio = '4 / 5',
  stages = DEFAULT_STAGES,
  activeStage = 0,
  etaLabel = '약 18초',
  reducedMotion = false,
  className,
}: GenerativeLoaderProps) {
  const safeIdx = Math.max(0, Math.min(stages.length - 1, activeStage));
  const currentLabel = stages[safeIdx] ?? stages[0] ?? '렌더링 중';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={currentLabel}
      data-reduced-motion={reducedMotion ? 'true' : undefined}
      className={[styles.genLoader, className].filter(Boolean).join(' ')}
      style={{ aspectRatio }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={thumbnailSrc}
        alt={thumbnailAlt}
        className={styles.genLoaderImg}
      />
      <div className={styles.genLoaderScan} aria-hidden="true" />
      <div className={styles.genLoaderShade} aria-hidden="true" />

      <div className={styles.genLoaderMeta}>
        <div className={styles.genLoaderStageRow}>
          <span className={styles.genLoaderDot} aria-hidden="true" />
          <span className={styles.genLoaderStageLabel}>{currentLabel}</span>
          {etaLabel && <span className={styles.genLoaderEta}>{etaLabel}</span>}
        </div>
        <div className={styles.genLoaderSteps} aria-hidden="true">
          {stages.map((label, idx) => (
            <span
              key={label}
              className={styles.genLoaderStepBar}
              data-step-state={
                idx < safeIdx ? 'done' : idx === safeIdx ? 'active' : 'pending'
              }
            />
          ))}
        </div>
      </div>
    </div>
  );
}
