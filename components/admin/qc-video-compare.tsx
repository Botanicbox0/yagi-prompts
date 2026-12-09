'use client';

import { useRef, useState } from 'react';

export interface QcVideoCompareProps {
  templateTitle: string;
  templateVideoUrl: string | null;
  templatePosterUrl: string | null;
  resultUrl: string | null;
  resultPosterUrl: string | null;
  resultMime: string | null;
  medium: 'video' | 'image';
  labels: {
    templateOriginalTitle: string;
    outputTitle: string;
    syncPlay: string;
    syncPause: string;
    syncRestart: string;
    noTemplatePreview: string;
    noOutput: string;
    openOriginal: string;
  };
}

/**
 * Side-by-side comparison between TWINGS's uploaded template example (`templateVideoUrl` /
 * `templatePosterUrl`) and the generated QC test output (`resultUrl`), with synchronized play/pause
 * and restart controls when both sides carry video streams.
 */
export function QcVideoCompare({
  templateTitle,
  templateVideoUrl,
  templatePosterUrl,
  resultUrl,
  resultPosterUrl,
  resultMime,
  medium,
  labels,
}: QcVideoCompareProps) {
  const leftRef = useRef<HTMLVideoElement | null>(null);
  const rightRef = useRef<HTMLVideoElement | null>(null);
  const [syncPlaying, setSyncPlaying] = useState(false);

  const resultIsVideo = Boolean(resultUrl && medium === 'video' && !resultMime?.startsWith('image/'));
  const bothVideos = Boolean(templateVideoUrl && resultIsVideo);

  const safePlay = async (video: HTMLVideoElement | null) => {
    if (!video) return;
    try {
      await video.play();
    } catch {
      // Autoplay/browser playback interruption is non-fatal in headless tests or strict policies.
    }
  };

  const handleToggleSync = () => {
    const left = leftRef.current;
    const right = rightRef.current;
    if (!left || !right) return;
    if (syncPlaying) {
      left.pause();
      right.pause();
      setSyncPlaying(false);
    } else {
      void safePlay(left);
      void safePlay(right);
      setSyncPlaying(true);
    }
  };

  const handleRestartSync = () => {
    const left = leftRef.current;
    const right = rightRef.current;
    if (!left || !right) return;
    left.currentTime = 0;
    right.currentTime = 0;
    void safePlay(left);
    void safePlay(right);
    setSyncPlaying(true);
  };

  return (
    <div data-qc-compare className="flex flex-col gap-2.5">
      {bothVideos ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleToggleSync}
            className="admin-btn text-[12px]"
          >
            {syncPlaying ? labels.syncPause : labels.syncPlay}
          </button>
          <button
            type="button"
            onClick={handleRestartSync}
            className="admin-btn text-[12px]"
          >
            {labels.syncRestart}
          </button>
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        <div
          data-qc-compare-original
          className="flex flex-col rounded-[12px] border border-hairline bg-[var(--admin-wash)] p-2.5"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-[11px] font-medium opacity-75">{labels.templateOriginalTitle}</p>
            {templatePosterUrl && !templateVideoUrl ? (
              <a
                href={templatePosterUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] underline underline-offset-2 opacity-70"
              >
                {labels.openOriginal}
              </a>
            ) : null}
          </div>
          {templateVideoUrl ? (
            <video
              ref={leftRef}
              src={templateVideoUrl}
              poster={templatePosterUrl ?? undefined}
              controls
              muted
              playsInline
              preload="metadata"
              onPlay={() => setSyncPlaying(true)}
              onPause={() => setSyncPlaying(false)}
              onEnded={() => setSyncPlaying(false)}
              className="max-h-72 w-full rounded-[8px] bg-black"
            />
          ) : templatePosterUrl ? (
            <a
              href={templatePosterUrl}
              target="_blank"
              rel="noreferrer"
              className="block overflow-hidden rounded-[8px] bg-black"
            >
              <img
                src={templatePosterUrl}
                alt={`${templateTitle} (${labels.templateOriginalTitle})`}
                className="max-h-72 w-full object-contain"
              />
            </a>
          ) : (
            <p className="py-10 text-center text-[12px] opacity-60">{labels.noTemplatePreview}</p>
          )}
        </div>

        <div
          data-qc-compare-result
          className="flex flex-col rounded-[12px] border border-hairline bg-[var(--admin-wash)] p-2.5"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-[11px] font-medium opacity-75">{labels.outputTitle}</p>
            {resultUrl ? (
              <a
                href={resultUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] underline underline-offset-2 opacity-70"
              >
                {labels.openOriginal}
              </a>
            ) : null}
          </div>
          {resultUrl ? (
            resultIsVideo ? (
              <video
                ref={rightRef}
                src={resultUrl}
                poster={resultPosterUrl ?? undefined}
                controls
                playsInline
                preload="metadata"
                className="max-h-72 w-full rounded-[8px] bg-black"
              />
            ) : (
              <a
                href={resultUrl}
                target="_blank"
                rel="noreferrer"
                className="block overflow-hidden rounded-[8px] bg-black"
              >
                <img
                  src={resultUrl}
                  alt={labels.outputTitle}
                  className="max-h-72 w-full object-contain"
                />
              </a>
            )
          ) : (
            <p className="py-10 text-center text-[12px] opacity-60">{labels.noOutput}</p>
          )}
        </div>
      </div>
    </div>
  );
}
