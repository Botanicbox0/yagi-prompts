'use client';

import { useMemo, useRef, useState } from 'react';
import type { Dictionary } from '@/messages/en';
import type { Locale } from '@/lib/i18n/config';
import { formatPostDate, interpolate } from '@/lib/i18n/format';
import type { PromptCard } from '@/lib/prompts/catalog';
import type { PromptLabels } from '@/components/prompts/labels';
import { makerBlogPostHref } from '@/lib/posts/links';
import type {
  PublicPost,
  PublicPostBlock,
  PublicPostMedia,
  PublicPostSummary,
} from '@/lib/posts/public';
import { PostAccessProvider } from './post-access-context';
import { PostCoverFrame } from './post-cards';

export interface InlineFullPostPayload {
  blocks: PublicPostBlock[];
  works: Readonly<Record<string, PublicPostMedia>>;
  templatesBySlug: Readonly<Record<string, PromptCard>>;
}

type PostBlocksComponent = typeof import('./post-blocks').PostBlocks;

/**
 * The blocks renderer is fetched when a card is unfolded, never with the page. `post-blocks` reaches the
 * whole make studio (`blog-make-studio` → `TwingsStudio`, its director panel, their schemas and zod), and a
 * card starts folded — most stay folded — so a static import put all of that on every profile and account
 * page for nothing. Its privacy is still checked: `scripts/check-private-client.ts` follows `import()`.
 */
function loadPostBlocks(): Promise<PostBlocksComponent> {
  return import('./post-blocks').then((mod) => mod.PostBlocks);
}

/** Pointing at or focusing the toggle starts the download early; a failure is the click's to report. */
function warmPostBlocks(): void {
  void loadPostBlocks().catch(() => undefined);
}

/**
 * Obsidian `#101013` creator post card with in-place inline blog expansion (`펼쳐 보기` / `접기`).
 * - Public profile mode: lazily fetches `/api/posts/public/[handle]/[slug]` on expand (no prompt leak in SSR).
 * - Owner account mode: expands `initialFullPost` directly in place (including drafts & prompt blocks).
 */
