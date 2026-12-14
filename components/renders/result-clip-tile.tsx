'use client';

import { useEffect, useRef, useState } from 'react';
import type { RenderVideoClip } from '@/lib/renders/frames';

export function ResultClipTile({
  clip,
  title,
  aspectCss,
  saveOneLabel,
  retryLabel,
  errorHint,
}: {
  clip: RenderVideoClip;
  title: string;
  aspectCss: string;
  saveOneLabel: string;
  retryLabel?: string;
  errorHint?: string;
}) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retryKey, setRetryKey] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.error || video.networkState === 3) {
      setStatus('error');
    } else if (video.readyState >= 2) {
      setStatus('ready');
    }
  }, [clip.view, retryKey]);

  return (
    <li
      data-render-video-clip={clip.clip}
      className="overflow-hidden rounded-[20px] border border-[#09090B]/[0.08] bg-white"
    >
      {status === 'error' ? (
        <div
          data-result-clip-error={clip.clip}
          style={{ aspectRatio: aspectCss }}
          className="flex w-full flex-col items-center justify-center bg-[#F6F6F7] p-6 text-center"
        >
          {errorHint && (
            <p data-result-clip-error-hint={clip.clip} className="mb-3 max-w-[26ch] text-xs leading-relaxed text-[#63636B]">
              {errorHint}
            </p>
          )}
          <button
            type="button"
            data-result-clip-retry={clip.clip}
            onClick={() => {
              setStatus('loading');
              setRetryKey((prev) => prev + 1);
            }}
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#ECECEF] bg-white px-5 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:border-[#D4D4D8] hover:bg-[#F6F6F7]"
          >
            {retryLabel ?? 'Retry'}
          </button>
        </div>
      ) : (
        <video
          ref={videoRef}
          key={`${clip.view}:${retryKey}`}
          src={`${clip.view}#t=0.1`}
          controls
          playsInline
          preload="metadata"
          data-clip-state={status}
          style={{ aspectRatio: aspectCss }}
          onLoadedData={() => setStatus('ready')}
          onCanPlay={() => setStatus('ready')}
          onError={() => setStatus('error')}
          className={`block w-full object-contain ${status === 'ready' ? 'bg-black' : 'bg-[#F6F6F7]'}`}
        />
      )}
      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
        <span className="text-xs font-semibold tabular-nums text-[#09090B]">{title}</span>
        <a
          href={clip.download}
          download={clip.filename}
          data-clip-download={clip.clip}
          className="inline-flex min-h-11 items-center rounded-full border border-[#ECECEF] bg-white px-4 text-xs font-medium text-[#09090B] transition-colors duration-[160ms] hover:border-[#D4D4D8] hover:bg-[#F6F6F7]"
        >
          {saveOneLabel} ↓
        </a>
      </div>
    </li>
  );
}
