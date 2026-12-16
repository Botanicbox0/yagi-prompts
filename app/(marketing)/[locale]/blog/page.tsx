import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CreativeAvatar } from '@/components/makers/identity';
import { MarketingFooter, MarketingNav } from '@/components/marketing/chrome';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { FeaturedFeedCard, FeedPostCard } from '@/components/posts/post-cards';
import { CommunityStreamTabs } from '@/components/posts/community-stream-tabs';
import { PromptCardView } from '@/components/prompts/prompt-card';
import { cardRatio } from '@/components/prompts/card-frame';
import { promptLabels } from '@/components/prompts/labels';
import { templatesHref } from '@/lib/prompts/links';
import { isLocale, localizedPath, type Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { interpolate } from '@/lib/i18n/format';
import { sortDirectoryMakers } from '@/lib/makers/directory';
import { makerHref, makersDirectoryHref } from '@/lib/makers/links';
import { cachedPublicBlogFeed, cachedPublicPostCountsByHandle } from '@/lib/posts/cached-public';
import { makerBlogOpen } from '@/lib/posts/flag';
import { BLOG_FEED_REST, postEditorHref } from '@/lib/posts/links';
import { CREATOR_WORKSPACE_PATH } from '@/lib/creator-platform/links';
import { splitFeaturedFeedPost } from '@/lib/posts/public';
import { blogFeedMetadata, blogFeedStructuredData } from '@/lib/posts/seo';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import { JsonLd } from '@/lib/seo/json-ld';
import { siteUrl } from '@/lib/seo/site-url';

export const revalidate = 3600;

type Params = { locale: string };

const FEATURED_MAKERS_MAX = 8;

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { locale: raw } = await params;
  if (!makerBlogOpen() || !isLocale(raw)) notFound();
  const locale: Locale = raw;
  const dict = getDictionary(locale);
  const posts = await cachedPublicBlogFeed();
  const { featured } = splitFeaturedFeedPost(posts);
  const poster =
    featured?.cover?.kind === 'image'
      ? featured.cover.src
      : posts.find((post) => post.cover?.kind === 'image')?.cover?.src ?? null;

  return blogFeedMetadata({
    locale,
    title: dict.makerBlog.feedMetaTitle,
    description: dict.makerBlog.feedMetaDescription,
    siteName: dict.meta.siteName,
    poster,
  });
}

