import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FreestyleDirectPage } from '@/components/freestyle/freestyle-direct-page';
import { buildRecreateFeed } from '@/lib/freestyle/recreate-feed';
import type { PromptCard, PromptCatalog } from '@/lib/prompts/catalog';

const HERO_CARD: PromptCard = {
  id: '9a000000-0000-4000-8000-000000000001',
  slug: 'rainy-euljiro-editorial',
  title: 'Rainy Euljiro Editorial',
  titleKo: '비 온 뒤 을지로 화보',
  authorHandle: 'yagi',
  origin: 'maker',
  makerProfile: true,
  source: 'yagi',
  models: ['seedance-2.5'],
  modelLabels: ['Seedance 2.5'],
  useCase: ['editorial'],
  medium: 'video',
  priceCents: 400,
  priceKrw: 4900,
  price1080Cents: 600,
  price1080Krw: 6900,
  runtimeSeconds: 10,
  engine: null,
  aspectDefault: '9:16',
  poster: {
    source: 'route',
    src: '/api/prompts/media/rainy-euljiro%3Aposter',
    mime: 'image/png',
    w: 1080,
    h: 1920,
  },
  video: null,
  lock: null,
  featured: true,
  publishedAt: '2026-12-01T00:00:00.000Z',
};

const IMAGE_CARD: PromptCard = {
  ...HERO_CARD,
  id: '9a000000-0000-4000-8000-000000000002',
  slug: 'seoul-studio-lookbook',
  title: 'Seoul Studio Lookbook',
  titleKo: '서울 스튜디오 화보',
  models: ['seedream-5.5'],
  modelLabels: ['Seedream 5.5'],
  medium: 'image',
  runtimeSeconds: null,
  aspectDefault: '3:4',
  video: null,
};

const CATALOG: PromptCatalog = {
  yagi: [],
  community: [HERO_CARD, IMAGE_CARD],
  video: [HERO_CARD],
  image: [IMAGE_CARD],
  makers: [],
  totals: {
    yagi: 0,
    community: 2,
    published: 2,
    useCases: ['editorial'],
    modelLabel: 'Seedance 2.5',
  },
};

describe('Twing Studio /{locale}/direct Obsidian v2.4 SSR UI & design guards', () => {
  for (const locale of ['ko', 'en'] as const) {
    it(`renders Obsidian Twing Studio markers, image models, 2-tab showcase, and clean TWINGS v2.4 identity (${locale})`, () => {
      const html = renderToStaticMarkup(
        <FreestyleDirectPage
          locale={locale}
          videoCatalogHref={`/${locale}/video`}
          creatorWorkspaceHref="/creators/workspace/formats/new"
          catalog={CATALOG}
          recreateItems={buildRecreateFeed({ posts: [], catalog: CATALOG, locale })}
        />,
      );

      // Required sweep-anon markers
      expect(html).toContain('data-direct-hero');
      expect(html).toContain('data-direct-hero-media');
      expect(html).toContain('data-direct-workspace-cta');
      expect(html).toContain('href="/creators/workspace/formats/new"');
      expect(html.match(/<h1\b/g)).toHaveLength(1);

      // Obsidian branding & removal of legacy 80% / upfront pack wall / Freestyle Studio strings
      expect(html).toContain('Twing Studio');
      expect(html).toContain('data-theme="dark"');
      expect(html).not.toContain('Freestyle Studio');
      expect(html).not.toContain('80%');
      expect(html).not.toContain('115,000');

      // 2-tab showcase & ask-before-generating toggle markers
      expect(html).toContain('data-freestyle-showcase');
      expect(html).toContain('data-freestyle-ask-toggle');
      if (locale === 'ko') {
        expect(html).toContain('다시 만들기');
        expect(html).toContain('이 영상 커스텀하기');
        expect(html).toContain('이 이미지 커스텀하기');
        expect(html).toContain('생성 요청하기');
        expect(html).toContain('내 프로젝트');
      } else {
        expect(html).toContain('Recreate');
        expect(html).toContain('Customize this video');
        expect(html).toContain('Customize this image');
        expect(html).toContain('Request generation');
        expect(html).toContain('My projects');
      }

      // Explicit image models exposed in floating composer selector
      for (const modelLabel of [
        'Seedream 5.5',
        'Nano Banana 2.1',
        'Nano Banana 3',
        'GPT Image 2.6 Flare',
        'GPT Image 2.6 Sunburst',
      ]) {
        expect(html).toContain(modelLabel);
      }

      // Max 1 solid Magnific Pink CTA in initial viewport
      const pinkCtas = html.match(/bg-\[#FF58AE\]/g) ?? [];
      expect(pinkCtas.length).toBeLessThanOrEqual(1);
      expect(pinkCtas).toHaveLength(1);

      // Zero legacy blues, YAGI red, transition-all, or forbidden internal terms
      expect(html).not.toContain('transition-all');
      for (const forbidden of [
        '#3875C5',
        '#3063A7',
        '#0033FF',
        '#F3F7FA',
        '#E8EFF7',
        '#ED1E1E',
        'Slack',
        '슬랙',
        'RECIPE V2',
        '{{selfie}}',
        'FFmpeg',
        'Cloud Run',
        'platform_formats',
      ]) {
        expect(html.toLowerCase(), forbidden).not.toContain(forbidden.toLowerCase());
      }
    });
  }
});
