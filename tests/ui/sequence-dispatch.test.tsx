import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PromptCard } from '@/lib/prompts/catalog';
import { PROMPT_MODEL_LABEL } from '@/lib/prompts/schemas';
import {
  EDITORIAL_MOOD_OPTIONS,
  HERO_EDITORIAL_PRIORITY,
  SequenceDispatchSection,
  pickHeroFeaturedTemplate,
  resolveDefaultMediumForPlan,
  resolveTemplateMoods
} from '@/components/audience/sequence-dispatch';

function makeCard(overrides: Partial<PromptCard> = {}): PromptCard {
  return {
    id: '9a000000-0000-4000-8000-000000000001',
    slug: 'city-fashion-montage',
    title: 'City Fashion Montage',
    titleKo: '도심 패션 몽타주',
    authorHandle: null,
    origin: 'studio',
    makerProfile: false,
    source: 'yagi',
    models: ['seedance-2.5'],
    modelLabels: [PROMPT_MODEL_LABEL],
    useCase: ['cinematic'],
    medium: 'video',
    priceCents: 400,
    priceKrw: 4900,
    price1080Cents: 600,
    price1080Krw: 6900,
    runtimeSeconds: 12,
    engine: null,
    aspectDefault: '4:3',
    poster: { source: 'route', src: '/api/prompts/media/city%3Aposter', mime: 'image/png', w: 1664, h: 1248 },
    video: { source: 'route', src: '/api/prompts/media/city%3Avideo', mime: 'video/mp4' },
    lock: null,
    featured: true,
    publishedAt: '2026-10-25T00:00:00.000Z',
    ...overrides
  };
}

