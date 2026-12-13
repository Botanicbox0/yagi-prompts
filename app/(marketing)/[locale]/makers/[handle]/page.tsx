import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { interpolate } from '@/lib/i18n/format';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import type { PromptCard, PublicMaker } from '@/lib/prompts/catalog';
import { USE_CASES } from '@/lib/prompts/schemas';
import { templatesHref } from '@/lib/prompts/links';
import { makerBioFor, makerHandleOf } from '@/lib/makers/profile';
import { makerHref, makerShortPath, makerWorkSrc } from '@/lib/makers/links';
import { cachedPublicWorks } from '@/lib/makers/cached-public';
import { countryName } from '@/lib/makers/fields';
import { makerMetadata, unresolvedTemplateMetadata } from '@/lib/seo/template-metadata';
import { JsonLd } from '@/lib/seo/json-ld';
import { siteUrl } from '@/lib/seo/site-url';
import { MarketingFooter, MarketingNav } from '@/components/marketing/chrome';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { PromptRail } from '@/components/prompts/rails';
import { promptLabels, useCaseLabel } from '@/components/prompts/labels';
import { CreativeAvatar, CreativeLinks, placeOf } from '@/components/makers/identity';
import { RevealEmail, ShareProfile } from '@/components/makers/islands';
import { WorksGallery } from '@/components/makers/works-gallery';
import { MakerRecipeHub } from '@/components/makers/recipe-hub';
import { ObsidianCoverBanner } from '@/components/makers/obsidian-cover-banner';
import { templateLookOpen } from '@/lib/flags';
import { TemplateLookIsland } from '@/components/template-look/look-island';
import { makerBlogOpen } from '@/lib/posts/flag';
import { cachedPublicPostsByHandle } from '@/lib/posts/cached-public';
import { makerBlogListHref, postEditorHref } from '@/lib/posts/links';
import { CREATOR_WORKSPACE_PATH } from '@/lib/creator-platform/links';
import { MakerProfileOwnerActions } from '@/components/makers/owner-actions';
import { InlineExpandablePostCard } from '@/components/posts/inline-expandable-post-card';
import { ProfileTabs } from '@/components/posts/profile-tabs';

/**
 * `/[locale]/makers/[handle]` — Obsidian v2.4 AI creative public profile page.
 * Static + tag `prompts` + 1h TTL (`revalidate = 3600`).
 *
 * Layout: full-width Obsidian cover banner (`ObsidianCoverBanner`) above a 2-column Image-4 split
 * (left Identity Rail with avatar, headline, place, real TWINGS counts, links, bio, tools;
 *  right Showcase Stage with Recipe Hub, Tabs when blog open, Templates, Inline-expandable Blog,
 *  Works). Preserves exact SSR DOM order & markers (`data-maker-profile`, `data-creative-*`) and
 * never leaks owner UI during anonymous SSR.
 */

/** Must stay equal to CATALOG_TTL_SECONDS — Next requires a literal here (tests pin the pair). */
export const revalidate = 3600;

interface RouteParams {
  params: Promise<{ locale: string; handle: string }>;
}

function localeOf(raw: string): Locale {
  return isLocale(raw) ? raw : DEFAULT_LOCALE;
}

const resolve = cache(async (handle: string): Promise<{ maker: PublicMaker; cards: PromptCard[] } | null> => {
  const catalog = await getPromptCatalog();
  const maker = (catalog.makers ?? []).find((item) => item.handle === handle);
  if (!maker) return null;
  const cards = [...catalog.video, ...catalog.image].filter((card) => card.makerProfile && card.authorHandle === handle);
  return { maker, cards };
});

/** `@Jun_01` -> `jun_01`; the URL segment arrives percent-encoded. */
function handleFrom(raw: string): string | null {
  let decoded = raw;
  try { decoded = decodeURIComponent(raw); } catch { return null; }
  return makerHandleOf(decoded);
}

export async function generateMetadata({ params }: RouteParams): Promise<Metadata> {
  const { locale: raw, handle: rawHandle } = await params;
  const locale = localeOf(raw);
  const dict = getDictionary(locale);
  const handle = handleFrom(rawHandle);
  const found = handle ? await resolve(handle) : null;
  if (!handle || !found) return unresolvedTemplateMetadata(dict.meta.siteName);
  const values = { handle, count: String(found.maker.templateCount) };
  const name = found.maker.displayName;
  return makerMetadata({
    handle,
    locale,
    title: name ? `${name} (@${handle}) · ${dict.makers.eyebrow}` : interpolate(dict.makers.metaTitle, values),
    description: found.maker.headline ?? makerBioFor(found.maker, locale) ?? interpolate(dict.makers.metaDescription, values),
    siteName: dict.meta.siteName,
    poster: found.maker.cover ?? found.maker.avatar ?? found.cards.find((card) => card.poster)?.poster?.src ?? null,
  });
}