export function InlineExpandablePostCard({
  post,
  handle,
  locale,
  readTimeTemplate,
  promptLabels,
  blogCopy,
  recipeCopy,
  signinHref,
  hrefOverride,
  badgeLabel,
  editHref,
  editLabel,
  hideFullLink = false,
  initialFullPost = null,
}: {
  post: PublicPostSummary;
  handle: string;
  locale: Locale;
  readTimeTemplate: string;
  promptLabels: PromptLabels;
  blogCopy: Dictionary['makerBlog'];
  recipeCopy: Dictionary['makerRecipe'];
  signinHref: string;
  hrefOverride?: string;
  badgeLabel?: string | null;
  editHref?: string | null;
  editLabel?: string;
  hideFullLink?: boolean;
  initialFullPost?: InlineFullPostPayload | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [fetched, setFetched] = useState<InlineFullPostPayload | null>(null);
  const [Blocks, setBlocks] = useState<PostBlocksComponent | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);

  const activeFullPost = initialFullPost ?? fetched;
  const href = hrefOverride ?? makerBlogPostHref(locale, handle, post.slug);

  const dateLabel = formatPostDate(post.publishedAt ?? post.updatedAt, locale);
  const readTimeLabel = interpolate(readTimeTemplate, { minutes: String(post.readingMinutes) });
  const metaLine = dateLabel ? `${dateLabel} · ${readTimeLabel}` : readTimeLabel;

  const templateMap = useMemo(
    () => new Map(Object.entries(activeFullPost?.templatesBySlug ?? {})),
    [activeFullPost],
  );

  const hasGatedPrompts = useMemo(
    () =>
      !initialFullPost &&
      Boolean(
        activeFullPost?.blocks.some((block) => block.type === 'prompt' && block.public !== true),
      ),
    [activeFullPost, initialFullPost],
  );

  const accessEndpoint = hasGatedPrompts
    ? `/api/posts/access?handle=${encodeURIComponent(handle)}&slug=${encodeURIComponent(post.slug)}`
    : null;

  async function handleToggleExpand() {
    if (expanded) {
      setExpanded(false);
      return;
    }
    setExpanded(true);
    setLoadError(false);
    // Beside the post's own request, not after it. A failed chunk reads like a failed post: the
    // reader gets the same notice with the link to the full page, and unfolding again retries.
    if (!Blocks) {
      void loadPostBlocks().then(
        (component) => setBlocks(() => component),
        () => setLoadError(true),
      );
    }
    if (activeFullPost || loading) return;

    setLoading(true);
    try {
      const res = await fetch(
        `/api/posts/public/${encodeURIComponent(handle)}/${encodeURIComponent(post.slug)}`,
        { credentials: 'same-origin' },
      );
      if (!res.ok) {
        setLoadError(true);
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        post?: PublicPost;
        templatesBySlug?: Record<string, PromptCard>;
      };
      if (!data.ok || !data.post) {
        setLoadError(true);
        return;
      }
      setFetched({
        blocks: data.post.blocks,
        works: data.post.works,
        templatesBySlug: data.templatesBySlug ?? {},
      });
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <article
      data-maker-blog-card={post.slug}
      className={[
        'flex flex-col overflow-hidden rounded-[18px] border border-[#27272A] bg-[#101013] p-4 transition-colors hover:border-[#3F3F46]',
        expanded ? 'sm:col-span-2 lg:col-span-3' : '',
      ].join(' ')}
    >
      <div className={expanded ? 'grid gap-5 md:grid-cols-[260px_minmax(0,1fr)] md:items-start' : 'flex flex-1 flex-col'}>
        <div className="aspect-video w-full overflow-hidden rounded-[12px] bg-[#18181C]">
          <PostCoverFrame cover={post.cover} alt={post.title} theme="dark" />
        </div>

        <div className="mt-4 flex flex-1 flex-col md:mt-0">
          {badgeLabel && (
            <span className="mb-2 inline-flex w-fit items-center rounded-full border border-[#27272A] bg-[#18181C] px-2.5 py-0.5 text-[11px] font-semibold text-[#A1A1AA]">
              {badgeLabel}
            </span>
          )}
          <h3 className="font-display line-clamp-2 text-lg font-semibold leading-snug tracking-[-0.015em] break-keep text-[#EFEFF1]">
            <a href={href} className="hover:underline underline-offset-4 focus-visible:outline-none">
              {post.title}
            </a>
          </h3>
          {post.summary ? (
            <p className="mt-2 line-clamp-2 text-sm leading-relaxed break-keep text-[#A1A1AA]">
              {post.summary}
            </p>
          ) : null}

          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
            <span className="tabular-nums text-xs text-[#A1A1AA]">{metaLine}</span>
            <div className="flex flex-wrap items-center gap-2">
              {editHref && editLabel ? (
                <a
                  href={editHref}
                  className="inline-flex min-h-9 items-center rounded-full border border-[#27272A] bg-[#18181C] px-3 text-xs font-medium text-[#EFEFF1] transition-colors hover:border-[#3F3F46]"
                >
                  {editLabel}
                </a>
              ) : null}
              {(!hrefOverride || activeFullPost) && (
                <button
                  ref={toggleRef}
                  type="button"
                  data-inline-blog-toggle
                  aria-expanded={expanded}
                  onPointerEnter={warmPostBlocks}
                  onFocus={warmPostBlocks}
                  onClick={() => void handleToggleExpand()}
                  className="inline-flex min-h-9 items-center rounded-full border border-[#27272A] bg-[#18181C] px-3.5 text-xs font-semibold text-[#EFEFF1] transition-colors hover:border-[#3F3F46] hover:bg-[#27272A]"
                >
                  {expanded ? blogCopy.inlineCollapse : blogCopy.inlineExpand}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {expanded && (
        <div
          data-inline-blog-body={post.slug}
          className="mt-5 space-y-5 border-t border-[#27272A] pt-5"
        >
          {(loading || (activeFullPost && !Blocks && !loadError)) && (
            <p className="text-sm text-[#A1A1AA]">{blogCopy.inlineLoading}</p>
          )}
          {loadError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#27272A] bg-[#18181C] px-4 py-3 text-xs text-[#A1A1AA]">
              <span>{blogCopy.inlineError}</span>
              <a href={href} className="font-semibold text-[#EFEFF1] underline underline-offset-4">
                {blogCopy.inlineOpenFull}
              </a>
            </div>
          )}
          {activeFullPost && Blocks && (
            <>
              <PostAccessProvider accessEndpoint={accessEndpoint}>
                <Blocks
                  blocks={activeFullPost.blocks}
                  works={activeFullPost.works}
                  templatesBySlug={templateMap}
                  locale={locale}
                  promptLabels={promptLabels}
                  blogCopy={blogCopy}
                  recipeCopy={recipeCopy}
                  signinHref={signinHref}
                  theme="dark"
                  idPrefix={`post-${post.slug}`}
                />
              </PostAccessProvider>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#27272A] pt-4 text-xs">
                {!hideFullLink ? (
                  <a href={href} className="font-semibold text-[#EFEFF1] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF58AE]">
                    {blogCopy.inlineOpenFull} →
                  </a>
                ) : <span />}
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    requestAnimationFrame(() => toggleRef.current?.focus());
                  }}
                  className="inline-flex min-h-9 items-center rounded-full border border-[#27272A] bg-[#18181C] px-3.5 font-medium text-[#A1A1AA] hover:text-[#EFEFF1]"
                >
                  {blogCopy.inlineCollapse}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </article>
  );
}
