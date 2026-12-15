'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { QcExternalImportPanel } from '@/components/admin/qc-external-import';
import { QcTestRunner, type QcTestRunnerProps } from '@/components/admin/qc-test-runner';
import { interpolate } from '@/lib/i18n/format';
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
        <a href={`${ADMIN_PROMPTS_PATH}/new`} data-qc-new-template className="admin-btn">
          + 템플릿 올리기
        </a>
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

export interface QcDeleteFailedRunButtonProps {
  renderId: string;
  labels: {
    deleteLabel: string;
    deletingLabel: string;
    confirm: string;
    error: string;
  };
}

/** Explicit single-item delete trigger rendered only on expanded `status === 'failed'` QC cards. */
export function QcDeleteFailedRunButton({ renderId, labels }: QcDeleteFailedRunButtonProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (busy) return;
    if (typeof window !== 'undefined' && !window.confirm(labels.confirm)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/prompts/qc/run?id=${encodeURIComponent(renderId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        setError(labels.error);
        return;
      }
      router.refresh();
    } catch {
      setError(labels.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        data-qc-delete-run={renderId}
        data-size="sm"
        disabled={busy}
        onClick={handleDelete}
        className="admin-btn admin-text-danger hover:border-[var(--op-danger-ink)] hover:bg-[var(--op-danger-bg)]"
      >
        {busy ? labels.deletingLabel : labels.deleteLabel}
      </button>
      {error ? (
        <span role="alert" className="admin-text-danger text-[11px]">
          {error}
        </span>
      ) : null}
    </span>
  );
}

export interface QcPurgeFailedButtonProps {
  renderIds: string[];
  labels: {
    purgeLabel: string;
    purgingLabel: string;
    confirm: string;
    error: string;
  };
}

/** Bulk-cleanup trigger shown alongside `?failed=1` toggle when failed internal runs are expanded. */
export function QcPurgeFailedButton({ renderIds, labels }: QcPurgeFailedButtonProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePurge = async () => {
    if (busy || renderIds.length === 0) return;
    const message = interpolate(labels.confirm, { count: renderIds.length });
    if (typeof window !== 'undefined' && !window.confirm(message)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/prompts/qc/run', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'purge', renderIds }),
      });
      if (!res.ok) {
        setError(labels.error);
        return;
      }
      router.refresh();
    } catch {
      setError(labels.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        data-qc-purge-failed
        data-size="sm"
        disabled={busy || renderIds.length === 0}
        onClick={handlePurge}
        className="admin-btn admin-text-danger hover:border-[var(--op-danger-ink)] hover:bg-[var(--op-danger-bg)]"
      >
        {busy
          ? labels.purgingLabel
          : interpolate(labels.purgeLabel, { count: renderIds.length })}
      </button>
      {error ? (
        <span role="alert" className="admin-text-danger text-[11.5px]">
          {error}
        </span>
      ) : null}
    </span>
  );
}
