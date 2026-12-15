import { NextRequest } from 'next/server';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  viewer: { userId: null as string | null, tier: 'anon' as const, email: null, isAdmin: false, locale: 'ko' as const },
  sql: null as unknown,
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/creators/workspace/posts/new',
}));
vi.mock('@/lib/auth/viewer', () => ({
  getViewer: async () => mocks.viewer,
}));
vi.mock('@/lib/db/connect', () => ({
  getSqlRunner: async () => mocks.sql,
}));

import { PostAccessProvider } from '@/components/posts/post-access-context';
import { PostAiDock } from '@/components/posts/post-ai-dock';
import { PostBlocks } from '@/components/posts/post-blocks';
import { PostEditor, resolveDefaultVideoWorkForPrompt } from '@/components/posts/post-editor';
import { promptLabels } from '@/components/prompts/labels';
import { POST as postCopilot } from '@/app/api/makers/posts/copilot/route';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { sanitizeMakerPostPatch } from '@/lib/makers/post-ai-contract';
import { applyMakerPostPatchBlocks, insertOrReplaceSlashBlock } from '@/lib/posts/editor-helpers';

describe('Community hub closed template notice, PostEditor slash/dropzone/AI-MCP dock & copilot route', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    mocks.viewer.userId = null;
  });

  it('renders neutral closed-template notice with zero CTA when template slug is absent', () => {
    const dict = getDictionary('ko');
    const html = renderToStaticMarkup(
      <PostAccessProvider accessEndpoint={null}>
        <PostBlocks
          blocks={[{ type: 'template', slug: 'paused-qc-template' }]}
          works={{}}
          templatesBySlug={new Map()}
          locale="ko"
          promptLabels={promptLabels(dict)}
          blogCopy={dict.makerBlog}
          recipeCopy={dict.makerRecipe}
          signinHref="/auth/signin"
        />
      </PostAccessProvider>,
    );

    expect(html).toContain('data-maker-blog-template-closed="paused-qc-template"');
    expect(html).toContain(dict.makerBlog.templateUnavailableNotice);
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('data-maker-blog-make-cta');
  });

  it('renders Notion/Higgsfield PostEditor canvas with top-bar MCP trigger, prompt code-box, collapsed template builder, and no bottom AI dock', () => {
    const dict = getDictionary('ko');
    const editorHtml = renderToStaticMarkup(
      <PostEditor
        locale="ko"
        handle="atelier_yagi"
        publicProfile
        worksAvailable
        selfPublishEnabled
        initialPost={{
          id: 'post-1',
          slug: 'first-note',
          status: 'draft',
          title: 'First note',
          summary: 'Clean summary',
          coverWorkId: null,
          blocks: [
            { type: 'media', workId: 'wrk_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
            { type: 'prompt', kind: 'video', title: 'Shot 01', prompt: 'Handheld 35mm portrait in soft window light.', public: true },
          ],
          publishedAt: null,
          hiddenReason: null,
          blockCount: 2,
          createdAt: '2026-12-15T00:00:00.000Z',
          updatedAt: '2026-12-15T00:00:00.000Z',
        }}
        works={[
          {
            id: 'wrk_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            kind: 'image',
            mime: 'image/jpeg',
            width: 1080,
            height: 1350,
            title: 'Lookbook cut',
            caption: null,
            linkUrl: null,
            position: 0,
            portfolioVisible: true,
          },
          {
            id: 'wrk_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
            kind: 'video',
            mime: 'video/mp4',
            width: 1920,
            height: 1080,
            title: 'Shot 01 video',
            caption: null,
            linkUrl: null,
            position: 1,
            portfolioVisible: false,
          },
        ]}
        importableTemplates={[]}
        publishedTemplates={[]}
        promptLabels={promptLabels(dict)}
        blogCopy={dict.makerBlog}
        recipeCopy={dict.makerRecipe}
        connectCopy={dict.creatorProgram.connect}
        mcpEndpoint="https://twings.app/api/mcp"
        backHref="/creators/workspace"
      />,
    );

    expect(editorHtml).toContain('data-post-cover-dropzone');
    expect(editorHtml).not.toContain('data-post-cover-select');
    expect(editorHtml.indexOf('data-post-title-input')).toBeLessThan(editorHtml.indexOf('data-post-summary-input'));
    expect(editorHtml.indexOf('data-post-summary-input')).toBeLessThan(editorHtml.indexOf('data-post-cover-dropzone'));
    expect(editorHtml.indexOf('data-post-attachment')).toBeGreaterThan(editorHtml.indexOf('data-post-block-list'));
    expect(editorHtml.match(/data-variant="magic"/g)).toHaveLength(1);
    expect(editorHtml).toContain('data-post-slash-trigger');
    expect(editorHtml).toContain('data-post-mcp-trigger');
    expect(editorHtml).toContain('data-post-top-toolbar');
    expect(editorHtml).toContain('data-post-ai-dock');
    expect(editorHtml).toContain('data-dock-open="true"');
    expect(editorHtml).toContain('data-post-prompt-codebox="1"');
    expect(editorHtml).toContain('data-post-make-builder-toggle="1"');
    // P1-6: template builder stays collapsed by default rather than repeating expanded 4-column forms.
    expect(editorHtml).not.toContain('data-post-make-builder="1"');

    // Nearest preceding video work is selected automatically for each prompt block.
    const demoVideoWorks = [
      { id: 'wrk_11111111111111111111111111111111', kind: 'video' as const, mime: 'video/mp4' as const, width: 1920, height: 1080, title: null, caption: null, linkUrl: null, position: 0 },
      { id: 'wrk_22222222222222222222222222222222', kind: 'video' as const, mime: 'video/mp4' as const, width: 1920, height: 1080, title: null, caption: null, linkUrl: null, position: 1 },
    ];
    const resolvedWork = resolveDefaultVideoWorkForPrompt(
      [
        { type: 'media', workId: 'wrk_11111111111111111111111111111111' },
        { type: 'prompt', kind: 'video', title: 'First', prompt: 'Shot 1 prompt', public: true },
        { type: 'media', workId: 'wrk_22222222222222222222222222222222' },
        { type: 'prompt', kind: 'video', title: 'Second', prompt: 'Shot 2 prompt', public: true },
      ],
      3,
      '',
      new Map(demoVideoWorks.map((w) => [w.id, w])),
      demoVideoWorks,
    );
    expect(resolvedWork).toBe('wrk_22222222222222222222222222222222');

    // Isolated PostAiDock component still renders cleanly if imported directly.
    const dockHtml = renderToStaticMarkup(
      <PostAiDock
        locale="ko"
        blogCopy={dict.makerBlog}
        draft={{ title: '', summary: '', coverWorkId: null, blocksCount: 0, blocks: [] }}
        works={[]}
        templates={[{ slug: 'neon-rain', title: 'Neon Rain' }]}
        canUndo
        onApplyPatch={vi.fn()}
        onUndoPatch={vi.fn()}
      />,
    );
    expect(dockHtml).toContain('data-post-ai-dock');
    expect(dockHtml).toContain('data-open="true"');
    expect(dockHtml).toContain('data-post-ai-undo');
    expect(dockHtml).toContain(dict.makerBlog.aiDockUndo);
  });

  it('appends AI patch blocks onto existing drafts without overwriting author work unless mode=replace', () => {
    const existing = [{ type: 'heading' as const, text: 'Author intro' }];
    const added = [{ type: 'template' as const, slug: 'neon-rain' }];

    const appended = applyMakerPostPatchBlocks(existing, added, 'append');
    expect(appended.blocks).toHaveLength(2);
    expect(appended.blocks[0]).toEqual(existing[0]);
    expect(appended.blocks[1]).toEqual(added[0]);
    expect(appended.nextIndex).toBe(1);

    const replaced = applyMakerPostPatchBlocks(existing, added, 'replace');
    expect(replaced.blocks).toEqual(added);
    expect(replaced.nextIndex).toBe(0);
  });

  it('replaces a lone slash text block in-place when picking a block command', () => {
    const first = insertOrReplaceSlashBlock(
      [
        { type: 'heading', text: 'Intro' },
        { type: 'text', text: '/' },
      ],
      1,
      'prompt',
      {},
    );
    expect(first.changed).toBe(true);
    expect(first.nextIndex).toBe(1);
    expect(first.blocks).toHaveLength(2);
    expect(first.blocks[1]?.type).toBe('prompt');

    const appended = insertOrReplaceSlashBlock(
      [{ type: 'text', text: 'Keep this sentence.' }],
      0,
      'heading',
      {},
    );
    expect(appended.changed).toBe(true);
    expect(appended.nextIndex).toBe(1);
    expect(appended.blocks).toHaveLength(2);
    expect(appended.blocks[0]).toEqual({ type: 'text', text: 'Keep this sentence.' });
    expect(appended.blocks[1]).toEqual({ type: 'heading', text: '' });
  });

  it('sanitizes AI-proposed post patches against server-verified workIds and template slugs', () => {
    const patch = sanitizeMakerPostPatch(
      {
        mode: 'append',
        title: '  Rainy\tStudio\nNotes  ',
        summary: 'Short making breakdown',
        coverWorkId: 'wrk_forbidden',
        blocks: [
          { type: 'heading', text: 'Step 1' },
          { type: 'media', workId: 'wrk_allowed', caption: 'Frame A' },
          { type: 'media', workId: 'wrk_forbidden', caption: 'Should be dropped' },
          { type: 'template', slug: 'slug_allowed' },
          { type: 'template', slug: 'slug_forbidden' },
          { type: 'prompt', title: 'Motion', kind: 'video', prompt: 'Too short' },
          {
            type: 'prompt',
            title: 'Valid Beat',
            kind: 'image',
            prompt: 'Clean daylight portrait with subtle film grain and crisp shadows.',
            meta: '4:5 · studio',
          },
        ],
      },
      new Set(['wrk_allowed']),
      new Set(['slug_allowed']),
    );

    expect(patch).not.toBeNull();
    expect(patch?.mode).toBe('append');
    expect(patch?.title).toBe('Rainy Studio Notes');
    expect(patch?.coverWorkId).toBeUndefined();
    expect(patch?.blocks).toEqual([
      { type: 'heading', text: 'Step 1' },
      { type: 'media', workId: 'wrk_allowed', caption: 'Frame A' },
      { type: 'template', slug: 'slug_allowed' },
      {
        type: 'prompt',
        title: 'Valid Beat',
        kind: 'image',
        prompt: 'Clean daylight portrait with subtle film grain and crisp shadows.',
        meta: '4:5 · studio',
      },
    ]);
  });

  it('enforces blog feature gate (404), same-origin check (403), and auth (401) on /api/makers/posts/copilot', async () => {
    vi.stubEnv('TWINGS_MAKER_BLOG', 'off');
    const gatedRes = await postCopilot(
      new NextRequest('http://localhost:3000/api/makers/posts/copilot', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000' },
        body: JSON.stringify({}),
      }),
    );
    expect(gatedRes.status).toBe(404);

    vi.stubEnv('TWINGS_MAKER_BLOG', 'on');
    const crossOriginRes = await postCopilot(
      new NextRequest('http://localhost:3000/api/makers/posts/copilot', {
        method: 'POST',
        headers: { origin: 'https://evil.example' },
        body: JSON.stringify({}),
      }),
    );
    expect(crossOriginRes.status).toBe(403);

    const anonRes = await postCopilot(
      new NextRequest('http://localhost:3000/api/makers/posts/copilot', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
        body: JSON.stringify({
          locale: 'ko',
          instruction: 'Draft note',
          draft: { title: '', summary: '', coverWorkId: null, blocksCount: 0 },
        }),
      }),
    );
    expect(anonRes.status).toBe(401);
  });
});
