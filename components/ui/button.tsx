import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import styles from './tokens.module.css';

export type ButtonVariant = 'magic' | 'primary' | 'secondary' | 'ghost' | 'destructive';
export type ButtonSize = 'sm' | 'md' | 'lg';
export type VisualForceState = 'default' | 'hover' | 'active';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  forceState?: VisualForceState;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * Canonical TWINGS v2.1 Button primitive (`docs/design/DESIGN_SYSTEM.md` §4).
 * - `magic`: Magnific Pink (#FF58AE) + Rich Ink (#09090B) strictly reserved for core AI creation / checkout.
 * - `primary`: High-contrast Monochrome Solid (#09090B Light / #EFEFF1 Dark) for standard confirm/apply/save actions.
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  disabled = false,
  forceState = 'default',
  className,
  children,
  type = 'button',
  ref,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;
  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      data-variant={variant}
      data-size={size}
      data-loading={loading ? 'true' : undefined}
      data-force-state={forceState === 'default' ? undefined : forceState}
      className={[styles.btn, className].filter(Boolean).join(' ')}
      {...rest}
    >
      {loading && <span className={styles.spinner} aria-hidden="true" />}
      <span>{children}</span>
    </button>
  );
}
