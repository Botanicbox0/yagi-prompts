'use client';

import { useRef, useState, type ReactNode } from 'react';
import { QcMediaLightbox, type QcMediaSlideItem } from '@/components/admin/qc-media-lightbox';

export interface QcVideoCompareFrame {
  position: number;
  stepId: string;
  url: string;
  downloadUrl: string;
  mime: string;
}

export interface QcVideoCompareProps {
  templateTitle: string;
  templateVideoUrl: string | null;
  templatePosterUrl: string | null;
  templateGalleryUrls?: string[];
  inputUrl?: string | null;
  resultUrl: string | null;
  resultPosterUrl: string | null;
  resultFrames?: QcVideoCompareFrame[];
  resultMime: string | null;
  medium: 'video' | 'image';
  subjectLabel?: string | null;
  subjectThumbUrl?: string | null;
  actionSlot?: ReactNode;
  labels: {
    templateOriginalTitle: string;
    outputTitle: string;
    inputTitle?: string;
    showcaseFaceUnlinked?: string;
    qcSubjectInput?: string;
    syncPlay: string;
    syncPause: string;
    syncRestart: string;
    noTemplatePreview: string;
    noInput?: string;
    noOutput: string;
    openOriginal: string;
    openFullscreenSlides?: string;
    openFullscreenCompare?: string;
    framesCount?: string;
    previousSlide?: string;
    nextSlide?: string;
    closeLightbox?: string;
    lightboxModeCompare?: string;
    lightboxModeSingle?: string;
    lightboxDownload?: string;
    lightboxShotLabel?: string;
    lightboxKeyboardHint?: string;
  };
}

/**
 * Side-by-side comparison between TWINGS's template original (`templateVideoUrl` /
 * `templatePosterUrl` / `templateGalleryUrls`) and the generated QC test output (`resultUrl` /
 * `resultFrames`), with synchronized video playback and a 1-click fullscreen slide lightbox for
 * single or multi-shot image renders.
 */
