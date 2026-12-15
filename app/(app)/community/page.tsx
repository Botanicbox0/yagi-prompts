import ds from '@/components/ui/tokens.module.css';
import { TypographicPoster } from '@/components/prompts/poster';
import { makerHref } from '@/lib/makers/links';
import { cachedPublicBlogFeed } from '@/lib/posts/cached-public';
import { makerBlogOpen } from '@/lib/posts/flag';
import { FeedPostCard } from '@/components/posts/post-cards';
import { blogFeedHref, postEditorHref } from '@/lib/posts/links';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import { templateHref } from '@/lib/prompts/links';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { AppHeader } from '@/components/app/app-header';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { CommunityHub } from '@/components/community/hub';
import { platformAccess } from '@/lib/creator-platform/runtime';
import { platformHome } from '@/lib/creator-platform/service';
import { redirect } from 'next/navigation';
import { currentSelfie } from '@/lib/identity/selfie-service';
import { CREATOR_WORKSPACE_PATH, creatorProgramHref } from '@/lib/creator-platform/links';
export const dynamic = 'force-dynamic';
export default async function CommunityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [viewer, sql, locale, query] = await Promise.all([
    getViewer(),
    getSqlRunner(),
    getLocaleFromHeaders(),
    searchParams,
  ]);
  const dict = getDictionary(locale),
    copy = dict.community;
  if (!viewer.userId) redirect(`/auth/choose?next=%2Fcommunity&locale=${locale}`);
  const access = sql
    ? await platformAccess(sql)
    : { ready: false, community: false, creators: false, rewards: false, onboarding: false, applications: false };
  const available = access.community || access.creators || access.rewards;
  const [home, selfie, catalog, posts] = await Promise.all([
    available && sql ? platformHome(sql, viewer) : null,
    access.rewards && sql ? currentSelfie(sql, viewer.userId) : null,
    available ? getPromptCatalog() : null,
    available && makerBlogOpen() ? cachedPublicBlogFeed() : [],
  ]);
  const creatorDoor =
    access.creators && home?.creator
      ? { href: CREATOR_WORKSPACE_PATH, label: copy.hubCreatorWorkspace }
      : access.applications
        ? { href: creatorProgramHref(locale), label: copy.hubCreatorDoor }
        : null;
  const t = dict.makerBlog;
  const all = catalog ? [...catalog.video, ...catalog.image] : [];
  const title = (card: (typeof all)[number]) => (locale === 'ko' && card.titleKo ? card.titleKo : card.title);
  const labels = new Map(all.map((card) => [card.slug, title(card)]));
  const templates = all.filter((card) => card.makerProfile).slice(0, 8);
  const stories = posts.slice(0, 6);
  const templateCards = (templates.length ? templates : all.slice(0, 6)).map((card) => ({
    href: templateHref(locale, card.slug),
    title: title(card),
    handle: card.makerProfile ? card.authorHandle : null,
    src: card.poster?.src ?? card.gallery?.[0]?.src ?? card.video?.src,
    isVideo: !card.poster && !card.gallery?.length && !!card.video,
  }));
  return (
    <PersonalIdentity>
      <div data-section data-theme="light" className="section min-h-screen bg-white">
        <AppHeader locale={locale} dict={dict} rest="/community" signedIn />
        <main id="main" className={`${ds.dsRoot} audience-shell pt-10 pb-20 lg:pt-14`}>
          <header className="flex flex-wrap items-end justify-between gap-5">
            <div>
              <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-bold tracking-[-0.03em] text-[#09090B]">{t.communityTitle}</h1>
              <p className="mt-2.5 text-sm leading-relaxed text-[#63636B] sm:text-[15px]">
                {templateCards.length || stories.length ? t.communityIntro : copy.intro}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {makerBlogOpen() ? (
                <a
                  href={blogFeedHref(locale)}
                  className="inline-flex min-h-10 items-center text-sm font-medium text-[#CC1573] underline-offset-4 hover:underline"
                >
                  {t.feedMetaTitle} →
                </a>
              ) : null}
              {creatorDoor && (
                <a
                  href={creatorDoor.href}
                  data-creator-door
                  className="inline-flex min-h-10 items-center rounded-full border border-[#09090B]/15 bg-white px-4 text-xs font-semibold text-[#09090B] transition-colors hover:border-[#09090B]/35"
                >
                  {creatorDoor.label} ↗
                </a>
              )}
            </div>
          </header>
          {home ? (
            <div className="mt-8 grid gap-12 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
              <div className="min-w-0 space-y-10">
                {stories.length > 0 && (
                  <section data-community-showcase="posts" className="space-y-4">
                    <div className="flex items-baseline justify-between gap-3 border-b border-[#09090B]/[0.08] pb-3">
                      <h2 className="text-lg font-bold tracking-[-0.02em] text-[#09090B]">{t.communityStories}</h2>
                      <a
                        href={postEditorHref('new')}
                        className="text-xs font-semibold text-[#CC1573] hover:underline"
                      >
                        + {t.feedComposePostCta}
                      </a>
                    </div>
                    <div className="divide-y divide-[#09090B]/[0.08]">
                      {stories.map((post) => (
                        <FeedPostCard
                          key={`${post.author.handle}:${post.slug}`}
                          post={post}
                          locale={locale}
                          readTimeTemplate={t.readTime}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {templateCards.length > 0 && (
                  <section data-community-showcase="templates" className="space-y-4">
                    <h2 className="text-lg font-bold tracking-[-0.02em] text-[#09090B]">{t.communityTemplatesHeading}</h2>
                    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                      {templateCards.map((item) => (
                        <li key={item.href} className="min-w-0">
                          <a href={item.href} className="group block">
                            <div className="aspect-[4/5] overflow-hidden rounded-[var(--ds-radius-lg)] bg-[#F4F4F5]">
                              {!item.src ? (
                                <TypographicPoster
                                  title={item.title}
                                  slug={item.href}
                                  kicker=""
                                  ratio="4 / 5"
                                />
                              ) : item.isVideo ? (
                                <video
                                  src={`${item.src}#t=0.1`}
                                  muted
                                  playsInline
                                  preload="metadata"
                                  className="size-full object-cover object-[50%_15%]"
                                />
                              ) : (
                                // eslint-disable-next-line @next/next/no-img-element -- public media gateway
                                <img
                                  src={item.src}
                                  alt=""
                                  loading="lazy"
                                  className="size-full object-cover object-[50%_15%] motion-safe:transition-transform motion-safe:duration-[280ms] motion-safe:group-hover:scale-[1.02]"
                                />
                              )}
                            </div>
                            <h3 className="mt-2.5 line-clamp-2 text-sm leading-snug font-semibold tracking-tight text-[#09090B] [overflow-wrap:anywhere]">
                              {item.title}
                            </h3>
                          </a>
                          {item.handle && (
                            <a
                              href={makerHref(locale, item.handle)}
                              className="inline-flex min-h-8 items-center text-xs text-[#63636B] hover:text-[#09090B] hover:underline"
                            >
                              @{item.handle}
                            </a>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>

              <aside className="min-w-0 border-t border-[#09090B]/[0.08] pt-8 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
                <CommunityHub
                  initial={home}
                  copy={copy}
                  access={access}
                  selfieId={selfie?.id ?? null}
                  renderTitles={Object.fromEntries(
                    home.renders.map((render) => [render.template_slug, labels.get(render.template_slug) ?? copy.result]),
                  )}
                  initialRender={typeof query.render === 'string' ? query.render : ''}
                />
              </aside>
            </div>
          ) : (
            <p role="status" className="mt-10">
              {copy.unavailable}
            </p>
          )}
        </main>
      </div>
    </PersonalIdentity>
  );
}