function profileStructuredData(origin: string, locale: Locale, maker: PublicMaker, role: string): Record<string, unknown> {
  const url = `${origin}${makerHref(locale, maker.handle)}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url,
    mainEntity: {
      '@type': 'Person',
      name: maker.displayName ?? `@${maker.handle}`,
      alternateName: `@${maker.handle}`,
      identifier: maker.handle,
      jobTitle: maker.headline ?? role,
      ...(makerBioFor(maker, locale) ? { description: makerBioFor(maker, locale) } : {}),
      ...(maker.avatar ? { image: `${origin}${maker.avatar}` } : {}),
      ...(maker.country ? { homeLocation: { '@type': 'Place', name: [maker.city, countryName(maker.country, locale)].filter(Boolean).join(', '), address: { '@type': 'PostalAddress', addressCountry: maker.country, ...(maker.city ? { addressLocality: maker.city } : {}) } } } : {}),
      ...(maker.links.length ? { sameAs: maker.links.map((link) => link.url) } : {}),
      ...(maker.tools.length ? { knowsAbout: maker.tools } : {}),
      url,
    },
  };
}

export default async function MakerPage({ params }: RouteParams) {
  const { locale: raw, handle: rawHandle } = await params;
  const locale = localeOf(raw);
  const handle = handleFrom(rawHandle);
  const found = handle ? await resolve(handle) : null;
  if (!handle || !found) notFound();
  if (rawHandle !== handle) permanentRedirect(makerHref(locale, handle));

  const dict = getDictionary(locale);
  const t = dict.makers;
  const labels = promptLabels(dict);
  const useCaseLabels = Object.fromEntries(USE_CASES.map((value) => [value, useCaseLabel(dict, value)]));
  const { maker, cards } = found;
  const blogEnabled = makerBlogOpen();
  const [works, posts] = await Promise.all([
    cachedPublicWorks(maker.handle),
    blogEnabled ? cachedPublicPostsByHandle(maker.handle) : Promise.resolve([]),
  ]);
  const postCount = posts.length;
  const place = placeOf(maker.country, maker.city, locale);
  const origin = siteUrl();
  const shortUrl = `${origin}${makerShortPath(maker.handle)}`;
  const name = maker.displayName ?? `@${maker.handle}`;
  const bio = makerBioFor(maker, locale);
  const signinHref = `/auth/signin?next=${encodeURIComponent(makerHref(locale, maker.handle))}&locale=${locale}`;

  return (
    <PersonalIdentity>
      <MarketingNav locale={locale} dict={dict} rest={`/makers/${handle}`} initialTheme="dark" />
      <JsonLd id="creative-structured-data" data={profileStructuredData(origin, locale, maker, t.jsonLdRole)} />
      <main
        id="main"
        data-maker-profile={handle}
        data-section
        data-theme="dark"
        className="section min-h-screen"
        style={{ backgroundColor: '#08080A', color: '#EFEFF1' }}
      >
        <div
          data-creative-shell
          className="mx-auto w-full max-w-[calc(var(--container-audience)+2*var(--spacing-gutter))] px-[var(--spacing-gutter)] pt-20 pb-20 sm:pt-24 lg:pt-28"
        >
          {/* Wide cover banner (click + drag-drop editable for authenticated owner via client hydration) */}
          <header data-creative-hero>
            <ObsidianCoverBanner
              initialSrc={maker.cover}
              ownerHandle={maker.handle}
              workspaceProfileHref={`${CREATOR_WORKSPACE_PATH}#profile`}
              labels={{
                uploadCta: t.coverUploadCta,
                dropHint: t.coverDropHint,
                uploading: t.coverUploading,
                updated: t.coverUpdated,
                notMakerError: t.coverNotMakerError,
                workspaceLink: t.coverWorkspaceLink,
                uploadError: t.coverUploadError,
              }}
            />
          </header>

          {/* 2-Column Image-4 Obsidian Profile Layout */}
          <div className="mt-4 grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
            {/* Left Identity Rail (DOM first so cover -> avatar -> h1 -> headline -> place -> links -> bio order is preserved) */}
            <aside className="min-w-0 rounded-[24px] border border-[#27272A] bg-[#101013] p-5 sm:p-6 lg:sticky lg:top-24">
              <div className="min-w-0">
                <span className="relative -mt-14 block w-fit rounded-full bg-[#08080A] p-1 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.65)] sm:hidden">
                  <CreativeAvatar handle={maker.handle} name={maker.displayName} src={maker.avatar} size={88} eager />
                </span>
                <span className="relative -mt-16 hidden w-fit rounded-full bg-[#08080A] p-1.5 shadow-[0_14px_40px_-16px_rgba(0,0,0,0.65)] sm:block">
                  <CreativeAvatar handle={maker.handle} name={maker.displayName} src={maker.avatar} size={112} eager />
                </span>

                <h1 className="mt-4 font-display text-[clamp(1.75rem,3vw,2.4rem)] leading-[1.06] font-black tracking-tight break-words text-[#EFEFF1]">
                  {name}
                </h1>
                <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-sm text-[#A1A1AA]">
                  {maker.displayName && <span className="font-mono break-all">@{maker.handle}</span>}
                  {maker.displayName && <span aria-hidden="true" className="text-[#A1A1AA]/50">·</span>}
                  <span>{t.eyebrow}</span>
                </p>

                {maker.headline && (
                  <p data-creative-headline className="mt-4 text-base leading-snug font-medium text-[#EFEFF1]/90">
                    {maker.headline}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-[#A1A1AA]">
                  {place && <span data-creative-place>{interpolate(t.basedIn, { place })}</span>}
                  {maker.openToBrands && (
                    <span data-creative-open className="inline-flex items-center gap-1.5 rounded-full border border-[#27272A] bg-[#18181C] px-2.5 py-1 text-[#EFEFF1]">
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-400" />
                      {t.openToBrands}
                    </span>
                  )}
                </div>

                {/* Real TWINGS activity counts only (no fake followers/likes) */}
                <dl className="mt-5 grid grid-cols-2 gap-2.5 border-y border-[#27272A] py-4 text-xs">
                  <div>
                    <dt className="text-[#A1A1AA]">{t.statTemplates}</dt>
                    <dd data-maker-count className="mt-1 text-base font-bold tabular-nums text-[#EFEFF1]">
                      {interpolate(t.templateCount, { count: String(maker.templateCount) })}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#A1A1AA]">
                      {works.length > 0 ? t.statWorks : blogEnabled && postCount > 0 ? dict.makerBlog.tabBlog : t.eyebrow}
                    </dt>
                    <dd className="mt-1 text-base font-bold tabular-nums text-[#EFEFF1]">
                      {works.length > 0
                        ? works.length
                        : blogEnabled && postCount > 0
                          ? interpolate(t.postCount, { count: String(postCount) })
                          : dict.templates.verified}
                    </dd>
                  </div>
                </dl>

                {maker.links.length > 0 && <CreativeLinks links={maker.links} theme="dark" className="mt-5" />}

                <div className="mt-5 flex flex-wrap items-center gap-2">
                  {blogEnabled ? (
                    <MakerProfileOwnerActions
                      handle={maker.handle}
                      writeHref={postEditorHref('new')}
                      editHref={`${CREATOR_WORKSPACE_PATH}#profile`}
                      studioHref={`/${locale}/direct`}
                      labels={{
                        writePost: t.ownerWritePost,
                        editProfile: t.ownerEditProfile,
                        createStudio: t.ownerCreateStudio,
                      }}
                      theme="dark"
                    />
                  ) : null}
                  {maker.publicEmail && (
                    <RevealEmail
                      reversed={[...maker.publicEmail].reverse().join('')}
                      labels={{ show: t.showEmail, copy: t.copyEmail, copied: t.copied }}
                      theme="dark"
                    />
                  )}
                  <ShareProfile url={shortUrl} title={name} labels={{ share: t.share, shared: t.shared }} theme="dark" />
                </div>

                {(bio || maker.tools.length > 0) && (
                  <section data-creative-about aria-label={t.aboutHeading} className="mt-6 space-y-5 border-t border-[#27272A] pt-5">
                    {bio && (
                      <p data-maker-bio className="text-sm leading-relaxed whitespace-pre-line break-words text-[#D4D4D8]">
                        {bio}
                      </p>
                    )}
                    {maker.tools.length > 0 && (
                      <div>
                        <p className="font-label text-eyebrow text-[#A1A1AA] uppercase">{t.toolsHeading}</p>
                        <ul data-creative-tools className="mt-2.5 flex flex-wrap gap-1.5">
                          {maker.tools.map((tool) => (
                            <li
                              key={tool}
                              className="rounded-md border border-[#27272A] bg-[#18181C] px-2.5 py-1 font-mono text-xs text-[#EFEFF1]/85"
                            >
                              {tool}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                )}
              </div>
            </aside>

            {/* Right Showcase Stage */}
            <div className="min-w-0">
              <MakerRecipeHub handle={maker.handle} openRecipes={maker.openRecipeCount ?? 0} copy={t} theme="dark" />

              {blogEnabled ? (
                <ProfileTabs
                  locale={locale}
                  handle={maker.handle}
                  active="profile"
                  hasWorks={works.length > 0}
                  postCount={postCount}
                  labels={{
                    templates: dict.makerBlog.tabTemplates,
                    blog: dict.makerBlog.tabBlog,
                    works: dict.makerBlog.tabWorks,
                  }}
                  theme="dark"
                />
              ) : null}

              {cards.length === 0 ? (
                <p
                  {...(blogEnabled ? { id: 'rail-maker' } : {})}
                  data-maker-empty
                  className={
                    blogEnabled
                      ? 'mt-12 scroll-mt-24 border-t border-[#27272A] pt-8 text-sm text-[#A1A1AA]'
                      : 'mt-12 border-t border-[#27272A] pt-8 text-sm text-[#A1A1AA]'
                  }
                >
                  {t.empty}
                </p>
              ) : (
                <PromptRail
                  id="maker"
                  heading={t.templatesHeading}
                  lede=""
                  cards={cards}
                  locale={locale}
                  labels={labels}
                  useCaseLabels={useCaseLabels}
                  emptyLabel={t.empty}
                  filteredEmptyLabel={dict.prompts.filterEmpty}
                  topClassName="mt-10"
                  linkAuthor={false}
                  anchorOffset={blogEnabled}
                  theme="dark"
                />
              )}

              {blogEnabled && posts.length > 0 && (
                <section data-maker-profile-blog className="mt-14">
                  <div className="flex items-baseline justify-between gap-4 border-b border-[#27272A] pb-4">
                    <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-[#EFEFF1]">
                      {dict.makerBlog.tabBlog}
                    </h2>
                    <a
                      href={makerBlogListHref(locale, maker.handle)}
                      className="text-sm font-medium text-[#FF58AE] transition-colors hover:underline"
                    >
                      {dict.makerBlog.viewAll}
                    </a>
                  </div>
                  <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                    {posts.slice(0, 3).map((post) => (
                      <InlineExpandablePostCard
                        key={post.slug}
                        post={post}
                        handle={maker.handle}
                        locale={locale}
                        readTimeTemplate={dict.makerBlog.readTime}
                        promptLabels={labels}
                        blogCopy={dict.makerBlog}
                        recipeCopy={dict.makerRecipe}
                        signinHref={signinHref}
                      />
                    ))}
                  </div>
                </section>
              )}

              {works.length > 0 && (
                <section
                  {...(blogEnabled ? { id: 'works' } : {})}
                  data-creative-works-section
                  className={blogEnabled ? 'mt-14 scroll-mt-24' : 'mt-14'}
                >
                  <div className="mb-6 flex items-baseline justify-between gap-4">
                    <h2 className="font-display text-[clamp(1.4rem,2.6vw,2rem)] leading-[0.95] font-black uppercase text-[#EFEFF1]">
                      {t.worksHeading}
                    </h2>
                    <span className="font-mono text-xs text-[#A1A1AA]">{works.length}</span>
                  </div>
                  <WorksGallery
                    works={works.map((work) => ({
                      id: work.id,
                      kind: work.kind,
                      src: makerWorkSrc(work.id, work.mime),
                      width: work.width,
                      height: work.height,
                      title: work.title,
                      caption: work.caption,
                      linkUrl: work.linkUrl,
                    }))}
                    labels={{
                      viewOriginal: t.viewOriginal,
                      close: t.close,
                      previous: t.previous,
                      next: t.next,
                      workLabel: t.workLabel,
                    }}
                    theme="dark"
                  />
                </section>
              )}

              <a
                href={templatesHref(locale, 'video')}
                className="mt-12 inline-flex min-h-11 items-center text-sm font-medium text-[#EFEFF1] underline underline-offset-4 hover:text-[#FF58AE]"
              >
                {t.browse} →
              </a>
              {/* docs/PERSONAL-STUDIO.md §3.4.10 — the template style, only with the switch on. */}
              {templateLookOpen() && <TemplateLookIsland copy={dict.templateLook} />}
            </div>
          </div>
        </div>
      </main>
      <MarketingFooter locale={locale} dict={dict} theme="dark" />
    </PersonalIdentity>
  );
}
