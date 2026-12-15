import { badgeFor } from '@/lib/content/badges';
import type { PromptCard } from './catalog';
import type { TemplateCast, TemplateMedium } from './schemas';
import { USE_CASES } from './use-cases';
import { isTemplateLook, lookHides, toTemplateAudience, type TemplateAudience, type TemplateLook } from '@/lib/template-look/look';

/**
 * What a buyer can sort the template lists by (founder, 2026-11-24, revised 2026-12-15).
 *
 * 2026-12-15 (founder OpenPencil comment on `/ko/video`): duration chips (`10초 이하`, `11~15초`,
 * `16초 이상`) are unhelpful; keep `전체` + `새로 나온 것` and filter videos by the six editorial
 * categories `씨네마 / 커플 / 화보&뷰티 / 반려동물 / 유머 / 트렌드`. The image list keeps its
 * use-case chips. `lengthBand` and `styleFacet` remain exported for card metadata and
 * template-director parity checks.
 *
 * Pure: the server derives the offered options from the cards (`listFacets`), the rail writes each
 * card's facets onto its `<li>` (`cardFacets`), and the client filter reads them back
 * (`facetsFromDataset`) and decides visibility (`matchesFilter`). No zod, no database — this module
 * ships to the browser.
 */

export const VIDEO_CATEGORIES = [
  'cinema',
  'couple',
  'editorial-beauty',
  'pet',
  'humor',
  'trend',
] as const;
export type VideoCategory = (typeof VIDEO_CATEGORIES)[number];

export const LENGTH_BANDS = ['short', 'mid', 'long'] as const;
export type LengthBand = (typeof LENGTH_BANDS)[number];

/** Upper bounds in seconds: short ≤ 10, mid 11–15, long ≥ 16. */
const SHORT_MAX_SECONDS = 10;
const MID_MAX_SECONDS = 15;

/**
 * docs/PERSONAL-STUDIO.md §3.4.9 (S2) — the `style` group, for video cards that declare their styling (`card.styling`):
 * `mine` = the hair and makeup the template names are all taken from the photo; `styled` = the template styles (or
 * locks) the hair or the makeup. A card that declares nothing about either matches neither and is shown under "all"
 * only, like a card without a length.
 */
export const STYLE_OPTIONS = ['mine', 'styled'] as const;
export type StyleFacet = (typeof STYLE_OPTIONS)[number];

/** The groups, in the order the row draws them. */
export const FACET_GROUPS = ['new', 'category', 'length', 'style', 'useCase'] as const;
export type FacetGroup = (typeof FACET_GROUPS)[number];

/** The one option of the `new` group — also its URL value (`?new=1`). */
export const NEW_OPTION = '1';

/** One choice per group; an absent group is "all". Values are the URL values. */
export type FilterState = Partial<Record<FacetGroup, string>>;

export interface CardFacets {
  new: boolean;
  categories: VideoCategory[];
  length: LengthBand | null;
  style: StyleFacet | null;
  useCase: string[];
  cast: TemplateCast;
  /**
   * docs/PERSONAL-STUDIO.md §3.4.10 — who the template is written for; absent = for anyone (every card unless
   * labelled, and every card while the switch is off).
   */
  look?: TemplateLook;
}

/**
 * docs/PERSONAL-STUDIO.md §3.4.10 — what the viewer chose (null: not chosen, signed out, or the switch off) and whether
 * they asked to see the other style too on this page ("다른 스타일도 보기").
 */
export interface ViewerLook {
  look: TemplateLook | null;
  showAll: boolean;
}

export interface ListFacet {
  group: FacetGroup;
  /** Options in display order with card counts. */
  options: Array<{ value: string; count: number }>;
}

const CINEMA_CATEGORY_SLUGS = new Set([
  'aquarium-goldfish',
  'lens-portal-tutu',
  'alice-in-wonderland',
  'chinese-wuxia-heroine',
  'giant-daydream',
  'the-three-princes',
  '90s-seoul-interview',
  '80s-roller-disco',
  'japanese-teen-star-in-the-1980s',
  'tokyo-s-new-teen-star-86',
  'memory-film',
  'pink-signal-flip-phone',
  'you-are-a-prom-queen',
  'neon-alley-dolly',
]);

const EDITORIAL_BEAUTY_SLUGS = new Set([
  'city-fashion-montage',
  'fashion-show-arrival',
  'my-tiffany-s-moment',
  'dollhouse-fashion-salon',
  'the-signature-piece',
  'bridal-editorial-5-shots',
  'star-in-a-virtual-beauty-ad',
  'summer-peach-photoshoot',
]);

