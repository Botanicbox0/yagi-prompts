"use client";
/**
 * Spine-only delete triggers and confirmations inside `HubDetail` and tile menus.
 * Kept separate from `asset-hub.tsx` and `asset-hub-tile.tsx` so shared files add zero hooks.
 */
import { useId, useState } from "react";
import type { StudioAssetView, StudioDone, StudioOutputView } from "@/lib/brand-studio/contracts";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { isFailure, type ApiResult, type StudioApi } from "../api";
import type { HubEntry } from "../asset-hub-model";
import s from "../asset-hub.module.css";
import type { StudioCopy } from "../copy";
import { useBackdropClose, useModal } from "../modal";
import sp from "./asset-hub-spine.module.css";
import { planResultDelete, resultDeleteErrorMessage } from "./model";

export interface SpineResultDeleteProps {
  output: Pick<StudioOutputView, "id" | "savedAssetId">;
  assets?: readonly Pick<StudioAssetView, "id" | "sourceOutputId">[] | null;
  api: StudioApi;
  studioCopy: StudioCopy;
  spineCopy: Dictionary["studioLibrary"]["hub"]["spine"];
  onDeleted(savedCopyId?: string): void;
  /** Deterministic override for SSR markup tests. */
  initialConfirming?: boolean;
}

