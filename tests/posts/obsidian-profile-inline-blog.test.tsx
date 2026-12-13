import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { PromptCard, PublicMaker } from '@/lib/prompts/catalog';
import type { MakerWork } from '@/lib/makers/works';
import type { PublicPostSummary } from '@/lib/posts/public';

const state = vi.hoisted(() => ({
  sql: null as SqlRunner | null,
  viewer: { userId: null as string | null, email: null as string | null, role: 'free' as const },
  makers: [] as PublicMaker[],
  video: [] as PromptCard[],
  image: [] as PromptCard[],
  works: [] as MakerWork[],
  postsByHandle: {} as Record<string, PublicPostSummary[]>,
}));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({
  revalidatePath: () => undefined,
  revalidateTag: () => undefined,
  unstable_cache: <T,>(fn: T) => fn,
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw Object.assign(new Error('NEXT_NOT_FOUND'), { notFound: true });
  },
  permanentRedirect: (to: string) => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { to });
  },
  usePathname: () => '/ko/makers/jun_01',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/app/actions/locale', () => ({
  setLocaleAction: async () => undefined,
}));
vi.mock('@/lib/db/connect', () => ({
  getSqlRunner: async () => state.sql,
}));
vi.mock('@/lib/auth/viewer', () => ({
  getViewer: async () => state.viewer,
}));
vi.mock('@/lib/i18n/server', () => ({
  getLocaleFromHeaders: async () => 'ko' as const,
}));
vi.mock('@/lib/mobile/store-platform-server', () => ({
  requestStorePlatform: async () => 'web' as const,
}));
vi.mock('@/lib/prompts/public-catalog', () => ({
  getPromptCatalog: async () => ({
    yagi: [],
    community: [],
    video: state.video,
    image: state.image,
    makers: state.makers,
    totals: {
      yagi: 0,
      community: 0,
      published: state.video.length + state.image.length,
      useCases: [],
      modelLabel: '',
    },
  }),
}));
vi.mock('@/lib/makers/cached-public', () => ({
  cachedPublicWorks: async () => state.works,
}));
vi.mock('@/lib/posts/cached-public', async () => {
  const actual = await vi.importActual<typeof import('@/lib/posts/cached-public')>('@/lib/posts/cached-public');
  return {
    ...actual,
    cachedPublicPostsByHandle: async (handle: string) => state.postsByHandle[handle] ?? [],
    cachedPublicPostCount: async (handle: string) => (state.postsByHandle[handle] ?? []).length,
  };
});
vi.mock('@/app/(app)/account/actions', () => ({
  saveNotificationPreferences: async () => undefined,
  saveCreatorProfile: async () => undefined,
}));
vi.mock('@/app/(app)/account/delete/actions', () => ({
  cancelDeletion: async () => undefined,
}));

