import type { HTMLAttributes, ReactNode } from 'react';
import styles from './tokens.module.css';

export type BadgeVariant = 'neutral' | 'media' | 'accent-soft' | 'success' | 'warning' | 'danger';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  size?: 'sm' | 'md';
  dot?: boolean;
  children: ReactNode;
}

/**
 * Canonical TWINGS v2 Badge primitive (`docs/design/DESIGN_SYSTEM.md` §4).
 * Uses `tabular-nums` and low-chroma editorial tones; `media` applies dark-glass backdrop blur.
 */
export function Badge({
  variant = 'neutral',
  size = 'md',
  dot = false,
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      data-variant={variant}
      data-size={size === 'md' ? undefined : size}
      className={[styles.badge, className].filter(Boolean).join(' ')}
      {...rest}
    >
      {dot && <span className={styles.badgeDot} aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}
