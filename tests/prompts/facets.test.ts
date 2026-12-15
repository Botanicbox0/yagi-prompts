import { describe, expect, it } from 'vitest';
import type { PromptCard } from '@/lib/prompts/catalog';
import { cardFacets, facetsFromDataset, lengthBand, listFacets, matchesFilter, VIDEO_CATEGORIES, videoCategories } from '@/lib/prompts/facets';

/**
 * 2026-12-15 (founder OpenPencil review): the video list drops duration chips (`length`) and offers
 * `new` (when partial) alongside the 6 editorial categories (`cinema`, `couple`, `editorial-beauty`,
 * `pet`, `humor`, `trend`). The image list keeps its use-case chips.
 */

const NOW = new Date('2026-11-24T00:00:00.000Z');
const OLD = '2026-09-01T00:00:00.000Z';
const FRESH = '2026-11-20T00:00:00.000Z';

function card(overrides: Partial<PromptCard> = {}): PromptCard {
  return {
    id: '9a000000-0000-4000-8000-000000000001',
    slug: 'neon-alley-dolly',
    title: 'Neon alley dolly',
    titleKo: null,
    authorHandle: null,
    origin: 'studio',
    makerProfile: false,
    source: 'yagi',
    models: [],
    modelLabels: [],
    useCase: ['cinematic'],
    medium: 'video',
    priceCents: 0,
    priceKrw: 0,
    price1080Cents: 0,
    price1080Krw: 0,
    runtimeSeconds: 15,
    engine: null,
    aspectDefault: '9:16',
    poster: null,
    video: null,
    lock: null,
    featured: false,
    publishedAt: OLD,
    ...overrides,
  };
}

describe('length bands', () => {
  it('cuts at 10 and 15 seconds', () => {
    expect(lengthBand(4)).toBe('short');
    expect(lengthBand(8)).toBe('short');
    expect(lengthBand(10)).toBe('short');
    expect(lengthBand(11)).toBe('mid');
    expect(lengthBand(15)).toBe('mid');
    expect(lengthBand(16)).toBe('long');
    expect(lengthBand(30)).toBe('long');
  });

  it('has no band for an unknown or meaningless length', () => {
    expect(lengthBand(null)).toBeNull();
    expect(lengthBand(undefined)).toBeNull();
    expect(lengthBand(0)).toBeNull();
    expect(lengthBand(-5)).toBeNull();
    expect(lengthBand(Number.NaN)).toBeNull();
  });

  it('gives an image no length even if a runtime slipped onto the row', () => {
    expect(cardFacets(card({ medium: 'image', runtimeSeconds: 8 }), NOW).length).toBeNull();
    expect(cardFacets(card({ runtimeSeconds: null }), NOW).length).toBeNull();
  });
});

describe('card facets', () => {
  it('reads NEW from the same 14-day window as the badge, against the injected clock', () => {
    expect(cardFacets(card({ publishedAt: FRESH }), NOW).new).toBe(true);
    expect(cardFacets(card({ publishedAt: OLD }), NOW).new).toBe(false);
    expect(cardFacets(card({ publishedAt: null }), NOW).new).toBe(false);
    // Fourteen days later the same card is no longer new.
    expect(cardFacets(card({ publishedAt: FRESH }), new Date('2026-12-10T00:00:00.000Z')).new).toBe(false);
  });

  it('carries use cases and cast (absent cast reads as solo)', () => {
    expect(cardFacets(card({ useCase: ['mv', 'vlog'], cast: 'pet' }), NOW)).toMatchObject({ useCase: ['mv', 'vlog'], cast: 'pet' });
    expect(cardFacets(card(), NOW).cast).toBe('solo');
  });

  it('round-trips through the DOM attributes the rail writes', () => {
    const facets = cardFacets(card({ runtimeSeconds: 8, publishedAt: FRESH, useCase: ['mv', 'vlog'] }), NOW);
    expect(facetsFromDataset({ category: 'cinema trend', length: 'short', new: 'true', useCase: 'mv vlog', cast: 'solo' })).toEqual(facets);
    expect(facetsFromDataset({ category: '', length: '', new: 'false', useCase: '' })).toMatchObject({ categories: [], length: null, new: false, useCase: [], cast: 'solo' });
    expect(facetsFromDataset({ length: 'forever', category: 'unknown cinema' })).toMatchObject({ length: null, categories: ['cinema'] });
  });
});