import { GET as getPublicPost } from '@/app/api/posts/public/[handle]/[slug]/route';
import MakerPage from '@/app/(marketing)/[locale]/makers/[handle]/page';
import AccountPage from '@/app/(app)/account/page';
import { ObsidianCoverBanner } from '@/components/makers/obsidian-cover-banner';
import { publishMakerPost, saveMakerPost } from '@/lib/posts/service';
import { activateOpenMaker } from '@/lib/makers/self-activate';
import { saveMakerProfile } from '@/lib/makers/profile';
import { publishMakerSession, resetMakerSessionStore } from '@/lib/makers/session-store';
import { viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const OWNER = viewerOf('free');

function makeCard(slug: string, overrides: Partial<PromptCard> = {}): PromptCard {
  return {
    id: 'card_1',
    slug,
    title: 'Neon Rain Cut',
    titleKo: '네온 빗길 컷',
    source: 'community',
    models: [],
    modelLabels: [],
    useCase: ['storytelling'],
    medium: 'image',
    priceCents: 0,
    priceKrw: 0,
    price1080Cents: 0,
    price1080Krw: 0,
    runtimeSeconds: null,
    engine: null,
    aspectDefault: '9:16',
    poster: { src: `/template-media/${slug}.jpg` },
    video: null,
    lock: null,
    featured: false,
    publishedAt: '2026-12-01T00:00:00.000Z',
    origin: 'maker',
    recipeOpen: false,
    makerProfile: true,
    authorHandle: 'jun_01',
    ...overrides,
  } as PromptCard;
}

function makeMaker(overrides: Partial<PublicMaker> = {}): PublicMaker {
  return {
    handle: 'jun_01',
    bio: '밤거리 빛과 인물의 결을 만듭니다.',
    bioEn: 'Crafting night street light and portrait moods.',
    displayName: 'Jun Park',
    headline: 'AI 영상 디렉터',
    country: 'KR',
    city: 'Seoul',
    links: [{ kind: 'instagram', url: 'https://www.instagram.com/jun.films/' }],
    publicEmail: null,
    tools: ['Seedance 2.5', 'Seedream 5.5'],
    openToBrands: false,
    avatar: null,
    cover: null,
    templateCount: 1,
    latestPublishedAt: '2026-12-01T00:00:00.000Z',
    openRecipeCount: 0,
    ...overrides,
  };
}

describe('PR 4B: Obsidian Profile, Cover Banner, Inline Blog API & Account Shell', () => {
  let h: PromptHarness;

  beforeEach(async () => {
    h = await promptHarness();
    state.sql = h.sql;
    state.viewer = { userId: OWNER.userId, email: OWNER.email, role: 'free' };
    state.makers = [makeMaker()];
    state.video = [makeCard('handheld-market-run', { medium: 'video' })];
    state.image = [makeCard('neon-rain-cut')];
    state.works = [];
    state.postsByHandle = {};
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    resetMakerSessionStore();
    await h.close();
  });

  it('serves safe public inline post JSON from GET /api/posts/public/[handle]/[slug] with gated prompts stripped', async () => {
    vi.stubEnv('TWINGS_CREATOR_PROGRAM', 'on');
    vi.stubEnv('TWINGS_CREATOR_SELF_ACTIVATE', 'on');
    vi.stubEnv('TWINGS_MAKER_BLOG', 'off');

    await activateOpenMaker(h.sql, OWNER, { rightsAgreed: true });
    await saveMakerProfile(h.sql, OWNER.userId!, {
      handle: 'jun_01',
      publicProfile: true,
      displayName: 'Jun Park',
    });

    const offRes = await getPublicPost(new Request('https://twings.app/api/posts/public/jun_01/test-post'), {
      params: Promise.resolve({ handle: 'jun_01', slug: 'test-post' }),
    });
    expect(offRes.status).toBe(404);

    vi.stubEnv('TWINGS_MAKER_BLOG', 'on');
    const { post: saved } = await saveMakerPost(h.sql, OWNER.userId!, {
      title: '빗길 조명 세팅 노트',
      summary: '네온 반사광을 살리는 핵심 2단계',
      blocks: [
        { type: 'heading', text: '1단계 조명 잡기' },
        { type: 'text', text: '카메라와 인물 거리를 1.5m 유지합니다.' },
        {
          type: 'prompt',
          title: '공개 기본 프롬프트',
          kind: 'image',
          public: true,
          meta: '이미지 · 9:16 · Seedream 5.5',
          prompt: 'PUBLIC_PROMPT_BODY_SAFE_123456',
          note: 'PUBLIC_TIP_SAFE',
        },
        {
          type: 'prompt',
          title: '회원 전용 본 프롬프트',
          kind: 'video',
          meta: 'SECRET_META_NEVER_LEAK',
          prompt: 'SECRET_GATED_PROMPT_NEVER_LEAK_999999',
          note: 'SECRET_GATED_NOTE_NEVER_LEAK',
        },
        { type: 'template', slug: 'handheld-market-run' },
      ],
    });
    await publishMakerPost(h.sql, OWNER.userId!, saved.id, { rightsConfirmed: true });

    const okRes = await getPublicPost(
      new Request(`https://twings.app/api/posts/public/jun_01/${saved.slug}`),
      { params: Promise.resolve({ handle: 'jun_01', slug: saved.slug }) },
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('cache-control')).toBe('no-store');
    expect(okRes.headers.get('x-robots-tag')).toContain('noindex');
    const rawBody = await okRes.text();
    expect(rawBody).toContain('PUBLIC_PROMPT_BODY_SAFE_123456');
    expect(rawBody).not.toContain('SECRET_GATED_PROMPT_NEVER_LEAK_999999');
    expect(rawBody).not.toContain('SECRET_META_NEVER_LEAK');
    expect(rawBody).not.toContain('SECRET_GATED_NOTE_NEVER_LEAK');

    const parsed = JSON.parse(rawBody) as {
      ok: boolean;
      post: { slug: string; blocks: unknown[] };
      templatesBySlug: Record<string, PromptCard>;
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.post.slug).toBe(saved.slug);
    expect(parsed.templatesBySlug['handheld-market-run']?.slug).toBe('handheld-market-run');

    // Invalid / unknown post returns clean 404
    const missing = await getPublicPost(
      new Request('https://twings.app/api/posts/public/jun_01/no-such-post'),
      { params: Promise.resolve({ handle: 'jun_01', slug: 'no-such-post' }) },
    );
    expect(missing.status).toBe(404);
  });

  it('renders public maker profile in Obsidian dark theme with inline expandable blog & owner-only cover controls', async () => {
    vi.stubEnv('TWINGS_MAKER_BLOG', 'off');
    const offHtml = renderToStaticMarkup(
      await MakerPage({ params: Promise.resolve({ locale: 'ko', handle: 'jun_01' }) }),
    );
    expect(offHtml).toContain('data-maker-profile="jun_01"');
    expect(offHtml).toContain('data-theme="dark"');
    expect(offHtml).toContain('#08080A');
    expect(offHtml).not.toContain('data-maker-blog-');
    expect(offHtml).not.toContain('data-maker-owner-');

    vi.stubEnv('TWINGS_MAKER_BLOG', 'on');
    state.postsByHandle = {
      jun_01: [
        {
          slug: 'rain-note',
          title: '빗길 세팅 노트',
          summary: '실내와 야외 조명 균형',
          publishedAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
          readingMinutes: 2,
          cover: null,
        },
      ],
    };

    const onHtml = renderToStaticMarkup(
      await MakerPage({ params: Promise.resolve({ locale: 'ko', handle: 'jun_01' }) }),
    );
    expect(onHtml).toContain('data-maker-profile-blog');
    expect(onHtml).toContain('data-maker-blog-card="rain-note"');
    expect(onHtml).toContain('data-inline-blog-toggle');
    expect(onHtml).toContain('펼쳐 보기');
    const mainStart = onHtml.indexOf('<main');
    const mainEnd = onHtml.indexOf('</main>');
    const mainHtml = mainStart >= 0 && mainEnd > mainStart ? onHtml.slice(mainStart, mainEnd) : onHtml;
    expect(onHtml).not.toContain('data-maker-owner-');
    expect(mainHtml).not.toContain('Freestyle Studio');
    expect(mainHtml).not.toContain('80%');
    expect(mainHtml).not.toContain('#3875C5');
    expect(mainHtml).not.toContain('transition-all');
    expect(mainHtml).not.toContain('팔로워');

    // Server SSR snapshot never leaks owner upload control even if client store holds a session; direct owner flag renders it
    publishMakerSession({ signedIn: true, displayName: 'Jun Park', maker: { active: true, handle: 'jun_01' } });
    const ssrCoverHtml = renderToStaticMarkup(
      <ObsidianCoverBanner
        initialSrc={null}
        ownerHandle="jun_01"
        workspaceProfileHref="/creators/workspace#profile"
        labels={{
          uploadCta: '배경 사진 바꾸기',
          dropHint: '이미지를 여기에 놓아 주세요',
          uploading: '업로드 중...',
          updated: '완료',
          notMakerError: '활성화 필요',
          workspaceLink: '작업공간',
          uploadError: '실패',
        }}
      />,
    );
    expect(ssrCoverHtml).not.toContain('data-maker-owner-cover-edit');

    const ownerCoverHtml = renderToStaticMarkup(
      <ObsidianCoverBanner
        initialSrc={null}
        canEditDirectly
        workspaceProfileHref="/creators/workspace#profile"
        labels={{
          uploadCta: '배경 사진 바꾸기',
          dropHint: '이미지를 여기에 놓아 주세요',
          uploading: '업로드 중...',
          updated: '완료',
          notMakerError: '활성화 필요',
          workspaceLink: '작업공간',
          uploadError: '실패',
        }}
      />,
    );
    expect(ownerCoverHtml).toContain('data-maker-owner-cover-edit');
  });

  it('renders /account in Obsidian dark layout with cover banner, segmented tabs, and preserved legacy markers', async () => {
    vi.stubEnv('TWINGS_CREATOR_PROGRAM', 'on');
    vi.stubEnv('TWINGS_FORMAT_CREATORS', 'on');
    vi.stubEnv('TWINGS_CREATOR_APPLICATIONS', 'on');
    vi.stubEnv('TWINGS_CREATOR_SELF_ACTIVATE', 'on');
    vi.stubEnv('TWINGS_MAKER_BLOG', 'on');

    await activateOpenMaker(h.sql, OWNER, { rightsAgreed: true });
    await saveMakerProfile(h.sql, OWNER.userId!, {
      handle: 'jun_01',
      publicProfile: true,
      displayName: 'Jun Park',
    });
    const { post: draft } = await saveMakerPost(h.sql, OWNER.userId!, {
      title: '초안 테스트 노트',
      summary: '내 계정에서 바로 펼치는 글',
      blocks: [{ type: 'text', text: `Owner block ${randomUUID()}` }],
    });
    expect(draft.id).toBeTruthy();

    const accountHtml = renderToStaticMarkup(await AccountPage({}));
    expect(accountHtml).toContain('data-theme="dark"');
    expect(accountHtml).toContain('#08080A');
    expect(accountHtml).toContain('data-creative-cover="none"');
    expect(accountHtml).toContain('data-maker-owner-cover-edit');
    expect(accountHtml).toContain('data-account-tabs');
    expect(accountHtml).toContain('data-account-studio-cta');
    expect(accountHtml).toContain('data-inline-blog-toggle');

    // Legacy /account required markers preserved cleanly inside Obsidian shell
    expect(accountHtml).toContain('data-selfie-account');
    expect(accountHtml).toContain('data-creator-campaign-hub');
    expect(accountHtml).toContain('data-creator-workspace-link');
    expect(accountHtml).toContain('data-my-renders');
    expect(accountHtml).toContain('data-account-deletion');
    expect(accountHtml).toContain('data-account-deletion-link');

    // Max 1 solid Magnific Pink CTA (`bg-[#FF58AE]`) in initial /account SSR & zero admin/brand dictionary leak
    const pinkMatches = accountHtml.match(/bg-\[#FF58AE\]/g) ?? [];
    expect(pinkMatches.length).toBeLessThanOrEqual(1);
    expect(accountHtml).not.toContain('brandWorkspace');
    expect(accountHtml).not.toContain('adminWorkspace');
  });
});
