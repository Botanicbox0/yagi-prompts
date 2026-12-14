import ds from '@/components/ui/tokens.module.css';
import { TypographicPoster } from '@/components/prompts/poster';
import { makerHref } from '@/lib/makers/links';
import { cachedPublicBlogFeed } from '@/lib/posts/cached-public';
import { makerBlogOpen } from '@/lib/posts/flag';
import { makerBlogPostHref } from '@/lib/posts/links';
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
  const sections = [
    {
      heading: t.communityTemplatesHeading,
      cards: (templates.length ? templates : all.slice(0, 4)).map((card) => ({
        href: templateHref(locale, card.slug),
        title: title(card),
        handle: card.makerProfile ? card.authorHandle : null,
        src: card.poster?.src ?? card.gallery?.[0]?.src ?? card.video?.src,
        isVideo: !card.poster && !card.gallery?.length && !!card.video,
      })),
    },
    {
      heading: t.communityStories,
      cards: stories.map((post) => ({
        href: makerBlogPostHref(locale, post.author.handle, post.slug),
        title: post.title,
        handle: post.author.handle,
        src: post.cover?.src,
        isVideo: post.cover?.kind === 'video',
      })),
    },
  ];
  return (
    <PersonalIdentity>
      <div data-section data-theme="light" className="section min-h-screen">
        <AppHeader locale={locale} dict={dict} rest="/community" />
        <main id="main" className={`${ds.dsRoot} audience-shell pt-9 pb-20 lg:pt-12`}>
          <header className="flex flex-wrap items-end justify-between gap-5">
            <div>
              <h1 className="text-3xl font-bold tracking-[-0.035em] sm:text-[38px]">{t.communityTitle}</h1>
              <p className="mt-3 text-[15px] leading-relaxed text-[var(--ds-text-muted)]">
                {sections.some((section) => section.cards.length) ? t.communityIntro : copy.intro}
              </p>
            </div>
            {creatorDoor && (
              <a
                href={creatorDoor.href}
                data-creator-door
                className="inline-flex min-h-11 items-center text-sm font-semibold underline-offset-4 hover:underline"
              >
                {creatorDoor.label} ↗
              </a>
            )}
          </header>
          {home ? (
            <>
              {sections.map(
                ({ heading, cards }, row) =>
                  cards.length > 0 && (
                    <section key={heading} data-community-showcase={row ? 'posts' : 'templates'} className="mt-10">
                      <h2 className="text-[22px] font-semibold tracking-tight">{heading}</h2>
                      <ul className="mt-4 flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain pb-3">
                        {cards.map((item) => (
                          <li
                            key={item.href}
                            className={`min-w-0 shrink-0 snap-start ${row ? 'w-[76%] sm:w-[44%] lg:w-[31%]' : 'w-[46%] sm:w-[31%] lg:w-[23%]'}`}
                          >
                            <a href={item.href} className="group block">
                              <div
                                className={`overflow-hidden rounded-[var(--ds-radius-lg)] ${row ? 'aspect-[4/3]' : 'aspect-[4/5]'}`}
                              >
                                {!item.src ? (
                                  <TypographicPoster
                                    title={item.title}
                                    slug={item.href}
                                    kicker=""
                                    ratio={row ? '4 / 3' : '4 / 5'}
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
                              <h3 className="mt-3 line-clamp-2 text-base leading-snug font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-lg">
                                {item.title}
                              </h3>
                            </a>
                            {item.handle && (
                              <a
                                href={makerHref(locale, item.handle)}
                                className="inline-flex min-h-10 items-center text-sm text-[var(--ds-text-muted)] hover:text-zinc-950 hover:underline"
                              >
                                @{item.handle}
                              </a>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ),
              )}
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
            </>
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
