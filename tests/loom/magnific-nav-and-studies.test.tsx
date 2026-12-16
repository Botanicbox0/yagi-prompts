import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  usePathname: () => '/ko',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { AppHeader } from '@/components/app/app-header';
import { CreatorHero } from '@/components/audience/creator-home';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { CampaignHeroShowcase } from '@/components/campaigns/creator-campaign-hub';
import { LoomCommandCenter } from '@/components/loom/command-center';
import { LOOM_STUDIES, listLoomStudies } from '@/components/loom/registry';
import { LoomWorkbench } from '@/components/loom/workbench';
import { SiteNav } from '@/components/nav/site-nav';
import { DEFAULT_HERO_EVIDENCE } from '@/lib/content/slots';
import { SCREEN_ATLAS } from '@/lib/design/screen-atlas';
import { saveLoomStudyNote, setLoomStudyStatus } from '@/lib/loom/pick-store';
import type { LoomReviewsStoreData } from '@/lib/loom/reviews';
import { LOOM_VARIANT_IDS } from '@/lib/loom/types';
import { campaignHubKo } from '@/messages/campaign-hub';
import { ko } from '@/messages/ko';

const FORBIDDEN_PATTERN =
  /\{\{\s*(?:selfie|face)\s*\}\}|\b(?:RECIPE\s+V2|STAGE\s+01|PLAYBOOK_MODE|nhokkikjkzjalxqsbzuk|Morphic|Slack)\b|슬랙|#(?:ED1E1E|FAD204|3875C5|3063A7|0033FF)\b/i;

describe('Magnific-inspired SiteNav, AppHeader & TwingsLogo', () => {
  it('supports TwingsLogo size=20 lockup with crisp 24px mark and 19px wordmark', () => {
    const html = renderToStaticMarkup(<TwingsLogo size={20} />);
    expect(html).toContain('data-twings-logo');
    expect(html).toContain('h-[24px]');
    expect(html).toContain('h-[19px]');
  });

  it('places left-aligned primary nav links right of logo with studio dot and keeps audience switch on the right in SiteNav', () => {
    const html = renderToStaticMarkup(
      <SiteNav
        locale="ko"
        labels={{
          brand: 'TWINGS',
          signIn: '로그인',
          menu: '메뉴',
          close: '닫기',
          primary: '주 메뉴',
          skipToContent: '본문 바로가기',
        }}
        links={[
          { href: '/ko/video', label: '비디오' },
          { href: '/ko/image', label: '이미지' },
          { href: '/ko/campaigns', label: '캠페인' },
          { href: '/ko/direct', label: 'Twing Studio' },
          { href: '/ko/blog', label: '커뮤니티' },
          { href: '/ko/pricing', label: '요금제' },
        ]}
        signInNext="/ko"
        localeToggle={<span>EN | KO</span>}
        audience="creator"
        modes={[
          { id: 'creator', href: '/ko', label: '개인' },
          { id: 'brand', href: '/ko/brands', label: '브랜드' },
        ]}
        audienceLabel="서비스 전환"
        accountLabels={{
          signIn: '로그인',
          profile: '내 프로필',
          selfie: '내 얼굴',
          renders: '내 결과물',
          campaigns: '참여 캠페인',
          signOut: '로그아웃',
          menu: '메뉴',
          fallbackName: '회원님',
        }}
      />,
    );

    expect(html).toContain('data-twings-logo');
    expect(html).toContain('h-[24px]');
    expect(html).toContain('data-nav-studio-dot');
    expect(html).toContain('data-audience-switch');
    expect(html).toMatch(/<a[^>]*data-audience="creator"[^>]*>개인<\/a>/);
    expect(html).toMatch(/<a[^>]*data-audience="brand"[^>]*>브랜드<\/a>/);
    // Primary links appear BEFORE data-audience-switch in DOM order (Magnific left-nav cluster)
    expect(html.indexOf('href="/ko/video"')).toBeLessThan(html.indexOf('data-audience-switch'));
    expect(html).not.toMatch(FORBIDDEN_PATTERN);
  });

  it('matches Magnific left-nav layout in AppHeader and still hides audience switch when signed in', () => {
    const anonHtml = renderToStaticMarkup(<AppHeader locale="ko" dict={ko} rest="/renders" />);
    expect(anonHtml).toContain('data-twings-logo');
    expect(anonHtml).toContain('h-[24px]');
    expect(anonHtml).toContain('data-nav-studio-dot');
    expect(anonHtml).toContain('data-audience-switch');
    expect(anonHtml.indexOf('href="/ko/video"')).toBeLessThan(anonHtml.indexOf('data-audience-switch'));

    const signedHtml = renderToStaticMarkup(<AppHeader locale="ko" dict={ko} rest="/renders" signedIn />);
    expect(signedHtml).not.toContain('data-audience-switch');
    expect(signedHtml).toContain('data-nav-studio-dot');
  });
});