export function SpineResultDelete({
  output,
  assets,
  api,
  studioCopy,
  spineCopy,
  onDeleted,
  initialConfirming = false,
}: SpineResultDeleteProps) {
  const [confirming, setConfirming] = useState(initialConfirming);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plan = planResultDelete(output, assets);

  const confirmDelete = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = plan.withSavedCopy
        ? await api.deleteResultWithSavedCopy(plan.outputId)
        : await api.call("output.delete", { organizationId: api.organizationId, outputId: plan.outputId });
      if (isFailure(res)) {
        setError(resultDeleteErrorMessage(res.code, studioCopy));
        return;
      }
      onDeleted(res.savedCopyId);
    } catch {
      setError(resultDeleteErrorMessage("failed", studioCopy));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={sp.resultDeleteWrap}>
      {!confirming ? (
        <button
          type="button"
          className={sp.resultDeleteBtn}
          onClick={() => {
            setError(null);
            setConfirming(true);
          }}
          data-asset-hub-result-delete=""
        >
          {studioCopy.viewer.delete}
        </button>
      ) : (
        <div
          className={sp.resultDeleteConfirm}
          role="group"
          aria-label={studioCopy.viewer.delete}
          data-asset-hub-result-delete-confirm=""
        >
          <p className={sp.resultDeleteLead}>{studioCopy.viewer.deleteConfirm}</p>
          {plan.showDeleteBothLine && (
            <p className={sp.resultDeleteExtra} data-asset-hub-delete-both="">
              {spineCopy.deleteBoth}
            </p>
          )}
          {error && (
            <p className={sp.resultDeleteError} role="alert" data-asset-hub-result-delete-error="">
              {error}
            </p>
          )}
          <div className={sp.resultDeleteActions}>
            <button
              type="button"
              className={s.quietBtn}
              disabled={busy}
              onClick={() => {
                setError(null);
                setConfirming(false);
              }}
              data-asset-hub-result-delete-cancel=""
            >
              {studioCopy.viewer.cancel}
            </button>
            <button
              type="button"
              className={sp.resultDeleteConfirmBtn}
              disabled={busy}
              onClick={() => void confirmDelete()}
              data-asset-hub-result-delete-yes=""
            >
              {studioCopy.viewer.delete}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface SpineAssetDeleteProps {
  asset: Pick<StudioAssetView, "id">;
  libraryCopy: Dictionary["studioLibrary"];
  spineCopy: Dictionary["studioLibrary"]["hub"]["spine"];
  onDeleteAsset(assetId: string): Promise<ApiResult<StudioDone>>;
  onDeleted(): void;
  initialConfirming?: boolean;
}

export function SpineAssetDelete({
  asset,
  libraryCopy,
  spineCopy,
  onDeleteAsset,
  onDeleted,
  initialConfirming = false,
}: SpineAssetDeleteProps) {
  const [confirming, setConfirming] = useState(initialConfirming);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const u = libraryCopy.uploads;

  const confirmDelete = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await onDeleteAsset(asset.id);
      if (isFailure(res)) {
        setError(res.code === "conflict" ? spineCopy.deleteAssetConflict : libraryCopy.errors.failed);
        return;
      }
      onDeleted();
    } catch {
      setError(libraryCopy.errors.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={sp.resultDeleteWrap}>
      {!confirming ? (
        <button
          type="button"
          className={sp.resultDeleteBtn}
          onClick={() => {
            setError(null);
            setConfirming(true);
          }}
          data-asset-hub-asset-delete=""
        >
          {u.delete}
        </button>
      ) : (
        <div
          className={sp.resultDeleteConfirm}
          role="group"
          aria-label={u.delete}
          data-asset-hub-asset-delete-confirm=""
        >
          <p className={sp.resultDeleteLead}>{u.deleteConfirm}</p>
          {error && (
            <p className={sp.resultDeleteError} role="alert" data-asset-hub-asset-delete-error="">
              {error}
            </p>
          )}
          <div className={sp.resultDeleteActions}>
            <button
              type="button"
              className={s.quietBtn}
              disabled={busy}
              onClick={() => {
                setError(null);
                setConfirming(false);
              }}
              data-asset-hub-asset-delete-cancel=""
            >
              {u.cancel}
            </button>
            <button
              type="button"
              className={sp.resultDeleteConfirmBtn}
              disabled={busy}
              onClick={() => void confirmDelete()}
              data-asset-hub-asset-delete-yes=""
            >
              {u.deleteYes}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface SpineSingleDeleteDialogProps {
  entry: HubEntry;
  assets?: readonly Pick<StudioAssetView, "id" | "sourceOutputId">[] | null;
  api: StudioApi;
  studioCopy: StudioCopy;
  libraryCopy: Dictionary["studioLibrary"];
  spineCopy: Dictionary["studioLibrary"]["hub"]["spine"];
  onDeleteAsset(assetId: string): Promise<ApiResult<StudioDone>>;
  onDeleted(kind: "delete" | "result_delete"): void;
  onClose(): void;
  returnFocus?(): HTMLElement | null;
}

/** Confirmation dialog when `지우기` is chosen directly from a tile menu. */
export function SpineSingleDeleteDialog({
  entry,
  assets,
  api,
  studioCopy,
  libraryCopy,
  spineCopy,
  onDeleteAsset,
  onDeleted,
  onClose,
  returnFocus,
}: SpineSingleDeleteDialogProps) {
  const ref = useModal({ returnFocus });
  const backdrop = useBackdropClose(onClose);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const outputPlan = entry.output ? planResultDelete(entry.output, assets) : null;
  const isOutput = Boolean(outputPlan);
  const heading = isOutput ? studioCopy.viewer.deleteConfirm : spineCopy.deleteOneTitle;
  const lead = isOutput ? (outputPlan?.showDeleteBothLine ? spineCopy.deleteBoth : "") : libraryCopy.uploads.deleteConfirm;
  const confirmLabel = isOutput ? studioCopy.viewer.delete : libraryCopy.uploads.deleteYes;

  const submitDelete = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (outputPlan) {
        const res = outputPlan.withSavedCopy
          ? await api.deleteResultWithSavedCopy(outputPlan.outputId)
          : await api.call("output.delete", { organizationId: api.organizationId, outputId: outputPlan.outputId });
        if (isFailure(res)) {
          setError(resultDeleteErrorMessage(res.code, studioCopy));
          return;
        }
        onDeleted("result_delete");
        return;
      }
      if (entry.asset) {
        const res = await onDeleteAsset(entry.asset.id);
        if (isFailure(res)) {
          setError(res.code === "conflict" ? spineCopy.deleteAssetConflict : libraryCopy.errors.failed);
          return;
        }
        onDeleted("delete");
      }
    } catch {
      setError(isOutput ? resultDeleteErrorMessage("failed", studioCopy) : libraryCopy.errors.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      className="bsr-dialog"
      aria-labelledby={titleId}
      data-asset-hub-single-delete=""
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      {...backdrop}
    >
      <div className="bsr-dialog-body">
        <h2 id={titleId}>{heading}</h2>
        {lead && <p className={sp.resultDeleteExtra}>{lead}</p>}
        {error && (
          <p className={sp.resultDeleteError} role="alert" data-asset-hub-single-delete-error="">
            {error}
          </p>
        )}
        <div className="bsr-row bsr-dialog-actions">
          <button type="button" className="bsr-btn" data-variant="ghost" disabled={busy} onClick={onClose} data-asset-hub-single-delete-cancel="">
            {libraryCopy.uploads.cancel}
          </button>
          <button
            type="button"
            className="bsr-btn"
            data-variant="soft"
            data-tone="danger"
            disabled={busy}
            onClick={() => void submitDelete()}
            data-asset-hub-single-delete-yes=""
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
