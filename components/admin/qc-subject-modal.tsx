'use client';

import { useRef, type ReactNode } from 'react';

export interface QcSubjectModalProps {
  primary?: boolean;
  labels: {
    triggerCta: string;
    title: string;
    lede: string;
    closeLabel: string;
  };
  children: ReactNode;
}

/**
 * Header / top-warning `<dialog>` launcher on `/admin/prompts/qc` hosting a server-rendered
 * `<OpForm op="prompt.qcSubjectUpsert">` child tree without importing server modules into the
 * client bundle.
 */
export function QcSubjectModal({ primary = false, labels, children }: QcSubjectModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const openModal = () => {
    try {
      dialogRef.current?.showModal();
    } catch {
      // Fallback for non-browser test renders.
    }
  };

  const closeModal = () => {
    dialogRef.current?.close();
  };

  return (
    <>
      <button
        type="button"
        data-qc-subject-modal-trigger
        onClick={openModal}
        data-size="sm"
        className={primary ? 'admin-btn admin-btn-primary' : 'admin-btn'}
      >
        {labels.triggerCta}
      </button>

      <dialog
        ref={dialogRef}
        data-qc-subject-modal
        aria-modal="true"
        onCancel={(event) => {
          event.preventDefault();
          closeModal();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            closeModal();
            return;
          }
          const target = event.target as HTMLElement | null;
          if (target?.closest('[data-qc-subject-close]')) {
            closeModal();
          }
        }}
        className="m-auto max-h-[90dvh] w-[min(560px,94vw)] overflow-y-auto rounded-[16px] border border-[var(--admin-line-strong)] bg-white p-0 text-[var(--admin-ink)] shadow-2xl backdrop:bg-black/60"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--admin-line)] px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-[var(--admin-ink)]">
              {labels.title}
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--admin-muted)]">{labels.lede}</p>
          </div>
          <button
            type="button"
            aria-label={labels.closeLabel}
            onClick={closeModal}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--admin-line-strong)] bg-white text-[15px] text-[var(--admin-ink)] hover:bg-[var(--admin-wash)]"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        {children}
      </dialog>
    </>
  );
}