describe('SequenceDispatchSection & personal home editorial curation (2026-11-04)', () => {
  it('prioritizes giant-daydream for the hero showcase with editorial films ahead of legacy you-are-a-prom-queen', () => {
    const promQueen = makeCard({ slug: 'you-are-a-prom-queen', title: 'You Are a Prom Queen' });
    const cityFashion = makeCard({ slug: 'city-fashion-montage', title: 'City Fashion Montage' });
    const goldfish = makeCard({ slug: 'aquarium-goldfish', title: 'Aquarium Goldfish' });
    const giantDaydream = makeCard({ slug: 'giant-daydream', title: 'Giant Daydream', titleKo: '작은 방의 백일몽' });

    expect(pickHeroFeaturedTemplate([promQueen, goldfish, cityFashion, giantDaydream])?.slug).toBe('giant-daydream');
    expect(pickHeroFeaturedTemplate([promQueen, goldfish, cityFashion])?.slug).toBe('city-fashion-montage');
    expect(HERO_EDITORIAL_PRIORITY[0]).toBe('giant-daydream');
    expect(HERO_EDITORIAL_PRIORITY).not.toContain('you-are-a-prom-queen');
  });

  it('classifies templates into meaningful protagonist worlds instead of generic cinematic tags', () => {
    expect(resolveTemplateMoods('city-fashion-montage', 'video')).toContain('runway-editorial');
    expect(resolveTemplateMoods('90s-seoul-interview', 'video')).toContain('retro-youth');
    expect(resolveTemplateMoods('aquarium-goldfish', 'video')).toContain('dream-fantasy');
    expect(resolveTemplateMoods('star-in-a-virtual-beauty-ad', 'video')).toContain('celeb-spotlight');
    expect(resolveTemplateMoods('bridal-editorial-5-shots', 'image')).toContain('photo-series');
    expect(resolveTemplateMoods('bridal-editorial-5-shots', 'image')).toContain('runway-editorial');
  });

  it('renders THIS WEEK IN TWINGS dispatch with top hot videos and elevated 5-shot photo series spotlight', () => {
    const hotVideos = [
      makeCard({ slug: 'aquarium-goldfish', title: 'Aquarium Goldfish', titleKo: '어항 속 금붕어 백일몽', runtimeSeconds: 10 }),
      makeCard({ slug: 'city-fashion-montage', title: 'City Fashion Montage', titleKo: '도심 패션 몽타주', runtimeSeconds: 12 }),
      makeCard({ slug: 'fashion-show-arrival', title: 'Fashion Show Arrival', titleKo: '패션쇼 프레스 도착', runtimeSeconds: 15, authorHandle: 'yunseolfromseoul', origin: 'maker' })
    ];
    const imageSeries = [
      makeCard({
        slug: 'bridal-editorial-5-shots',
        title: 'Bridal Editorial (5 Shots)',
        titleKo: '브라이덜 에디토리얼 5컷 화보',
        medium: 'image',
        runtimeSeconds: null,
        aspectDefault: '4:5',
        gallery: [
          { source: 'route', src: '/img/1.jpg', mime: 'image/jpeg', w: 1080, h: 1350 },
          { source: 'route', src: '/img/2.jpg', mime: 'image/jpeg', w: 1080, h: 1350 },
          { source: 'route', src: '/img/3.jpg', mime: 'image/jpeg', w: 1080, h: 1350 }
        ]
      }),
      makeCard({
        slug: 'dark-halloween-image-set-5-images',
        title: 'Dark Halloween (5 Shots)',
        titleKo: '다크 할로윈 5컷 화보',
        medium: 'image',
        runtimeSeconds: null,
        aspectDefault: '4:5'
      })
    ];

    const htmlKo = renderToStaticMarkup(
      <SequenceDispatchSection
        locale="ko"
        hotVideos={hotVideos}
        imageSeries={imageSeries}
        cardSecondsPattern="{seconds}초"
        cardAuthorPattern="by @{handle}"
        cardAuthorAnonymous="메이커 제작"
      />
    );

    expect(htmlKo).toContain('data-sequence-editorial');
    expect(htmlKo).toContain('data-weekly-dispatch');
    expect(htmlKo).toContain('이번 주 큐레이션');
    expect(htmlKo).toContain('data-dispatch-card="aquarium-goldfish"');
    expect(htmlKo).toContain('data-dispatch-card="city-fashion-montage"');
    expect(htmlKo).toContain('data-dispatch-card="fashion-show-arrival"');

    // No redundant "01 · HOT FILM" label above cards, and videos render as playing <video> elements
    expect(htmlKo).not.toContain('HOT FILM');
    expect(htmlKo).toContain('data-dispatch-video="aquarium-goldfish"');
    expect(htmlKo).toContain('data-dispatch-video="city-fashion-montage"');
    expect(htmlKo).toContain('data-dispatch-video="fashion-show-arrival"');

    // Instant medium switcher (Video ⇄ Photo Series), without developer plan-tier toggle chrome
    expect(htmlKo).toContain('data-gallery-medium-switcher');
    expect(htmlKo).toContain('data-medium-tab="video"');
    expect(htmlKo).toContain('data-medium-tab="image"');
    expect(htmlKo).not.toContain('data-plan-tier-toggle');

    expect(htmlKo).toContain('data-dispatch-image-spotlight');
    expect(htmlKo).toContain('data-dispatch-collage');
    expect(htmlKo).toContain('gap-px');
    expect(htmlKo).toContain('원하는 장면 찾기');
    expect(htmlKo).not.toMatch(/data-mood-pill="[^"]+"[^>]*rounded-full/);
    expect(htmlKo).toContain('data-dispatch-image-featured="bridal-editorial-5-shots"');
    expect(htmlKo).toContain('5장 에디토리얼 화보 세트');
    expect(htmlKo).not.toContain('FRAMES 01–05');
    expect(htmlKo).toContain('5컷 연속 화보');

    // Meaningful mood curator pills
    expect(htmlKo).toContain('data-editorial-mood-curator');
    for (const option of EDITORIAL_MOOD_OPTIONS) {
      expect(htmlKo).toContain(`data-mood-pill="${option.id}"`);
      expect(htmlKo).toContain(option.labelKo.replaceAll('&', '&amp;'));
    }

    // TWINGS Identity compliance: no YAGI red (#ED1E1E), no internal engine names
    expect(htmlKo).not.toContain('#ED1E1E');
    expect(htmlKo).not.toContain(PROMPT_MODEL_LABEL);
  });

  it('prioritizes 5-shot photo series first when initialPlanTier is image_only (lowest subscription tier)', () => {
    expect(resolveDefaultMediumForPlan('standard')).toBe('all');
    expect(resolveDefaultMediumForPlan('image_only')).toBe('image');

    const htmlImageOnly = renderToStaticMarkup(
      <SequenceDispatchSection
        locale="ko"
        hotVideos={[makeCard({ slug: 'aquarium-goldfish' })]}
        imageSeries={[makeCard({ slug: 'bridal-editorial-5-shots', medium: 'image' })]}
        cardSecondsPattern="{seconds}초"
        cardAuthorPattern="by @{handle}"
        cardAuthorAnonymous="메이커 제작"
        initialPlanTier="image_only"
      />
    );

    expect(htmlImageOnly).toContain('data-plan-tier="image_only"');
    expect(htmlImageOnly).toContain('data-image-priority="first"');
    expect(htmlImageOnly).toContain('data-medium-tab="image" aria-selected="true"');
  });

  it('prioritizes purchasable image series ahead of not-for-sale image series in the spotlight', () => {
    const closedSeries = makeCard({
      slug: 'closed-series-first',
      title: 'Closed Series',
      medium: 'image',
      priceCents: 0,
      runtimeSeconds: null,
    });
    const saleSeries = makeCard({
      slug: 'bridal-editorial-5-shots',
      title: 'Bridal Editorial',
      medium: 'image',
      priceCents: 400,
      runtimeSeconds: null,
    });

    const html = renderToStaticMarkup(
      <SequenceDispatchSection
        locale="ko"
        hotVideos={[]}
        imageSeries={[closedSeries, saleSeries]}
        cardSecondsPattern="{seconds}초"
        cardAuthorPattern="by @{handle}"
        cardAuthorAnonymous="제작"
      />
    );

    expect(html).toContain('data-dispatch-image-featured="bridal-editorial-5-shots"');
  });

  it('uses shared arming pool on weekly dispatch with mobile horizontal snap rail and omits image mood filter when imageSeries is empty', () => {
    const htmlWithThree = renderToStaticMarkup(
      <SequenceDispatchSection
        locale="ko"
        hotVideos={[
          makeCard({ slug: 'v1', video: { source: 'route', src: '/v1.mp4', mime: 'video/mp4' } }),
          makeCard({ slug: 'v2', video: { source: 'route', src: '/v2.mp4', mime: 'video/mp4' } }),
          makeCard({ slug: 'v3', video: { source: 'route', src: '/v3.mp4', mime: 'video/mp4' } }),
        ]}
        imageSeries={[]}
        cardSecondsPattern="{seconds}초"
        cardAuthorPattern="by @{handle}"
        cardAuthorAnonymous="제작"
      />
    );

    expect(htmlWithThree.match(/data-dispatch-video=/g)).toHaveLength(3);
    expect(htmlWithThree.match(/data-dispatch-arming="pool"/g)).toHaveLength(3);
    expect(htmlWithThree).not.toMatch(/data-dispatch-video=[^>]*\bautoPlay\b/i);
    expect(htmlWithThree).toContain('snap-x');
    expect(htmlWithThree).toContain('w-[152px]');
    expect(htmlWithThree).toContain('object-[50%_15%]');
    expect(htmlWithThree).not.toContain('data-dispatch-image-spotlight');
    expect(htmlWithThree).not.toContain('data-medium-tab="image"');
    expect(htmlWithThree).not.toContain('data-mood-pill="photo-series"');
    expect(htmlWithThree).not.toContain('5장 화보집');

    const htmlEmpty = renderToStaticMarkup(
      <SequenceDispatchSection
        locale="ko"
        hotVideos={[]}
        imageSeries={[]}
        cardSecondsPattern="{seconds}초"
        cardAuthorPattern="by @{handle}"
        cardAuthorAnonymous="제작"
      />
    );

    expect(htmlEmpty).not.toContain('data-weekly-dispatch');
    expect(htmlEmpty).not.toContain('data-dispatch-image-spotlight');
    expect(htmlEmpty).not.toContain('data-mood-pill="photo-series"');
  });
});
