import { NextRequest } from 'next/server';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GET as getLoomApi, POST as postLoomApi } from '@/app/api/loom/route';
import { SCREEN_ATLAS } from '@/lib/design/screen-atlas';
import { ATLAS_FIG_LOOM_PAGE, getAtlasFigPages } from '@/lib/design/screen-atlas-fig-layout';
import { isLoomApiPath, isLoomLabOpen, isLoomLocalStudioAllowed, isLoomPath } from '@/lib/loom/access';
import { buildLoomAstraPrompt, buildLoomSsotPacket, extractRecentTasteRulings, LOOM_BANNED_CUSTOMER_TERMS } from '@/lib/loom/ssot';
import { formatLoomDecisionBrief, formatLoomSelectionSummary, resolveLoomPicks } from '@/lib/loom/types';
import { bypassConsumerLocale } from '@/lib/routing/surfaces';
import { getLoomStudy, listLoomStudies } from '@/components/loom/registry';
import { LoomWorkbench } from '@/components/loom/workbench';

describe('TWINGS LOOM access & routing fence', () => {
  it('matches /loom and /loom/* paths and bypasses consumer locale redirects', () => {
    expect(isLoomPath('/loom')).toBe(true);
    expect(isLoomPath('/loom/video-discovery-bar')).toBe(true);
    expect(isLoomPath('/loom/video-discovery-bar/frame/D')).toBe(true);
    expect(isLoomPath('/ko/loom')).toBe(false);
    expect(isLoomPath('/looms')).toBe(false);

    expect(isLoomApiPath('/api/loom')).toBe(true);
    expect(isLoomApiPath('/api/loom/health')).toBe(true);
    expect(isLoomApiPath('/api/looms')).toBe(false);

    expect(bypassConsumerLocale('/loom')).toBe(true);
    expect(bypassConsumerLocale('/loom/video-discovery-bar/frame/A')).toBe(true);
    expect(bypassConsumerLocale('/api/loom')).toBe(true);
  });

  it('hard-closes in Vercel production and opens in local dev or Vercel preview', () => {
    expect(isLoomLabOpen({ NODE_ENV: 'production', VERCEL_ENV: 'production', PLAYBOOK_MODE: 'cloud' })).toBe(false);
    expect(isLoomLabOpen({ NODE_ENV: 'production', VERCEL_ENV: 'production', PLAYBOOK_MODE: 'local' })).toBe(false);
    expect(isLoomLabOpen({ NODE_ENV: 'development', TWINGS_LOOM: 'off' })).toBe(false);

    expect(isLoomLabOpen({ NODE_ENV: 'development' })).toBe(true);
    expect(isLoomLabOpen({ NODE_ENV: 'production', PLAYBOOK_MODE: 'local' })).toBe(true);
    expect(isLoomLabOpen({ NODE_ENV: 'production', VERCEL_ENV: 'preview', PLAYBOOK_MODE: 'cloud' })).toBe(true);
    expect(isLoomLabOpen({ NODE_ENV: 'production', VERCEL_ENV: 'production', TWINGS_LOOM: 'on' })).toBe(true);
  });

  it('restricts local desktop studio actions strictly to local loopback (never Vercel production or preview)', async () => {
    expect(isLoomLocalStudioAllowed({ NODE_ENV: 'development' }, '127.0.0.1:3300')).toBe(true);
    expect(isLoomLocalStudioAllowed({ NODE_ENV: 'development' }, 'localhost:3000')).toBe(true);
    expect(isLoomLocalStudioAllowed({ NODE_ENV: 'development' }, 'twings.app')).toBe(false);
    expect(isLoomLocalStudioAllowed({ NODE_ENV: 'production', VERCEL_ENV: 'preview' }, 'localhost:3000')).toBe(false);
    expect(isLoomLocalStudioAllowed({ NODE_ENV: 'production', VERCEL_ENV: 'production' }, 'localhost:3000')).toBe(false);
    expect(isLoomLocalStudioAllowed({ NODE_ENV: 'development', VERCEL: '1' }, 'localhost:3000')).toBe(false);

    const remoteGet = await getLoomApi(
      new NextRequest('https://twings.app/api/loom', { headers: { host: 'twings.app' } }),
    );
    expect(remoteGet.status).toBe(404);
    expect(remoteGet.headers.get('cache-control')).toBe('private, no-store');

    const remotePost = await postLoomApi(
      new NextRequest('https://twings.app/api/loom', {
        method: 'POST',
        headers: { host: 'twings.app', origin: 'https://twings.app' },
        body: JSON.stringify({ action: 'export-html' }),
      }),
    );
    expect(remotePost.status).toBe(404);

    const localGet = await getLoomApi(
      new NextRequest('http://127.0.0.1:3300/api/loom', { headers: { host: '127.0.0.1:3300' } }),
    );
    expect(localGet.status).toBe(200);
    const json = (await localGet.json()) as { ok?: boolean; localStudio?: boolean; screens?: unknown[] };
    expect(json.ok).toBe(true);
    expect(json.localStudio).toBe(true);
    expect(Array.isArray(json.screens) && json.screens.length).toBeGreaterThan(50);
  });
});

