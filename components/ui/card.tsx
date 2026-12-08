import type { HTMLAttributes, ReactNode, Ref } from 'react';
import styles from './tokens.module.css';
import type { VisualForceState } from './button';

export type CardVariant = 'surface' | 'elevated' | 'outlined' | 'media';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  padding?: 'sm' | 'md' | 'lg';
  interactive?: boolean;
  loading?: boolean;
  disabled?: boolean;
  forceState?: VisualForceState;
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

/**
 * Canonical TWINGS v2 Card primitive (`docs/design/DESIGN_SYSTEM.md` §4).
 * Light surface uses subtle contrast; Dark surface uses luminance stepping + 1px hairline + top inset.
 */
export function Card({
  variant = 'surface',
  padding = 'md',
  interactive = false,
  loading = false,
  disabled = false,
  forceState = 'default',
  className,
  children,
  ref,
  ...rest
}: CardProps) {
  return (
    <div
      ref={ref}
      aria-busy={loading || undefined}
      aria-disabled={disabled || undefined}
      data-variant={variant}
      data-padding={variant === 'media' || padding === 'md' ? undefined : padding}
      data-interactive={interactive ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      data-force-state={forceState === 'default' ? undefined : forceState}
      className={[styles.card, className].filter(Boolean).join(' ')}
      {...rest}
    >
      {loading ? (
        <div style={{ display: 'grid', gap: 10, padding: variant === 'media' ? 16 : 0 }}>
          <span className={styles.skeleton} style={{ height: 14, width: '48%' }} />
          <span className={styles.skeleton} style={{ height: 12, width: '88%' }} />
          <span className={styles.skeleton} style={{ height: 12, width: '68%' }} />
        </div>
      ) : (
        children
      )}
    </div>
  );
}
