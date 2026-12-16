'use client';

import { useRef, useState } from 'react';
import type { Locale } from '@/lib/i18n/config';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { formatDate, interpolate } from '@/lib/i18n/format';
import type { RenderGalleryItem } from '@/lib/renders/gallery';
import { renderHref, renderMediaHref } from '@/lib/renders/links';
import { templateHref } from '@/lib/prompts/links';
import { identityVerifyHref } from '@/lib/identity/links';
import { stageSteps } from '@/components/renders/stage';
import { shareOrCopy, type ShareOutcome } from '@/components/renders/share-result';

type FilterKind = 'all' | 'video' | 'image';

function nativeAspectCss(aspect: string | null | undefined): string {
  switch (aspect) {
    case '9:16':
      return '9 / 16';
    case '16:9':
      return '16 / 9';
    case '3:4':
      return '3 / 4';
    case '4:3':
      return '4 / 3';
    case '1:1':
      return '1 / 1';
    default:
      return '4 / 5';
  }
}

function ActiveRenderCard({
  item,
  locale,
  dict,
}: {
  item: RenderGalleryItem;
  locale: Locale;
  dict: Dictionary;
}) {
  const r = dict.renders;
  const g = r.gallery;
  const title = locale === 'ko' && item.templateTitleKo ? item.templateTitleKo : item.templateTitle;
  const stage = item.stage ?? 'check';
  const steps = stageSteps(stage);
  const held = item.job.status === 'held';
  const finishing = stage === 'finish';
  const etaCopy = held
    ? r.heldBody
    : finishing
      ? r.wait.finishEta
      : interpolate(r.wait.eta, { minutes: String(item.eta?.minutes ?? (item.job.medium === 'image' ? 2 : 5)) });

  return (
    <article
      data-render-row={item.job.id}
      data-status={item.job.status}
      className="flex items-start gap-4 rounded-[16px] border border-[#09090B]/[0.08] bg-white p-4"
    >
      <a
        href={renderHref(item.job.id)}
        className="relative aspect-[4/5] w-20 shrink-0 overflow-hidden rounded-[12px] bg-[#09090B] sm:w-24"
      >
        {item.templatePosterSrc ? (
          // eslint-disable-next-line @next/next/no-img-element -- public template poster preview
          <img
            src={item.templatePosterSrc}
            alt={title}
            loading="lazy"
            className="h-full w-full object-cover opacity-80"
          />
        ) : null}
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center bg-black/20"
        >
          <span className="size-3 animate-pulse rounded-full bg-[#FF58AE] motion-reduce:animate-none" />
        </span>
      </a>

      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <a
            href={renderHref(item.job.id)}
            className="truncate text-base font-semibold tracking-[-0.015em] text-[#09090B] hover:underline"
          >
            {title}
          </a>
          <span
            data-render-status={item.job.status}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#F4F4F5] px-2.5 py-1 text-xs font-semibold text-[#09090B]"
          >
            <span className="size-1.5 rounded-full bg-[#FF58AE]" aria-hidden="true" />
            {r.status[item.job.status]}
          </span>
        </div>

        <ol className="grid grid-cols-3 gap-1.5" aria-label={r.progressLabel}>
          {steps.map((step) => (
            <li key={step.key} className="space-y-1">
              <div
                className={`h-1.5 rounded-full ${
                  step.state === 'done'
                    ? 'bg-[#09090B]'
                    : step.state === 'current'
                      ? 'bg-[#FF58AE]'
                      : 'bg-[#E4E4E7]'
                }`}
              />
              <p
                className={`truncate text-[11px] ${
                  step.state === 'current'
                    ? 'font-semibold text-[#09090B]'
                    : step.state === 'done'
                      ? 'font-medium text-[#52525B]'
                      : 'text-[#63636B]'
                }`}
              >
                {r.wait.steps[step.key]}
              </p>
            </li>
          ))}
        </ol>

        <p className="text-xs leading-relaxed text-[#52525B]">{etaCopy}</p>

        <div className="flex flex-wrap items-center gap-3 pt-0.5">
          {held ? (
            <a
              href={identityVerifyHref(renderHref(item.job.id))}
              className="inline-flex min-h-9 items-center rounded-full bg-[#FF58AE] px-3.5 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
            >
              {g.verifyNow} →
            </a>
          ) : null}
          <a
            href={renderHref(item.job.id)}
            className="inline-flex min-h-9 items-center text-xs font-semibold text-[#09090B] underline underline-offset-4 hover:opacity-70"
          >
            {g.openProgress} →
          </a>
        </div>
      </div>
    </article>
  );
}

