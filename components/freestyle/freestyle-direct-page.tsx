import {
  heroAspectRatio,
  pickDirectPageMedia,
} from '@/components/audience/direct/pick-media';
import type { EvidencePair } from '@/lib/content/slots';
import type { Locale } from '@/lib/i18n/config';
import { EMPTY_PROMPT_CATALOG, type PromptCatalog } from '@/lib/prompts/catalog';
import { getFreestyleCopy } from '@/messages/freestyle-studio';
import { FreestyleStudio, type ShowcaseMediaItem } from './freestyle-studio';

export interface FreestyleDirectPageProps {
  locale: Locale;
  videoCatalogHref: string;
  creatorWorkspaceHref: string;
  catalog?: PromptCatalog;
  evidence?: EvidencePair | null;
}

export function FreestyleDirectPage({
  locale,
  videoCatalogHref,
  creatorWorkspaceHref,
  catalog = EMPTY_PROMPT_CATALOG,
  evidence = null,
}: FreestyleDirectPageProps) {
  const copy = getFreestyleCopy(locale);
  const picked = pickDirectPageMedia(catalog, evidence);
  const heroCard = picked.hero;
  const posterSrc = heroCard?.poster?.src?.trim() ? heroCard.poster.src : null;

  const showcaseMedia: ShowcaseMediaItem | null =
    heroCard && posterSrc
      ? {
          slug: heroCard.slug,
          title: locale === 'ko' && heroCard.titleKo ? heroCard.titleKo : heroCard.title,
          posterSrc,
          aspectCss: heroAspectRatio(heroCard).css,
          authorLine: heroCard.authorHandle ? `@${heroCard.authorHandle}` : null,
        }
      : null;

  return (
    <div
      data-direct-scene-studio
      className="audience-shell space-y-8 pt-20 pb-16 lg:space-y-10 lg:pt-28 lg:pb-24"
    >
      <header
        data-direct-hero
        className="flex flex-wrap items-end justify-between gap-6 border-b border-[#09090B]/[0.08] pb-8"
      >
        <div className="min-w-0 max-w-3xl">
          <p className="text-[13px] font-semibold tracking-wide text-[#71717A]">
            {copy.pageEyebrow}
          </p>
          <h1 className="audience-title mt-2.5 whitespace-pre-line text-[#09090B]">
            {copy.pageHeading}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#52525B] sm:text-base">
            {copy.pageSubcopy}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <a
            href={creatorWorkspaceHref}
            data-direct-workspace-cta
            className="inline-flex min-h-11 items-center rounded-full border border-[#09090B] bg-white px-5 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#F4F4F5]"
          >
            {copy.emptyDirectUploadCta}
          </a>
        </div>
      </header>

      <FreestyleStudio
        locale={locale}
        creatorWorkspaceHref={creatorWorkspaceHref}
        videoCatalogHref={videoCatalogHref}
        showcaseMedia={showcaseMedia}
      />
    </div>
  );
}
