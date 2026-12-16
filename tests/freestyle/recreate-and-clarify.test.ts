import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FREESTYLE_SETTINGS,
  FreestyleSessionSettingsSchema,
} from '@/lib/freestyle/contracts';
import {
  deriveFreestyleProjectTitle,
  evaluateFreestyleClarification,
  runFreestyleDirectorTurn,
} from '@/lib/freestyle/director';
import { buildRecreateFeed } from '@/lib/freestyle/recreate-feed';
import type { PublicFeedPost } from '@/lib/posts/public';
import type { PromptCard, PromptCatalog } from '@/lib/prompts/catalog';

const EMPTY_CATALOG: PromptCatalog = {
  yagi: [],
  community: [],
  video: [],
  image: [],
  makers: [],
  totals: {
    yagi: 0,
    community: 0,
    published: 0,
    useCases: [],
    modelLabel: 'HappyWan',
  },
};

function makeBlogPost(overrides: Partial<PublicFeedPost>): PublicFeedPost {
  return {
    slug: 'sample-post',
    title: 'Sample Post',
    summary: null,
    publishedAt: '2026-12-16T00:00:00.000Z',
    updatedAt: '2026-12-16T00:00:00.000Z',
    readingMinutes: 2,
    cover: {
      id: 'cover-1',
      kind: 'image',
      src: '/api/makers/works/cover-1.jpg',
      width: 1080,
      height: 1920,
    },
    author: {
      handle: 'yagi',
      displayName: 'YAGI',
      headline: null,
      avatar: null,
    },
    ...overrides,
  };
}

describe('Phase 1A: Recreate feed video/image classification & preset metadata', () => {
  it('classifies a video blog post with an image cover (THE FIRST REAL PERSON — HappyWan 1080p) as video', () => {
    const posts: PublicFeedPost[] = [
      makeBlogPost({
        slug: 'the-first-real-person-happywan',
        title: 'THE FIRST REAL PERSON — HappyWan 1080p 실사 영상 제작기',
        cover: {
          id: 'img-cover',
          kind: 'image',
          src: '/api/makers/works/img-cover.jpg',
          width: 1920,
          height: 1080,
        },
        primaryMedium: 'video',
        firstVideoMedia: {
          id: 'vid-body-1',
          kind: 'video',
          src: '/api/makers/works/vid-body-1.mp4',
          width: 1920,
          height: 1080,
        },
        linkedAction: { kind: 'preset', slug: 'giant-brawl-60m-happywan-20s' },
        linkedPresetMeta: {
          slug: 'giant-brawl-60m-happywan-20s',
          medium: 'video',
          aspect: '16:9',
          modelId: 'happywan',
          durationSeconds: 20,
        },
        bodyMediaThumbs: ['/api/makers/works/img-cover.jpg', '/api/makers/works/ref-2.jpg'],
      }),
      makeBlogPost({
        slug: 'editorial-lookbook-still',
        title: '서울 성수동 흑백 필름 화보',
        primaryMedium: 'image',
        cover: {
          id: 'img-still',
          kind: 'image',
          src: '/api/makers/works/img-still.jpg',
          width: 1080,
          height: 1440,
        },
      }),
    ];

    const items = buildRecreateFeed({ posts, catalog: EMPTY_CATALOG, locale: 'ko' });
    expect(items).toHaveLength(2);

    const videoPost = items.find((i) => i.id.includes('the-first-real-person-happywan'));
    expect(videoPost).toBeDefined();
    expect(videoPost!.medium).toBe('video');
    expect(videoPost!.previewKind).toBe('video');
    expect(videoPost!.previewUrl).toBe('/api/makers/works/vid-body-1.mp4');
    expect(videoPost!.posterUrl).toBe('/api/makers/works/img-cover.jpg');
    expect(videoPost!.presetSlug).toBe('giant-brawl-60m-happywan-20s');
    expect(videoPost!.modelHint).toBe('happywan');
    expect(videoPost!.aspect).toBe('16:9');
    expect(videoPost!.durationSeconds).toBe(20);
    expect(videoPost!.referenceThumbs).toEqual([
      '/api/makers/works/img-cover.jpg',
      '/api/makers/works/ref-2.jpg',
    ]);

    const imagePost = items.find((i) => i.id.includes('editorial-lookbook-still'));
    expect(imagePost).toBeDefined();
    expect(imagePost!.medium).toBe('image');
    expect(imagePost!.previewKind).toBe('image');
  });

  it('still classifies a video-titled HappyWan blog post as video even when only image cover exists', () => {
    const post = makeBlogPost({
      slug: 'happywan-cover-only',
      title: 'THE FIRST REAL PERSON — HappyWan 1080p',
      cover: {
        id: 'c1',
        kind: 'image',
        src: '/api/makers/works/c1.jpg',
        width: 1920,
        height: 1080,
      },
    });
    const items = buildRecreateFeed({ posts: [post], catalog: EMPTY_CATALOG, locale: 'ko' });
    expect(items[0]?.medium).toBe('video');
  });

  it('keeps poster-only video catalog cards classified as video without leaking prompt recipes', () => {
    const posterOnlyVideoCard: PromptCard = {
      id: '9a000000-0000-4000-8000-000000000099',
      slug: 'fashion-show-arrival',
      title: 'Fashion Show Arrival',
      titleKo: '나이트 패션쇼 셀럽 등장',
      authorHandle: 'yunseolfromseoul',
      origin: 'maker',
      makerProfile: true,
      source: 'yagi',
      models: ['happywan'],
      modelLabels: ['HappyWan'],
      useCase: ['editorial'],
      medium: 'video',
      priceCents: 400,
      priceKrw: 4900,
      price1080Cents: 600,
      price1080Krw: 6900,
      runtimeSeconds: 11,
      engine: null,
      aspectDefault: '9:16',
      poster: {
        source: 'route',
        src: '/api/prompts/media/fashion%3Aposter',
        mime: 'image/png',
        w: 1080,
        h: 1920,
      },
      video: null,
      lock: null,
      featured: true,
      publishedAt: '2026-12-01T00:00:00.000Z',
    };
    const items = buildRecreateFeed({
      posts: [],
      catalog: { ...EMPTY_CATALOG, video: [posterOnlyVideoCard], community: [posterOnlyVideoCard] },
      locale: 'ko',
    });
    expect(items[0]?.medium).toBe('video');
    expect(items[0]?.previewKind).toBe('image');
    expect(items[0]?.modelHint).toBe('happywan');
    expect(items[0]?.durationSeconds).toBe(11);
    expect(items[0]?.detailHref).toBe('/ko/t/fashion-show-arrival');
  });
});

