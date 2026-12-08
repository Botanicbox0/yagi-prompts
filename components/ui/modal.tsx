'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import styles from './tokens.module.css';

export interface ModalProps {
  open: boolean;
  onClose?: () => void;
  title: string;
  description?: string;
  footer?: ReactNode;
  children: ReactNode;
  closeLabel?: string;
  /** Renders the static modal panel inline (used in Design System state comparison matrices). */
  inlinePreview?: boolean;
  className?: string;
}

/**
 * Canonical TWINGS v2 Modal primitive (`docs/design/DESIGN_SYSTEM.md` §4).
 * Uses native `<dialog>` for built-in focus trapping, Esc handling, and scroll containment.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  footer,
  children,
  closeLabel = '닫기',
  inlinePreview = false,
  className,
}: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (inlinePreview) return;
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, inlinePreview]);

  const inner = (
    <>
      <div className={styles.modalHeader}>
        <div>
          <h3 id={titleId} className={styles.modalTitle}>
            {title}
          </h3>
          {description && (
            <p id={descId} className={styles.modalDesc}>
              {description}
            </p>
          )}
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          aria-label={closeLabel}
          onClick={() => onClose?.()}
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <div className={styles.modalBody}>{children}</div>
      {footer && <div className={styles.modalFooter}>{footer}</div>}
    </>
  );

  if (inlinePreview) {
    if (!open) return null;
    return (
      <div
        role="region"
        aria-labelledby={titleId}
        className={[styles.modalSurface, className].filter(Boolean).join(' ')}
      >
        {inner}
      </div>
    );
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClose={() => onClose?.()}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          ref.current?.close();
        }
      }}
      className={[styles.modalDialog, className].filter(Boolean).join(' ')}
    >
      {inner}
    </dialog>
  );
}
