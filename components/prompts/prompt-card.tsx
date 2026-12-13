import type { PromptCard as PromptCardData } from '@/lib/prompts/catalog';
import { templateHref } from '@/lib/prompts/links';
import { badgeFor } from '@/lib/content/badges';
import { makerBlogOpen } from '@/lib/posts/flag';
import { PromptCardMedia } from './card-media';
import { TypographicPoster } from './poster';
import { cardAspect, cardAuthor, cardFrame, cardRatio, makerProfileRest } from './card-frame';
import type { PromptLabels } from './labels';

/**
 * PLAN §13.2, revised by docs/PLATFORM-2.0.md §15.3-4 — the gallery card. Media first, then the
 * title, and only what helps the reader choose: how long, what shape, whether it is new, and — for
 * an AI creative's template — whose it is. Since the feed mixes both origins (§7.5, 2026-10-30)
 * that quiet `by @handle` line is the only thing that tells the two apart.
 *
 * What it carries is exactly the public projection (`lib/prompts/catalog.ts`). **No prompt text**,
 * no price (founder 2026-09-07: the template page names it), and since 2026-10-23 no engine name:
 * the reader buys a format, not a model (§12 "모델 선택 UI 없음").
 *
 * Structure: a **stretched link**. The title holds the only anchor and its `::after` covers the
 * card, so the whole card is one link with no secondary CTA. The media's play/stop button is the
 * one other control; it sits above the overlay on the z-axis, outside the zoomed media layer.
 */
export function PromptCardView({
  card,
  locale,
  labels,
  now,
  linkAuthor,
  theme = 'light',
}: {
  card: PromptCardData;
  locale: string;
  labels: PromptLabels;
  /** Kept for callers that still pass it; the card no longer prints use cases. */
  useCaseLabels?: Record<string, string>;
  /** Injectable clock so the NEW badge is testable without waiting fourteen days. */
  now?: Date | number;
  /** Override whether `by @handle` links to a public maker profile (defaults to `makerBlogOpen()`). */
  linkAuthor?: boolean;
  theme?: 'light' | 'dark';
}) {
  const dark = theme === 'dark';
  const title = locale === 'ko' && card.titleKo ? card.titleKo : card.title;
  const frame = cardFrame(card);
  const ratio = String(cardRatio(card));
  const author = cardAuthor(card);
  const authorRest = (linkAuthor ?? makerBlogOpen()) ? makerProfileRest(card) : null;
  const seconds = card.medium === 'video' && card.runtimeSeconds && card.runtimeSeconds > 0 ? card.runtimeSeconds : null;

  const badge = badgeFor({
    firstPublishedAt: card.publishedAt,
    updatedAt: null,
    ...(now === undefined ? {} : { now }),
  });

  return (
    <article
      data-prompt-card={card.slug}
      data-card-origin={card.origin}
      data-source={card.source}
      data-medium={card.medium}
      data-frame={frame}
      className="card group relative flex min-w-0 flex-col"
    >
      <div className={dark ? 'relative shrink-0 overflow-hidden rounded-[20px] bg-[#101013] transition-transform duration-[120ms] ease-[cubic-bezier(0.16,1,0.3,1)] group-active:scale-[0.985] motion-reduce:transition-none motion-reduce:group-active:scale-100' : 'relative shrink-0 overflow-hidden rounded-[20px] bg-sky transition-transform duration-[120ms] ease-[cubic-bezier(0.16,1,0.3,1)] group-active:scale-[0.985] motion-reduce:transition-none motion-reduce:group-active:scale-100'}>
        <PromptCardMedia
          poster={card.poster}
          video={card.video}
          alt={title}
          ratio={ratio}
          fit="cover"
          controlLabels={{ play: labels.cardPlay, pause: labels.cardPause }}
          theme={theme}
          fallback={<TypographicPoster title={card.title} slug={card.slug} kicker="" ratio={ratio} />}
        />

        {badge === 'new' && (
          <span
            data-badge="new"
            className="pointer-events-none absolute top-2.5 left-2.5 rounded-full bg-black/45 px-2.5 py-1 text-[0.6875rem] leading-none font-medium text-white backdrop-blur-md"
          >
            {labels.badgeNew}
          </span>
        )}
      </div>

      <h3 className={dark ? 'mt-3 line-clamp-2 text-[0.95rem] leading-snug font-medium tracking-[-0.01em] break-keep text-[#EFEFF1]' : 'mt-3 line-clamp-2 text-[0.95rem] leading-snug font-medium tracking-[-0.01em] break-keep'}>
        <a
          href={templateHref(locale, card.slug)}
          className="rounded-[20px] outline-none after:absolute after:inset-0 after:rounded-[20px] after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-[var(--color-blue)]"
        >
          {title}
        </a>
      </h3>
      {/* Length, shape and the open recipe sit under the title: the picture stays clean. */}
      <p className={dark ? 'mt-1 flex flex-wrap gap-x-1.5 text-xs text-[#A1A1AA] tabular-nums' : 'mt-1 flex flex-wrap gap-x-1.5 text-xs text-muted tabular-nums'}>
        {seconds !== null && <span data-card-duration>{labels.cardSeconds.replace('{seconds}', String(seconds))}</span>}
        <span data-card-aspect>{cardAspect(card)}</span>
        {card.recipeOpen && <span data-card-recipe>{labels.cardRecipe}</span>}
      </p>
      {author && (
        <p data-card-author className={dark ? 'mt-0.5 truncate text-xs text-[#A1A1AA]' : 'mt-0.5 truncate text-xs text-muted'}>
          {author.handle
            ? authorRest
              ? (
                  <a
                    href={`/${locale}${authorRest}`}
                    data-maker-profile-link={author.handle}
                    className={dark ? 'relative z-10 inline-flex min-h-6 max-w-full min-w-0 items-center rounded-sm px-0.5 align-middle transition-colors hover:text-[#EFEFF1] hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-blue)]' : 'relative z-10 inline-flex min-h-6 max-w-full min-w-0 items-center rounded-sm px-0.5 align-middle transition-colors hover:text-[#09090B] hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-blue)]'}
                  >
                    <span className="truncate">{labels.cardAuthor.replace('{handle}', author.handle)}</span>
                  </a>
                )
              : labels.cardAuthor.replace('{handle}', author.handle)
            : labels.cardAuthorAnonymous}
        </p>
      )}
    </article>
  );
}
