'use client';

import { useId, type InputHTMLAttributes, type Ref, type TextareaHTMLAttributes } from 'react';
import styles from './tokens.module.css';
import type { VisualForceState } from './button';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  helperText?: string;
  error?: string;
  loading?: boolean;
  forceState?: VisualForceState;
  ref?: Ref<HTMLInputElement>;
}

/**
 * Canonical TWINGS v2 Input primitive (`docs/design/DESIGN_SYSTEM.md` §4).
 * Requires an explicit visible label and binds helper/error messages via `aria-describedby`.
 */
export function Input({
  label,
  helperText,
  error,
  loading = false,
  disabled = false,
  forceState = 'default',
  className,
  id,
  ref,
  ...rest
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const descId = error ? `${inputId}-err` : helperText ? `${inputId}-help` : undefined;

  return (
    <div className={styles.fieldWrap}>
      <label htmlFor={inputId} className={styles.fieldLabel}>
        {label}
      </label>
      {loading ? (
        <span
          aria-busy="true"
          aria-label={label}
          className={styles.skeleton}
          style={{ height: 'var(--ds-ctrl-md)', width: '100%' }}
        />
      ) : (
        <input
          ref={ref}
          id={inputId}
          disabled={disabled}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={descId}
          data-force-state={forceState === 'default' ? undefined : forceState}
          className={[styles.input, className].filter(Boolean).join(' ')}
          {...rest}
        />
      )}
      {error ? (
        <span id={descId} role="alert" className={styles.fieldError}>
          {error}
        </span>
      ) : helperText ? (
        <span id={descId} className={styles.fieldHelper}>
          {helperText}
        </span>
      ) : null}
    </div>
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  helperText?: string;
  error?: string;
  loading?: boolean;
  forceState?: VisualForceState;
  ref?: Ref<HTMLTextAreaElement>;
}

export function Textarea({
  label,
  helperText,
  error,
  loading = false,
  disabled = false,
  forceState = 'default',
  className,
  id,
  ref,
  ...rest
}: TextareaProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const descId = error ? `${inputId}-err` : helperText ? `${inputId}-help` : undefined;

  return (
    <div className={styles.fieldWrap}>
      <label htmlFor={inputId} className={styles.fieldLabel}>
        {label}
      </label>
      {loading ? (
        <span
          aria-busy="true"
          aria-label={label}
          className={styles.skeleton}
          style={{ height: '92px', width: '100%' }}
        />
      ) : (
        <textarea
          ref={ref}
          id={inputId}
          disabled={disabled}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={descId}
          data-force-state={forceState === 'default' ? undefined : forceState}
          className={[styles.textarea, className].filter(Boolean).join(' ')}
          {...rest}
        />
      )}
      {error ? (
        <span id={descId} role="alert" className={styles.fieldError}>
          {error}
        </span>
      ) : helperText ? (
        <span id={descId} className={styles.fieldHelper}>
          {helperText}
        </span>
      ) : null}
    </div>
  );
}
