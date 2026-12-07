import type { CampaignCard } from '@/lib/campaigns/catalog';
import type { PromptCard } from '@/lib/prompts/catalog';
import { RevealGrid } from '@/components/motion/reveal-grid';
import { CampaignCardView } from './card';
import type { CampaignLabels } from './labels';

/** Responsive 3-column grid ordered by soonest application close. */
export function CampaignRail({
  id,
  heading,
  lede,
  cards,
  styles,
  locale,
  labels,
  now,
}: {
  id: string;
  heading: string;
  lede: string;
  cards: CampaignCard[];
  styles: Map<string, PromptCard>;
  locale: string;
  labels: CampaignLabels;
  now: Date | number;
}) {
  if (cards.length === 0) return null;
  return (
    <section data-campaign-rail={id} className="mt-12 first:mt-0 lg:mt-16">
      <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2 border-b border-[#09090B]/[0.08] pb-4">
        <h2 className="audience-heading text-[#09090B]">{heading}</h2>
        <p className="text-sm text-[#52525B]">{lede}</p>
      </div>
      <RevealGrid itemSelector="[data-campaign-item]" className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <li key={card.slug} data-campaign-item className="flex">
            <CampaignCardView
              card={card}
              style={card.styleSlug ? (styles.get(card.styleSlug) ?? null) : null}
              locale={locale}
              labels={labels}
              now={now}
            />
          </li>
        ))}
      </RevealGrid>
    </section>
  );
}

/**
 * Quiet editorial readiness banner shown when zero public campaigns are recruiting right now.
 */
export function CampaignsEmptyState({
  title,
  body,
  cta,
  href,
}: {
  title: string;
  body: string;
  cta: string;
  href: string;
}) {
  return (
    <section
      data-campaigns-empty
      className="flex flex-col justify-between gap-6 rounded-[20px] border border-[#09090B]/[0.08] bg-[#F4F4F5] p-6 sm:flex-row sm:items-center sm:p-8"
    >
      <div className="max-w-xl">
        <h2 className="audience-subheading text-xl text-[#09090B] sm:text-2xl">
          {title.replace(/\n+/g, ' ')}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#52525B]">{body}</p>
      </div>
      <div className="shrink-0">
        <a
          href={href}
          data-campaigns-empty-cta
          className="audience-button-quiet text-sm"
        >
          {cta}
        </a>
      </div>
    </section>
  );
}

/** Clean numbered step cards shared between the listing and campaign detail pages. */
export function CampaignSteps({ heading, steps }: { heading: string; steps: string[] }) {
  const colsClass = steps.length === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2 lg:grid-cols-5';
  return (
    <section data-campaign-steps className="mt-14 border-t border-[#09090B]/[0.08] pt-12 lg:mt-18 lg:pt-14">
      <h2 className="audience-heading text-[#09090B]">{heading}</h2>
      <ol className={`mt-6 grid gap-4 ${colsClass}`}>
        {steps.map((raw, index) => {
          const splitAt = raw.indexOf(' — ');
          const stepTitle = splitAt > 0 ? raw.slice(0, splitAt) : null;
          const rawBody = splitAt > 0 ? raw.slice(splitAt + 3) : raw;
          const stepBody = stepTitle && rawBody.length > 0 ? rawBody.charAt(0).toUpperCase() + rawBody.slice(1) : rawBody;
          return (
            <li
              key={raw}
              className="flex flex-col rounded-[16px] border border-[#09090B]/[0.08] bg-white p-5"
            >
              <span className="inline-flex size-6 items-center justify-center rounded-full bg-[#F4F4F5] text-xs font-semibold tabular-nums text-[#09090B]">
                {index + 1}
              </span>
              {stepTitle ? (
                <p className="mt-2.5 text-base font-semibold tracking-[-0.02em] text-[#09090B]">
                  {stepTitle}
                </p>
              ) : null}
              <p className={`${stepTitle ? 'mt-1.5' : 'mt-2.5'} text-sm leading-relaxed text-[#52525B]`}>
                {stepBody}
              </p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
