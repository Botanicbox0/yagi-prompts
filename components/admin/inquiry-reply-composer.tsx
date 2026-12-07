'use client';

import { useState } from 'react';

export interface ReplySnippetOption {
  label: string;
  subject: string;
  body: string;
}

export interface InquiryReplyComposerCopy {
  openComposer: string;
  openInAppComposer: string;
  closeComposer: string;
  subjectLabel: string;
  subjectPlaceholder: string;
  bodyLabel: string;
  bodyPlaceholder: string;
  sendButton: string;
  sendingButton: string;
  snippetsLabel: string;
  noEmailNotice: string;
  inboundEnabledHint: string;
  inboundFallbackHint: string;
}

const BUTTON_CLS =
  'admin-btn border border-hairline px-3.5 py-1.5 text-[13px] font-medium hover:border-accent hover:text-accent';
const BUTTON_PRIMARY_CLS =
  'admin-btn admin-btn-primary border border-accent bg-accent px-4 py-2 text-[13px] font-medium text-white disabled:opacity-50';
const INPUT_CLS =
  'admin-input w-full border border-hairline bg-transparent px-3 py-2 text-[13.5px] outline-none focus:border-accent';
const LABEL_CLS = 'admin-field-label block text-[12px] font-semibold';

function newUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-000000000000';
}

export function InquiryReplyComposer({
  op,
  targetId,
  back,
  recipientEmail,
  inboundEnabled,
  copy,
  snippets,
}: {
  op: 'brandInquiry.reply' | 'renderFeedback.reply';
  targetId: string;
  back: string;
  recipientEmail: string | null;
  inboundEnabled: boolean;
  copy: InquiryReplyComposerCopy;
  snippets: readonly ReplySnippetOption[];
}) {
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [requestId, setRequestId] = useState<string>('');

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next && !requestId) setRequestId(newUuid());
      return next;
    });
  };

  const applySnippet = (snippet: ReplySnippetOption) => {
    if (!subject.trim()) setSubject(snippet.subject);
    setBody(snippet.body);
  };

  return (
    <div className="mt-3 w-full" data-inquiry-composer={op}>
      <button
        type="button"
        onClick={handleToggle}
        className={open ? BUTTON_CLS : BUTTON_PRIMARY_CLS}
        aria-expanded={open}
      >
        {open ? copy.closeComposer : recipientEmail ? copy.openComposer : copy.openInAppComposer}
      </button>

      {open && (
        <form
          method="post"
          action="/admin/do"
          encType="multipart/form-data"
          onSubmit={() => {
            if (!requestId) setRequestId(newUuid());
            setSubmitting(true);
          }}
          className="mt-3 flex flex-col gap-3 rounded-[10px] border border-hairline bg-paper p-3.5"
        >
          <input type="hidden" name="_op" value={op} />
          <input type="hidden" name="_back" value={back} />
          <input type="hidden" name="id" value={targetId} />
          {requestId && <input type="hidden" name="requestId" value={requestId} />}

          <p className="font-mono text-[0.72rem] opacity-70">
            {recipientEmail ? (
              <>
                → {recipientEmail} ·{' '}
                {inboundEnabled ? copy.inboundEnabledHint : copy.inboundFallbackHint}
              </>
            ) : (
              copy.noEmailNotice
            )}
          </p>

          {snippets.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[0.7rem] opacity-60">{copy.snippetsLabel}:</span>
              {snippets.map((snippet) => (
                <button
                  key={snippet.label}
                  type="button"
                  onClick={() => applySnippet(snippet)}
                  className="border border-hairline px-2 py-0.5 text-[11.5px] hover:border-accent hover:text-accent"
                >
                  {snippet.label}
                </button>
              ))}
            </div>
          )}

          {recipientEmail && (
            <div>
              <label className={LABEL_CLS} htmlFor={`reply-subject-${targetId}`}>
                {copy.subjectLabel}
              </label>
              <input
                id={`reply-subject-${targetId}`}
                type="text"
                name="subject"
                maxLength={300}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={copy.subjectPlaceholder}
                className={`${INPUT_CLS} mt-1`}
              />
            </div>
          )}

          <div>
            <label className={LABEL_CLS} htmlFor={`reply-body-${targetId}`}>
              {copy.bodyLabel}
            </label>
            <textarea
              id={`reply-body-${targetId}`}
              name="body"
              required
              rows={4}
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
              disabled={submitting || !body.trim()}
              className={BUTTON_PRIMARY_CLS}
            >
              {submitting ? copy.sendingButton : copy.sendButton}
            </button>
            <button type="button" onClick={handleToggle} className={BUTTON_CLS}>
              {copy.closeComposer}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
