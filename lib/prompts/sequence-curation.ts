import type { PromptCard } from '@/lib/prompts/catalog';
import type { TemplateCast } from '@/lib/prompts/schemas';

export type EditorialMoodId =
  | 'all'
  | 'cinematic'
  | 'editorial-celeb'
  | 'humor'
  | 'pet'
  | 'couple'
  | 'other';

export type ViewerPlanTier = 'standard' | 'image_only' | 'creator' | 'premium';
export type GalleryMediumTab = 'all' | 'video' | 'image';

/**
 * Determines which medium tab opens first based on the user's subscription plan tier.
 * For the lowest-tier `image_only` plan, Image Templates (`'image'`) are prioritized and
 * surfaced first so users never have to scroll past video-only templates.
 */
export function resolveDefaultMediumForPlan(planTier: ViewerPlanTier = 'standard'): GalleryMediumTab {
  if (planTier === 'image_only') return 'image';
  return 'all';
}

export interface EditorialMoodOption {
  id: EditorialMoodId;
  indexLabel: string;
  labelKo: string;
  labelEn: string;
  descKo: string;
  descEn: string;
  descVideoOnlyKo?: string;
  descVideoOnlyEn?: string;
}

export const EDITORIAL_MOOD_OPTIONS: readonly EditorialMoodOption[] = [
  {
    id: 'all',
    indexLabel: 'ALL',
    labelKo: '전체 에디션',
    labelEn: 'All Editions',
    descKo: '이번 주 추천순 전체 영상과 화보 포맷을 한눈에 둘러봅니다.',
    descEn: 'Browse all curated video formats and editorial photo series.',
    descVideoOnlyKo: '이번 주 추천순 전체 영상 포맷을 한눈에 둘러봅니다.',
    descVideoOnlyEn: 'Browse all curated video formats.',
  },
  {
    id: 'cinematic',
    indexLabel: '01',
    labelKo: '씨네마틱',
    labelEn: 'Cinematic',
    descKo: '영화의 한 장면 같은 시네마, 판타지, 레트로 필름 감성의 장면',
    descEn: 'Film-like scenes, surreal daydreams, fantasy worlds, and analog nostalgia.',
  },
  {
    id: 'editorial-celeb',
    indexLabel: '02',
    labelKo: '화보&셀럽',
    labelEn: 'Editorial & Celeb',
    descKo: '매거진 화보, 런웨이 도착, 글로벌 뷰티·주얼리 캠페인 주인공이 되는 장면',
    descEn: 'Magazine editorials, front-row runway arrivals, and beauty spotlight shoots.',
  },
  {
    id: 'humor',
    indexLabel: '03',
    labelKo: '유머',
    labelEn: 'Humor',
    descKo: '밈, 패러디, 기발한 반전과 유쾌한 콘셉트로 웃음을 주는 장면',
    descEn: 'Playful parodies, visual gags, and unexpected comedic twists.',
  },
  {
    id: 'pet',
    indexLabel: '04',
    labelKo: '반려동물',
    labelEn: 'Pets',
    descKo: '우리 강아지·고양이와 함께 주인공이 되는 영상과 화보',
    descEn: 'Scenes starring you and your dog or cat together.',
  },
  {
    id: 'couple',
    indexLabel: '05',
    labelKo: '커플',
    labelEn: 'Couples',
    descKo: '연인·친구 두 사람의 얼굴을 함께 담아 완성하는 투샷 장면',
    descEn: 'Two-person scenes made together with your partner or best friend.',
  },
  {
    id: 'other',
    indexLabel: '06',
    labelKo: '기타',
    labelEn: 'More',
    descKo: '일상 브이로그, 게임, 스페셜 콘셉트 등 다양한 포맷',
    descEn: 'Vlogs, game worlds, tutorials, and unique standalone concepts.',
  },
] as const;

const CINEMATIC_SLUGS = new Set([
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
  'handheld-market-run',
]);

const EDITORIAL_CELEB_SLUGS = new Set([
  'city-fashion-montage',
  'fashion-show-arrival',
  'my-tiffany-s-moment',
  'dollhouse-fashion-salon',
  'the-signature-piece',
  'bridal-editorial-5-shots',
  'star-in-a-virtual-beauty-ad',
  'summer-peach-photoshoot',
  'dark-halloween-image-set-5-images',
]);

