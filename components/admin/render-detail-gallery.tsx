'use client';

import { useState } from 'react';
import { QcMediaLightbox, type QcMediaSlideItem } from '@/components/admin/qc-media-lightbox';

export interface RenderDetailOutputFrame {
  frame: number;
  label: string;
  viewUrl: string;
  downloadUrl: string;
}

export interface RenderDetailGalleryProps {
  templateTitle: string;
  inputUrl: string | null;
  templatePosterUrl: string | null;
  frames: RenderDetailOutputFrame[];
  labels: {
    inputTitle: string;
    templateOriginalTitle: string;
    outputTitle: string;
    openOriginal: string;
    openResult: string;
    downloadResult: string;
    noTemplatePreview: string;
    noInput: string;
    openFullscreenSlides: string;
    openFullscreenCompare: string;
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
 * Click-to-zoom & fullscreen slide gallery (`QcMediaLightbox`) for single or multi-shot image
 * results inside `/admin/renders/[id]`.
 */
export function RenderDetailGallery({
  templateTitle,
  inputUrl,
  templatePosterUrl,
  frames,
  labels,
}: RenderDetailGalleryProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  if (frames.length === 0) return null;

  const slides: QcMediaSlideItem[] = frames.map((item, index) => ({
    index,
    resultUrl: item.viewUrl,
    downloadUrl: item.downloadUrl,
    originalUrl: templatePosterUrl,
  }));

  const openAt = (index: number) => {
    setActiveIndex(index);
    setOpen(true);
  };

  const single = frames.length === 1 ? frames[0] : null;
  const fullscreenButtonLabel =
    frames.length > 1
      ? labels.openFullscreenSlides.replace('{count}', String(frames.length))
      : labels.openFullscreenCompare;

  return (
    <>
      <div className="mb-1 flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          data-render-open-lightbox
          onClick={() => openAt(activeIndex)}
          className="admin-btn admin-btn-primary"
        >
          {fullscreenButtonLabel}
        </button>
      </div>

      {single ? (
        <>
          <div className="admin-render-preview-frame">
            <button
              type="button"
              onClick={() => openAt(0)}
              className="block w-full cursor-zoom-in"
              aria-label={labels.openFullscreenCompare}
            >
              <img
                src={single.viewUrl}
                alt={labels.outputTitle}
                className="admin-render-preview-img"
              />
            </button>
          </div>
          <div className="admin-action-row">
            <a href={single.downloadUrl} className="admin-btn admin-btn-primary">
              {labels.downloadResult}
            </a>
            <a
              href={single.viewUrl}
              target="_blank"
              rel="noreferrer"
              className="admin-btn"
            >
              {labels.openResult}
            </a>
          </div>
        </>
      ) : (
        <div className="admin-render-set-grid">
          {frames.map((item, idx) => (
            <div key={item.frame} className="admin-render-set-item">
              <div className="admin-render-preview-frame">
                <button
                  type="button"
                  onClick={() => openAt(idx)}
                  className="block w-full cursor-zoom-in"
                  aria-label={item.label}
                >
                  <img
                    src={item.viewUrl}
                    alt={item.label}
                    className="admin-render-preview-img"
                  />
                </button>
              </div>
              <div className="admin-render-media-head">
                <span className="admin-cell-sub">{item.label}</span>
                <div className="admin-action-row">
                  <a
                    href={item.viewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="admin-btn"
                  >
                    {labels.openResult}
                  </a>
                  <a href={item.downloadUrl} className="admin-btn admin-btn-primary">
                    {labels.downloadResult}
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <QcMediaLightbox
        open={open}
        activeIndex={activeIndex}
        onSelectIndex={setActiveIndex}
        onClose={() => setOpen(false)}
        templateTitle={templateTitle}
        slides={slides}
        inputUrl={inputUrl}
        labels={{
          inputTitle: labels.inputTitle,
          templateOriginalTitle: labels.templateOriginalTitle,
          outputTitle: labels.outputTitle,
          openOriginal: labels.openOriginal,
          noTemplatePreview: labels.noTemplatePreview,
          noInput: labels.noInput,
          previousSlide: labels.previousSlide,
          nextSlide: labels.nextSlide,
          closeLightbox: labels.closeLightbox,
          lightboxModeCompare: labels.lightboxModeCompare,
          lightboxModeSingle: labels.lightboxModeSingle,
          lightboxDownload: labels.lightboxDownload,
          lightboxShotLabel: labels.lightboxShotLabel,
          lightboxKeyboardHint: labels.lightboxKeyboardHint,
        }}
      />
    </>
  );
}
