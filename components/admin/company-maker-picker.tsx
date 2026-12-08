'use client';

import { useState, type KeyboardEvent } from 'react';
import { interpolate } from '@/lib/i18n/format';
import {
  COMPANY_MAKER_DISPLAY_NAME_MAX,
  COMPANY_MAKER_HEADLINE_MAX,
  suggestCompanyMakerHandle,
  type CompanyMakerOption,
} from '@/lib/makers/company-handle';
import type { Dictionary } from '@/lib/i18n/dictionaries';

export type CompanyMakerPickerLabels = Dictionary['admin']['companyMakerManager'];

const INPUT_CLS =
  'admin-input w-full border border-hairline bg-transparent px-3 py-2 text-[13.5px] outline-none focus:border-accent';
const LABEL_CLS = 'admin-field-label block text-[12px] font-semibold';
const BTN_CLS =
  'admin-btn border border-hairline px-3 py-1.5 text-[12px] font-medium hover:border-accent hover:text-accent';
const BTN_PRIMARY_CLS =
  'admin-btn admin-btn-primary border border-accent bg-accent px-3.5 py-1.5 text-[12px] font-medium text-white disabled:opacity-50';

function translateApiError(
  code: string | undefined,
  labels: CompanyMakerPickerLabels,
): string {
  switch (code) {
    case 'invalid_name':
      return labels.errInvalidName;
    case 'invalid_handle':
      return labels.errInvalidHandle;
    case 'reserved_handle':
      return labels.errReservedHandle;
    case 'handle_taken':
      return labels.errHandleTaken;
    case 'invalid_headline':
      return labels.errInvalidHeadline;
    default:
      return labels.errGeneric;
  }
}

function optionText(maker: CompanyMakerOption, revenueTag: string): string {
  return maker.displayName
    ? `${maker.displayName} (@${maker.handle}) · ${revenueTag}`
    : `@${maker.handle} · ${revenueTag}`;
}

export interface CompanyMakerPickerProps {
  mode: 'selector' | 'manager';
  initialMakers: CompanyMakerOption[];
  labels: CompanyMakerPickerLabels;
  /** Controlled selection value (`selector` mode). */
  value?: string;
  /** Controlled selection handler (`selector` mode). */
  onChange?: (userId: string) => void;
  /** Initial selected value when uncontrolled (`selector` mode). */
  defaultValue?: string;
  locked?: boolean;
  lockedAuthorId?: string;
  lockedHandle?: string | null;
  /** Invoked when a selected or existing maker is updated (`selector` mode). */
  onMakerUpdated?: (maker: CompanyMakerOption, previousHandle: string | null) => void;
  /** Public `/[locale]/makers` base href (`manager` mode). */
  makerProfileBase?: string;
}

/**
 * Selector & inline manager for internal company AI creative accounts (`payout = 'company'`).
 * Never renders a `<form>` or named inputs inside its inline panels so outer `<OpForm>` submissions
 * are completely isolated and unsaved template edits stay intact.
 */
