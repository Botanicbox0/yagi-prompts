import {
  heroAspectRatio,
  pickDirectPageMedia,
} from '@/components/audience/direct/pick-media';
import type { EvidencePair } from '@/lib/content/slots';
import type { RecreateItem } from '@/lib/freestyle/recreate-feed';
import type { Locale } from '@/lib/i18n/config';
import { EMPTY_PROMPT_CATALOG, type PromptCatalog } from '@/lib/prompts/catalog';
import { templateHref } from '@/lib/prompts/links';
import { FreestyleStudio, type ShowcaseMediaItem } from './freestyle-studio';

export interface FreestyleDirectPageProps {
  locale: Locale;
  videoCatalogHref: string;
  creatorWorkspaceHref: string;
  catalog?: PromptCatalog;
  evidence?: EvidencePair | null;
  recreateItems?: RecreateItem[];
}

export function FreestyleDirectPage({
  locale,
  videoCatalogHref,
  creatorWorkspaceHref,
  catalog = EMPTY_PROMPT_CATALOG,
  evidence = null,
  recreateItems,
}: FreestyleDirectPageProps) {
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

  const fallbackRecreate: RecreateItem[] =
    recreateItems && recreateItems.length > 0
      ? recreateItems
      : heroCard && posterSrc
        ? [
            {
              id: `tpl:${heroCard.slug}`,
              kind: 'template',
              title: locale === 'ko' && heroCard.titleKo ? heroCard.titleKo : heroCard.title,
              authorHandle: heroCard.authorHandle ?? 'twings',
              authorName: heroCard.authorHandle ? `@${heroCard.authorHandle}` : 'TWINGS',
              detailHref: templateHref(locale, heroCard.slug),
              previewUrl: heroCard.video?.src ?? posterSrc,
              posterUrl: posterSrc,
              previewKind: heroCard.video?.src ? 'video' : 'image',
              aspect: heroCard.aspectDefault ?? (heroCard.medium === 'video' ? '9:16' : '4:5'),
              medium: heroCard.medium === 'video' ? 'video' : 'image',
              referenceThumbs: [posterSrc],
              safeDirectionHint:
                locale === 'ko'
                  ? `"${heroCard.titleKo ?? heroCard.title}" 분위기와 구도를 참고해 내 얼굴과 착장으로 새 장면을 만들어 보세요.`
                  : `Recreate the visual mood of "${heroCard.title}" with your own look.`,
              templateSlug: heroCard.slug,
            },
          ]
        : [];

  return (
    <div
      data-direct-scene-studio
      data-theme="dark"
      className="min-h-screen bg-[#08080A] pt-16 text-[#EFEFF1]"
    >
      <FreestyleStudio
        locale={locale}
        creatorWorkspaceHref={creatorWorkspaceHref}
        videoCatalogHref={videoCatalogHref}
        showcaseMedia={showcaseMedia}
        recreateItems={fallbackRecreate}
      />
    </div>
  );
}
