import { describe, expect, it } from 'vitest';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { faqItems } from '@/lib/faq/catalog';
import { subscriptionFaqItems } from '@/lib/faq/subscription';
import { faqStructuredData } from '@/lib/seo/structured-data';
import { PREPARING_SUBSCRIPTION_AVAILABILITY } from '@/lib/creator-subscriptions/availability';

describe('FAQ answers follow the storefront', () => {
  for (const locale of ['ko', 'en'] as const) {
    const dict = getDictionary(locale);
    const answer = (id: string, open: boolean) => faqItems(dict, undefined, open).find(item => item.id === id)?.a ?? '';

    it(`${locale}: an open storefront never says single-film checkout is closed`, () => {
      for (const id of ['browsing', 'pricing', 'subscription-availability']) {
        expect(answer(id, true)).not.toMatch(/일반 결제|마무리 점검|Public checkout|video generation are/);
      }
      expect(answer('subscription-availability', true)).toBe(dict.faq.a17);
    });

    it(`${locale}: a closed storefront still says generation is not open`, () => {
      expect(answer('subscription-availability', false)).toBe(dict.faq.a17Closed);
      expect(answer('pricing', false).startsWith(dict.seo.generationClosed)).toBe(true);
    });
  }
});

describe('subscription public answers', () => {
  it('uses the same real availability in visible answers and JSON-LD, including Creator-only opening', () => {
    for (const locale of ['ko', 'en'] as const) {
      const dict = getDictionary(locale); const original = faqItems(dict);
      expect(subscriptionFaqItems(original, dict.faq, PREPARING_SUBSCRIPTION_AVAILABILITY)).toEqual(original);
      for (const editingState of ['preparing', 'open'] as const) {
        const availability = {
          ...PREPARING_SUBSCRIPTION_AVAILABILITY,
          status: 'open' as const,
          plans: {
            starter: { status: 'open' as const },
            creator: { status: 'open' as const },
            pro: { status: 'open' as const },
            ultra: { status: 'open' as const },
          },
          editing: editingState,
        };
        const copy = editingState === 'open' ? dict.faq.subscriptionOpen : dict.faq.subscriptionCreatorOpen;
        const current = subscriptionFaqItems(original, dict.faq, availability);
        expect(current.find(item => item.id === 'pricing')?.a).toBe(copy.a2);
        const structured = faqStructuredData('https://twings.app', `/${locale}/faq`, locale, current);
        expect(structured.mainEntity).toEqual(current.map(item => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })));
        expect(current.find(item => item.id === 'ai-campaign-safety')).toEqual(original.find(item => item.id === 'ai-campaign-safety'));
      }
    }
  });
});