const HUMOR_CATEGORY_SLUGS = new Set([
  'dobby-is-free',
  'gothic-doll-claw-machine',
]);

export function lengthBand(seconds: number | null | undefined): LengthBand | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds <= SHORT_MAX_SECONDS) return 'short';
  if (seconds <= MID_MAX_SECONDS) return 'mid';
  return 'long';
}

function isVideoCategory(value: unknown): value is VideoCategory {
  return typeof value === 'string' && (VIDEO_CATEGORIES as readonly string[]).includes(value);
}

function isLengthBand(value: unknown): value is LengthBand {
  return typeof value === 'string' && (LENGTH_BANDS as readonly string[]).includes(value);
}

function isStyleFacet(value: unknown): value is StyleFacet {
  return typeof value === 'string' && (STYLE_OPTIONS as readonly string[]).includes(value);
}

type FacetCard = Pick<PromptCard, 'medium' | 'runtimeSeconds' | 'publishedAt' | 'useCase'> & Partial<Pick<PromptCard, 'slug' | 'cast' | 'locks' | 'styling' | 'look'>>;

const LOOK_PARTS: readonly string[] = ['hair', 'makeup'];

/**
 * Classifies a video template card into the 6 founder categories:
 * `cinema` · `couple` · `editorial-beauty` · `pet` · `humor` · `trend`.
 */
export function videoCategories(card: Pick<FacetCard, 'medium' | 'useCase' | 'slug' | 'cast'>): VideoCategory[] {
  if (card.medium !== 'video') return [];
  const cast = card.cast ?? 'solo';
  if (cast === 'couple') return ['couple'];
  if (cast === 'pet') return ['pet'];

  const slug = card.slug ?? '';
  const useCases = card.useCase ?? [];
  const categories: VideoCategory[] = [];

  if (/couple|wedding|duet|lover|romance|two-person|together/i.test(slug) || useCases.includes('couple')) {
    categories.push('couple');
  }
  if (/(?:^|[-_])pet(?:$|[-_])|dog|puppy|cat|kitten|animal/i.test(slug) || useCases.includes('pet')) {
    categories.push('pet');
  }
  if (
    HUMOR_CATEGORY_SLUGS.has(slug) ||
    /dobby|meme|humor|funny|comedy|comic|parody|prank|gag|claw-machine|silly|weird|absurd|chaos|troll|joke/i.test(slug) ||
    useCases.some((u) => u === 'humor' || u === 'meme' || u === 'comedy')
  ) {
    categories.push('humor');
  }
  if (
    EDITORIAL_BEAUTY_SLUGS.has(slug) ||
    /fashion|runway|tiffany|bridal|dress|suit|beauty|star|peach|photoshoot|celeb|editorial|magazine|cover|salon|vogue|lookbook|idol|red-carpet|paparazzi|makeup|turntable|luxury|jewelry/i.test(slug) ||
    useCases.some((u) => u === 'brand-ad' || u === 'fashion' || u === 'beauty' || u === 'editorial')
  ) {
    categories.push('editorial-beauty');
  }
  if (
    CINEMA_CATEGORY_SLUGS.has(slug) ||
    /aquarium|goldfish|dream|alice|wuxia|portal|tutu|prince|80s|90s|retro|interview|teen|memory|flip-phone|prom|cinema|film|neon|dolly|night|noir|fantasy|train|rain|strobe|flyover/i.test(slug) ||
    useCases.some((u) => u === 'cinematic' || u === 'short-film' || u === 'mv' || u === 'game')
  ) {
    categories.push('cinema');
  }
  if (
    /trend|challenge|viral|reel|tiktok|shorts|vlog|market|dance|street|ootd|daily|kpop|tutorial/i.test(slug) ||
    useCases.some((u) => u === 'vlog' || u === 'ugc' || u === 'tutorial' || u === 'trend') ||
    categories.length === 0
  ) {
    categories.push('trend');
  }

  return VIDEO_CATEGORIES.filter((cat) => categories.includes(cat));
}

/**
 * A video card's style facet (see `STYLE_OPTIONS`); null for an image, a card without a styling declaration, or one
 * that names neither the hair nor the makeup. A locked hair or makeup is the template's too (the lock wins).
 */
export function styleFacet(card: FacetCard): StyleFacet | null {
  if (card.medium !== 'video' || !card.styling) return null;
  const locked = card.locks ? (card.locks.all ? LOOK_PARTS : card.locks.slots.filter((slot) => LOOK_PARTS.includes(slot))) : [];
  if (locked.length > 0 || card.styling.styled.some((part) => LOOK_PARTS.includes(part))) return 'styled';
  return card.styling.photo.some((part) => LOOK_PARTS.includes(part)) ? 'mine' : null;
}

