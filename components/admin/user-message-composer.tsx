'use client';

import { createContext, useContext, useRef, useState, type ReactNode } from 'react';

export interface UserMessageRecipient {
  id: string;
  shortId: string;
  label: string;
  maskedEmail: string | null;
}

export interface UserMessageSnippet {
  label: string;
  subject: string;
  body: string;
}

export interface UserMessageCopy {
  selectAll: string;
  clearSelection: string;
  selectedCount: string;
  maxLimitNote: string;
  messageSelected: string;
  rowButton: string;
  rowAria: string;
  composerTitle: string;
  composerClose: string;
  recipientHint: string;
  noEmailNote: string;
  inboundActive: string;
  inboundInactive: string;
  recipientsLabel: string;
  subjectLabel: string;
  subjectPlaceholder: string;
  bodyLabel: string;
  bodyPlaceholder: string;
  snippetsLabel: string;
  sendButton: string;
  sendingButton: string;
  inboxLinkLabel: string;
}

interface UserMessageContextValue {
  recipients: readonly UserMessageRecipient[];
  selectedIds: ReadonlySet<string>;
  open: boolean;
  maxBatch: number;
  toggleUser: (userId: string) => void;
  togglePageAll: () => void;
  clearSelection: () => void;
  openForSelected: () => void;
  openForSingle: (userId: string) => void;
  closeComposer: () => void;
  focusBodyRef: { current: HTMLTextAreaElement | null };
  requestId: string;
  ensureRequestId: () => string;
}

const UserMessageContext = createContext<UserMessageContextValue | null>(null);

function newUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-000000000000';
}

function interpolateCount(template: string, tokens: Record<string, string | number>): string {
  let out = template;
  for (const [k, v] of Object.entries(tokens)) {
    out = out.replaceAll(`{${k}}`, String(v));
  }
  return out;
}

export function UserMessageProvider({
  recipients,
  maxBatch,
  children,
}: {
  recipients: readonly UserMessageRecipient[];
  maxBatch: number;
  children: ReactNode;
}) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [open, setOpen] = useState(false);
  const [requestId, setRequestId] = useState('');
  const focusBodyRef = useRef<HTMLTextAreaElement | null>(null);

  const ensureRequestId = () => {
    if (requestId) return requestId;
    const generated = newUuid();
    setRequestId(generated);
    return generated;
  };

  const toggleUser = (userId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) {
        next.delete(userId);
      } else if (next.size < maxBatch) {
        next.add(userId);
      }
      if (next.size === 0) setOpen(false);
      return next;
    });
  };

  const togglePageAll = () => {
    const capped = recipients.slice(0, maxBatch).map((r) => r.id);
    setSelectedIds((prev) => {
      const allSelected = capped.length > 0 && capped.every((id) => prev.has(id));
      if (allSelected) {
        setOpen(false);
        return new Set();
      }
      return new Set(capped);
    });
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setOpen(false);
    setRequestId('');
  };

  const openForSelected = () => {
    if (selectedIds.size === 0) return;
    if (!requestId) setRequestId(newUuid());
    setOpen(true);
    queueMicrotask(() => focusBodyRef.current?.focus());
  };

  const openForSingle = (userId: string) => {
    setSelectedIds(new Set([userId]));
    setRequestId(newUuid());
    setOpen(true);
    queueMicrotask(() => focusBodyRef.current?.focus());
  };

  const closeComposer = () => {
    setOpen(false);
  };

  return (
    <UserMessageContext.Provider
      value={{
        recipients,
        selectedIds,
        open,
        maxBatch,
        toggleUser,
        togglePageAll,
        clearSelection,
        openForSelected,
        openForSingle,
        closeComposer,
        focusBodyRef,
        requestId,
        ensureRequestId,
      }}
    >
      {children}
    </UserMessageContext.Provider>
  );
}

function useUserMessageContext() {
  return useContext(UserMessageContext);
}

export function UserSelectCheckbox({ userId, label }: { userId: string; label: string }) {
  const ctx = useUserMessageContext();
  const checked = ctx?.selectedIds.has(userId) ?? false;
  return (
    <input
      type="checkbox"
      data-user-select={userId.slice(0, 8)}
      checked={checked}
      onChange={() => ctx?.toggleUser(userId)}
      aria-label={label}
      className="h-4 w-4 cursor-pointer accent-[#09090B]"
    />
  );
}

export function UserRowMessageButton({ userId, label }: { userId: string; label: string }) {
  const ctx = useUserMessageContext();
  return (
    <button
      type="button"
      data-user-message-row={userId.slice(0, 8)}
      onClick={() => ctx?.openForSingle(userId)}
      className="admin-btn"
      data-size="sm"
      data-variant="ghost"
    >
      {label}
    </button>
  );
}

const INPUT_CLS = 'admin-input w-full px-3 py-2 text-[13px] outline-none';
const LABEL_CLS = 'admin-field-label block text-[12px] font-semibold';

