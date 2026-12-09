'use client';

import { useEffect, useId, useRef, useState } from 'react';

export interface QcMediaSlideItem {
  index: number;
  stepId?: string;
  resultUrl: string;
  downloadUrl?: string;
  originalUrl?: string | null;
}

export interface QcMediaLightboxProps {
  open: boolean;
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
  templateTitle: string;
  slides: QcMediaSlideItem[];
  inputUrl?: string | null;
  labels: {
    inputTitle: string;
    templateOriginalTitle: string;
    outputTitle: string;
    openOriginal: string;
    noTemplatePreview: string;
    noInput: string;
    previousSlide: string;
    nextSlide: string;
    closeLightbox: string;
    lightboxModeCompare: string;
    lightboxModeSingle: string;
    lightboxDownload: string;
    lightboxShotLabel: string;
    lightboxKeyboardHint: string;
  };
}

/**
 * Fullscreen slide gallery popup (`<dialog>`) for reviewing multi-shot or single QC image renders
 * directly from `/admin/prompts/qc`, `/admin/prompts/[id]`, and `/admin/prompts/[id]/inspect`.
 * Supports `ArrowLeft` / `ArrowRight` / `Escape`, synchronized compare vs single-zoom toggle,
 * and instant bottom filmstrip navigation.
 */
