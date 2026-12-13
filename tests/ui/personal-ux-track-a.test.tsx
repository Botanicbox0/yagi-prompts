import { statSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { personalNavLinks } from '@/lib/navigation/audience';
import { parseCreatorSession } from '@/lib/auth/observe-creator-session';
import type { RenderGalleryItem } from '@/lib/renders/gallery';
import { SelfiePhotoGuide, SELFIE_GUIDE_AVOID_ITEMS, SELFIE_GUIDE_RECOMMENDED } from '@/components/identity/selfie-photo-guide';
import { RenderGallery } from '@/components/renders/render-gallery';
import { AppHeader } from '@/components/app/app-header';

const ko = getDictionary('ko');
const en = getDictionary('en');

function makeGalleryItem(overrides: Partial<RenderGalleryItem> & { id: string }): RenderGalleryItem {
  const { id, ...rest } = overrides;
  return {
    job: {
      id,
      userId: 'user-1',
      templateId: 'tpl-1',
      templateSlug: 'sakuranbo-pixel-cherry-cube',
      medium: 'video',
      engine: 'seedance-2.5',
      aspect: '9:16',
      resolution: '720p',
      locale: 'ko',
      status: 'succeeded',
      inputKey: 'in/1.jpg',
      inputMime: 'image/jpeg',
      resultKey: `out/${id}.mp4`,
      resultMime: 'video/mp4',
      resultBytes: 1024,
      provider: 'modelark',
      providerTaskId: 'cgt-123',
      attempts: 1,
      errorCode: null,
      errorMessage: null,
      costUsd: 0.25,
      shareToken: 'a'.repeat(43),
      shareExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      notifyStatus: 'sent',
      notifyChannel: 'email',
      notifyAttempts: 1,
      notifiedAt: new Date().toISOString(),
      claimedAt: null,
      startedAt: null,
      finishedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      selectedFrames: null,
      directorSpec: null,
      isInternalTest: false,
      ...(rest.job ?? {}),
    },
    templateTitle: 'Sakuranbo Pixel Cherry Cube',
    templateTitleKo: '사쿠란보 픽셀 체리 큐브',
    finishingAt: null,
    posterKey: `${id}/poster.jpg`,
    templatePosterSrc: 'https://media.example.test/sakuranbo.jpg',
    eta: null,
    stage: null,
    frameCount: 1,
    shareUrl: `https://twings.app/r/${id}/${'a'.repeat(43)}`,
    failureText: null,
    ...rest,
  };
}

describe('Track A: virtual-model selfie guide, media gallery ("내 결과물"), and unified header', () => {
  it('ships all 9 cropped virtual-model portrait-guide WebPs cleanly under public/images/portrait-guide', () => {
    const files = [
      'recommended.webp',
      ...SELFIE_GUIDE_AVOID_ITEMS.map((item) => item.file),
    ];
    expect(files).toHaveLength(9);
    for (const file of files) {
      const fullPath = join(process.cwd(), 'public', 'images', 'portrait-guide', file);
      const st = statSync(fullPath);
      expect(st.isFile(), file).toBe(true);
      expect(st.size, file).toBeGreaterThan(1000);
    }
  });

  it('renders unified SelfiePhotoGuide in full & compact variants (ko/en) without losing studio photo example markers', () => {
    for (const dict of [ko, en] as const) {
      const fullHtml = renderToStaticMarkup(<SelfiePhotoGuide copy={dict.selfie} variant="full" />);
      expect(fullHtml).toContain('data-selfie-photo-guide');
      expect(fullHtml).toContain('data-selfie-photo-guide-variant="full"');
      expect(fullHtml).toContain(SELFIE_GUIDE_RECOMMENDED);
      expect(fullHtml).toContain(dict.selfie.photoGuide.rules.lightingTitle);
      expect(fullHtml).toContain(dict.selfie.photoGuide.rules.angleTitle);
      expect(fullHtml).toContain(dict.selfie.photoGuide.rules.framingTitle);
      expect(fullHtml).toContain(dict.selfie.photoGuide.filterOk);
      for (const item of SELFIE_GUIDE_AVOID_ITEMS) {
        expect(fullHtml).toContain(`/images/portrait-guide/${item.file}`);
      }

      const compactHtml = renderToStaticMarkup(<SelfiePhotoGuide copy={dict.selfie} variant="compact" />);
      expect(compactHtml).toContain('data-selfie-photo-guide');
      expect(compactHtml).toContain('data-studio-photo-examples');
      expect(compactHtml).toContain('data-selfie-avoid-details');
      expect(compactHtml).toContain(SELFIE_GUIDE_RECOMMENDED);
    }
  });

  it('renders RenderGallery with active queue progress, completed video/image cards, download/share, and failure notice (no free retry)', () => {
    const items: RenderGalleryItem[] = [
      makeGalleryItem({
        id: '11111111-1111-4111-8111-111111111111',
        stage: 'make',
        eta: { minutes: 4, source: 'measured', samples: 12 },
        job: {
          id: '11111111-1111-4111-8111-111111111111',
          userId: 'user-1',
          templateId: 'tpl-1',
          templateSlug: 'sakuranbo-pixel-cherry-cube',
          medium: 'video',
          engine: 'seedance-2.5',
          aspect: '9:16',
          resolution: '720p',
          locale: 'ko',
          status: 'running',
          inputKey: 'in/1.jpg',
          inputMime: 'image/jpeg',
          resultKey: null,
          resultMime: null,
          resultBytes: null,
          provider: 'modelark',
          providerTaskId: 'cgt-run',
          attempts: 1,
          errorCode: null,
          errorMessage: null,
          costUsd: null,
          shareToken: null,
          shareExpiresAt: null,
          notifyStatus: 'pending',
          notifyChannel: 'email',
          notifyAttempts: 0,
          notifiedAt: null,
          claimedAt: null,
          startedAt: null,
          finishedAt: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          selectedFrames: null,
          directorSpec: null,
          isInternalTest: false,
        },
        shareUrl: null,
      }),
      makeGalleryItem({
        id: '22222222-2222-4222-8222-222222222222',
      }),
      makeGalleryItem({
        id: '33333333-3333-4333-8333-333333333333',
        templateTitleKo: '에디토리얼 화보 5컷',
        frameCount: 5,
        job: {
          id: '33333333-3333-4333-8333-333333333333',
          userId: 'user-1',
          templateId: 'tpl-2',
          templateSlug: 'editorial-5-shots',
          medium: 'image',
          engine: 'seedream-4.5',
          aspect: '3:4',
          resolution: null,
          locale: 'ko',
          status: 'succeeded',
          inputKey: 'in/2.jpg',
          inputMime: 'image/jpeg',
          resultKey: 'out/3.jpg',
          resultMime: 'image/jpeg',
          resultBytes: 2048,
          provider: 'modelark',
          providerTaskId: null,
          attempts: 1,
          errorCode: null,
          errorMessage: null,
          costUsd: 0.05,
          shareToken: 'b'.repeat(43),
          shareExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          notifyStatus: 'sent',
          notifyChannel: 'email',
          notifyAttempts: 1,
          notifiedAt: new Date().toISOString(),
          claimedAt: null,
          startedAt: null,
          finishedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          selectedFrames: null,
          directorSpec: null,
          isInternalTest: false,
        },
      }),
      makeGalleryItem({
        id: '44444444-4444-4444-8444-444444444444',
        failureText: '엔진이 이번 요청을 처리하지 못했습니다.',
        shareUrl: null,
        posterKey: null,
        job: {
          id: '44444444-4444-4444-8444-444444444444',
          userId: 'user-1',
          templateId: 'tpl-1',
          templateSlug: 'sakuranbo-pixel-cherry-cube',
          medium: 'video',
          engine: 'seedance-2.5',
          aspect: '9:16',
          resolution: '720p',
          locale: 'ko',
          status: 'failed',
          inputKey: 'in/1.jpg',
          inputMime: 'image/jpeg',
          resultKey: null,
          resultMime: null,
          resultBytes: null,
          provider: 'modelark',
          providerTaskId: null,
          attempts: 1,
          errorCode: 'engine_error',
          errorMessage: null,
          costUsd: null,
          shareToken: null,
          shareExpiresAt: null,
          notifyStatus: 'sent',
          notifyChannel: 'email',
          notifyAttempts: 1,
          notifiedAt: new Date().toISOString(),
          claimedAt: null,
          startedAt: null,
          finishedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          selectedFrames: null,
          directorSpec: null,
          isInternalTest: false,
        },
      }),
    ];

    const html = renderToStaticMarkup(<RenderGallery items={items} locale="ko" dict={ko} />);
    expect(html).toContain('data-renders-gallery');
    expect(html).toContain('data-renders-active');
    expect(html).toContain('보통 4분쯤 걸려요.');
    expect(html).toContain('data-renders-completed');
    expect(html).toContain('<video');
    expect(html).toContain('poster="/api/renders/media/22222222-2222-4222-8222-222222222222?poster=1"');
    expect(html).toContain('data-render-download');
    expect(html).toContain('data-result-action="share"');
    expect(html).toContain('사진 5장');
    expect(html).toContain('data-renders-failed');
    expect(html).toContain('엔진이 이번 요청을 처리하지 못했습니다.');
    expect(html).toContain('전액 환불');
    expect(html).not.toContain('무료 재생성');
    expect(ko.renders.title).toBe('내 결과물');
    expect(ko.nav.direct).toBe('Twing Studio');
  });

  it('unifies top navigation order across personal marketing and authenticated app routes and parses activeRenders safely', () => {
    const links = personalNavLinks('ko', ko, { blogOpen: true });
    expect(links.map((item) => item.label)).toEqual([
      '비디오',
      '이미지',
      '캠페인',
      'Twing Studio',
      '커뮤니티',
      '요금제',
    ]);
    expect(links.map((item) => item.href)).toEqual([
      '/ko/video',
      '/ko/image',
      '/ko/campaigns',
      '/ko/direct',
      '/ko/blog',
      '/ko/pricing',
    ]);

    const appHeaderHtml = renderToStaticMarkup(<AppHeader locale="ko" dict={ko} rest="/renders" />);
    const positions = ['/ko/video', '/ko/image', '/ko/campaigns', '/ko/direct', '/ko/pricing'].map((href) =>
      appHeaderHtml.indexOf(`href="${href}"`),
    );
    expect(positions.every((pos) => pos > -1)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(appHeaderHtml).toContain('data-nav-results');
    expect(appHeaderHtml).toContain('내 결과물');
    // LocaleToggle stays hidden on small screens in the top utility bar to prevent 390px header overlap.
    expect(appHeaderHtml).toContain('class="hidden md:flex"');

    expect(parseCreatorSession({ signedIn: true, displayName: 'Yagi', activeRenders: 2 })).toEqual({
      signedIn: true,
      displayName: 'Yagi',
      activeRenders: 2,
    });
    expect(parseCreatorSession({ signedIn: true, displayName: 'Yagi', activeRenders: 0 })).toEqual({
      signedIn: true,
      displayName: 'Yagi',
    });
    expect(parseCreatorSession({ signedIn: true, displayName: 'Yagi', activeRenders: -1 })).toEqual({
      signedIn: true,
      displayName: 'Yagi',
    });
    expect(parseCreatorSession({ signedIn: true, displayName: 'Yagi', activeRenders: 1.5 })).toEqual({
      signedIn: true,
      displayName: 'Yagi',
    });
  });
});
