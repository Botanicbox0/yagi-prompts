import { CreativeAvatar } from '@/components/makers/identity';
import { makerHref } from '@/lib/makers/links';
import type { Locale } from '@/lib/i18n/config';
import { formatPostDate, interpolate } from '@/lib/i18n/format';
import { makerBlogPostHref } from '@/lib/posts/links';
import { templateHref } from '@/lib/prompts/links';
import type {
  PublicFeedLinkedAction,
  PublicFeedPost,
  PublicPostMedia,
  PublicPostSummary,
} from '@/lib/posts/public';

const COVER_FALLBACK_WASH = [
  'radial-gradient(120% 160% at 10% 0%, color-mix(in oklab, var(--accent) 14%, #F4F4F5) 0%, transparent 64%)',
  'linear-gradient(135deg, #F4F4F5, #E4E4E7)',
].join(', ');

const COVER_FALLBACK_DARK = [
  'radial-gradient(110% 150% at 12% 0%, rgba(255, 88, 174, 0.14) 0%, transparent 58%)',
  'linear-gradient(135deg, #101013 0%, #17171C 100%)',
].join(', ');

export function PostCoverFrame({
  cover,
  alt,
  title,
  eager = false,
  theme = 'light',
}: {
  cover: PublicPostMedia | null;
  alt: string;
  title?: string;
  eager?: boolean;
  theme?: 'light' | 'dark';
}) {
  if (!cover) {
    return (
      <div
        aria-hidden={title ? undefined : true}
        className={`relative flex h-full w-full flex-col justify-between overflow-hidden p-4 ${
          theme === 'dark' ? 'text-[#EFEFF1]' : 'text-[#09090B]'
        }`}
        style={{ background: theme === 'dark' ? COVER_FALLBACK_DARK : COVER_FALLBACK_WASH }}
      >
        <span
          className={`inline-flex w-fit rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-[0.06em] uppercase ${
            theme === 'dark'
              ? 'border border-white/15 bg-white/[0.06] text-[#EFEFF1]/70'
              : 'border border-[#09090B]/10 bg-white/75 text-[#52525B]'
          }`}
        >
          PRODUCTION NOTE
        </span>
        {title ? (
          <p className="font-display line-clamp-2 text-base font-bold leading-snug tracking-[-0.02em] break-keep">
            {title}
          </p>
        ) : null}
      </div>
    );
  }
  if (cover.kind === 'video') {
    // Feed and grid cards stay still; playback runs inside the post page only.
    return (
      <video
        src={`${cover.src}#t=0.1`}
        muted
        playsInline
        preload="metadata"
        className="h-full w-full object-cover"
        aria-label={alt}
      />
    );
  }
  return (
    // Creative media stays unoptimized behind /creative-media so static routes do not proxy images.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={cover.src}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      className="h-full w-full object-cover"
    />
  );
}

function postMetaLine(
  publishedAt: string | null,
  readingMinutes: number,
  locale: Locale,
  readTimeTemplate: string,
): string {
  const dateLabel = formatPostDate(publishedAt, locale);
  const readTimeLabel = interpolate(readTimeTemplate, { minutes: String(readingMinutes) });
  return dateLabel ? `${dateLabel} · ${readTimeLabel}` : readTimeLabel;
}

function LinkedActionBar({
  action,
  locale,
}: {
  action: PublicFeedLinkedAction;
  locale: Locale;
}) {
  const isKo = locale === 'ko';
  const href =
    action.kind === 'preset'
      ? `/${locale}/direct?preset=${encodeURIComponent(action.slug)}`
      : `${templateHref(locale, action.slug)}#make`;
  const title = action.label || action.slug.replace(/-/g, ' ');
  return (
    <div
      data-feed-linked-action={action.slug}
      className="relative z-10 mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-[#F6F6F7] px-4 py-2.5 text-xs"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="size-1.5 shrink-0 rounded-full bg-[#FF58AE]" aria-hidden="true" />
        <span className="truncate font-bold text-[#09090B]">{title}</span>
      </div>
      <a
        href={href}
        className="shrink-0 font-bold text-[#09090B] underline underline-offset-4 transition-opacity hover:opacity-70"
      >
        {isKo
          ? action.kind === 'preset'
            ? 'Twing Studio에서 내 얼굴로 만들기 →'
            : '이 포맷 내 얼굴로 바로 만들기 →'
          : action.kind === 'preset'
            ? 'Open preset in Twing Studio →'
            : 'Try this format →'}
      </a>
    </div>
  );
}