export function QcMediaLightbox({
  open,
  activeIndex,
  onSelectIndex,
  onClose,
  templateTitle,
  slides,
  inputUrl,
  labels,
}: QcMediaLightboxProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const [viewMode, setViewMode] = useState<'compare' | 'single'>('compare');

  const safeIndex =
    slides.length > 0 ? Math.max(0, Math.min(activeIndex, slides.length - 1)) : 0;
  const activeSlide = slides[safeIndex];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open || slides.length <= 1) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onSelectIndex((safeIndex - 1 + slides.length) % slides.length);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        onSelectIndex((safeIndex + 1) % slides.length);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, safeIndex, slides.length, onSelectIndex]);

  if (!open || !activeSlide) return null;

  const shotText = labels.lightboxShotLabel
    .replace('{index}', String(safeIndex + 1))
    .replace('{total}', String(slides.length));

  const goPrev = () => {
    if (slides.length <= 1) return;
    onSelectIndex((safeIndex - 1 + slides.length) % slides.length);
  };

  const goNext = () => {
    if (slides.length <= 1) return;
    onSelectIndex((safeIndex + 1) % slides.length);
  };

  const showOriginalPane = viewMode === 'compare';
  const showInputPane = viewMode === 'compare' && Boolean(inputUrl);

  return (
    <dialog
      ref={dialogRef}
      data-qc-lightbox
      aria-labelledby={titleId}
      onClose={() => onClose()}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          dialogRef.current?.close();
        }
      }}
      className="fixed inset-0 z-50 m-0 flex h-dvh max-h-none w-screen max-w-none flex-col border-0 bg-[#09090B]/95 p-0 text-[#F4F4F6] backdrop:bg-black/85"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3 md:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <h3 id={titleId} className="truncate text-[14px] font-semibold tracking-tight text-white">
            {templateTitle}
          </h3>
          <span
            data-qc-lightbox-counter
            className="shrink-0 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 font-mono text-[12px] font-medium tabular-nums text-white"
          >
            {shotText}
          </span>
          {activeSlide.stepId ? (
            <span className="hidden shrink-0 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[11px] text-white/75 sm:inline-flex">
              {activeSlide.stepId}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={templateTitle}
            className="inline-flex rounded-full border border-white/15 bg-white/5 p-0.5 text-[12px]"
          >
            <button
              type="button"
              onClick={() => setViewMode('compare')}
              aria-pressed={viewMode === 'compare'}
              className={`min-h-[30px] rounded-full px-3 font-medium transition ${
                viewMode === 'compare'
                  ? 'bg-white text-[#09090B]'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              {labels.lightboxModeCompare}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('single')}
              aria-pressed={viewMode === 'single'}
              className={`min-h-[30px] rounded-full px-3 font-medium transition ${
                viewMode === 'single'
                  ? 'bg-white text-[#09090B]'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              {labels.lightboxModeSingle}
            </button>
          </div>

          <a
            href={activeSlide.resultUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center rounded-full border border-white/15 bg-white/5 px-3 text-[12px] font-medium text-white/90 hover:bg-white/15"
          >
            {labels.openOriginal}
          </a>
          <a
            href={activeSlide.downloadUrl ?? activeSlide.resultUrl}
            download
            className="inline-flex h-9 items-center rounded-full border border-white/15 bg-white/5 px-3 text-[12px] font-medium text-white/90 hover:bg-white/15"
          >
            {labels.lightboxDownload}
          </a>
          <button
            type="button"
            data-qc-lightbox-close
            aria-label={labels.closeLightbox}
            onClick={() => dialogRef.current?.close()}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/10 text-[18px] leading-none text-white transition hover:bg-white/20"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-12 py-4 md:px-16">
        {slides.length > 1 ? (
          <button
            type="button"
            data-qc-lightbox-prev
            aria-label={labels.previousSlide}
            onClick={goPrev}
            className="absolute left-3 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/75 text-[18px] text-white transition hover:bg-white hover:text-[#09090B] md:left-5"
          >
            ‹
          </button>
        ) : null}

        <div
          className={
            viewMode === 'single'
              ? 'flex h-full w-full items-center justify-center'
              : showInputPane
                ? 'grid h-full w-full max-w-[1440px] items-center gap-3 md:grid-cols-[minmax(0,0.65fr)_minmax(0,1fr)_minmax(0,1.25fr)]'
                : 'grid h-full w-full max-w-[1320px] items-center gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]'
          }
        >
          {showInputPane && inputUrl ? (
            <div className="flex min-h-0 flex-col rounded-[12px] border border-white/10 bg-white/[0.04] p-2.5">
              <p className="mb-1.5 text-[11px] font-medium text-white/70">{labels.inputTitle}</p>
              <div className="flex min-h-0 items-center justify-center overflow-hidden rounded-[8px] bg-black">
                <img
                  src={inputUrl}
                  alt={labels.inputTitle}
                  className="max-h-[calc(100dvh-230px)] w-full object-contain"
                />
              </div>
            </div>
          ) : null}

          {showOriginalPane ? (
            <div className="flex min-h-0 flex-col rounded-[12px] border border-white/10 bg-white/[0.04] p-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-white/70">
                  {labels.templateOriginalTitle}
                </p>
                {activeSlide.originalUrl ? (
                  <a
                    href={activeSlide.originalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-white/60 underline underline-offset-2 hover:text-white"
                  >
                    {labels.openOriginal}
                  </a>
                ) : null}
              </div>
              <div className="flex min-h-0 items-center justify-center overflow-hidden rounded-[8px] bg-black">
                {activeSlide.originalUrl ? (
                  <img
                    src={activeSlide.originalUrl}
                    alt={`${templateTitle} (${labels.templateOriginalTitle})`}
                    className="max-h-[calc(100dvh-230px)] w-full object-contain"
                  />
                ) : (
                  <p className="py-16 text-center text-[12px] text-white/50">
                    {labels.noTemplatePreview}
                  </p>
                )}
              </div>
            </div>
          ) : null}

          <div
            className={
              viewMode === 'single'
                ? 'flex h-full min-h-0 w-full items-center justify-center'
                : 'flex min-h-0 flex-col rounded-[12px] border border-white/25 bg-white/[0.06] p-2.5 shadow-2xl'
            }
          >
            {viewMode === 'compare' ? (
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-white">
                  {labels.outputTitle} · {shotText}
                </p>
              </div>
            ) : null}
            <div className="flex min-h-0 items-center justify-center overflow-hidden rounded-[8px] bg-black">
              <img
                src={activeSlide.resultUrl}
                alt={`${labels.outputTitle} ${safeIndex + 1}`}
                className={
                  viewMode === 'single'
                    ? 'max-h-[calc(100dvh-200px)] max-w-full object-contain'
                    : 'max-h-[calc(100dvh-230px)] w-full object-contain'
                }
              />
            </div>
          </div>
        </div>

        {slides.length > 1 ? (
          <button
            type="button"
            data-qc-lightbox-next
            aria-label={labels.nextSlide}
            onClick={goNext}
            className="absolute right-3 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/75 text-[18px] text-white transition hover:bg-white hover:text-[#09090B] md:right-5"
          >
            ›
          </button>
        ) : null}
      </div>

      <footer className="flex items-center justify-between gap-4 border-t border-white/10 px-4 py-2.5 md:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-0.5">
          {slides.map((slide, idx) => {
            const selected = idx === safeIndex;
            return (
              <button
                key={`${slide.stepId ?? idx}-${slide.resultUrl}`}
                type="button"
                data-qc-lightbox-thumb={idx}
                aria-current={selected ? 'true' : undefined}
                onClick={() => onSelectIndex(idx)}
                className={`relative h-14 w-11 shrink-0 overflow-hidden rounded-[6px] border bg-black transition ${
                  selected
                    ? 'border-white ring-2 ring-white/80'
                    : 'border-white/15 opacity-60 hover:opacity-100'
                }`}
              >
                <img
                  src={slide.resultUrl}
                  alt={`${labels.outputTitle} ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
                <span className="absolute bottom-0.5 right-0.5 rounded bg-black/80 px-1 font-mono text-[10px] leading-tight text-white tabular-nums">
                  {idx + 1}
                </span>
              </button>
            );
          })}
        </div>
        <p className="hidden shrink-0 text-[11px] text-white/55 lg:block">
          {labels.lightboxKeyboardHint}
        </p>
      </footer>
    </dialog>
  );
}