export function cardFacets(card: FacetCard, now?: Date | number): CardFacets {
  return {
    // The same rule and window as the card's NEW badge and the rail's NEW-first order.
    new: badgeFor({ firstPublishedAt: card.publishedAt, updatedAt: null, ...(now === undefined ? {} : { now }) }) === 'new',
    categories: videoCategories(card),
    length: card.medium === 'video' ? lengthBand(card.runtimeSeconds) : null,
    style: styleFacet(card),
    useCase: [...card.useCase],
    cast: card.cast ?? 'solo',
    ...(isTemplateLook(card.look) ? { look: card.look } : {}),
  };
}

/** The attributes `PromptRail` writes on each `<li>`, read back by the client filter. */
export function facetsFromDataset(dataset: Partial<Record<string, string | undefined>>): CardFacets {
  const cast = dataset.cast;
  return {
    new: dataset.new === 'true',
    categories: (dataset.category ?? '').split(/\s+/).filter(isVideoCategory),
    length: isLengthBand(dataset.length) ? dataset.length : null,
    style: isStyleFacet(dataset.style) ? dataset.style : null,
    useCase: (dataset.useCase ?? '').split(/\s+/).filter(Boolean),
    cast: cast === 'pet' || cast === 'couple' ? cast : 'solo',
    // No `data-look`, or `any` (the switch off, or a template for anyone), reads as no label: never hidden.
    ...(isTemplateLook(dataset.look) ? { look: dataset.look } : {}),
  };
}

/** The `data-look` value a card writes while the switch is on: `any` | `female` | `male`. */
export function lookAttribute(facets: Pick<CardFacets, 'look'>): TemplateAudience {
  return toTemplateAudience(facets.look);
}

/**
 * The groups a list offers.
 * - Image listings keep use-case chips (dropped when fewer than two options are populated).
 * - Video listings (founder 2026-12-15) offer `new` (when some, not all, cards are new) plus the
 *   six editorial categories: cinema · couple · editorial-beauty · pet · humor · trend.
 */
export function listFacets(cards: readonly FacetCard[], medium: TemplateMedium, now?: Date | number): ListFacet[] {
  if (cards.length === 0) return [];
  const facets = cards.map((card) => cardFacets(card, now));
  const out: ListFacet[] = [];

  if (medium === 'image') {
    const useCase = USE_CASES
      .map((value) => ({ value: value as string, count: facets.filter((facet) => facet.useCase.includes(value)).length }))
      .filter((option) => option.count > 0);
    if (useCase.length >= 2) out.push({ group: 'useCase', options: useCase });
    return out;
  }

  const fresh = facets.filter((facet) => facet.new).length;
  if (fresh > 0 && fresh < facets.length) out.push({ group: 'new', options: [{ value: NEW_OPTION, count: fresh }] });

  out.push({
    group: 'category',
    options: VIDEO_CATEGORIES.map((value) => ({
      value,
      count: facets.filter((facet) => facet.categories.includes(value)).length,
    })),
  });

  return out;
}

/** One choice per group, groups ANDed. */
export function matchesFilter(facets: CardFacets, filter: FilterState): boolean {
  if (filter.new !== undefined && !(filter.new === NEW_OPTION && facets.new)) return false;
  if (filter.category !== undefined && !facets.categories.includes(filter.category as VideoCategory)) return false;
  if (filter.length !== undefined && facets.length !== filter.length) return false;
  if (filter.style !== undefined && facets.style !== filter.style) return false;
  if (filter.useCase !== undefined && !facets.useCase.includes(filter.useCase)) return false;
  return true;
}

/**
 * docs/PERSONAL-STUDIO.md §3.4.10 — is this card hidden by the viewer's style alone? Never with no choice, never for a
 * template written for anyone, never after "show the other style too".
 */
export function hiddenByLook(facets: Pick<CardFacets, 'look'>, viewer: ViewerLook | null | undefined): boolean {
  return Boolean(viewer && !viewer.showAll && lookHides(toTemplateAudience(facets.look), viewer.look));
}

/**
 * THE visibility rule for a card in a list: the chips (`matchesFilter`) and the viewer's style together. Every place that
 * sets a card's `hidden` (the list filter, the style island, the home curation) asks this one function, so the count,
 * the "nothing matches" line and the chips always agree with what is on screen.
 */
export function cardVisible(facets: CardFacets, filter: FilterState, viewer?: ViewerLook | null): boolean {
  return matchesFilter(facets, filter) && !hiddenByLook(facets, viewer);
}