const HUMOR_SLUGS = new Set([
  'dobby-is-free',
  'gothic-doll-claw-machine',
]);

/**
 * Priority order for the personal home hero showcase video.
 * Defaults to the editorial daydream film `giant-daydream` ("작은 방의 백일몽", 1440×1080 4:3)
 * and falls back across top-ranked editorial films (`city-fashion-montage`, `aquarium-goldfish`,
 * `fashion-show-arrival`, `my-tiffany-s-moment`, `lens-portal-tutu`).
 */
export const HERO_EDITORIAL_PRIORITY = [
  'giant-daydream',
  'city-fashion-montage',
  'aquarium-goldfish',
  'fashion-show-arrival',
  'my-tiffany-s-moment',
  'lens-portal-tutu'
] as const;

export function pickHeroFeaturedTemplate(
  cards: readonly PromptCard[]
): PromptCard | undefined {
  const studioVideo = cards.filter((card) => card.origin !== 'maker');
  for (const slug of HERO_EDITORIAL_PRIORITY) {
    const match = studioVideo.find((card) => card.slug === slug && card.video && card.poster);
    if (match) return match;
  }
  for (const slug of HERO_EDITORIAL_PRIORITY) {
    const match = studioVideo.find((card) => card.slug === slug) ?? cards.find((card) => card.slug === slug);
    if (match) return match;
  }
  return (
    studioVideo.find((card) => card.video && card.poster) ??
    studioVideo[0] ??
    cards[0]
  );
}

export interface ResolveTemplateMoodOptions {
  cast?: TemplateCast;
  useCases?: readonly string[];
}

export interface CastMediumCounts {
  pet: { video: number; image: number };
  couple: { video: number; image: number };
}

/**
 * Returns only category pills backed by active home shelves so flag-gated sections (`pet`, `couple`)
 * never show empty dead filters. When `castCounts` is supplied, pills also match the active medium.
 */
export function visibleMoodOptionsFor(flags: {
  hasPetTemplates: boolean;
  hasCoupleTemplates: boolean;
  activeMedium?: GalleryMediumTab;
  castCounts?: CastMediumCounts;
}): EditorialMoodOption[] {
  const { hasPetTemplates, hasCoupleTemplates, activeMedium = 'all', castCounts } = flags;
  const hasCastInMedium = (counts: { video: number; image: number }) =>
    activeMedium === 'video'
      ? counts.video > 0
      : activeMedium === 'image'
        ? counts.image > 0
        : counts.video + counts.image > 0;

  return EDITORIAL_MOOD_OPTIONS.filter((opt) => {
    if (opt.id === 'pet') return castCounts ? hasCastInMedium(castCounts.pet) : hasPetTemplates;
    if (opt.id === 'couple') return castCounts ? hasCastInMedium(castCounts.couple) : hasCoupleTemplates;
    return true;
  });
}

/**
 * Classifies any template into the home discovery taxonomy:
 * `전체 에디션` / `씨네마틱` / `화보&셀럽` / `유머` / `반려동물` / `커플` / `기타`.
 */
export function resolveTemplateMoods(
  slug: string,
  medium: 'video' | 'image' = 'video',
  options: ResolveTemplateMoodOptions = {}
): EditorialMoodId[] {
  const moods: EditorialMoodId[] = ['all'];
  if (options.cast === 'pet') {
    moods.push('pet');
    return moods;
  }
  if (options.cast === 'couple') {
    moods.push('couple');
    return moods;
  }

  const humorMatch =
    HUMOR_SLUGS.has(slug) ||
    /dobby|meme|humor|funny|comedy|comic|parody|prank|gag|claw-machine|silly|weird|absurd|chaos|troll|joke/i.test(slug);
  if (humorMatch) {
    moods.push('humor');
  }

  const editorialMatch =
    EDITORIAL_CELEB_SLUGS.has(slug) ||
    /fashion|runway|tiffany|bridal|dress|suit|beauty|star|peach|photoshoot|celeb|editorial|magazine|cover|salon|vogue|lookbook|idol|red-carpet|paparazzi/i.test(slug) ||
    (medium === 'image' && !humorMatch);
  if (editorialMatch) {
    moods.push('editorial-celeb');
  }

  const cinematicMatch =
    CINEMATIC_SLUGS.has(slug) ||
    /aquarium|goldfish|dream|alice|wuxia|portal|tutu|prince|80s|90s|retro|interview|teen|memory|flip-phone|prom|cinema|film|neon|dolly|market|night|noir|fantasy|train|rain/i.test(slug);
  if (cinematicMatch) {
    moods.push('cinematic');
  }

  const useCases = options.useCases ?? [];
  if (moods.length === 1 && useCases.some((u) => u === 'cinematic' || u === 'short-film' || u === 'mv')) {
    moods.push('cinematic');
  }
  if (
    useCases.some((u) => u === 'vlog' || u === 'ugc' || u === 'tutorial' || u === 'game') ||
    moods.length === 1
  ) {
    moods.push('other');
  }

  return [...new Set(moods)];
}