describe('Phase 1B: Reference Source Context persistence', () => {
  it('validates and preserves sourceContext inside FreestyleSessionSettingsSchema', () => {
    const parsed = FreestyleSessionSettingsSchema.parse({
      ...DEFAULT_FREESTYLE_SETTINGS,
      medium: 'video',
      sourceContext: {
        id: 'blog:yagi:the-first-real-person',
        source: 'blog',
        title: 'THE FIRST REAL PERSON — HappyWan 1080p',
        authorHandle: 'yagi',
        detailHref: '/ko/makers/yagi/blog/the-first-real-person',
        medium: 'video',
        aspect: '16:9',
        previewUrl: '/api/makers/works/v1.mp4',
        previewKind: 'video',
        posterUrl: '/api/makers/works/c1.jpg',
        referenceThumbs: ['/api/makers/works/c1.jpg'],
        presetSlug: 'giant-brawl-60m-happywan-20s',
        modelLabel: 'HappyWan',
        durationSeconds: 20,
      },
    });
    expect(parsed.sourceContext?.detailHref).toBe('/ko/makers/yagi/blog/the-first-real-person');
    expect(parsed.sourceContext?.presetSlug).toBe('giant-brawl-60m-happywan-20s');
  });
});

describe('Phase 1C: Project-first auto-titling & AI Director Pre-Generation Clarification Gate', () => {
  it('blocks premature generation and asks for face, pet, outfit, and scene order when missing', async () => {
    const prompt =
      '이 영상에서 나랑 우리 강아지가 대화하는 느낌으로 바꿀 수 있나? 옷은 다른 사진 주면 바꿀 수 있는지, 그리고 영상의 순서를 바꿔서 자연스럽게 재구성도 가능한지도 궁금해';
    const clarification = evaluateFreestyleClarification({
      locale: 'ko',
      userMessage: prompt,
      history: [],
      settings: { ...DEFAULT_FREESTYLE_SETTINGS, medium: 'video', videoMode: 'direct_reference' },
      assets: [
        {
          kind: 'video',
          role: 'video_ref',
          filename: 'ref-clip.mp4',
        },
      ],
    });

    expect(clarification.needed).toBe(true);
    expect(clarification.missingSlots).toEqual(
      expect.arrayContaining(['person', 'pet', 'outfit', 'scene_order']),
    );
    expect(clarification.suggestBlueprintSwitch).toBe(true);
    expect(clarification.quickReplies.length).toBeGreaterThan(0);

    // Deterministic fallback (no GEMINI_API_KEY) MUST enforce readyToGenerate=false
    const plan = await runFreestyleDirectorTurn({
      locale: 'ko',
      userMessage: prompt,
      history: [],
      settings: { ...DEFAULT_FREESTYLE_SETTINGS, medium: 'video', videoMode: 'direct_reference' },
      assets: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          kind: 'video',
          role: 'video_ref',
          filename: 'ref-clip.mp4',
          durationSeconds: 8,
        },
      ],
      env: {},
    });

    expect(plan.readyToGenerate).toBe(false);
    expect(plan.clarification?.needed).toBe(true);
    expect(plan.recommendedVideoMode).toBe('blueprint');
    expect(plan.suggestedProjectTitle).toContain('반려동물');
  });

  it('passes through readyToGenerate=true when all required assets and clear intent are present', async () => {
    const plan = await runFreestyleDirectorTurn({
      locale: 'ko',
      userMessage: '첨부한 내 얼굴과 의상으로 5초 480p 시안 영상을 만들어줘.',
      history: [],
      settings: { ...DEFAULT_FREESTYLE_SETTINGS, medium: 'video', selectedVideoModel: 'happywan' },
      assets: [
        {
          id: '00000000-0000-4000-8000-000000000002',
          kind: 'image',
          role: 'person',
          filename: 'my-selfie.png',
          durationSeconds: null,
        },
        {
          id: '00000000-0000-4000-8000-000000000003',
          kind: 'image',
          role: 'outfit',
          filename: 'jacket.png',
          durationSeconds: null,
          fashionMaskStatus: 'masked',
        },
      ],
      env: {},
    });

    expect(plan.readyToGenerate).toBe(true);
    expect(plan.clarification?.needed).toBe(false);
    expect(plan.assistantReply).toContain('HappyWan');
  });

  it('derives concise, meaningful Korean and English project titles', () => {
    expect(
      deriveFreestyleProjectTitle({
        message: '이 영상에서 나랑 우리 강아지가 대화하면서 순서 바꿔줘',
        medium: 'video',
        locale: 'ko',
      }),
    ).toBe('영상 반려동물·대화·순서 재구성');

    expect(
      deriveFreestyleProjectTitle({
        message: '',
        sourceTitle: 'THE FIRST REAL PERSON — HappyWan',
        medium: 'video',
        locale: 'ko',
      }),
    ).toContain('커스텀');
  });
});
