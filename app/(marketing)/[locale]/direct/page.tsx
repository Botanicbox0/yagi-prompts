import type { Metadata } from 'next';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { templatesHref } from '@/lib/prompts/links';
import { CREATOR_WORKSPACE_PATH } from '@/lib/creator-platform/links';
import { SITE_TWITTER_CARD, siteOgImage } from '@/lib/seo/og';
import { MarketingFooter, MarketingNav } from '@/components/marketing/chrome';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { DirectSceneStudio } from '@/components/audience/direct-scene-studio';
import { FreestyleDirectPage } from '@/components/freestyle/freestyle-direct-page';
import { freestyleStudioOpen } from '@/lib/freestyle/flags';
import { loadRecreateFeed } from '@/lib/freestyle/recreate-feed';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import { heroEvidence } from '@/lib/content/slots';

export const revalidate = 3600;

export async function generateMetadata({
  params
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const ds = dict.creatorJourney.directScene;
  const title = freestyleStudioOpen() ? `Twing Studio — ${dict.meta.siteName}` : ds.metaTitle;
  const description = ds.metaDescription;
  return {
    title,
    description,
    alternates: {
      canonical: `/${locale}/direct`,
      languages: { en: '/en/direct', ko: '/ko/direct', 'x-default': '/en/direct' }
    },
    openGraph: {
      type: 'website',
      locale: locale === 'ko' ? 'ko_KR' : 'en_US',
      url: `/${locale}/direct`,
      title: `${dict.meta.siteName} — ${title}`,
      description,
      siteName: dict.meta.siteName,
      images: [siteOgImage(locale)]
    },
    twitter: { card: SITE_TWITTER_CARD }
  };
}

export default async function DirectScenePage({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const studioOpen = freestyleStudioOpen();
  const [catalog, recreateItems] = await Promise.all([
    getPromptCatalog(),
    studioOpen ? loadRecreateFeed(locale).catch(() => []) : Promise.resolve([]),
  ]);
  const evidence = heroEvidence();

  return (
    <PersonalIdentity>
      <MarketingNav
        locale={locale}
        dict={dict}
        rest="/direct"
        initialTheme={studioOpen ? 'dark' : 'light'}
      />
      <main
        id="main"
        data-direct-scene-page
        style={studioOpen ? { backgroundColor: '#08080A', color: '#EFEFF1' } : undefined}
      >
        <section
          data-section
          data-theme={studioOpen ? 'dark' : 'light'}
          className={
            studioOpen
              ? 'min-h-screen bg-[#08080A] text-[#EFEFF1]'
              : 'section'
          }
        >
          {studioOpen ? (
            <FreestyleDirectPage
              locale={locale}
              videoCatalogHref={templatesHref(locale, 'video')}
              creatorWorkspaceHref={`${CREATOR_WORKSPACE_PATH}/formats/new`}
              catalog={catalog}
              evidence={evidence}
              recreateItems={recreateItems}
            />
          ) : (
            <DirectSceneStudio
              locale={locale}
              videoCatalogHref={templatesHref(locale, 'video')}
              creatorWorkspaceHref={`${CREATOR_WORKSPACE_PATH}/formats/new`}
              catalog={catalog}
              evidence={evidence}
            />
          )}
        </section>
      </main>
      <MarketingFooter locale={locale} dict={dict} theme={studioOpen ? 'dark' : undefined} />
    </PersonalIdentity>
  );
}
