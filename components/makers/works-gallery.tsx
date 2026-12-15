'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * docs/PLATFORM-2.0.md §20.2 — a creative's selected work: a masonry of images and silent films in
 * the creative's order, each opening full-screen with its title, caption and the original post.
 * Films play only while on screen (muted, inline) so a page of twelve does not run twelve decoders.
 */
export interface GalleryWork { id: string; kind: 'image' | 'video'; src: string; width: number | null; height: number | null; title: string | null; caption: string | null; linkUrl: string | null }
export interface GalleryLabels { viewOriginal: string; close: string; previous: string; next: string; workLabel: string }

function InViewVideo({
  src,
  className,
  label,
  onDimensions,
}: {
  src: string;
  className: string;
  label: string;
  onDimensions?: (w: number, h: number) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.muted = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) void video.play().catch(() => { /* autoplay refused: the poster frame stays */ });
      else video.pause();
    }, { threshold: 0.35 });
    observer.observe(video);
    return () => observer.disconnect();
  }, []);
  return (
    <video
      ref={ref}
      src={`${src}#t=0.1`}
      aria-label={label}
      muted
      loop
      playsInline
      preload="metadata"
      onLoadedMetadata={(event) => {
        const v = event.currentTarget;
        if (v.videoWidth > 0 && v.videoHeight > 0) {
          onDimensions?.(v.videoWidth, v.videoHeight);
        }
        if (v.currentTime === 0 && v.duration > 0.2) {
          try {
            v.currentTime = 0.1;
          } catch {
            /* seeking before full buffer is harmless */
          }
        }
      }}
      className={className}
    />
  );
}

const INITIAL_VISIBLE_WORKS = 12;

export function WorksGallery({
  works,
  labels,
  theme = 'light',
}: {
  works: GalleryWork[];
  labels: GalleryLabels;
  theme?: 'light' | 'dark';
}) {
  const dark = theme === 'dark';
  const [open, setOpen] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [videoRatios, setVideoRatios] = useState<Record<string, string>>({});
  const dialog = useRef<HTMLDialogElement>(null);
  const count = works.length;
  const visibleWorks = expanded || count <= INITIAL_VISIBLE_WORKS ? works : works.slice(0, INITIAL_VISIBLE_WORKS);
  const label = (n: number) => labels.workLabel.replace('{n}', String(n + 1)).replace('{count}', String(count));

  const show = useCallback((index: number | null) => {
    setOpen(index);
    const node = dialog.current;
    if (!node) return;
    if (index === null) { if (node.open) node.close(); }
    else if (!node.open) node.showModal();
  }, []);

  useEffect(() => {
    if (open === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') setOpen((value) => (value === null ? value : (value + 1) % count));
      if (event.key === 'ArrowLeft') setOpen((value) => (value === null ? value : (value - 1 + count) % count));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, count]);

  const current = open === null ? null : works[open] ?? null;
  return (
    <>
      <ul data-creative-works={count} className="columns-2 gap-3 sm:gap-4 lg:columns-3 [&>li]:mb-3 sm:[&>li]:mb-4">
        {visibleWorks.map((work, index) => {
          const fallbackRatio = work.kind === 'video' ? '16 / 9' : '4 / 5';
          const ratio = work.width && work.height ? `${work.width} / ${work.height}` : (videoRatios[work.id] ?? fallbackRatio);
          return (
            <li key={work.id} data-creative-work={work.id} className="break-inside-avoid">
              <button
                type="button"
                onClick={() => show(index)}
                aria-label={work.title ?? label(index)}
                className={`group relative block w-full overflow-hidden rounded-[1.25rem] text-left focus-visible:outline-2 focus-visible:outline-offset-2 ${
                  dark ? 'bg-[#101013] ring-1 ring-white/[0.06]' : 'bg-black/[0.04]'
                }`}
                style={{ aspectRatio: ratio }}
              >
                {work.kind === 'image'
                  // eslint-disable-next-line @next/next/no-img-element -- gateway-served creative work
                  ? <img src={work.src} alt={work.title ?? ''} loading={index < 8 ? 'eager' : 'lazy'} decoding="async" className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]" />
                  : (
                      <InViewVideo
                        src={work.src}
                        label={work.title ?? label(index)}
                        className="h-full w-full object-cover"
                        onDimensions={(w, h) =>
                          setVideoRatios((prev) => (prev[work.id] ? prev : { ...prev, [work.id]: `${w} / ${h}` }))
                        }
                      />
                    )}
                {work.kind === 'video' ? (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-2.5 right-2.5 inline-flex size-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm"
                  >
                    <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                  </span>
                ) : null}
                {(work.title || work.kind === 'video') && (
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-black/60 via-black/10 to-transparent p-3.5 pt-10 text-white opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                    <span className="truncate text-sm font-medium">{work.title}</span>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {!expanded && count > INITIAL_VISIBLE_WORKS ? (
        <div className="mt-5 flex justify-center">
          <button
            type="button"
            data-creative-works-more
            onClick={() => setExpanded(true)}
            className={`inline-flex min-h-10 items-center rounded-full border px-5 text-xs font-semibold transition-colors ${
              dark
                ? 'border-white/[0.14] bg-[#17171C] text-[#EFEFF1] hover:border-white/[0.3]'
                : 'border-[#09090B]/15 bg-white text-[#09090B] hover:border-[#09090B]'
            }`}
          >
            + {count - INITIAL_VISIBLE_WORKS}
          </button>
        </div>
      ) : null}

      <dialog
        ref={dialog}
        data-creative-lightbox
        onClose={() => setOpen(null)}
        onClick={(event) => { if (event.target === event.currentTarget) show(null); }}
        className="m-0 h-dvh max-h-none w-screen max-w-none bg-black/92 p-0 text-white backdrop:bg-black/80"
      >
        {current && (
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
              <p className="font-mono text-xs opacity-70">{label(open!)}</p>
              <button type="button" onClick={() => show(null)} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-sm hover:bg-white/10" aria-label={labels.close}>✕</button>
            </div>
            <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-16">
              {current.kind === 'image'
                // eslint-disable-next-line @next/next/no-img-element -- gateway-served creative work
                ? <img key={current.id} src={current.src} alt={current.title ?? ''} className="max-h-full max-w-full rounded-xl object-contain" />
                : <video key={current.id} src={current.src} controls autoPlay muted loop playsInline className="max-h-full max-w-full rounded-xl" />}
              {count > 1 && <>
                <button type="button" onClick={() => setOpen((open! - 1 + count) % count)} aria-label={labels.previous} className="absolute top-1/2 left-2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-lg backdrop-blur hover:bg-white/20 sm:left-4">‹</button>
                <button type="button" onClick={() => setOpen((open! + 1) % count)} aria-label={labels.next} className="absolute top-1/2 right-2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-lg backdrop-blur hover:bg-white/20 sm:right-4">›</button>
              </>}
            </div>
            {(current.title || current.caption || current.linkUrl) && (
              <div className="mx-auto w-full max-w-2xl px-5 pt-4 pb-6 text-center">
                {current.title && <p className="text-base font-semibold">{current.title}</p>}
                {current.caption && <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-line text-white/75">{current.caption}</p>}
                {current.linkUrl && <a href={current.linkUrl} target="_blank" rel="noopener noreferrer nofollow" className="mt-3 inline-flex min-h-11 items-center text-sm underline underline-offset-4">{labels.viewOriginal} ↗</a>}
              </div>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}
