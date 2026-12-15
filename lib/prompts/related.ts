import type { PromptCard } from '@/lib/prompts/catalog';

/**
 * Selects up to `limit` related templates for a template detail page.
 * Keeps the same medium, prioritizes the same explicit `look` (or universal templates before
 * mismatched looks), and prefers templates that share a use case within each tier.
 */
export function relatedTemplates(card: PromptCard, all: readonly PromptCard[], limit = 4): PromptCard[] {
  const others = all.filter((item) => item.slug !== card.slug && item.medium === card.medium);
  const shares = (item: PromptCard) => item.useCase.some((value) => card.useCase.includes(value));
  const lookTier = (item: PromptCard): number => {
    if (!card.look) return 0;
    if (item.look === card.look) return 0;
    if (!item.look) return 1;
    return 2;
  };
  return others
    .map((item, idx) => ({ item, idx, tier: lookTier(item), shared: shares(item) ? 0 : 1 }))
    .sort((a, b) => a.tier - b.tier || a.shared - b.shared || a.idx - b.idx)
    .slice(0, limit)
    .map((entry) => entry.item);
}
