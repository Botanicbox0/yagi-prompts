'use client';

import { useEffect, useRef, useState } from 'react';

export function CopyTextButton({
  text,
  label,
  copiedLabel,
}: {
  text: string;
  label: string;
  copiedLabel: string;
}) {
  const [copied, setCopied] = useState(false);

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={onCopy}
      data-copy-text
      className="admin-btn"
    >
      {copied ? copiedLabel : label}
    </button>
  );
}

/**
 * Compact 8-char monospace code + one-click full ID copy trigger with 1.8s check feedback
 * and live-region announcement.
 */
export function CopyIdButton({
  value,
  display,
  copyLabel = 'Copy ID',
  copiedLabel = 'Copied',
  href,
}: {
  value: string;
  /** Optional display override (defaults to first 8 chars). */
  display?: string;
  copyLabel?: string;
  copiedLabel?: string;
  /** When provided, wraps the short code as an inline link alongside the copy trigger. */
  href?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const short = display ?? (value.length > 8 ? value.slice(0, 8) : value);

  async function onCopy(event: React.MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span className="admin-copy-id" data-copy-id={value}>
      {href ? (
        <a href={href} className="admin-row-link admin-copy-id-link" title={value}>
          <code className="admin-copy-id-code">{short}</code>
        </a>
      ) : (
        <code className="admin-copy-id-code" title={value}>
          {short}
        </code>
      )}
      <button
        type="button"
        onClick={(e) => void onCopy(e)}
        className="admin-copy-id-btn"
        aria-label={`${copyLabel}: ${value}`}
        title={copied ? copiedLabel : `${copyLabel} (${value})`}
        data-copied={copied ? 'true' : undefined}
      >
        {copied ? (
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
            <path
              d="M3.5 8.5 6.5 11.5 12.5 4.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
            <rect
              x="5.5"
              y="5.5"
              width="7.5"
              height="7.5"
              rx="1.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
            />
            <path
              d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        )}
      </button>
      <span className="admin-visually-hidden" aria-live="polite">
        {copied ? copiedLabel : ''}
      </span>
    </span>
  );
}
