import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { isLoomLabOpen, isLoomPath } from '@/lib/loom/access';
import { buildLoomAstraPrompt, buildLoomSsotPacket, extractRecentTasteRulings, LOOM_BANNED_CUSTOMER_TERMS } from '@/lib/loom/ssot';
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

    expect(bypassConsumerLocale('/loom')).toBe(true);
    expect(bypassConsumerLocale('/loom/video-discovery-bar/frame/A')).toBe(true);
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
    const html = renderToStaticMarkup(<LoomWorkbench meta={study!.meta} />);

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
    expect(html).toContain('/loom/video-discovery-bar/frame/D?state=default');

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