describe('video categories', () => {
  it('classifies video cards into the 6 founder categories', () => {
    expect(videoCategories(card({ slug: 'aquarium-goldfish', useCase: ['cinematic'] }))).toEqual(['cinema']);
    expect(videoCategories(card({ slug: 'fashion-show-arrival', useCase: ['brand-ad'] }))).toEqual(['editorial-beauty']);
    expect(videoCategories(card({ slug: 'dobby-is-free', useCase: [] }))).toEqual(['humor']);
    expect(videoCategories(card({ slug: 'handheld-market-run', useCase: ['vlog', 'ugc'] }))).toEqual(['trend']);
    expect(videoCategories(card({ slug: 'couple-walk', cast: 'couple' }))).toEqual(['couple']);
    expect(videoCategories(card({ slug: 'pet-studio', cast: 'pet' }))).toEqual(['pet']);
    expect(videoCategories(card({ medium: 'image', slug: 'aquarium-goldfish' }))).toEqual([]);
  });
});

describe('list facets', () => {
  const groups = (cards: PromptCard[], medium: 'video' | 'image' = 'video') => listFacets(cards, medium, NOW).map((facet) => facet.group);

  it('offers the 6 founder categories on the video list and never length or genre chips', () => {
    const mixed = [
      card({ slug: 'neon-alley-dolly', useCase: ['cinematic'], runtimeSeconds: 8 }),
      card({ slug: 'fashion-show-arrival', useCase: ['brand-ad'], runtimeSeconds: 15 }),
      card({ slug: 'handheld-market-run', useCase: ['vlog', 'ugc'], runtimeSeconds: 30 }),
    ];
    expect(groups(mixed)).toEqual(['category']);
    expect(groups(mixed)).not.toContain('length');
    expect(groups(mixed)).not.toContain('useCase');
    const category = listFacets(mixed, 'video', NOW).find((facet) => facet.group === 'category');
    expect(category?.options.map((o) => o.value)).toEqual([...VIDEO_CATEGORIES]);
    expect(category?.options).toEqual([
      { value: 'cinema', count: 1 },
      { value: 'couple', count: 0 },
      { value: 'editorial-beauty', count: 1 },
      { value: 'pet', count: 0 },
      { value: 'humor', count: 0 },
      { value: 'trend', count: 1 },
    ]);
  });

  it('offers NEW only when some, but not all, video cards are new, ahead of categories', () => {
    const none = [card({ slug: 'neon-alley-dolly', runtimeSeconds: 8 }), card({ slug: 'handheld-market-run', useCase: ['vlog'], runtimeSeconds: 15 })];
    const all = none.map((item) => ({ ...item, publishedAt: FRESH }));
    const some = [all[0]!, none[1]!];
    expect(groups(none)).toEqual(['category']);
    expect(groups(all)).toEqual(['category']);
    expect(groups(some)).toEqual(['new', 'category']);
    expect(listFacets(some, 'video', NOW)[0]).toEqual({ group: 'new', options: [{ value: '1', count: 1 }] });
  });

  it('keeps the image list on its use-case chips only', () => {
    const images = [
      card({ slug: 'a', medium: 'image', runtimeSeconds: null, useCase: ['mv'], publishedAt: FRESH }),
      card({ slug: 'b', medium: 'image', runtimeSeconds: null, useCase: ['cinematic', 'mv'] }),
    ];
    const facets = listFacets(images, 'image', NOW);
    expect(facets.map((facet) => facet.group)).toEqual(['useCase']);
    // The catalogue's own use-case order, not the order the cards happen to list them in.
    expect(facets[0]!.options).toEqual([{ value: 'cinematic', count: 1 }, { value: 'mv', count: 2 }]);
    // One use case across every image is not a choice.
    expect(groups([images[0]!, { ...images[0]!, slug: 'c' }], 'image')).toEqual([]);
    // A value that is not a use case is never offered.
    expect(groups([card({ slug: 'x', medium: 'image', useCase: ['not-a-use-case'] }), card({ slug: 'y', medium: 'image', useCase: ['mv'] })], 'image')).toEqual([]);
  });

  it('is empty for an empty list', () => {
    expect(listFacets([], 'video', NOW)).toEqual([]);
    expect(listFacets([], 'image', NOW)).toEqual([]);
  });
});

