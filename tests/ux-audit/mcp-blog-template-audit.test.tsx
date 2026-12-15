import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const navMock = vi.hoisted(() => ({ pathname: '/ko' }));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  usePathname: () => navMock.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

import { shouldShowMakeStickyBar } from '@/components/templates/make-launcher';
import { TwingsAiConcierge } from '@/components/support/twings-ai-concierge';
import { ClipIndex } from '@/components/recipes/clip-index';
import { PostBlocks } from '@/components/posts/post-blocks';
import { PostAccessProvider } from '@/components/posts/post-access-context';
import { promptLabels } from '@/components/prompts/labels';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { relatedTemplates } from '@/lib/prompts/related';
import type { PromptCard } from '@/lib/prompts/catalog';
import { parsePosterDataUrl, publishExampleAsset } from '@/lib/recipes/self-publish';
import { loadMakerDraft, uploadMakerFile } from '@/lib/recipes/maker';
import { administerPlatform } from '@/lib/creator-platform/admin';
import { saveMakerProfile } from '@/lib/makers/profile';
import { listPublicWorks, makerMediaObject, storeMakerWork, updateMakerWork } from '@/lib/makers/works';
import { createLocalRenderStore } from '@/lib/renders/store';
import { ADMIN_VIEWER, viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const pngBytes = (w = 320, h = 180) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 24, g: 88, b: 196 } } })
    .png()
    .toBuffer()
    .then((b) => new Uint8Array(b));

/** Minimal MP4 header (`ftypisom`) accepted by `sniffMakerFile` and `storeMakerFile`. */
function minimalMp4Bytes(): Uint8Array {
  return new Uint8Array([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
    0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
  ]);
}

function makeCard(slug: string, overrides: Partial<PromptCard> = {}): PromptCard {
  return {
    id: randomUUID(),
    slug,
    title: slug,
    titleKo: null,
    medium: 'video',
    useCase: ['editorial'],
    poster: null,
    video: null,
    origin: 'studio',
    ...overrides,
  } as PromptCard;
}

