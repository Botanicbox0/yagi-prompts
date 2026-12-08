'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import styles from './tokens.module.css';

export interface DrawerProps {
  open: boolean;
  onClose?: () => void;
  side?: 'right' | 'bottom';
  title: string;
  description?: string;
  footer?: ReactNode;
  children: ReactNode;
  closeLabel?: string;
  /** Renders the static drawer frame inline (used in Design System comparison matrices). */
  inlinePreview?: boolean;
  className?: string;
}

/**
 * Canonical TWINGS v2 Drawer primitive (`docs/design/DESIGN_SYSTEM.md` §4).
 * Supports desktop right-side contextual inspector and mobile bottom sheet.
 */
export function Drawer({
  open,
  onClose,
  side = 'right',
  title,
  description,
  footer,
  children,
  closeLabel = '닫기',
  inlinePreview = false,
  className,
}: DrawerProps) {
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
      {side === 'bottom' && <div className={styles.drawerHandle} aria-hidden="true" />}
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
      <div className={styles.modalBody} style={{ flex: 1 }}>
        {children}
      </div>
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
        style={
          side === 'bottom'
            ? { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }
            : { maxWidth: 340, marginLeft: 'auto' }
        }
      >
        {inner}
      </div>
    );
  }

  return (
    <dialog
      ref={ref}
      data-side={side}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClose={() => onClose?.()}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          ref.current?.close();
        }
      }}
      className={[styles.drawerDialog, className].filter(Boolean).join(' ')}
    >
      {inner}
    </dialog>
  );
}
