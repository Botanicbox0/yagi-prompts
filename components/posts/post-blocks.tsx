import type { CSSProperties } from 'react';
import type { Dictionary } from '@/messages/en';
import type { PromptCard } from '@/lib/prompts/catalog';
import type { PublicPostBlock, PublicPostMedia } from '@/lib/posts/public';
import { headingAnchorId } from '@/lib/posts/schema';
import { templateHref } from '@/lib/prompts/links';
import { PromptCardView } from '@/components/prompts/prompt-card';
import { cardRatio } from '@/components/prompts/card-frame';
import type { PromptLabels } from '@/components/prompts/labels';
import { InstagramEmbed, type InstagramEmbedLabels } from './instagram-embed';
import { BlogMakeCard, type BlogMakeCardInfo } from './blog-make-studio';
import { PostPromptCard } from './post-prompt-card';

/**
 * Server-rendered blog blocks. Text blocks render strictly as plain text (never HTML or markdown
 * links), media blocks use `preload="metadata"` with `controls` (no autoplay), and prompt blocks
 * hand only their index + public title to `PostPromptCard`.
 */
export function PostBlocks({
  blocks,
  works,
  templatesBySlug,
  makeCardsBySlug,
  shopOpen = true,
  locale,
  promptLabels,
  blogCopy,
  recipeCopy,
  signinHref,
  theme = 'light',
  idPrefix,
  heroPosterSrc,
}: {
  blocks: readonly PublicPostBlock[];
  works: Readonly<Record<string, PublicPostMedia>>;
  templatesBySlug: ReadonlyMap<string, PromptCard>;
  makeCardsBySlug?: ReadonlyMap<string, BlogMakeCardInfo>;
  shopOpen?: boolean;
  locale: string;
  promptLabels: PromptLabels;
  blogCopy: Dictionary['makerBlog'];
  recipeCopy: Dictionary['makerRecipe'];
  signinHref: string;
  theme?: 'light' | 'dark';
  idPrefix?: string;
  heroPosterSrc?: string;
}) {
  const dark = theme === 'dark';
  let headingNumber = 0;
  let promptIndex = 0;

  const instagramLabels: InstagramEmbedLabels = {
    placeholderLabel: blogCopy.instagramPlaceholderLabel,
    showEmbed: blogCopy.instagramShowEmbed,
    openExternal: blogCopy.instagramOpenExternal,
    fallback: blogCopy.instagramFallback,
  };

  const promptCardLabels = {
    gateTitle: blogCopy.promptGateTitle,
    gateCta: blogCopy.promptGateCta,
    card: {
      tipHeading: recipeCopy.how.tipHeading,
      expand: recipeCopy.how.expand,
      collapse: recipeCopy.how.collapse,
      copy: recipeCopy.how.copy,
      copied: recipeCopy.how.copied,
    },
  };

  return (
    <div data-maker-blog-blocks className="space-y-6">
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'heading': {
            headingNumber += 1;
            const rawId = headingAnchorId(headingNumber);
            const id = idPrefix ? `${idPrefix}-${rawId}` : rawId;
            return (
              <h2
                key={index}
                id={id}
                data-maker-blog-heading={headingNumber}
                className={`scroll-mt-28 pt-4 font-display text-[clamp(1.35rem,2.4vw,1.875rem)] leading-[1.22] font-semibold tracking-[-0.025em] text-balance break-keep first:pt-0 ${dark ? 'text-[#EFEFF1]' : 'text-[#09090B]'}`}
              >
                {block.text}
              </h2>
            );
          }
          case 'text':
            return (
              <p
                key={index}
                data-maker-blog-text
                className={`whitespace-pre-line break-keep text-[15px] leading-[1.65] tracking-[-0.015em] ${dark ? 'text-[#D4D4D8]' : 'text-[#52525B]'}`}
              >
                {block.text}
              </p>
            );
          case 'list':
            return (
              <ul
                key={index}
                data-maker-blog-list
                className={`list-disc space-y-2 pl-5 text-[15px] leading-[1.6] tracking-[-0.015em] ${dark ? 'text-[#D4D4D8] marker:text-[#EFEFF1]/45' : 'text-[#52525B] marker:text-[#09090B]/40'}`}
              >
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="break-keep">
                    {item}
                  </li>
                ))}
              </ul>
            );
          case 'media': {
            const media = works[block.workId];
            if (!media) return null;
            return (
              <figure key={index} data-maker-blog-media={media.id} className={`overflow-hidden rounded-[16px] ${dark ? 'bg-[#101013]' : 'bg-[#F4F4F5]'}`}>
                {media.kind === 'image' ? (
                  // eslint-disable-next-line @next/next/no-img-element -- gateway-served creative work
                  <img
                    src={media.src}
                    alt={block.caption ?? ''}
                    width={media.width ?? undefined}
                    height={media.height ?? undefined}
                    loading="lazy"
                    decoding="async"
                    className={`max-h-[42rem] w-full object-contain ${dark ? 'bg-[#101013]' : 'bg-[#F4F4F5]'}`}
                  />
                ) : (
                  <video
                    src={`${media.src}#t=0.1`}
                    poster={index === 0 && heroPosterSrc ? heroPosterSrc : undefined}
                    controls
                    preload="metadata"
                    playsInline
                    className="max-h-[42rem] w-full bg-[#09090B]"
                  />
                )}
                {block.caption ? (
                  <figcaption className={`border-t px-4 py-2.5 text-xs leading-relaxed break-keep ${dark ? 'border-[#27272A] bg-[#18181C] text-[#A1A1AA]' : 'border-[#09090B]/[0.08] bg-white text-[#52525B]'}`}>
                    {block.caption}
                  </figcaption>
                ) : null}
              </figure>
            );
          }
          case 'prompt': {
            const currentPromptIndex = promptIndex;
            promptIndex += 1;
            const publicBlock =
              block.public === true && typeof block.prompt === 'string'
                ? {
                    title: block.title,
                    meta: block.meta ?? null,
                    note: block.note ?? null,
                    prompt: block.prompt,
                  }
                : null;
            return (
              <PostPromptCard
                key={index}
                promptIndex={currentPromptIndex}
                promptNumber={currentPromptIndex + 1}
                title={block.title}
                publicBlock={publicBlock}
                signinHref={signinHref}
                labels={promptCardLabels}
                theme={theme}
              />
            );
          }
          case 'template': {
            const makeCard = makeCardsBySlug?.get(block.slug);
            if (makeCard) {
              return (
                <BlogMakeCard
                  key={index}
                  item={makeCard}
                  subtitle={blogCopy.makeCardSubtitle}
                  ctaLabel={shopOpen ? blogCopy.makeCardCta : blogCopy.makeCardCtaClosed}
                />
              );
            }
            const card = templatesBySlug.get(block.slug);
            // Archived / closed / unpublished templates replace the make CTA with a neutral status note.
            if (!card) {
              return (
                <div
                  key={index}
                  data-maker-blog-template-closed={block.slug}
                  className={`max-w-md rounded-[16px] border px-4 py-3.5 text-sm ${dark ? 'border-[#27272A] bg-[#18181C] text-[#A1A1AA]' : 'border-[#09090B]/[0.08] bg-[#F4F4F5] text-[#52525B]'}`}
                >
                  {blogCopy.templateUnavailableNotice}
                </div>
              );
            }
            return (
              <div
                key={index}
                data-maker-blog-template={card.slug}
                className="max-w-xs space-y-3"
                style={{ '--r': cardRatio(card) } as CSSProperties}
              >
                <PromptCardView card={card} locale={locale} labels={promptLabels} theme={theme} />
                <a
                  href={`${templateHref(locale, card.slug)}#make`}
                  data-maker-blog-template-cta={card.slug}
                  className="inline-flex min-h-10 w-full items-center justify-center rounded-full bg-[#FF58AE] px-4 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
                >
                  {shopOpen ? blogCopy.makeCardCta : blogCopy.makeCardCtaClosed} →
                </a>
              </div>
            );
          }
          case 'instagram':
            return <InstagramEmbed key={index} url={block.url} labels={instagramLabels} />;
        }
      })}
    </div>
  );
}