export default async function BlogFeedPage({ params }: { params: Promise<Params> }) {
  const { locale: raw } = await params;
  if (!makerBlogOpen() || !isLocale(raw)) notFound();
  const locale: Locale = raw;
  const dict = getDictionary(locale);
  const t = dict.makerBlog;

  const [posts, catalog, postCounts] = await Promise.all([
    cachedPublicBlogFeed(),
    getPromptCatalog(),
    cachedPublicPostCountsByHandle(),
  ]);

  const { featured, grid } = splitFeaturedFeedPost(posts);
  const communityTemplates = [...catalog.video, ...catalog.image]
    .filter((card) => card.makerProfile)
    .slice(0, 8);
  const labels = promptLabels(dict);
  const directoryMakers = sortDirectoryMakers(catalog.makers, postCounts).slice(
    0,
    FEATURED_MAKERS_MAX,
  );
  const directHref = localizedPath(locale, '/direct');
  const structured = blogFeedStructuredData({
    origin: siteUrl(),
    locale,
    title: t.feedMetaTitle,
    description: t.feedMetaDescription,
    posts,
  });

  return (
    <PersonalIdentity>
      <MarketingNav locale={locale} dict={dict} rest={BLOG_FEED_REST} initialTheme="light" />
      <JsonLd id="blog-feed-structured-data" data={structured} />
      <main id="main" data-blog-feed data-section data-theme="light" className="section">
        <div className="audience-shell pt-24 pb-20 lg:pt-28">
          <header className="flex flex-col gap-4 border-b border-[#09090B]/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <h1 className="audience-title break-keep text-[#09090B]">
                {t.feedHeading}
              </h1>
              <p className="mt-2.5 text-sm leading-relaxed break-keep text-[#52525B] sm:text-base">
                {t.feedLede}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={postEditorHref('new')}
                className="inline-flex min-h-10 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
              >
                + {t.feedComposePostCta}
              </a>
              <a
                href={`${CREATOR_WORKSPACE_PATH}/formats/new`}
                className="inline-flex min-h-10 items-center rounded-full border border-[#09090B]/15 bg-white px-4 text-xs font-semibold text-[#09090B] transition-colors hover:border-[#09090B]"
              >
                + {t.feedComposeTemplateCta}
              </a>
            </div>
          </header>

          <div className="mt-8 grid gap-12 lg:grid-cols-[minmax(0,1fr)_19.5rem] lg:items-start">
            <div data-community-stream className="min-w-0 max-w-[44rem] space-y-6">
              <div
                data-blog-feed-writer
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7] px-5 py-3.5"
              >
                <p className="text-sm break-keep text-[#52525B]">{t.feedComposePrompt}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={directHref}
                    data-blog-feed-writer-link
                    className="inline-flex min-h-9 items-center px-2 text-xs font-semibold text-[#CC1573] transition-colors hover:underline"
                  >
                    {t.feedWriterCta} →
                  </a>
                </div>
              </div>

              <CommunityStreamTabs
                hasWorks={communityTemplates.length > 0}
                labels={{
                  all: t.feedTabAll,
                  posts: t.feedTabPosts,
                  works: t.feedTabWorks,
                }}
              />

              <section data-stream-section="posts">
                {posts.length === 0 ? (
                  <div
                    data-blog-feed-empty
                    className="rounded-2xl border border-[#09090B]/[0.08] bg-white px-6 py-10"
                  >
                    <p className="text-sm font-medium break-keep text-[#09090B]">{t.feedEmpty}</p>
                    <p className="mt-2 text-sm break-keep text-[#52525B]">{t.feedWriterLine}</p>
                    <a
                      href={directHref}
                      className="mt-4 inline-flex min-h-10 items-center text-sm font-medium text-[#CC1573] transition-colors hover:underline"
                    >
                      {t.feedWriterCta} →
                    </a>
                  </div>
                ) : (
                  <div>
                    {featured ? (
                      <FeaturedFeedCard
                        post={featured}
                        locale={locale}
                        readTimeTemplate={t.readTime}
                        readLabel={t.feedReadPostCta}
                      />
                    ) : null}

                    {grid.length > 0 ? (
                      <div className="md:divide-y md:divide-[#09090B]/[0.08]">
                        {grid.map((post) => (
                          <FeedPostCard
                            key={`${post.author.handle}:${post.slug}`}
                            post={post}
                            locale={locale}
                            readTimeTemplate={t.readTime}
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                )}
              </section>

              {communityTemplates.length > 0 ? (
                <section
                  data-stream-section="works"
                  data-community-templates
                  className="border-t border-[#09090B]/[0.08] pt-8"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <h2 className="text-lg font-bold tracking-[-0.02em] text-[#09090B]">
                      {t.communityTemplatesHeading}
                    </h2>
                    <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
                      <a
                        href={templatesHref(locale, 'video')}
                        className="text-[#CC1573] transition-colors hover:underline"
                      >
                        {t.communityTemplatesBrowseVideo} →
                      </a>
                      <a
                        href={templatesHref(locale, 'image')}
                        className="text-[#52525B] transition-colors hover:text-[#09090B] hover:underline"
                      >
                        {t.communityTemplatesBrowseImage}
                      </a>
                    </div>
                  </div>
                  <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">
                    {communityTemplates.map((card) => (
                      <li key={card.id}>
                        <div style={{ '--r': cardRatio(card) } as CSSProperties}>
                          <PromptCardView card={card} locale={locale} labels={labels} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>

            <aside className="space-y-8 border-t border-[#09090B]/[0.08] pt-8 lg:sticky lg:top-24 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
              {directoryMakers.length > 0 ? (
                <section data-blog-feed-makers>
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-sm font-bold tracking-[-0.01em] text-[#09090B]">
                      {t.feedMakersHeading}
                    </h2>
                    <a
                      href={makersDirectoryHref(locale)}
                      className="text-xs font-medium text-[#CC1573] transition-colors hover:underline"
                    >
                      {t.feedMakersViewAll}
                    </a>
                  </div>
                  <ul className="mt-4 divide-y divide-[#09090B]/[0.06]">
                    {directoryMakers.map((maker) => {
                      const name = maker.displayName?.trim() || `@${maker.handle}`;
                      const count = postCounts[maker.handle] ?? 0;
                      const countText =
                        maker.templateCount > 0
                          ? interpolate(dict.makers.templateCount, { count: maker.templateCount })
                          : count > 0
                            ? interpolate(dict.makers.postCount, { count })
                            : null;

                      return (
                        <li key={maker.handle} className="py-3 first:pt-0 last:pb-0">
                          <a
                            href={makerHref(locale, maker.handle)}
                            data-blog-feed-maker={maker.handle}
                            className="group flex items-center gap-3 transition-colors"
                          >
                            <CreativeAvatar
                              handle={maker.handle}
                              name={maker.displayName}
                              src={maker.avatar}
                              size={36}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-[#09090B] group-hover:text-[#CC1573]">
                                {name}
                              </p>
                              <p className="truncate text-xs text-[#71717A]">
                                @{maker.handle}
                                {countText ? ` · ${countText}` : ''}
                              </p>
                            </div>
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ) : null}

              <div className="rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-5 text-sm">
                <p className="leading-relaxed break-keep text-[#52525B]">{t.feedWriterLine}</p>
                <a
                  href={directHref}
                  className="mt-3 inline-flex min-h-9 items-center text-xs font-semibold text-[#CC1573] transition-colors hover:underline"
                >
                  {t.feedWriterCta} →
                </a>
              </div>
            </aside>
          </div>
        </div>
      </main>
      <MarketingFooter locale={locale} dict={dict} />
    </PersonalIdentity>
  );
}