describe('TWINGS LOOM SSOT packet & Astra 6.3 prompt compiler', () => {
  const sampleTaste = [
    '| 날짜 | 화면 | 판단 | 대표 원문 | 적용 규칙 | 근거 |',
    '| --- | --- | --- | --- | --- | --- |',
    '| 2026-12-13 | 템플릿 목록 | 결정 | 초수 대신 카테고리 | 세그먼트 트랙 | lib/prompts/facets.ts |',
    '| 2026-12-15 | 개인 로그인 헤더 | 결정 | 개인 브랜드 숨김 | SiteNav + AppHeader | components/nav/site-nav.tsx |',
  ].join('\n');

  it('extracts recent dated rows from TASTE.md and compiles a grounded Astra 6.3 prompt', () => {
    expect(extractRecentTasteRulings(sampleTaste)).toHaveLength(2);
    const packet = buildLoomSsotPacket({
      screenId: 'consumer-video-catalog',
      brief: '6개 카테고리 탐색 감도를 끌어올린 4시안',
      tasteMarkdown: sampleTaste,
      targetSource: 'export default function VideoTemplatesPage() {}',
    });
    expect(packet.theme).toBe('light');
    expect(packet.entry.samplePath).toBe('/ko/video');

    const prompt = buildLoomAstraPrompt({
      studySlug: 'video-discovery-bar',
      variantFileRel: 'components/loom/studies/video-discovery-bar/variant-d.tsx',
      fixtureFileRel: 'components/loom/studies/video-discovery-bar/fixture.ts',
      packet,
    });
    expect(prompt).toContain('consumer-video-catalog');
    expect(prompt).toContain('STUDY_FIXTURE');
    expect(prompt).toContain('components/loom/studies/video-discovery-bar/variant-d.tsx');
    expect(prompt).toContain('2026-12-15');
    for (const banned of LOOM_BANNED_CUSTOMER_TERMS) {
      expect(prompt).toContain(banned);
    }
  });
});

describe('TWINGS LOOM workbench & starter study', () => {
  it('registers the starter video-discovery-bar study and renders all 4 variant slots including GPT Astra 6.3', () => {
    const studies = listLoomStudies();
    expect(studies.some((s) => s.slug === 'video-discovery-bar')).toBe(true);

    const study = getLoomStudy('video-discovery-bar');
    expect(study).not.toBeNull();
    const html = renderToStaticMarkup(<LoomWorkbench meta={study!.meta} localStudio />);

    expect(html).toContain('data-loom-workbench="video-discovery-bar"');
    expect(html).toContain('data-loom-mode="grid"');
    expect(html).toContain('data-loom-mode="split"');
    expect(html).toContain('data-loom-mode="single"');
    expect(html).toContain('data-loom-viewport="desktop"');
    expect(html).toContain('data-loom-viewport="mobile"');
    expect(html).toContain('data-loom-variant-card="A"');
    expect(html).toContain('data-loom-variant-card="B"');
    expect(html).toContain('data-loom-variant-card="C"');
    expect(html).toContain('data-loom-variant-card="D"');
    expect(html).toContain('GPT Astra 6.3');
    expect(html).toContain('data-loom-copy-decision');
    expect(html).toContain('data-loom-pick-desktop');
    expect(html).toContain('data-loom-pick-mobile');
    expect(html).toContain('data-loom-workbench-fig');
    expect(html).toContain('data-loom-workbench-html');
    expect(html).toContain('data-loom-reroll-astra');
    expect(html).toContain('/loom/video-discovery-bar/frame/D?state=default');

    expect(ATLAS_FIG_LOOM_PAGE.pageKey).toBe('loom-lab');
    expect(ATLAS_FIG_LOOM_PAGE.prefix).toBe('🧪 07 ·');
    expect(getAtlasFigPages(SCREEN_ATLAS)).toHaveLength(5);

    // Dual Desktop / Mobile pick resolution & brief formatting
    expect(resolveLoomPicks({ selectedVariant: 'A' })).toEqual({ desktop: 'A', mobile: 'A' });
    expect(resolveLoomPicks({ selectedVariant: 'C', selectedDesktopVariant: 'C', selectedMobileVariant: 'D' })).toEqual({
      desktop: 'C',
      mobile: 'D',
    });
    expect(formatLoomSelectionSummary('C', 'C')).toBe('C안 확정');
    expect(formatLoomSelectionSummary('C', 'D')).toBe('Desktop C · Mobile D 확정');
    expect(
      formatLoomDecisionBrief({
        slug: 'video-discovery-bar',
        targetFile: 'app/(marketing)/[locale]/video/page.tsx',
        desktop: 'C',
        mobile: 'D',
        note: '데스크탑 레일 + 모바일 스트립',
      }),
    ).toBe('[LOOM 확정] study=video-discovery-bar desktop=C mobile=D target=app/(marketing)/[locale]/video/page.tsx note="데스크탑 레일 + 모바일 스트립"');
    expect(
      formatLoomDecisionBrief({
        slug: 'video-discovery-bar',
        targetFile: 'app/(marketing)/[locale]/video/page.tsx',
        desktop: 'A',
        mobile: 'A',
      }),
    ).toBe('[LOOM 확정] study=video-discovery-bar pick=A target=app/(marketing)/[locale]/video/page.tsx');

    // Every starter variant renders cleanly in SSR with default and empty states
    for (const id of ['A', 'B', 'C', 'D'] as const) {
      const Variant = study!.components[id];
      const defaultHtml = renderToStaticMarkup(<Variant state="default" />);
      const emptyHtml = renderToStaticMarkup(<Variant state="empty" />);
      expect(defaultHtml).toContain('영상 템플릿');
      expect(emptyHtml).toContain('영상 템플릿');
    }
  });
});