export function UserMessageToolbar({
  back,
  inboundEnabled,
  copy,
  snippets,
}: {
  back: string;
  inboundEnabled: boolean;
  copy: UserMessageCopy;
  snippets: readonly UserMessageSnippet[];
}) {
  const ctx = useUserMessageContext();
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!ctx) return null;

  const {
    recipients,
    selectedIds,
    open,
    maxBatch,
    toggleUser,
    togglePageAll,
    clearSelection,
    openForSelected,
    closeComposer,
    focusBodyRef,
    requestId,
    ensureRequestId,
  } = ctx;

  const pageIds = recipients.slice(0, maxBatch).map((r) => r.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const selectedList = recipients.filter((r) => selectedIds.has(r.id));
  const selectedCount = selectedList.length;
  const hasNoEmailRecipient = selectedList.some((r) => !r.maskedEmail);

  const applySnippet = (snippet: UserMessageSnippet) => {
    const isUsingPresetOrBlank =
      !subject.trim() || snippets.some((candidate) => candidate.subject === subject);
    if (isUsingPresetOrBlank) {
      setSubject(snippet.subject);
    }
    setBody(snippet.body);
  };

  return (
    <div
      className="admin-user-batch-bar mb-4 flex flex-col gap-3"
      data-user-message-toolbar
      data-sticky={selectedCount > 0 ? 'true' : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-hairline bg-paper px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          {recipients.length > 0 && (
            <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium">
              <input
                type="checkbox"
                data-user-select-all
                checked={allPageSelected}
                onChange={togglePageAll}
                className="h-4 w-4 cursor-pointer accent-[#09090B]"
              />
              <span>{copy.selectAll}</span>
            </label>
          )}
          <span className="admin-pill" data-tone={selectedCount > 0 ? 'action' : 'hold'}>
            {interpolateCount(copy.selectedCount, { count: selectedCount })}
          </span>
          <button
            type="button"
            data-user-message-open
            onClick={openForSelected}
            disabled={selectedCount === 0}
            className="admin-btn admin-btn-primary disabled:cursor-not-allowed disabled:border-[var(--admin-line)] disabled:bg-[#ECECEF] disabled:text-[var(--admin-muted)] disabled:opacity-100"
          >
            {interpolateCount(copy.messageSelected, { count: selectedCount })}
          </button>
          {selectedCount > 0 && (
            <button type="button" onClick={clearSelection} className="admin-btn">
              {copy.clearSelection}
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-[var(--admin-muted)]">
            {interpolateCount(copy.maxLimitNote, { max: maxBatch })}
          </span>
          <a href="/admin/inquiries?kind=team&noticeKind=inquiry_reply" className="admin-btn min-h-[32px] px-3 text-[12px]">
            {copy.inboxLinkLabel}
          </a>
        </div>
      </div>

      {open && selectedCount > 0 && (
        <form
          method="post"
          action="/admin/do"
          encType="multipart/form-data"
          data-user-message-composer
          onSubmit={() => {
            ensureRequestId();
            setSubmitting(true);
          }}
          className="flex flex-col gap-3 rounded-[12px] border border-hairline bg-paper p-4"
        >
          <input type="hidden" name="_op" value="user.message" />
          <input type="hidden" name="_back" value={back} />
          {requestId && <input type="hidden" name="requestId" value={requestId} />}
          {selectedList.map((r) => (
            <input key={r.id} type="hidden" name="userIds" value={r.id} />
          ))}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold">{copy.composerTitle}</h2>
            <button type="button" onClick={closeComposer} className="admin-btn">
              {copy.composerClose}
            </button>
          </div>

          <p className="font-mono text-[0.73rem] opacity-75">
            {copy.recipientHint} · {inboundEnabled ? copy.inboundActive : copy.inboundInactive}
          </p>

          <div>
            <span className={LABEL_CLS}>
              {copy.recipientsLabel} ({selectedCount})
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1.5" data-user-message-recipients>
              {selectedList.map((r) => (
                <span
                  key={r.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-hairline px-2.5 py-0.5 text-[12px]"
                >
                  <span className="font-medium">{r.label}</span>
                  {r.maskedEmail ? (
                    <span className="font-mono text-[11px] opacity-65">{r.maskedEmail}</span>
                  ) : (
                    <span className="font-mono text-[11px] opacity-55">#{r.shortId}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleUser(r.id)}
                    aria-label={`${copy.clearSelection}: ${r.label}`}
                    className="ml-0.5 text-[11px] opacity-60 hover:opacity-100"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            {hasNoEmailRecipient && (
              <p className="mt-1.5 font-mono text-[0.72rem] opacity-70">{copy.noEmailNote}</p>
            )}
          </div>

          {snippets.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[0.72rem] opacity-65">{copy.snippetsLabel}:</span>
              {snippets.map((snippet) => (
                <button
                  key={snippet.label}
                  type="button"
                  onClick={() => applySnippet(snippet)}
                  className="admin-btn min-h-[28px] px-2.5 text-[11.5px]"
                >
                  {snippet.label}
                </button>
              ))}
            </div>
          )}

          <div>
            <label className={LABEL_CLS} htmlFor="user-message-subject">
              {copy.subjectLabel}
            </label>
            <input
              id="user-message-subject"
              type="text"
              name="subject"
              maxLength={300}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={copy.subjectPlaceholder}
              className={`${INPUT_CLS} mt-1`}
            />
          </div>

          <div>
            <label className={LABEL_CLS} htmlFor="user-message-body">
              {copy.bodyLabel}
            </label>
            <textarea
              ref={focusBodyRef}
              id="user-message-body"
              name="body"
              required
              rows={5}
              maxLength={10000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={copy.bodyPlaceholder}
              className={`${INPUT_CLS} mt-1 resize-y`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={submitting || !body.trim() || selectedCount === 0}
              className="admin-btn admin-btn-primary disabled:opacity-50"
            >
              {submitting ? copy.sendingButton : copy.sendButton}
            </button>
            <button type="button" onClick={closeComposer} className="admin-btn">
              {copy.composerClose}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
