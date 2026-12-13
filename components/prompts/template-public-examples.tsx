'use client';

import { useEffect, useRef, useState } from 'react';
import type { PublicTemplateExample } from '@/lib/prompts/public-examples';

export interface PublicTemplateExamplesCopy {
  heading: string;
  note: string;
  inputLabel: string;
  compareMain?: string;
  compareOther?: string;
  compareNote?: string;
  close: string;
  openItem: string;
}

export interface MainShowcaseMedia {
  medium: 'video' | 'image';
  videoUrl: string | null;
  posterUrl: string | null;
  aspect: string;
}

function toAspectRatioStyle(aspect: string): string {
  const parts = aspect.split(':');
  return parts.length === 2 && parts[0] && parts[1] ? `${parts[0]} / ${parts[1]}` : '9 / 16';
}

/**
 * Compact strip rendered subtly beneath a template's showcase so prospective buyers can inspect
 * how additional real photos look inside the exact same template format. Opens a native `<dialog>`
 * lightbox on click. Never surfaces internal QC scores, model names, or private identifiers.
 */
export function TemplatePublicExamples({
  examples,
  copy,
  mainShowcase = null,
  className = 'mt-4 border-t border-black/10 pt-3.5',
}: {
  examples: readonly PublicTemplateExample[];
  copy: PublicTemplateExamplesCopy;
  mainShowcase?: MainShowcaseMedia | null;
  className?: string;
}) {
  const [active, setActive] = useState<PublicTemplateExample | null>(null);
  const [compareId, setCompareId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const compareMainRef = useRef<HTMLVideoElement | null>(null);
  const compareOtherRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (active && !dialog.open) {
      compareMainRef.current?.pause();
      compareOtherRef.current?.pause();
      dialog.showModal();
    } else if (!active && dialog.open) {
      dialog.close();
      void compareMainRef.current?.play().catch(() => {});
      void compareOtherRef.current?.play().catch(() => {});
    }
  }, [active]);

  if (examples.length === 0) return null;

  const videoExamples = examples.filter((item) => item.medium === 'video');
  const activeCompare = videoExamples.find((item) => item.id === compareId) ?? videoExamples[0] ?? null;
  const showVideoCompare = Boolean(
    mainShowcase?.medium === 'video' && mainShowcase.videoUrl && activeCompare,
  );
  const compareRatio = toAspectRatioStyle(mainShowcase?.aspect ?? activeCompare?.aspect ?? '9:16');

  return (
    <section data-template-public-examples className={className} aria-label={copy.heading}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-[-0.01em] text-black/80">{copy.heading}</h2>
        <p className="text-[11px] text-black/50">{copy.note}</p>
      </div>

      {showVideoCompare && mainShowcase?.videoUrl && activeCompare ? (
        <div className="mt-2.5">
          <div data-template-video-compare className="grid grid-cols-2 gap-2.5">
            <figure className="overflow-hidden rounded-xl border border-black/10 bg-[#0B0C0E]">
              <div className="relative w-full overflow-hidden bg-black" style={{ aspectRatio: compareRatio }}>
                <video
                  ref={compareMainRef}
                  src={mainShowcase.videoUrl}
                  poster={mainShowcase.posterUrl ?? undefined}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  className="h-full w-full object-cover"
                />
                <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                  {copy.compareMain ?? copy.heading}
                </span>
              </div>
            </figure>
            <figure className="overflow-hidden rounded-xl border border-black/10 bg-[#0B0C0E]">
              <div className="relative w-full overflow-hidden bg-black" style={{ aspectRatio: compareRatio }}>
                <video
                  ref={compareOtherRef}
                  key={activeCompare.id}
                  src={activeCompare.resultUrl}
                  poster={activeCompare.posterUrl ?? undefined}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  onLoadedData={() => {
                    if (compareMainRef.current) {
                      try {
                        compareMainRef.current.currentTime = 0;
                      } catch {
                        // ignore seek before metadata
                      }
                    }
                  }}
                  className="h-full w-full object-cover"
                />
                <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                  {copy.compareOther ?? copy.inputLabel}
                </span>
                {activeCompare.inputThumbUrl ? (
                  <span className="pointer-events-none absolute bottom-2 left-2 h-8 w-8 overflow-hidden rounded-full border border-white/85 bg-black/40 shadow-sm">
                    {/* eslint-disable-next-line @next/next/no-img-element -- public sample face thumbnail */}
                    <img
                      src={activeCompare.inputThumbUrl}
                      alt={copy.inputLabel}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  </span>
                ) : null}
              </div>
            </figure>
          </div>
          {copy.compareNote ? (
            <p className="mt-1.5 text-[11px] text-black/55">{copy.compareNote}</p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-2.5 flex flex-wrap gap-2.5">
        {examples.map((item, idx) => {
          const previewSrc = item.medium === 'video' ? item.posterUrl : item.resultUrl;
          const canSwitchInline = Boolean(
            item.medium === 'video' && mainShowcase?.medium === 'video' && mainShowcase.videoUrl,
          );
          const selected = canSwitchInline && activeCompare?.id === item.id;
          return (
            <div key={item.id} className="relative">
              <button
                type="button"
                data-template-public-example={item.id}
                aria-pressed={canSwitchInline ? selected : undefined}
                onClick={() => {
                  if (canSwitchInline) {
                    setCompareId(item.id);
                  } else {
                    setActive(item);
                  }
                }}
                aria-label={`${copy.openItem} ${idx + 1}`}
                className={`group relative flex h-24 w-[4.25rem] shrink-0 overflow-hidden rounded-xl border bg-[#0B0C0E] text-left transition hover:border-black/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:h-28 sm:w-20 ${
                  selected ? 'border-2 border-[#09090B]' : 'border-black/10'
                }`}
              >
              {previewSrc ? (
                // eslint-disable-next-line @next/next/no-img-element -- public R2/Supabase example preview
                <img
                  src={previewSrc}
                  alt={copy.openItem}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                />
              ) : (
                <video
                  src={item.resultUrl}
                  muted
                  playsInline
                  preload="metadata"
                  className="h-full w-full object-cover"
                />
              )}

              {item.medium === 'video' ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/65 text-white"
                >
                  <svg viewBox="0 0 16 16" className="h-2.5 w-2.5 fill-current">
                    <path d="M5 3.5v9l7-4.5-7-4.5Z" />
                  </svg>
                </span>
              ) : null}

              {item.inputThumbUrl ? (
                <span className="pointer-events-none absolute bottom-1.5 left-1.5 h-7 w-7 overflow-hidden rounded-full border border-white/85 bg-black/40 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element -- public sample face thumbnail */}
                  <img
                    src={item.inputThumbUrl}
                    alt={copy.inputLabel}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </span>
              ) : null}
              </button>
              {canSwitchInline && (
                <button
                  type="button"
                  onClick={() => setActive(item)}
                  aria-label={`${copy.openItem} ${idx + 1} ↗`}
                  className="absolute right-1 bottom-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/75 text-[10px] font-bold text-white hover:bg-black"
                >
                  ↗
                </button>
              )}
            </div>
          );
        })}
      </div>

      <dialog
        ref={dialogRef}
        onCancel={(event) => {
          event.preventDefault();
          setActive(null);
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) setActive(null);
        }}
        className="m-auto w-[min(92vw,32rem)] rounded-2xl border border-white/15 bg-[#0B0C0E] p-3 text-white shadow-2xl backdrop:bg-black/75"
      >
        {active ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {active.inputThumbUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- public sample face thumbnail
                  <img
                    src={active.inputThumbUrl}
                    alt={copy.inputLabel}
                    className="h-8 w-8 rounded-full border border-white/25 object-cover"
                  />
                ) : null}
                <div>
                  <p className="text-xs font-semibold text-white">{copy.heading}</p>
                  <p className="text-[11px] text-white/65">{copy.note}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActive(null)}
                className="inline-flex h-8 items-center rounded-lg border border-white/20 px-2.5 text-xs font-medium text-white hover:bg-white/10"
              >
                {copy.close}
              </button>
            </div>

            <div className="flex max-h-[75vh] items-center justify-center overflow-hidden rounded-xl bg-black">
              {active.medium === 'video' ? (
                <video
                  src={active.resultUrl}
                  poster={active.posterUrl ?? undefined}
                  controls
                  autoPlay
                  loop
                  playsInline
                  className="max-h-[72vh] w-full object-contain"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- public R2/Supabase example image
                <img
                  src={active.resultUrl}
                  alt={copy.openItem}
                  className="max-h-[72vh] w-full object-contain"
                />
              )}
            </div>
          </div>
        ) : null}
      </dialog>
    </section>
  );
}
