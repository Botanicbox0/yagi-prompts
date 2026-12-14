'use client';

import { useEffect, useRef, useState } from 'react';
import type { RenderFrame } from '@/lib/renders/frames';

export function ResultFrameTile({
  frame,
  total,
  aspectCss,
  alt,
  saveOneLabel,
  retryLabel,
  errorHint,
}: {
  frame: RenderFrame;
  total: number;
  aspectCss: string;
  alt: string;
  saveOneLabel: string;
  retryLabel?: string;
  errorHint?: string;
}) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retryKey, setRetryKey] = useState(0);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setStatus('ready');
    }
  }, [frame.view, retryKey]);

  if (status === 'error') {
    return (
      <div
        data-result-frame-error={frame.frame}
        style={{ aspectRatio: aspectCss }}
        className="flex w-full flex-col items-center justify-center rounded-[20px] bg-[#F6F6F7] p-6 text-center"
      >
        {errorHint && (
          <p data-result-frame-error-hint={frame.frame} className="mb-3 max-w-[26ch] text-xs leading-relaxed text-[#63636B]">
            {errorHint}
          </p>
        )}
        <button
          type="button"
          data-result-frame-retry={frame.frame}
          onClick={() => {
            setStatus('loading');
            setRetryKey((prev) => prev + 1);
          }}
          className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#ECECEF] bg-white px-5 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:border-[#D4D4D8] hover:bg-[#F6F6F7]"
        >
          {retryLabel ?? 'Retry'}
        </button>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden rounded-[20px] ${status === 'ready' ? 'bg-black' : 'bg-[#F6F6F7]'}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a gateway URL, never a static import */}
      <img
        ref={imgRef}
        key={`${frame.view}:${retryKey}`}
        src={frame.view}
        alt={alt}
        loading={frame.frame <= 3 ? 'eager' : 'lazy'}
        data-frame-state={status}
        style={{ aspectRatio: aspectCss }}
        onLoad={() => setStatus('ready')}
        onError={() => setStatus('error')}
        className="block w-full object-contain"
      />
      <a
        href={frame.download}
        download={frame.filename}
        aria-label={saveOneLabel}
        data-frame-download={frame.frame}
        className="absolute right-2 bottom-2 inline-flex min-h-11 items-center rounded-full bg-black/75 px-3.5 text-xs font-medium text-white tabular-nums transition-colors duration-[160ms] hover:bg-black"
      >
        {frame.frame}/{total} ↓
      </a>
    </div>
  );
}