export function QcVideoCompare({
  templateTitle,
  templateVideoUrl,
  templatePosterUrl,
  templateGalleryUrls,
  inputUrl,
  resultUrl,
  resultPosterUrl,
  resultFrames,
  resultMime,
  medium,
  subjectLabel = null,
  subjectThumbUrl = null,
  actionSlot = null,
  labels,
}: QcVideoCompareProps) {
  const leftRef = useRef<HTMLVideoElement | null>(null);
  const rightRef = useRef<HTMLVideoElement | null>(null);
  const syncGuardRef = useRef(false);
  const [syncPlaying, setSyncPlaying] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const resultIsVideo = Boolean(resultUrl && medium === 'video' && !resultMime?.startsWith('image/'));
  const bothVideos = Boolean(templateVideoUrl && resultIsVideo);

  const slides: QcMediaSlideItem[] =
    !resultIsVideo && resultFrames && resultFrames.length > 0
      ? resultFrames.map((frame, index) => ({
          index,
          stepId: frame.stepId,
          resultUrl: frame.url,
          downloadUrl: frame.downloadUrl,
          originalUrl: templateGalleryUrls?.[index] ?? templatePosterUrl,
        }))
      : !resultIsVideo && resultUrl
        ? [
            {
              index: 0,
              resultUrl,
              downloadUrl: resultUrl.includes('?') ? `${resultUrl}&download=1` : `${resultUrl}?download=1`,
              originalUrl: templateGalleryUrls?.[0] ?? templatePosterUrl,
            },
          ]
        : [];

  const safeIndex =
    slides.length > 0 ? Math.max(0, Math.min(activeIndex, slides.length - 1)) : 0;
  const activeSlide = slides[safeIndex];
  const displayOriginalPosterUrl = activeSlide?.originalUrl ?? templatePosterUrl;
  const displayResultUrl = activeSlide?.resultUrl ?? resultUrl;

  const openLightboxAt = (index: number) => {
    setActiveIndex(index);
    setLightboxOpen(true);
  };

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
      try {
        right.currentTime = left.currentTime;
      } catch {
        // Seek alignment can throw before metadata loads; ignore safely.
      }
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

  const mirrorPauseFrom = (source: 'left' | 'right') => {
    setSyncPlaying(false);
    if (!bothVideos || syncGuardRef.current) return;
    const peer = source === 'left' ? rightRef.current : leftRef.current;
    if (!peer || peer.paused) return;
    syncGuardRef.current = true;
    peer.pause();
    queueMicrotask(() => {
      syncGuardRef.current = false;
    });
  };

  const mirrorPlayFrom = (source: 'left' | 'right') => {
    setSyncPlaying(true);
    if (!bothVideos || syncGuardRef.current) return;
    const self = source === 'left' ? leftRef.current : rightRef.current;
    const peer = source === 'left' ? rightRef.current : leftRef.current;
    if (!self || !peer) return;
    syncGuardRef.current = true;
    try {
      if (Math.abs(peer.currentTime - self.currentTime) > 0.15) {
        peer.currentTime = self.currentTime;
      }
    } catch {
      // ignore unready seek
    }
    if (peer.paused) {
      void safePlay(peer);
    }
    queueMicrotask(() => {
      syncGuardRef.current = false;
    });
  };

  const mirrorSeekFrom = (source: 'left' | 'right') => {
    if (!bothVideos || syncGuardRef.current) return;
    const self = source === 'left' ? leftRef.current : rightRef.current;
    const peer = source === 'left' ? rightRef.current : leftRef.current;
    if (!self || !peer) return;
    if (Math.abs(peer.currentTime - self.currentTime) <= 0.15) return;
    syncGuardRef.current = true;
    try {
      peer.currentTime = self.currentTime;
    } catch {
      // ignore unready seek
    }
    queueMicrotask(() => {
      syncGuardRef.current = false;
    });
  };

  const fullscreenLabel =
    slides.length > 1
      ? (labels.openFullscreenSlides ?? '전체화면 슬라이드 ({count}장)').replace(
          '{count}',
          String(slides.length),
        )
      : (labels.openFullscreenCompare ?? '전체화면 비교');

  return (
    <div data-qc-compare className="flex flex-col gap-2.5">
      {bothVideos || slides.length > 0 || actionSlot ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {slides.length > 1 ? (
              <span className="rounded-full bg-[var(--admin-wash)] px-2.5 py-1 font-mono text-[11.5px] font-medium text-[var(--admin-ink)] tabular-nums">
                {(labels.framesCount ?? '결과 {count}장').replace('{count}', String(slides.length))}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {bothVideos ? (
              <>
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
              </>
            ) : null}
            {slides.length > 0 ? (
              <button
                type="button"
                data-qc-open-lightbox
                onClick={() => openLightboxAt(safeIndex)}
                className="admin-btn admin-btn-primary text-[12px]"
              >
                {fullscreenLabel}
              </button>
            ) : null}
            {actionSlot}
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        <div
          data-qc-compare-original
          className="flex flex-col rounded-[12px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-2.5"
        >
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-[11px] font-medium text-[var(--admin-muted)]">
                {labels.templateOriginalTitle}
                {slides.length > 1 ? ` · #${safeIndex + 1}` : ''}
              </p>
              {labels.showcaseFaceUnlinked ? (
                <span
                  data-qc-showcase-face-unlinked
                  className="inline-flex items-center rounded-full border border-[var(--admin-line)] bg-white px-2 py-0.5 text-[10px] font-medium text-[var(--admin-muted)]"
                >
                  {labels.showcaseFaceUnlinked}
                </span>
              ) : null}
            </div>
            {displayOriginalPosterUrl && !templateVideoUrl ? (
              <a
                href={displayOriginalPosterUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] text-[var(--admin-muted)] underline underline-offset-2 hover:text-[var(--admin-ink)]"
              >
                {labels.openOriginal}
              </a>
            ) : null}
          </div>
          {templateVideoUrl ? (
            <video
              ref={leftRef}
              src={templateVideoUrl}
              poster={displayOriginalPosterUrl ?? undefined}
              controls
              muted
              playsInline
              preload="metadata"
              onPlay={() => mirrorPlayFrom('left')}
              onPause={() => mirrorPauseFrom('left')}
              onSeeked={() => mirrorSeekFrom('left')}
              onEnded={() => mirrorPauseFrom('left')}
              className="max-h-72 w-full rounded-[8px] bg-black"
            />
          ) : displayOriginalPosterUrl ? (
            slides.length > 0 ? (
              <button
                type="button"
                onClick={() => openLightboxAt(safeIndex)}
                className="block w-full cursor-zoom-in overflow-hidden rounded-[8px] bg-black text-left"
              >
                <img
                  src={displayOriginalPosterUrl}
                  alt={`${templateTitle} (${labels.templateOriginalTitle})`}
                  className="max-h-72 w-full object-contain"
                />
              </button>
            ) : (
              <a
                href={displayOriginalPosterUrl}
                target="_blank"
                rel="noreferrer"
                className="block overflow-hidden rounded-[8px] bg-black"
              >
                <img
                  src={displayOriginalPosterUrl}
                  alt={`${templateTitle} (${labels.templateOriginalTitle})`}
                  className="max-h-72 w-full object-contain"
                />
              </a>
            )
          ) : (
            <p className="py-10 text-center text-[12px] text-[var(--admin-muted)]">
              {labels.noTemplatePreview}
            </p>
          )}
        </div>

        <div
          data-qc-compare-result
          className="flex flex-col rounded-[12px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-2.5"
        >
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-[11px] font-medium text-[var(--admin-muted)]">
                {labels.outputTitle}
                {slides.length > 1 ? ` · #${safeIndex + 1}/${slides.length}` : ''}
              </p>
              {subjectThumbUrl || subjectLabel ? (
                <span
                  data-qc-subject-chip
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--admin-line)] bg-white py-0.5 pl-0.5 pr-2 text-[10.5px] font-medium text-[var(--admin-ink)]"
                >
                  {subjectThumbUrl ? (
                    <img
                      src={subjectThumbUrl}
                      alt={subjectLabel ?? labels.qcSubjectInput ?? 'QC subject'}
                      className="h-5 w-5 rounded-full object-cover"
                    />
                  ) : null}
                  <span>
                    {labels.qcSubjectInput ?? ''}
                    {subjectLabel ? `${labels.qcSubjectInput ? ': ' : ''}${subjectLabel}` : ''}
                  </span>
                </span>
              ) : null}
            </div>
            {resultUrl ? (
              <a
                href={displayResultUrl ?? resultUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] text-[var(--admin-muted)] underline underline-offset-2 hover:text-[var(--admin-ink)]"
              >
                {labels.openOriginal}
              </a>
            ) : null}
          </div>
          {displayResultUrl ? (
            resultIsVideo ? (
              <video
                ref={rightRef}
                src={displayResultUrl}
                poster={resultPosterUrl ?? undefined}
                controls
                playsInline
                preload="metadata"
                onPlay={() => mirrorPlayFrom('right')}
                onPause={() => mirrorPauseFrom('right')}
                onSeeked={() => mirrorSeekFrom('right')}
                onEnded={() => mirrorPauseFrom('right')}
                className="max-h-72 w-full rounded-[8px] bg-black"
              />
            ) : slides.length > 0 ? (
              <button
                type="button"
                onClick={() => openLightboxAt(safeIndex)}
                className="block w-full cursor-zoom-in overflow-hidden rounded-[8px] bg-black text-left"
              >
                <img
                  src={displayResultUrl}
                  alt={labels.outputTitle}
                  className="max-h-72 w-full object-contain"
                />
              </button>
            ) : (
              <a
                href={displayResultUrl}
                target="_blank"
                rel="noreferrer"
                className="block overflow-hidden rounded-[8px] bg-black"
              >
                <img
                  src={displayResultUrl}
                  alt={labels.outputTitle}
                  className="max-h-72 w-full object-contain"
                />
              </a>
            )
          ) : (
            <p className="py-10 text-center text-[12px] text-[var(--admin-muted)]">
              {labels.noOutput}
            </p>
          )}
        </div>
      </div>

      {slides.length > 1 ? (
        <div
          data-qc-output-strip
          className="flex items-center gap-1.5 overflow-x-auto rounded-[10px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-2"
        >
          {slides.map((slide, idx) => {
            const isSelected = idx === safeIndex;
            return (
              <button
                key={`${slide.stepId ?? idx}-${slide.resultUrl}`}
                type="button"
                data-qc-output-frame={slide.index}
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => openLightboxAt(idx)}
                className={`group relative h-16 w-12 shrink-0 overflow-hidden rounded-[6px] border bg-black transition ${
                  isSelected
                    ? 'border-[var(--admin-ink)] ring-2 ring-[var(--admin-ink)]'
                    : 'border-[var(--admin-line-strong)] opacity-85 hover:opacity-100'
                }`}
              >
                <img
                  src={slide.resultUrl}
                  alt={`${labels.outputTitle} ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
                <span className="absolute bottom-0.5 right-0.5 rounded bg-[#09090B]/80 px-1 font-mono text-[10px] leading-tight text-white tabular-nums">
                  {idx + 1}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      <QcMediaLightbox
        open={lightboxOpen}
        activeIndex={safeIndex}
        onSelectIndex={setActiveIndex}
        onClose={() => setLightboxOpen(false)}
        templateTitle={templateTitle}
        slides={slides}
        inputUrl={inputUrl}
        labels={{
          inputTitle: labels.inputTitle ?? '입력 사진',
          templateOriginalTitle: labels.templateOriginalTitle,
          outputTitle: labels.outputTitle,
          openOriginal: labels.openOriginal,
          noTemplatePreview: labels.noTemplatePreview,
          noInput: labels.noInput ?? '',
          previousSlide: labels.previousSlide ?? '이전 사진',
          nextSlide: labels.nextSlide ?? '다음 사진',
          closeLightbox: labels.closeLightbox ?? '전체화면 닫기',
          lightboxModeCompare: labels.lightboxModeCompare ?? '입력·원본 비교',
          lightboxModeSingle: labels.lightboxModeSingle ?? '결과 단독 크게',
          lightboxDownload: labels.lightboxDownload ?? '다운로드',
          lightboxShotLabel: labels.lightboxShotLabel ?? '컷 {index} / {total}',
          lightboxKeyboardHint:
            labels.lightboxKeyboardHint ?? '좌우 화살표(← / →)로 넘기기 · Esc 닫기',
        }}
      />
    </div>
  );
}