function CompletedRenderCard({
  item,
  locale,
  dict,
}: {
  item: RenderGalleryItem;
  locale: Locale;
  dict: Dictionary;
}) {
  const r = dict.renders;
  const g = r.gallery;
  const title = locale === 'ko' && item.templateTitleKo ? item.templateTitleKo : item.templateTitle;
  const isVideo = item.job.resultMime?.startsWith('video/') ?? false;
  const mediaSrc = renderMediaHref(item.job.id);
  const downloadSrc = renderMediaHref(item.job.id, { download: true });
  const videoPoster = item.posterKey
    ? renderMediaHref(item.job.id, { poster: true })
    : item.templatePosterSrc ?? undefined;

  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [shareOutcome, setShareOutcome] = useState<ShareOutcome | null>(null);

  const togglePlay = async () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      try {
        await el.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  const toggleMute = () => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = !muted;
    setMuted(!muted);
  };

  return (
    <article
      data-render-row={item.job.id}
      data-status={item.job.status}
      className="flex flex-col overflow-hidden rounded-[20px] border border-[#09090B]/[0.08] bg-white"
    >
      <div
        data-render-native-aspect={item.job.aspect}
        className="relative w-full overflow-hidden bg-[#101013]"
        style={{ aspectRatio: nativeAspectCss(item.job.aspect) }}
      >
        {isVideo ? (
          <>
            <video
              ref={videoRef}
              src={mediaSrc}
              {...(videoPoster ? { poster: videoPoster } : {})}
              preload="metadata"
              playsInline
              loop
              muted={muted}
              aria-label={title}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              className="h-full w-full object-cover object-[50%_15%]"
            />
            <button
              type="button"
              onClick={() => void togglePlay()}
              aria-label={playing ? `${title} · ${g.pause}` : `${title} · ${g.play}`}
              className="absolute inset-0 flex items-center justify-center bg-black/10 transition-colors hover:bg-black/20"
            >
              {!playing ? (
                <span className="flex size-12 items-center justify-center rounded-full bg-white/95 text-[#09090B]">
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="ml-0.5 size-5 fill-current">
                    <path d="M8 5.5v13l11-6.5z" />
                  </svg>
                </span>
              ) : null}
            </button>
            {playing ? (
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? g.soundOn : g.soundOff}
                className="absolute right-3 bottom-3 z-10 inline-flex min-h-8 items-center rounded-full bg-black/75 px-3 text-[11px] font-medium text-white backdrop-blur-sm"
              >
                {muted ? g.soundOn : g.soundOff}
              </button>
            ) : null}
          </>
        ) : (
          <a href={renderHref(item.job.id)} className="block h-full w-full">
            {/* eslint-disable-next-line @next/next/no-img-element -- gateway URL */}
            <img
              src={mediaSrc}
              alt={title}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </a>
        )}

        <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-1.5">
          <span className="rounded-full bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white tabular-nums">
            {item.frameCount > 1
              ? interpolate(r.frames.count, { n: item.frameCount })
              : `${dict.nav[item.job.medium]} · ${item.job.aspect}`}
          </span>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between p-4 sm:p-5">
        <div>
          <div className="flex items-start justify-between gap-2">
            <a
              href={renderHref(item.job.id)}
              className="line-clamp-2 text-base font-semibold tracking-[-0.015em] text-[#09090B] hover:underline"
            >
              {title}
            </a>
            <span
              data-render-status={item.job.status}
              className="shrink-0 rounded-full bg-[#F4F4F5] px-2.5 py-0.5 text-[11px] font-semibold text-[#09090B]"
            >
              {r.status[item.job.status]}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#63636B] tabular-nums">
            {formatDate(item.job.finishedAt ?? item.job.createdAt, locale) ?? ''}
          </p>
        </div>

        <div className="mt-4 space-y-2 border-t border-[#09090B]/[0.08] pt-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={downloadSrc}
              data-render-download
              className="inline-flex min-h-9 flex-1 items-center justify-center rounded-full bg-[#09090B] px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-85"
            >
              {r.download} ↓
            </a>
            <a
              href={`/${locale}/direct?fromRender=${encodeURIComponent(item.job.id)}`}
              data-render-card-v2
              className="inline-flex min-h-9 items-center justify-center rounded-full border border-[#09090B]/20 px-3.5 text-xs font-semibold text-[#09090B] transition-colors hover:border-[#09090B]"
            >
              {locale === 'ko' ? 'v2 수정' : 'Refine v2'}
            </a>
            {item.shareUrl ? (
              <button
                type="button"
                data-result-action="share"
                onClick={async () => {
                  const res = await shareOrCopy(
                    navigator as { share?: (d: { title: string; url: string }) => Promise<void>; clipboard?: { writeText: (t: string) => Promise<void> } },
                    item.shareUrl!,
                    title,
                  );
                  setShareOutcome(res);
                }}
                className="inline-flex min-h-9 items-center justify-center rounded-full border border-[#09090B]/20 px-3.5 text-xs font-medium text-[#09090B] transition-colors hover:border-[#09090B]"
              >
                {r.share}
              </button>
            ) : null}
            <a
              href={renderHref(item.job.id)}
              className="inline-flex min-h-9 items-center justify-center rounded-full border border-[#09090B]/15 px-3.5 text-xs font-medium text-[#52525B] transition-colors hover:border-[#09090B] hover:text-[#09090B]"
            >
              {g.viewDetail}
            </a>
          </div>
          {shareOutcome === 'copied' ? (
            <p role="status" className="text-xs font-medium text-[#09090B]">{r.shareCopied}</p>
          ) : shareOutcome === 'failed' && item.shareUrl ? (
            <p className="text-xs break-all text-[#52525B] select-all">{item.shareUrl}</p>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function RenderGallery({
  items,
  locale,
  dict,
}: {
  items: RenderGalleryItem[];
  locale: Locale;
  dict: Dictionary;
}) {
  const r = dict.renders;
  const g = r.gallery;
  const active = items.filter(
    (item) =>
      item.job.status === 'held' ||
      item.job.status === 'queued' ||
      item.job.status === 'running',
  );
  const completed = items.filter((item) => item.job.status === 'succeeded');
  const failed = items.filter((item) => item.job.status === 'failed');

  const hasVideo = completed.some((item) => item.job.medium === 'video');
  const hasImage = completed.some((item) => item.job.medium === 'image');
  const [filter, setFilter] = useState<FilterKind>('all');
  const visibleCompleted =
    filter === 'all' ? completed : completed.filter((item) => item.job.medium === filter);

  return (
    <div data-renders-gallery className="space-y-12 break-keep">
      {active.length > 0 ? (
        <section
          data-renders-active
          aria-labelledby="renders-active-heading"
          className="rounded-[20px] border border-[#09090B]/[0.08] bg-[#F4F4F5] p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="size-2.5 animate-pulse rounded-full bg-[#FF58AE] motion-reduce:animate-none"
              />
              <h2 id="renders-active-heading" className="text-base font-semibold text-[#09090B] sm:text-lg">
                {g.inProgressHeading}
              </h2>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-[#09090B] tabular-nums">
                {active.length}
              </span>
            </div>
            <p className="text-xs text-[#52525B]">{g.queueNote}</p>
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {active.map((item) => (
              <ActiveRenderCard key={item.job.id} item={item} locale={locale} dict={dict} />
            ))}
          </div>
        </section>
      ) : null}

      {completed.length > 0 ? (
        <section data-renders-completed aria-labelledby="renders-completed-heading">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#09090B]/[0.08] pb-4">
            <div className="flex items-baseline gap-2.5">
              <h2
                id="renders-completed-heading"
                className="text-lg font-semibold tracking-[-0.02em] text-[#09090B] sm:text-xl"
              >
                {g.completedHeading}
              </h2>
              <span className="text-xs font-medium text-[#71717A] tabular-nums">
                {interpolate(g.count, { n: visibleCompleted.length })}
              </span>
            </div>

            {hasVideo && hasImage ? (
              <div className="flex items-center gap-1.5" role="group" aria-label={g.completedHeading}>
                {(
                  [
                    ['all', g.filterAll],
                    ['video', g.filterVideo],
                    ['image', g.filterImage],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={filter === key}
                    onClick={() => setFilter(key)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      filter === key
                        ? 'bg-[#09090B] text-white'
                        : 'bg-[#F4F4F5] text-[#52525B] hover:text-[#09090B]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleCompleted.map((item) => (
              <CompletedRenderCard key={item.job.id} item={item} locale={locale} dict={dict} />
            ))}
          </div>
        </section>
      ) : null}

      {failed.length > 0 ? (
        <section
          data-renders-failed
          aria-labelledby="renders-failed-heading"
          className="border-t border-[#09090B]/[0.08] pt-8"
        >
          <h2
            id="renders-failed-heading"
            className="text-base font-semibold tracking-[-0.015em] text-[#09090B]"
          >
            {g.failedHeading}
          </h2>
          <ul className="mt-4 divide-y divide-[#09090B]/[0.08] rounded-[16px] border border-[#09090B]/[0.08] bg-white">
            {failed.map((item) => {
              const title =
                locale === 'ko' && item.templateTitleKo ? item.templateTitleKo : item.templateTitle;
              return (
                <li
                  key={item.job.id}
                  data-render-row={item.job.id}
                  data-status={item.job.status}
                  className="flex flex-wrap items-center justify-between gap-4 p-4 sm:px-5"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className="h-14 w-11 shrink-0 overflow-hidden rounded-[10px] bg-[#F4F4F5]">
                      {item.templatePosterSrc ? (
                        // eslint-disable-next-line @next/next/no-img-element -- public template poster
                        <img
                          src={item.templatePosterSrc}
                          alt={title}
                          loading="lazy"
                          className="h-full w-full object-cover opacity-70"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={renderHref(item.job.id)}
                          className="truncate text-sm font-semibold text-[#09090B] hover:underline"
                        >
                          {title}
                        </a>
                        <span
                          data-render-status={item.job.status}
                          className="rounded-full border border-[#09090B]/20 px-2 py-0.5 text-[11px] font-medium text-[#52525B]"
                        >
                          {r.status[item.job.status]}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#52525B]">
                        {item.failureText ?? r.failedTitle}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#71717A] tabular-nums">
                        {formatDate(item.job.createdAt, locale) ?? ''} · {g.refundNote}
                      </p>
                    </div>
                  </div>
                  <a
                    href={templateHref(locale, item.job.templateSlug)}
                    className="inline-flex min-h-9 shrink-0 items-center rounded-full border border-[#09090B]/20 px-4 text-xs font-medium text-[#09090B] transition-colors hover:border-[#09090B]"
                  >
                    {g.viewTemplate} →
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