export function FeaturedFeedCard({
  post,
  locale,
  readTimeTemplate,
  readLabel,
}: {
  post: PublicFeedPost;
  locale: Locale;
  readTimeTemplate: string;
  readLabel?: string;
}) {
  const href = makerBlogPostHref(locale, post.author.handle, post.slug);
  const authorHandle = `@${post.author.handle}`;
  const metaLine = postMetaLine(
    post.publishedAt ?? post.updatedAt,
    post.readingMinutes,
    locale,
    readTimeTemplate,
  );

  return (
    <article
      data-blog-feed-featured={post.slug}
      className="group relative flex flex-col overflow-hidden rounded-3xl border border-[#09090B]/[0.08] bg-white pb-6 md:block md:overflow-visible md:rounded-none md:border-0 md:border-b md:bg-transparent md:pb-8"
    >
      {/* Mobile B: cover sits cleanly on top (`aspect-[4/3]`); Desktop A: editorial flow */}
      {post.cover ? (
        <div className="aspect-[4/3] w-full overflow-hidden bg-[#F4F4F5] md:hidden">
          <PostCoverFrame cover={post.cover} alt={post.title} title={post.title} eager />
        </div>
      ) : null}

      <div className="px-5 pt-5 md:px-0 md:pt-0">
        <div className="flex items-center gap-2.5 text-xs text-[#63636B]">
          <a
            href={makerHref(locale, post.author.handle)}
            className="relative z-10 inline-flex items-center gap-2 font-medium text-[#09090B] transition-colors hover:text-[#CC1573]"
          >
            <CreativeAvatar
              handle={post.author.handle}
              name={post.author.displayName}
              src={post.author.avatar}
              size={24}
              eager
            />
            <span className="truncate">{authorHandle}</span>
          </a>
          <span aria-hidden="true">·</span>
          <span className="shrink-0 tabular-nums text-[#63636B]">{metaLine}</span>
        </div>

        <h2 className="font-display mt-3 line-clamp-2 text-[1.35rem] font-bold leading-[1.22] tracking-[-0.025em] break-keep text-[#09090B] transition-colors group-hover:text-[#09090B]/80 sm:text-[1.75rem]">
          <a
            href={href}
            className="after:absolute after:inset-0 focus-visible:outline-none"
          >
            {post.title}
          </a>
        </h2>

        {post.summary ? (
          <p className="mt-2.5 line-clamp-2 text-[15px] leading-relaxed break-keep text-[#52525B]">
            {post.summary}
          </p>
        ) : null}

        {post.cover ? (
          <div className="mt-5 hidden aspect-[16/10] w-full overflow-hidden rounded-[16px] border border-[#09090B]/[0.06] bg-[#F4F4F5] md:block">
            <PostCoverFrame cover={post.cover} alt={post.title} title={post.title} eager />
          </div>
        ) : null}

        {post.linkedAction ? (
          <LinkedActionBar action={post.linkedAction} locale={locale} />
        ) : readLabel ? (
          <div className="mt-4">
            <span className="text-[13px] font-medium text-[#CC1573]">{readLabel} →</span>
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function FeedPostCard({
  post,
  locale,
  readTimeTemplate,
}: {
  post: PublicFeedPost;
  locale: Locale;
  readTimeTemplate: string;
}) {
  const href = makerBlogPostHref(locale, post.author.handle, post.slug);
  const authorHandle = `@${post.author.handle}`;
  const metaLine = postMetaLine(
    post.publishedAt ?? post.updatedAt,
    post.readingMinutes,
    locale,
    readTimeTemplate,
  );

  return (
    <article
      data-blog-feed-card={post.slug}
      className="group relative mt-5 overflow-hidden rounded-3xl border border-[#09090B]/[0.08] bg-white pb-5 md:mt-0 md:overflow-visible md:rounded-none md:border-0 md:bg-transparent md:py-7 md:first:pt-6"
    >
      {/* Mobile B visual magazine header frame */}
      {post.cover ? (
        <div className="aspect-[4/3] w-full overflow-hidden bg-[#F4F4F5] md:hidden">
          <PostCoverFrame cover={post.cover} alt={post.title} title={post.title} />
        </div>
      ) : null}

      <div className="px-5 pt-4 md:px-0 md:pt-0">
        <div className="flex items-center gap-2 text-xs text-[#63636B]">
          <a
            href={makerHref(locale, post.author.handle)}
            className="relative z-10 inline-flex min-w-0 items-center gap-2 font-medium text-[#09090B] transition-colors hover:text-[#CC1573]"
          >
            <CreativeAvatar
              handle={post.author.handle}
              name={post.author.displayName}
              src={post.author.avatar}
              size={22}
            />
            <span className="truncate">{authorHandle}</span>
          </a>
          <span aria-hidden="true">·</span>
          <span className="shrink-0 tabular-nums text-[#63636B]">{metaLine}</span>
        </div>

        <div
          className={
            post.cover
              ? 'mt-3 grid gap-4 md:grid-cols-[minmax(0,1fr)_12.5rem] md:items-start md:gap-6'
              : 'mt-3'
          }
        >
          <div className="min-w-0">
            <h2 className="font-display line-clamp-2 text-[1.15rem] font-bold leading-snug tracking-[-0.02em] break-keep text-[#09090B] transition-colors group-hover:text-[#09090B]/80 sm:text-[1.25rem]">
              <a
                href={href}
                className="after:absolute after:inset-0 focus-visible:outline-none"
              >
                {post.title}
              </a>
            </h2>
            {post.summary ? (
              <p className="mt-2 line-clamp-2 text-sm leading-relaxed break-keep text-[#52525B]">
                {post.summary}
              </p>
            ) : null}
          </div>
          {post.cover ? (
            <div className="hidden aspect-[16/10] w-full overflow-hidden rounded-[14px] border border-[#09090B]/[0.06] bg-[#F4F4F5] md:block">
              <PostCoverFrame cover={post.cover} alt={post.title} title={post.title} />
            </div>
          ) : null}
        </div>

        {post.linkedAction ? <LinkedActionBar action={post.linkedAction} locale={locale} /> : null}
      </div>
    </article>
  );
}

export function ProfilePostCard({
  post,
  handle,
  locale,
  readTimeTemplate,
}: {
  post: PublicPostSummary;
  handle: string;
  locale: Locale;
  readTimeTemplate: string;
}) {
  const href = makerBlogPostHref(locale, handle, post.slug);
  const metaLine = postMetaLine(
    post.publishedAt ?? post.updatedAt,
    post.readingMinutes,
    locale,
    readTimeTemplate,
  );

  return (
    <article
      data-maker-blog-card={post.slug}
      className="group relative flex flex-col overflow-hidden rounded-[16px] border border-[#09090B]/[0.08] bg-[#FFFFFF] p-4 transition-[border-color] duration-200 hover:border-[#09090B]/20"
    >
      {post.cover ? (
        <div className="mb-4 aspect-[16/10] w-full overflow-hidden rounded-[12px] bg-[#F4F4F5]">
          <PostCoverFrame cover={post.cover} alt={post.title} title={post.title} />
        </div>
      ) : null}
      <div className="flex flex-1 flex-col">
        <h3 className="font-display line-clamp-2 text-lg font-semibold leading-snug tracking-[-0.015em] break-keep text-[#09090B]">
          <a
            href={href}
            className="after:absolute after:inset-0 focus-visible:outline-none"
          >
            {post.title}
          </a>
        </h3>
        {post.summary ? (
          <p className="mt-2 line-clamp-2 text-sm leading-relaxed break-keep text-[#52525B]">
            {post.summary}
          </p>
        ) : null}
        <p className="mt-auto pt-4 tabular-nums text-xs text-[#63636B]">{metaLine}</p>
      </div>
    </article>
  );
}
