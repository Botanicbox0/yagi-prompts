'use client';

import { useEffect, useRef, useState } from 'react';
import { QcExternalImportPanel } from '@/components/admin/qc-external-import';
import { QcTestRunner, type QcTestRunnerProps } from '@/components/admin/qc-test-runner';
import { ADMIN_PROMPTS_PATH } from '@/lib/prompts/links';

export interface QcBoardActionsProps {
  navPromptsLabel: string;
  runnerProps: QcTestRunnerProps;
}

/**
 * Header CTA buttons (`+ 새 QC 테스트`, `외부·채팅 QC 결과 등록`, `프롬프트 목록`) paired with
 * two native `<dialog>` modals. Keeping `<dialog>` mounted with `QcTestRunner` and
 * `QcExternalImportPanel` inside keeps closed `/admin/prompts/qc` uncluttered while opening
 * seamlessly when clicked or when `?test=<slug>` arrives.
 */
export function QcBoardActions({ navPromptsLabel, runnerProps }: QcBoardActionsProps) {
  const hasInitialMatch = Boolean(
    runnerProps.initialSlug &&
      runnerProps.templates.some((t) => t.slug === runnerProps.initialSlug),
  );
  const [runnerOpen, setRunnerOpen] = useState(hasInitialMatch);
  const [importOpen, setImportOpen] = useState(false);

  const runnerDialogRef = useRef<HTMLDialogElement | null>(null);
  const importDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    if (hasInitialMatch) {
      setRunnerOpen(true);
    }
  }, [hasInitialMatch, runnerProps.initialSlug]);

  useEffect(() => {
    const dialog = runnerDialogRef.current;
    if (!dialog) return;
    if (runnerOpen && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
    } else if (!runnerOpen && dialog.open) {
      dialog.close();
    }
  }, [runnerOpen]);

  useEffect(() => {
    const dialog = importDialogRef.current;
    if (!dialog) return;
    if (importOpen && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
    } else if (!importOpen && dialog.open) {
      dialog.close();
    }
  }, [importOpen]);

  const { copy } = runnerProps;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <a href={ADMIN_PROMPTS_PATH} className="admin-btn">
          {navPromptsLabel}
        </a>
        <button
          type="button"
          data-qc-import-open
          onClick={() => setImportOpen(true)}
          className="admin-btn"
        >
          {copy.importToggleOpen}
        </button>
        <button
          type="button"
          data-qc-runner-open
          onClick={() => setRunnerOpen(true)}
          className="admin-btn admin-btn-primary"
        >
          {copy.runnerToggleOpen}
        </button>
      </div>

      <dialog
        ref={runnerDialogRef}
        aria-label={copy.runnerTitle}
        onClose={() => setRunnerOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            runnerDialogRef.current?.close();
          }
        }}
        className="m-auto max-h-[90dvh] w-[min(1040px,94vw)] overflow-y-auto rounded-[18px] border border-[var(--admin-line-strong)] bg-white p-0 text-[var(--admin-ink)] shadow-2xl backdrop:bg-black/60"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--admin-line)] bg-white px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">{copy.runnerTitle}</h2>
            <p className="mt-0.5 text-[12px] text-[var(--admin-muted)]">{copy.runnerLede}</p>
          </div>
          <button
            type="button"
            aria-label={copy.runnerToggleClose}
            onClick={() => runnerDialogRef.current?.close()}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--admin-line-strong)] bg-white text-[18px] text-[var(--admin-ink)] hover:bg-[var(--admin-wash)]"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className="p-5">
          <QcTestRunner {...runnerProps} embeddedInDialog externalOpen={runnerOpen} />
        </div>
      </dialog>

      <dialog
        ref={importDialogRef}
        aria-label={copy.importTitle}
        onClose={() => setImportOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            importDialogRef.current?.close();
          }
        }}
        className="m-auto max-h-[90dvh] w-[min(920px,94vw)] overflow-y-auto rounded-[18px] border border-[var(--admin-line-strong)] bg-white p-0 text-[var(--admin-ink)] shadow-2xl backdrop:bg-black/60"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--admin-line)] bg-white px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">{copy.importTitle}</h2>
            <p className="mt-0.5 text-[12px] text-[var(--admin-muted)]">{copy.importLede}</p>
          </div>
          <button
            type="button"
            aria-label={copy.importToggleClose}
            onClick={() => importDialogRef.current?.close()}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--admin-line-strong)] bg-white text-[18px] text-[var(--admin-ink)] hover:bg-[var(--admin-wash)]"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className="p-5">
          <QcExternalImportPanel
            templates={runnerProps.templates}
            locale={runnerProps.locale}
            statusLabels={runnerProps.statusLabels}
            copy={runnerProps.copy}
            embeddedInDialog
            externalOpen={importOpen}
          />
        </div>
      </dialog>
    </>
  );
}
