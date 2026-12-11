'use client';

import { useEffect, useRef, useState } from 'react';
import type { PublicTemplateExample } from '@/lib/prompts/public-examples';

export interface PublicTemplateExamplesCopy {
  heading: string;
  note: string;
  inputLabel: string;
  close: string;
  openItem: string;
}

/**
 * Compact strip rendered subtly beneath a template's showcase so prospective buyers can inspect
 * how additional real photos look inside the exact same template format. Opens a native `<dialog>`
 * lightbox on click. Never surfaces internal QC scores, model names, or private identifiers.
 */
export function TemplatePublicExamples({
  examples,
  copy,
  className = 'mt-4 border-t border-black/10 pt-3.5',
}: {
  examples: readonly PublicTemplateExample[];
  copy: PublicTemplateExamplesCopy;
  className?: string;
}) {
  const [active, setActive] = useState<PublicTemplateExample | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (active && !dialog.open) {
      dialog.showModal();
    } else if (!active && dialog.open) {
      dialog.close();
    }
  }, [active]);

  if (examples.length === 0) return null;

  return (
    <section data-template-public-examples className={className} aria-label={copy.heading}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-[-0.01em] text-black/80">{copy.heading}</h2>
        <p className="text-[11px] text-black/50">{copy.note}</p>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-2.5">
        {examples.map((item) => {
          const previewSrc = item.medium === 'video' ? item.posterUrl : item.resultUrl;
          return (
            <button
              key={item.id}
              type="button"
              data-template-public-example={item.id}
              onClick={() => setActive(item)}
              aria-label={copy.openItem}
              className="group relative flex h-24 w-[4.25rem] shrink-0 overflow-hidden rounded-xl border border-black/10 bg-[#0B0C0E] text-left transition hover:border-black/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:h-28 sm:w-20"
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