export function CompanyMakerPicker({
  mode,
  initialMakers,
  labels,
  value,
  onChange,
  defaultValue = '',
  locked = false,
  lockedAuthorId = '',
  lockedHandle = null,
  onMakerUpdated,
  makerProfileBase = '',
}: CompanyMakerPickerProps) {
  const [makers, setMakers] = useState<CompanyMakerOption[]>(initialMakers);
  const [internalValue, setInternalValue] = useState<string>(defaultValue);
  const selectedId = value !== undefined ? value : internalValue;
  const selectedMaker = makers.find((maker) => maker.userId === selectedId) ?? null;

  const [panel, setPanel] = useState<'none' | 'create' | 'rename'>('none');
  const [editingUserId, setEditingUserId] = useState<string>('');
  const [displayName, setDisplayName] = useState<string>('');
  const [handleInput, setHandleInput] = useState<string>('');
  const [handleTouched, setHandleTouched] = useState<boolean>(false);
  const [headline, setHeadline] = useState<string>('');
  const [publicProfile, setPublicProfile] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const selectMakerId = (nextId: string) => {
    if (value === undefined) setInternalValue(nextId);
    onChange?.(nextId);
  };

  const openCreatePanel = () => {
    setPanel('create');
    setEditingUserId('');
    setDisplayName('');
    setHandleInput('');
    setHandleTouched(false);
    setHeadline('');
    setPublicProfile(true);
    setErrorMsg(null);
  };

  const openRenamePanel = (target: CompanyMakerOption) => {
    setPanel('rename');
    setEditingUserId(target.userId);
    setDisplayName(target.displayName ?? '');
    setHandleInput(target.handle);
    setHandleTouched(true);
    setHeadline(target.headline ?? '');
    setPublicProfile(target.publicProfile);
    setErrorMsg(null);
  };

  const closePanel = () => {
    setPanel('none');
    setErrorMsg(null);
  };

  const handleDisplayNameChange = (nextName: string) => {
    setDisplayName(nextName);
    if (panel === 'create' && !handleTouched) {
      setHandleInput(suggestCompanyMakerHandle(nextName));
    }
  };

  const submitCreate = async () => {
    if (busy) return;
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setErrorMsg(labels.errInvalidName);
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const response = await fetch('/api/admin/company-makers', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          displayName: trimmedName,
          ...(handleInput.trim() ? { handle: handleInput.trim() } : {}),
          headline: headline.trim(),
          publicProfile,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        maker?: CompanyMakerOption;
        makers?: CompanyMakerOption[];
      };
      if (!response.ok || !data.ok || !data.maker) {
        setErrorMsg(translateApiError(data.error, labels));
        return;
      }
      const nextList = Array.isArray(data.makers) ? data.makers : [...makers, data.maker];
      setMakers(nextList);
      if (mode === 'selector') {
        selectMakerId(data.maker.userId);
      }
      setPanel('none');
      setFeedbackMsg(
        interpolate(labels.createdFeedback, {
          displayName: data.maker.displayName ?? data.maker.handle,
          handle: data.maker.handle,
        }),
      );
    } catch {
      setErrorMsg(labels.errGeneric);
    } finally {
      setBusy(false);
    }
  };

  const submitRename = async () => {
    if (busy || !editingUserId) return;
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setErrorMsg(labels.errInvalidName);
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const response = await fetch('/api/admin/company-makers', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          userId: editingUserId,
          displayName: trimmedName,
          handle: handleInput.trim(),
          headline: headline.trim(),
          publicProfile,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        maker?: CompanyMakerOption;
        previousHandle?: string | null;
        syncedTemplateCount?: number;
        makers?: CompanyMakerOption[];
      };
      if (!response.ok || !data.ok || !data.maker) {
        setErrorMsg(translateApiError(data.error, labels));
        return;
      }
      const nextList = Array.isArray(data.makers)
        ? data.makers
        : makers.map((item) => (item.userId === data.maker!.userId ? data.maker! : item));
      setMakers(nextList);
      onMakerUpdated?.(data.maker, data.previousHandle ?? null);
      setPanel('none');
      setFeedbackMsg(
        interpolate(labels.updatedFeedback, {
          displayName: data.maker.displayName ?? data.maker.handle,
          handle: data.maker.handle,
          count: String(data.syncedTemplateCount ?? 0),
        }),
      );
    } catch {
      setErrorMsg(labels.errGeneric);
    } finally {
      setBusy(false);
    }
  };

  const onPanelKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (panel === 'create') void submitCreate();
    else if (panel === 'rename') void submitRename();
  };

  const renderInlinePanel = () => {
    if (panel === 'none') return null;
    const isCreate = panel === 'create';
    return (
      <div
        data-company-maker-panel={panel}
        className="mt-2.5 flex flex-col gap-3 rounded-[10px] border border-hairline bg-[var(--surface)]/40 p-3.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[13px] font-semibold">
              {isCreate ? labels.createTitle : labels.renameTitle}
            </p>
            <p className="mt-0.5 text-[12px] opacity-70">
              {isCreate ? labels.createSubtitle : labels.renameSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={closePanel}
            className="text-[12px] underline opacity-65 hover:opacity-100"
          >
            {labels.closePanelButton}
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="admin-field block">
            <span className={LABEL_CLS}>{labels.displayNameLabel}</span>
            <input
              type="text"
              value={displayName}
              maxLength={COMPANY_MAKER_DISPLAY_NAME_MAX}
              placeholder={labels.displayNamePlaceholder}
              onChange={(ev) => handleDisplayNameChange(ev.target.value)}
              onKeyDown={onPanelKeyDown}
              data-company-maker-input="displayName"
              className={`mt-1 ${INPUT_CLS}`}
            />
          </label>
          <label className="admin-field block">
            <span className={LABEL_CLS}>{labels.handleLabel}</span>
            <div className="mt-1 flex items-center border border-hairline bg-transparent focus-within:border-accent">
              <span className="pl-3 font-mono text-[13px] opacity-60">@</span>
              <input
                type="text"
                value={handleInput}
                maxLength={21}
                placeholder={labels.handlePlaceholder}
                onChange={(ev) => {
                  setHandleTouched(true);
                  setHandleInput(ev.target.value);
                }}
                onKeyDown={onPanelKeyDown}
                data-company-maker-input="handle"
                className="w-full bg-transparent px-2 py-2 font-mono text-[13px] outline-none"
              />
            </div>
            <span className="mt-1 block text-[11px] opacity-60">{labels.handleRuleHint}</span>
          </label>
        </div>

        <label className="admin-field block">
          <span className={LABEL_CLS}>{labels.headlineLabel}</span>
          <input
            type="text"
            value={headline}
            maxLength={COMPANY_MAKER_HEADLINE_MAX}
            placeholder={labels.headlinePlaceholder}
            onChange={(ev) => setHeadline(ev.target.value)}
            onKeyDown={onPanelKeyDown}
            data-company-maker-input="headline"
            className={`mt-1 ${INPUT_CLS}`}
          />
        </label>

        <label className="flex items-center gap-2 text-[12px]">
          <input
            type="checkbox"
            checked={publicProfile}
            onChange={(ev) => setPublicProfile(ev.target.checked)}
            style={{ accentColor: 'var(--accent)' }}
          />
          <span>{labels.publicProfileLabel}</span>
        </label>

        {errorMsg && (
          <p
            role="alert"
            data-company-maker-error
            className="rounded-[8px] border border-accent px-3 py-2 text-[12px] text-accent"
          >
            {errorMsg}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            data-company-maker-submit={panel}
            onClick={() => (isCreate ? void submitCreate() : void submitRename())}
            className={BTN_PRIMARY_CLS}
          >
            {busy
              ? isCreate
                ? labels.creating
                : labels.saving
              : isCreate
                ? labels.createSubmit
                : labels.renameSubmit}
          </button>
          <button type="button" onClick={closePanel} className={BTN_CLS}>
            {labels.closePanelButton}
          </button>
        </div>
      </div>
    );
  };

  if (mode === 'manager') {
    return (
      <details
        data-company-makers-manager
        className="mt-4 rounded-[12px] border border-hairline bg-white/70 px-4 py-3"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[13px] font-semibold">
          <span>{interpolate(labels.managerSummary, { count: String(makers.length) })}</span>
          <span className="font-mono text-[11px] opacity-60">
            {makers
              .slice(0, 4)
              .map((maker) => `@${maker.handle}`)
              .join(' · ')}
          </span>
        </summary>

        <div className="mt-3 flex flex-col gap-3 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12px] opacity-70">{labels.fieldHint}</p>
            <button
              type="button"
              data-company-maker-open="create"
              onClick={() => (panel === 'create' ? closePanel() : openCreatePanel())}
              className={BTN_CLS}
            >
              {labels.openCreateButton}
            </button>
          </div>

          {feedbackMsg && (
            <p
              data-company-maker-feedback
              className="rounded-[8px] border border-hairline bg-[var(--surface)] px-3 py-2 text-[12px]"
            >
              {feedbackMsg}
            </p>
          )}

          {panel === 'create' && renderInlinePanel()}

          {makers.length === 0 ? (
            <p className="text-[12px] opacity-60">{labels.managerEmpty}</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {makers.map((maker) => {
                const isEditing = panel === 'rename' && editingUserId === maker.userId;
                return (
                  <li
                    key={maker.userId}
                    data-company-maker-item={maker.handle}
                    className="flex flex-col justify-between gap-2 rounded-[10px] border border-hairline p-3"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[13px] font-semibold">
                            {maker.displayName ?? `@${maker.handle}`}
                          </p>
                          <p className="font-mono text-[12px] opacity-70">@{maker.handle}</p>
                        </div>
                        <button
                          type="button"
                          data-company-maker-open="rename"
                          onClick={() => (isEditing ? closePanel() : openRenamePanel(maker))}
                          className="text-[12px] underline opacity-75 hover:opacity-100"
                        >
                          {labels.openRenameButton}
                        </button>
                      </div>
                      {maker.headline && (
                        <p className="mt-1 text-[12px] opacity-70">{maker.headline}</p>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1 font-mono text-[11px] opacity-65">
                      <span>{labels.revenueTag}</span>
                      {maker.publicProfile && makerProfileBase ? (
                        <a
                          href={`${makerProfileBase}/${maker.handle}`}
                          target="_blank"
                          rel="noreferrer"
                          className="underline hover:opacity-100"
                        >
                          {labels.viewProfileLink} →
                        </a>
                      ) : (
                        <span>{labels.profileHiddenTag}</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {panel === 'rename' && renderInlinePanel()}
        </div>
      </details>
    );
  }

  return (
    <div data-company-maker-selector className="admin-field block">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={LABEL_CLS}>{labels.fieldLabel}</span>
        {!locked && (
          <div className="flex flex-wrap items-center gap-2">
            {selectedMaker && (
              <button
                type="button"
                data-company-maker-open="rename"
                onClick={() =>
                  panel === 'rename' && editingUserId === selectedMaker.userId
                    ? closePanel()
                    : openRenamePanel(selectedMaker)
                }
                className="text-[12px] underline opacity-80 hover:text-accent hover:opacity-100"
              >
                {labels.openRenameButton}
              </button>
            )}
            <button
              type="button"
              data-company-maker-open="create"
              onClick={() => (panel === 'create' ? closePanel() : openCreatePanel())}
              className={BTN_CLS}
            >
              {labels.openCreateButton}
            </button>
          </div>
        )}
      </div>

      {locked ? (
        <div className="mt-1.5">
          <div data-admin-company-maker-locked className={`${INPUT_CLS} opacity-75`}>
            {lockedHandle ? `@${lockedHandle}` : labels.studioDefault}
          </div>
          {lockedAuthorId && <input type="hidden" name="companyMakerId" value={lockedAuthorId} />}
        </div>
      ) : (
        <select
          name="companyMakerId"
          value={selectedId}
          onChange={(ev) => {
            const next = ev.target.value;
            selectMakerId(next);
            if (panel === 'rename') {
              const target = makers.find((item) => item.userId === next);
              if (target) openRenamePanel(target);
              else closePanel();
            }
          }}
          data-admin-company-maker
          className={`mt-1.5 ${INPUT_CLS}`}
        >
          <option value="">{labels.studioDefault}</option>
          {makers.map((maker) => (
            <option key={maker.userId} value={maker.userId}>
              {optionText(maker, labels.revenueTag)}
            </option>
          ))}
        </select>
      )}

      <span className="admin-field-hint mt-1 block text-[12px] opacity-65">
        {locked ? labels.lockedHint : labels.fieldHint}
      </span>

      {feedbackMsg && (
        <p
          data-company-maker-feedback
          className="mt-2 rounded-[8px] border border-hairline bg-[var(--surface)] px-3 py-2 text-[12px]"
        >
          {feedbackMsg}
        </p>
      )}

      {!locked && renderInlinePanel()}
    </div>
  );
}