export function matchesDispatchFilter(input: {
  slug: string;
  medium: 'video' | 'image';
  cast?: TemplateCast;
  useCases?: readonly string[];
  activeMedium: GalleryMediumTab;
  activeMood: EditorialMoodId;
}): boolean {
  const mediumMatch = input.activeMedium === 'all' || input.activeMedium === input.medium;
  const moodMatch =
    input.activeMood === 'all' ||
    resolveTemplateMoods(input.slug, input.medium, {
      ...(input.cast ? { cast: input.cast } : {}),
      ...(input.useCases ? { useCases: input.useCases } : {}),
    }).includes(input.activeMood);
  return mediumMatch && moodMatch;
}

export function shouldResetMoodOnMediumChange(input: {
  activeMood: EditorialMoodId;
  nextMedium: GalleryMediumTab;
  hotVideos: readonly Pick<PromptCard, 'slug' | 'cast' | 'useCase'>[];
  imageSeries: readonly Pick<PromptCard, 'slug' | 'cast' | 'useCase'>[];
  hasPetTemplates: boolean;
  hasCoupleTemplates: boolean;
  castCounts?: CastMediumCounts;
}): boolean {
  const { activeMood, nextMedium, hotVideos, imageSeries, hasPetTemplates, hasCoupleTemplates, castCounts } = input;
  if (activeMood === 'all') return false;
  const nextVisible = visibleMoodOptionsFor({
    hasPetTemplates,
    hasCoupleTemplates,
    activeMedium: nextMedium,
    ...(castCounts ? { castCounts } : {}),
  });
  if (!nextVisible.some((opt) => opt.id === activeMood)) return true;
  if (activeMood === 'pet' || activeMood === 'couple') return false;

  const candidates: Array<{ card: Pick<PromptCard, 'slug' | 'cast' | 'useCase'>; medium: 'video' | 'image' }> =
    nextMedium === 'video'
      ? hotVideos.map((card) => ({ card, medium: 'video' as const }))
      : nextMedium === 'image'
        ? imageSeries.map((card) => ({ card, medium: 'image' as const }))
        : [
            ...hotVideos.map((card) => ({ card, medium: 'video' as const })),
            ...imageSeries.map((card) => ({ card, medium: 'image' as const })),
          ];

  return !candidates.some(({ card, medium }) =>
    matchesDispatchFilter({
      slug: card.slug,
      medium,
      cast: card.cast ?? 'solo',
      useCases: card.useCase,
      activeMedium: nextMedium,
      activeMood,
    }),
  );
}

/**
 * Infers total shot count for an image series template, honoring explicit shot/frame counts
 * declared in title/slug even when gallery previews carry fewer frames (e.g. 3-up contact sheet).
 */
export function inferImageSeriesShotCount(
  card: Pick<PromptCard, 'slug' | 'title' | 'titleKo' | 'gallery'> | null | undefined,
): number {
  if (!card) return 5;
  const galleryLen = card.gallery?.length ?? 0;
  const haystacks = [card.titleKo ?? '', card.title ?? '', card.slug ?? ''];
  for (const h of haystacks) {
    const m =
      /(?:^|[^0-9])([2-9]|1[0-9])\s*(?:shots?|images?|photos?|장|컷)(?:[^0-9]|$)/i.exec(h) ??
      /(?:^|-)([2-9]|1[0-9])-(?:shots?|images?|photos?)(?:-|$)/i.exec(h);
    if (m) {
      const parsed = Number(m[1]);
      if (Number.isFinite(parsed) && parsed >= 2) {
        return Math.max(parsed, galleryLen);
      }
    }
  }
  return galleryLen > 0 ? galleryLen : 5;
}