describe('TWINGS LOOM completed-study separation, autosave persistence, and new 4-variant studies', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('registers twings-header-hero and creator-campaigns-showcase as confirmed Variant A studies with 4 clean variants each', () => {
    const studies = listLoomStudies();
    expect(studies.length).toBeGreaterThanOrEqual(7);

    const headerStudy = LOOM_STUDIES['twings-header-hero'];
    const campaignStudy = LOOM_STUDIES['creator-campaigns-showcase'];
    expect(headerStudy?.meta.status).toBe('selected');
    expect(headerStudy?.meta.selectedVariant).toBe('A');
    expect(campaignStudy?.meta.status).toBe('selected');
    expect(campaignStudy?.meta.selectedVariant).toBe('A');

    for (const id of LOOM_VARIANT_IDS) {
      for (const st of headerStudy!.meta.states) {
        const html = renderToStaticMarkup(createElement(headerStudy!.components[id], { state: st.id }));
        expect(html).toContain('다음 장면의 주인공은 나.');
        expect(html).toContain('고품질 AI 콘텐츠 제작이 쉬워집니다.');
        expect(html).not.toMatch(/택배\s*배송|스튜디오\s*촬영\s*0회|배송\s*대기\s*0일/);
        expect(html).not.toMatch(FORBIDDEN_PATTERN);
      }
      for (const st of campaignStudy!.meta.states) {
        const html = renderToStaticMarkup(createElement(campaignStudy!.components[id], { state: st.id }));
        expect(html).toContain('사진');
        expect(html).toContain('/reel/campaigns/yunseol-face-ref.jpg');
        expect(html).not.toMatch(/택배\s*배송|스튜디오\s*촬영\s*0회|배송·촬영\s*없음|배송\s*0일/);
        expect(html).not.toMatch(FORBIDDEN_PATTERN);
      }
    }
  });

  it('separates active reviewing studies from completed archived studies in LoomCommandCenter', () => {
    const studies = listLoomStudies();
    const reviewsStore: LoomReviewsStoreData = {
      schema: 'twings.loom.reviews.v1',
      updatedAt: '2026-12-16T07:00:00.000Z',
      screens: {
        'consumer-home': {
          verdict: 'needs_edit',
          note: '',
          updatedAt: '2026-12-16T07:00:00.000Z',
          pins: [
            {
              id: 'pin-home-1',
              author: '대표',
              text: '다음 장면의 주인공은 나. 한 줄 타이틀',
              selector: 'h1',
              elementText: '다음 장면의 주인공은 나.',
              tagName: 'h1',
              xPercent: 25,
              yPercent: 30,
              viewport: 'desktop',
              resolved: false,
              createdAt: '2026-12-16T07:00:00.000Z',
            },
          ],
        },
      },
    };

    const activeStudies = studies.filter((s) => s.status === 'reviewing');
    const completedStudies = studies.filter((s) => s.status === 'selected');
    expect(activeStudies.length).toBeGreaterThanOrEqual(4);
    expect(completedStudies.length).toBeGreaterThanOrEqual(7);

    // Live registry defaults to the active reviewing bucket and separates completed studies into archive
    const activeHtml = renderToStaticMarkup(
      <LoomCommandCenter
        studies={studies}
        screens={SCREEN_ATLAS}
        initialReviewsStore={reviewsStore}
        localStudio
      />,
    );
    expect(activeHtml).toContain('data-loom-study-bucket');
    expect(activeHtml).toContain(`진행 중 (${activeStudies.length})`);
    expect(activeHtml).toContain(`완료 · 반영됨 (${completedStudies.length})`);
    expect(activeHtml).toContain('data-loom-open-pins-banner');
    expect(activeHtml).toContain('data-loom-study-card="pricing-subscription-conversion"');
    expect(activeHtml).toContain('data-loom-study-card="auth-and-first-selfie-onboarding"');
    expect(activeHtml).toContain('data-loom-study-card="render-result-and-iterate-loop"');
    expect(activeHtml).toContain('data-loom-study-card="home-below-fold-and-community"');
    expect(activeHtml).not.toContain('data-loom-study-card="video-discovery-bar"');
    expect(activeHtml).not.toContain('data-loom-study-card="twings-header-hero"');

    const workbenchHtml = renderToStaticMarkup(
      <LoomWorkbench meta={LOOM_STUDIES['twings-header-hero']!.meta} localStudio />,
    );
    expect(workbenchHtml).toContain('data-loom-workbench-status');
    expect(workbenchHtml).toContain('완료됨 · 다시 검토');
  });

  it('registers all 4 pre-launch Day-1 UX/design studies with clean v2.4 tokens and <= 1 solid pink CTA per view', () => {
    const prelaunchSlugs = [
      'pricing-subscription-conversion',
      'auth-and-first-selfie-onboarding',
      'render-result-and-iterate-loop',
      'home-below-fold-and-community',
    ] as const;

    const emojiOrCircled = /[⚡🔇🔒🎛🔓✦✨🔥🚀①②③④⑤—]|#71717A/i;

    for (const slug of prelaunchSlugs) {
      const entry = LOOM_STUDIES[slug];
      expect(entry).toBeDefined();
      expect(entry!.meta.status).toBe('reviewing');
      expect(entry!.meta.variants).toHaveLength(4);
      expect(entry!.meta.states).toHaveLength(3);

      for (const id of LOOM_VARIANT_IDS) {
        for (const st of entry!.meta.states) {
          const html = renderToStaticMarkup(createElement(entry!.components[id], { state: st.id }));
          expect(html.length).toBeGreaterThan(250);
          expect(html).not.toMatch(FORBIDDEN_PATTERN);
          expect(html).not.toMatch(emojiOrCircled);
          const solidPinkMatches = html.match(/bg-\[#FF58AE\]/gi) ?? [];
          expect(solidPinkMatches.length).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('renders promoted Magnific Obsidian CreatorHero and authentic Yunseol CampaignHeroShowcase cleanly', () => {
    const heroHtml = renderToStaticMarkup(
      <CreatorHero dict={ko} locale="ko" evidence={DEFAULT_HERO_EVIDENCE} />,
    );
    expect(heroHtml).toContain('다음 장면의 주인공은 나.');
    expect(heroHtml).toContain('고품질 AI 콘텐츠 제작이 쉬워집니다.');
    expect(heroHtml).toContain('data-creator-hero-stage');
    expect(heroHtml).toContain('data-hero-capability-rail');
    expect(heroHtml).toContain('data-hero-evidence');
    expect(heroHtml).toContain('data-hero-video');
    expect(heroHtml.indexOf('data-hero-evidence')).toBeLessThan(heroHtml.indexOf('data-hero-video'));
    expect(heroHtml).not.toContain('SEEDANCE 2.5');
    expect(heroHtml).not.toMatch(FORBIDDEN_PATTERN);

    const showcaseHtml = renderToStaticMarkup(
      <CampaignHeroShowcase locale="ko" copy={campaignHubKo} />,
    );
    expect(showcaseHtml).toContain('/reel/campaigns/yunseol-face-ref.jpg');
    expect(showcaseHtml).toContain('/reel/campaigns/yagi-lipgloss-ref.jpg');
    expect(showcaseHtml).toContain('음악 홍보 캠페인');
    expect(campaignHubKo.showcase.music.title).toContain('사쿠란보 음악 홍보 캠페인');
    expect(showcaseHtml).toContain('/account?tab=settings#campaign-notifications');
    expect(showcaseHtml).toContain('새 캠페인 오픈 알림 받기');
    expect(showcaseHtml).not.toMatch(/택배\s*배송|스튜디오\s*촬영\s*0회|배송\s*없이|—/);
    expect(showcaseHtml).not.toMatch(FORBIDDEN_PATTERN);
  });

  it('persists standalone study notes without picking a variant and toggles reviewing/selected status', () => {
    const dir = mkdtempSync(join(os.tmpdir(), 'twings-loom-autosave-'));
    tempDirs.push(dir);
    const metaDir = join(dir, 'components', 'loom', 'studies', 'demo-study');
    mkdirSync(metaDir, { recursive: true });
    const metaPath = join(metaDir, 'meta.ts');
    writeFileSync(
      metaPath,
      [
        'export const STUDY_META = {',
        "  slug: 'demo-study',",
        "  title: 'Demo',",
        "  createdAt: '2026-12-16',",
        "  status: 'reviewing',",
        '};',
        '',
      ].join('\n'),
      'utf8',
    );

    const saved = saveLoomStudyNote({
      rootDir: dir,
      slug: 'demo-study',
      note: '확정 전에도 코멘트가 즉시 저장되어야 합니다',
      referenceImages: ['docs/design/loom-refs/shot-1.png'],
    });
    expect(saved.note).toBe('확정 전에도 코멘트가 즉시 저장되어야 합니다');
    expect(saved.referenceImages).toEqual(['docs/design/loom-refs/shot-1.png']);

    const afterNote = readFileSync(metaPath, 'utf8');
    expect(afterNote).toContain("status: 'reviewing'");
    expect(afterNote).toContain('확정 전에도 코멘트가 즉시 저장되어야 합니다');
    expect(afterNote).toContain('docs/design/loom-refs/shot-1.png');

    setLoomStudyStatus({ rootDir: dir, slug: 'demo-study', status: 'selected' });
    expect(readFileSync(metaPath, 'utf8')).toContain("status: 'selected'");

    setLoomStudyStatus({ rootDir: dir, slug: 'demo-study', status: 'reviewing' });
    expect(readFileSync(metaPath, 'utf8')).toContain("status: 'reviewing'");
  });
});