describe('matching', () => {
  const short = cardFacets(card({ runtimeSeconds: 8, publishedAt: FRESH, useCase: ['mv'] }), NOW);
  const mid = cardFacets(card({ runtimeSeconds: 15, publishedAt: OLD }), NOW);
  const unknown = cardFacets(card({ runtimeSeconds: null, publishedAt: FRESH }), NOW);

  it('shows everything with no choice made', () => {
    for (const facets of [short, mid, unknown]) expect(matchesFilter(facets, {})).toBe(true);
  });

  it('matches one choice per group', () => {
    expect(matchesFilter(short, { category: 'cinema' })).toBe(true);
    expect(matchesFilter(short, { category: 'humor' })).toBe(false);
    expect(matchesFilter(short, { length: 'short' })).toBe(true);
    expect(matchesFilter(mid, { length: 'short' })).toBe(false);
    expect(matchesFilter(short, { new: '1' })).toBe(true);
    expect(matchesFilter(mid, { new: '1' })).toBe(false);
    expect(matchesFilter(short, { useCase: 'mv' })).toBe(true);
    expect(matchesFilter(mid, { useCase: 'mv' })).toBe(false);
  });

  it('ANDs the groups together', () => {
    expect(matchesFilter(short, { new: '1', length: 'short' })).toBe(true);
    expect(matchesFilter(unknown, { new: '1', length: 'short' })).toBe(false);
    expect(matchesFilter(mid, { new: '1', length: 'mid' })).toBe(false);
  });

  it('shows an unknown length only under "all", never under a length chip', () => {
    for (const band of ['short', 'mid', 'long']) expect(matchesFilter(unknown, { length: band })).toBe(false);
    expect(matchesFilter(unknown, { new: '1' })).toBe(true);
  });
});

/**
 * docs/PERSONAL-STUDIO.md §3.4.9 (S2) — "keeps my look" vs "styled by the template", for video cards that declare their
 * styling. A card that declares nothing about the hair or makeup matches neither (shown under "all" only), and the
 * group shows only when it splits the list — so production is unchanged until templates are declared.
 */
describe('the style group', () => {
  const mine = card({ slug: 'mine', styling: { styled: [], photo: ['hair', 'makeup'] } });
  const photoHairOnly = card({ slug: 'photo-hair', styling: { styled: ['outfit'], photo: ['hair'] } });
  const styled = card({ slug: 'styled', styling: { styled: ['hair'], photo: ['makeup'] } });
  const lockedHair = card({ slug: 'locked-hair', styling: { styled: [], photo: ['makeup'] }, locks: { named: [], slots: ['hair'], shots: [], refs: [], all: false } });
  const outfitOnly = card({ slug: 'outfit-only', styling: { styled: ['outfit'], photo: [] } });
  const undeclared = card({ slug: 'undeclared' });

  it('classifies each video card', () => {
    expect(cardFacets(mine, NOW).style).toBe('mine');
    expect(cardFacets(photoHairOnly, NOW).style).toBe('mine');
    expect(cardFacets(styled, NOW).style).toBe('styled');
    expect(cardFacets(lockedHair, NOW).style).toBe('styled');
    expect(cardFacets(outfitOnly, NOW).style).toBeNull();
    expect(cardFacets(undeclared, NOW).style).toBeNull();
    // Locks alone are not a styling declaration.
    expect(cardFacets(card({ locks: { named: [], slots: ['hair'], shots: [], refs: [], all: false } }), NOW).style).toBeNull();
    expect(cardFacets({ ...styled, medium: 'image' }, NOW).style).toBeNull();
  });

  it('round-trips through the attribute the rail writes (absent on a card that declares nothing)', () => {
    expect(facetsFromDataset({ style: 'styled' }).style).toBe('styled');
    expect(facetsFromDataset({ style: 'mine' }).style).toBe('mine');
    expect(facetsFromDataset({}).style).toBeNull();
    expect(facetsFromDataset({ style: 'other' }).style).toBeNull();
  });

  it('never offers the style group in listFacets (removed from catalog toolbar 2026-12-13)', () => {
    const groups = (cards: PromptCard[], medium: 'video' | 'image' = 'video') => listFacets(cards, medium, NOW).map((facet) => facet.group);
    expect(groups([undeclared, card({ slug: 'b' })])).not.toContain('style');
    expect(groups([styled, undeclared])).not.toContain('style');
    expect(groups([styled, mine, undeclared])).not.toContain('style');
    expect(groups([styled, mine])).not.toContain('style');
    expect(groups([{ ...styled, medium: 'image' }, { ...mine, medium: 'image' }], 'image')).not.toContain('style');
  });

  it('matches one choice; an undeclared card only under "all"', () => {
    const facets = (c: PromptCard) => cardFacets(c, NOW);
    expect(matchesFilter(facets(mine), { style: 'mine' })).toBe(true);
    expect(matchesFilter(facets(styled), { style: 'mine' })).toBe(false);
    expect(matchesFilter(facets(styled), { style: 'styled' })).toBe(true);
    expect(matchesFilter(facets(undeclared), { style: 'styled' })).toBe(false);
    expect(matchesFilter(facets(undeclared), { style: 'mine' })).toBe(false);
    expect(matchesFilter(facets(undeclared), {})).toBe(true);
  });
});
