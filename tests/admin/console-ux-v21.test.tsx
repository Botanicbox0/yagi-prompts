import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AdminQuickSearch } from '@/components/admin/admin-quick-search';
import { AdminCommandPalette } from '@/components/admin/command-palette';
import { CopyIdButton } from '@/components/admin/copy-text-button';
import { AdminTabs, QueueCard } from '@/components/admin/patterns';
import { RenderDetailGallery } from '@/components/admin/render-detail-gallery';
import { adminConsoleEn } from '@/messages/admin-console';

describe('Admin console v2.1 monochrome tokens & shared UX components', () => {
  it('decouples html[data-admin-console] accent to monochrome #09090B while preserving [data-ds-preview-root] pink preview', () => {
    const css = readFileSync(resolve(process.cwd(), 'app/(admin)/workspace.css'), 'utf8');
    expect(css).toContain('html[data-admin-console]');
    expect(css).toContain('--admin-accent: #09090b;');
    expect(css).toContain('--accent: #09090b;');
    expect(css).toContain('html[data-admin-console] [data-ds-preview-root]');
    expect(css).toContain('--accent: #ff58ae;');
    expect(css).toContain('--color-blue: #ff58ae;');
  });

  it('renders unified 1-line AdminQuickSearch with all lookup targets', () => {
    const html = renderToStaticMarkup(
      <AdminQuickSearch
        heading="빠른 검색"
        targetLabel="검색 대상"
        findLabel="찾기"
        targets={[
          { id: 'renders', label: '렌더', action: '/admin/renders', placeholder: '렌더 ID·템플릿 검색' },
          { id: 'payments', label: '결제', action: '/admin/payments', placeholder: '결제 ID 검색' },
          { id: 'users', label: '사용자', action: '/admin/users', placeholder: '사용자 이름·ID 검색' },
          { id: 'prompts', label: '템플릿', action: '/admin/prompts', placeholder: '템플릿 검색' },
          { id: 'inquiries', label: '문의', action: '/admin/inquiries', placeholder: '문의 검색' },
        ]}
      />,
    );
    expect(html).toContain('data-admin-quick-search');
    expect(html).toContain('method="get"');
    expect(html).toContain('action="/admin/renders"');
    for (const id of ['renders', 'payments', 'users', 'prompts', 'inquiries']) {
      expect(html).toContain(`data-quick-target="${id}"`);
    }
    expect(html).toContain('class="admin-btn"');
    expect(html).not.toContain('admin-btn-primary');
  });

  it('renders RenderDetailGallery fullscreen slide viewer for both 1-shot and 10-shot image results', () => {
    const labels = {
      inputTitle: '입력 사진',
      templateOriginalTitle: '템플릿 원본',
      outputTitle: '생성 결과',
      openOriginal: '원본 보기',
      openResult: '열기',
      downloadResult: '다운로드',
      noTemplatePreview: '없음',
      noInput: '입력 없음',
      openFullscreenSlides: '전체화면 슬라이드 ({count}장)',
      openFullscreenCompare: '전체화면 비교',
      previousSlide: '이전',
      nextSlide: '다음',
      closeLightbox: '닫기',
      lightboxModeCompare: '비교',
      lightboxModeSingle: '단독',
      lightboxDownload: '저장',
      lightboxShotLabel: '{n}번 컷',
      lightboxKeyboardHint: '좌우 화살표로 이동',
    };

    const singleHtml = renderToStaticMarkup(
      <RenderDetailGallery
        templateTitle="브라이덜 에디토리얼"
        inputUrl="/api/admin/renders/r1/media?kind=input"
        templatePosterUrl="/api/admin/media/prompt%3Ap1%3Aposter"
        frames={[
          {
            frame: 1,
            label: '생성 결과',
            viewUrl: '/api/admin/renders/r1/media?kind=result',
            downloadUrl: '/api/admin/renders/r1/media?kind=result&download=1',
          },
        ]}
        labels={labels}
      />,
    );
    expect(singleHtml).toContain('data-render-open-lightbox');
    expect(singleHtml).toContain('전체화면 비교');
    expect(singleHtml).toContain('/api/admin/renders/r1/media?kind=result');

    const tenFrames = Array.from({ length: 10 }, (_, idx) => ({
      frame: idx + 1,
      label: `컷 ${idx + 1} / 10`,
      viewUrl: `/api/admin/renders/r10/media?kind=result&frame=${idx + 1}`,
      downloadUrl: `/api/admin/renders/r10/media?kind=result&frame=${idx + 1}&download=1`,
    }));
    const multiHtml = renderToStaticMarkup(
      <RenderDetailGallery
        templateTitle="퍼 나이트 아웃"
        inputUrl="/api/admin/renders/r10/media?kind=input"
        templatePosterUrl="/api/admin/media/prompt%3Ap10%3Aposter"
        frames={tenFrames}
        labels={labels}
      />,
    );
    expect(multiHtml).toContain('data-render-open-lightbox');
    expect(multiHtml).toContain('전체화면 슬라이드 (10장)');
    expect(multiHtml).toContain('admin-render-set-grid');
    expect(multiHtml).toContain('/api/admin/renders/r10/media?kind=result&amp;frame=10');
  });

  it('renders AdminCommandPalette combobox/listbox ARIA semantics without raw HTTP badges and filters gated routes', () => {
    const html = renderToStaticMarkup(
      <AdminCommandPalette
        routes={[
          { id: 'nav-home', label: 'Queue', group: 'Operations', href: '/admin', shortcut: 'g h' },
          { id: 'nav-promptsQc', label: 'Template QC', group: 'Catalog', href: '/admin/prompts/qc', shortcut: 'g q' },
        ]}
        targets={[
          { id: 'renders', label: 'Render board', action: '/admin/renders', placeholder: 'Render ID' },
        ]}
        copy={adminConsoleEn.commandPalette}
      />,
    );
    expect(html).toContain('role="combobox"');
    expect(html).toContain('role="listbox"');
    expect(html).toContain('role="group"');
    expect(html).toContain('role="presentation"');
    expect(html).toContain('role="option"');
    expect(html).toContain(`aria-label="${adminConsoleEn.commandPalette.shortcutsHeading}"`);
    expect(html).toContain('/admin/prompts/qc');
    expect(html).not.toContain('/admin/brand-rooms');
    expect(html).not.toContain('>GET<');
  });

  it('renders CopyIdButton, zero-collapse QueueCard, and AdminTabs v2.2 primitives', () => {
    const uuid = '891cbe18-c4e6-4412-a0a1-59f95d3c723b';
    const copyHtml = renderToStaticMarkup(
      <CopyIdButton value={uuid} copyLabel="Copy full ID" copiedLabel="Copied" href={`/admin/renders/${uuid}`} />,
    );
    expect(copyHtml).toContain(`data-copy-id="${uuid}"`);
    expect(copyHtml).toContain('891cbe18');
    expect(copyHtml).toContain('Copy full ID');

    const queueHtml = renderToStaticMarkup(
      <QueueCard
        title="Queues"
        locale="en"
        collapseZero
        rows={[
          { key: 'open', label: 'Open item', href: '/admin/inquiries', count: 2 },
          { key: 'clear', label: 'Clear item', href: '/admin/risk', count: 0 },
        ]}
        labels={{ clear: 'None', unknown: 'Unknown', unknownHint: '', showZero: 'Show {count} clear' }}
      />,
    );
    expect(queueHtml).toContain('data-queue-zero-collapse');
    expect(queueHtml).toContain('admin-queue-zero-toggle');
    expect(queueHtml).toContain('Show 1 clear');

    const tabsHtml = renderToStaticMarkup(
      <AdminTabs
        label="Environment"
        items={[
          { key: 'test', label: 'Test', href: '/admin/subscriptions?environment=test', current: true },
          { key: 'live', label: 'Live', href: '/admin/subscriptions?environment=live', current: false },
        ]}
      />,
    );
    expect(tabsHtml).toContain('data-admin-tabs');
    expect(tabsHtml).toContain('aria-current="page"');
  });
});
