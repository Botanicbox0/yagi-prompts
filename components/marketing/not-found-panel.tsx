import type { Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { templatesHref } from '@/lib/prompts/links';
import { campaignsHref } from '@/lib/campaigns/links';
import { TextSwap } from '@/components/ui/text-swap';

/**
 * One locale's 404 sentence and its two doors. The marketing 404 renders it once per locale (it
 * cannot know the reader's language); the session-gated `(app)` 404 knows it and renders one.
 */
export function NotFoundPanel({ locale }: { locale: Locale }) {
  const copy = getDictionary(locale);
  return (
    <section lang={locale} data-not-found={locale}>
      <h1 className={`font-display text-[clamp(2rem,4.5vw,3.5rem)] font-black whitespace-pre-line uppercase ${locale === 'ko' ? 'leading-[1.18] tracking-[-0.02em] break-keep' : 'leading-[0.92]'}`}>
        {copy.notFound.title}
      </h1>
      <p className="mt-6 max-w-detail text-body opacity-70">{copy.notFound.body}</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <a
          href={templatesHref(locale, 'video')}
          className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F]"
        >
          <TextSwap>{copy.templates.ctaVideo} →</TextSwap>
        </a>
        <a
          href={campaignsHref(locale)}
          className="inline-flex min-h-12 items-center justify-center rounded-full border border-[#E4E4E7] bg-white px-6 text-sm font-medium text-[#09090B] transition-colors duration-[160ms] hover:border-[#D4D4D8] hover:bg-[#F4F4F5]"
        >
          <TextSwap>{copy.nav.campaigns} →</TextSwap>
        </a>
      </div>
    </section>
  );
}