describe('TWINGS Blog & Template UX Audit fixes (P0-1 ~ P2-8)', () => {
  let harness: PromptHarness | null = null;
  let tmpDir: string | null = null;

  afterEach(async () => {
    navMock.pathname = '/ko';
    if (harness) {
      await harness.close();
      harness = null;
    }
    if (tmpDir) {
      await rm(tmpDir, { recursive: true, force: true });
      tmpDir = null;
    }
  });

  it('P0-1: hides mobile sticky make bar while launcher CTA is in view or ahead, showing it only once passed', () => {
    expect(shouldShowMakeStickyBar('in', false)).toBe(false);
    expect(shouldShowMakeStickyBar('ahead', false)).toBe(false);
    expect(shouldShowMakeStickyBar('passed', false)).toBe(true);
    expect(shouldShowMakeStickyBar('passed', true)).toBe(false);
  });

  it('P0-2: parses valid poster data URLs and publishes both video and JPEG poster in publishExampleAsset', async () => {
    expect(parsePosterDataUrl(null)).toBeNull();
    expect(parsePosterDataUrl('https://example.com/poster.jpg')).toBeNull();
    expect(parsePosterDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBeNull();

    const rawPng = await pngBytes(640, 360);
    const dataUrl = `data:image/png;base64,${Buffer.from(rawPng).toString('base64')}`;
    const decoded = parsePosterDataUrl(dataUrl);
    expect(decoded).not.toBeNull();
    expect(decoded!.byteLength).toBe(rawPng.byteLength);

    harness = await promptHarness();
    tmpDir = await mkdtemp(join(tmpdir(), 'twings-poster-'));
    const store = createLocalRenderStore(tmpDir);
    const videoKey = `${randomUUID()}/sample-clip.mp4`;
    await store.put(videoKey, minimalMp4Bytes(), 'video/mp4');

    const published = await publishExampleAsset(
      store,
      harness.storage,
      randomUUID(),
      { storage_key: videoKey, mime: 'video/mp4', kind: 'video' },
      dataUrl,
    );

    expect(published.media.video?.mime).toBe('video/mp4');
    expect(published.media.poster?.mime).toBe('image/jpeg');
    expect(published.media.poster?.w).toBe(640);
    expect(published.media.poster?.h).toBe(360);
  });

  it('P0-3: keeps inline blog uploads (portfolioVisible=false) out of listPublicWorks while still serving published blog media', async () => {
    harness = await promptHarness();
    tmpDir = await mkdtemp(join(tmpdir(), 'twings-works-portfolio-'));
    const store = createLocalRenderStore(tmpDir);
    const creative = viewerOf('free');
    await administerPlatform(harness.sql, ADMIN_VIEWER, {
      action: 'creator',
      id: creative.userId,
      active: true,
      contract: 'pilot-v1',
      reason: 'Portfolio separation test',
    });
    await saveMakerProfile(harness.sql, creative.userId!, {
      handle: 'portfolio_clean',
      publicProfile: true,
    });

    const showcaseBytes = await pngBytes(400, 500);
    const inlineBytes = await pngBytes(420, 480);
    const { work: showcase } = await storeMakerWork(harness.sql, store, {
      userId: creative.userId!,
      bytes: showcaseBytes,
      title: 'Hero Showcase',
      portfolioVisible: true,
    });
    const { work: inlineBlogMedia } = await storeMakerWork(harness.sql, store, {
      userId: creative.userId!,
      bytes: inlineBytes,
      title: 'Inline Shot 04',
      portfolioVisible: false,
    });

    // Attach inlineBlogMedia to a published blog post so makerMediaObject must keep serving it.
    await harness.sql.query(
      `insert into creator_posts (id, user_id, slug, status, title, blocks, published_at)
       values ($1, $2, 'behind-the-scenes', 'published', 'Behind the Scenes', $3::jsonb, now())`,
      [randomUUID(), creative.userId, JSON.stringify([{ type: 'media', workId: inlineBlogMedia.id }])],
    );

    const publicWorks = await listPublicWorks(harness.sql, 'portfolio_clean');
    expect(publicWorks.map((w) => w.id)).toEqual([showcase.id]);

    const servedInline = await makerMediaObject(harness.sql, null, inlineBlogMedia.id);
    expect(servedInline).not.toBeNull();
    expect(servedInline?.mime).toBe('image/jpeg');
    expect(servedInline?.publicCache).toBe(true);

    // Creator can explicitly promote an inline blog upload into their public portfolio.
    const promoted = await updateMakerWork(harness.sql, creative.userId!, inlineBlogMedia.id, {
      portfolioVisible: true,
    });
    expect(promoted?.portfolioVisible).toBe(true);
    const updatedPublic = await listPublicWorks(harness.sql, 'portfolio_clean');
    expect(updatedPublic.map((w) => w.id)).toContain(inlineBlogMedia.id);
  });

  it('P1-4: completely suppresses TwingsAiConcierge on creator format and blog editor routes', () => {
    navMock.pathname = '/creators/workspace/formats/new';
    expect(renderToStaticMarkup(<TwingsAiConcierge locale="ko" defaultOpen={false} initialSignedIn={true} />)).toBe('');

    navMock.pathname = '/creators/workspace/posts/new';
    expect(renderToStaticMarkup(<TwingsAiConcierge locale="ko" defaultOpen={false} initialSignedIn={true} />)).toBe('');

    navMock.pathname = '/ko';
    expect(renderToStaticMarkup(<TwingsAiConcierge locale="ko" defaultOpen={false} initialSignedIn={false} />)).toContain(
      'data-twings-ai-concierge-launcher',
    );
  });

  it('P1-7: ranks same-look and universal templates ahead of mismatched-look templates in relatedTemplates', () => {
    const current = makeCard('male-interview', { look: 'male', useCase: ['editorial'] });
    const all = [
      current,
      makeCard('female-wedding', { look: 'female', useCase: ['editorial'] }),
      makeCard('female-fashion', { look: 'female', useCase: ['editorial'] }),
      makeCard('universal-cinema', { look: undefined, useCase: ['cinematic'] }),
      makeCard('male-suit-editorial', { look: 'male', useCase: ['editorial'] }),
      makeCard('male-street', { look: 'male', useCase: ['social'] }),
      makeCard('male-photo', { medium: 'image', look: 'male', useCase: ['editorial'] }),
    ];

    const picked = relatedTemplates(current, all, 4);
    expect(picked.map((c) => c.slug)).toEqual([
      'male-suit-editorial',
      'male-street',
      'universal-cinema',
      'female-wedding',
    ]);
  });

  it('P2-8.1 & P2-8.2: renders descriptive mobile ClipIndex chips and passes heroPosterSrc only to index-0 video in PostBlocks', () => {
    const chipsHtml = renderToStaticMarkup(
      <ClipIndex
        variant="chips"
        label="목차"
        activeId="h1"
        onSelect={() => {}}
        items={[
          { id: 'h1', n: 1, title: '01. 제작 배경' },
          { id: 'h2', n: 2, title: '2) 캐릭터 시트' },
          { id: 'h3', n: 3, title: '최종 합본' },
        ]}
      />,
    );
    expect(chipsHtml).toContain('01');
    expect(chipsHtml).toContain('제작 배경');
    expect(chipsHtml).toContain('캐릭터 시트');
    expect(chipsHtml).toContain('최종 합본');

    const dict = getDictionary('ko');
    const blocksHtml = renderToStaticMarkup(
      <PostAccessProvider accessEndpoint={null}>
        <PostBlocks
          blocks={[
            { type: 'media', workId: 'wrk_hero' },
            { type: 'media', workId: 'wrk_second' },
          ]}
          works={{
            wrk_hero: { id: 'wrk_hero', kind: 'video', src: '/api/makers/media/wrk_hero', width: 1920, height: 1080 },
            wrk_second: { id: 'wrk_second', kind: 'video', src: '/api/makers/media/wrk_second', width: 1920, height: 1080 },
          }}
          templatesBySlug={new Map()}
          locale="ko"
          promptLabels={promptLabels(dict)}
          blogCopy={dict.makerBlog}
          recipeCopy={dict.makerRecipe}
          signinHref="/auth/signin"
          heroPosterSrc="/api/makers/media/wrk_cover"
        />
      </PostAccessProvider>,
    );
    expect(blocksHtml).toContain('poster="/api/makers/media/wrk_cover"');
    expect(blocksHtml.match(/poster="/g)).toHaveLength(1);
  });

  it('P2-8.3: preserves typed title, titleKo, look, and medium when auto-creating a draft on file upload', async () => {
    harness = await promptHarness();
    tmpDir = await mkdtemp(join(tmpdir(), 'twings-draft-meta-'));
    const store = createLocalRenderStore(tmpDir);
    const creative = viewerOf('free');
    await administerPlatform(harness.sql, ADMIN_VIEWER, {
      action: 'creator',
      id: creative.userId,
      active: true,
      contract: 'pilot-v1',
      reason: 'Draft metadata preservation test',
    });

    const formatId = randomUUID();
    await uploadMakerFile(
      { sql: harness.sql, store },
      creative,
      {
        formatId,
        role: 'example',
        bytes: minimalMp4Bytes(),
        draftMeta: {
          title: 'Dystopian Remote Interview',
          titleKo: '디스토피아 원격 인터뷰',
          look: 'male',
          medium: 'video',
        },
      },
      { creators: true },
    );

    const draft = await loadMakerDraft(harness.sql, creative, formatId, { creators: true });
    expect(draft).not.toBeNull();
    expect(draft?.title).toBe('Dystopian Remote Interview');
    expect(draft?.titleKo).toBe('디스토피아 원격 인터뷰');
    expect(draft?.look).toBe('male');
  });
});
