import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { EditorV2 } from '@/components/brand-studio/editor-v2/editor-v2';
import { layoutPrepaintScript } from '@/components/brand-studio/editor-v2/layout-store';
import { composeStreamUrl, type EditorSource } from '@/lib/brand-studio/editor-v2/sources';
import { brandStudioEditorV2ChatOpenFor } from '@/lib/flags';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { studioEditorEn, studioEditorKo } from '@/messages/studio-editor';
import { studioEditorChatEn, studioEditorChatKo } from '@/messages/studio-editor-chat';

const ROOT = process.cwd();
const ORG = '00000000-0000-4000-8000-0000000000aa';
const OTHER = '00000000-0000-4000-8000-0000000000bb';
const ASSET = '40000000-0000-4000-8000-000000000001';
const USER = '11111111-1111-4111-8111-111111111111';

/**
 * Step 0 baselines captured directly on the clean pre-edit `5b0a84aa` checkout (no runtime `git show`
 * dependency so CI / shallow clones pass identically):
 * - `studioEditorTs`: `messages/studio-editor.ts` (LF-normalized) at `5b0a84aa`
 * - `prepaintScriptBar`: `layoutPrepaintScript('bar')` / `<script data-ev-prepaint>` text at `5b0a84aa`
 * - `sampleKo` / `realKo` / `sampleEn` / `realEn`: closed SSR markup hashes at `5b0a84aa`
 * - `pageSamplePropsNoCopy` / `pageRealPropsNoCopy`: closed page.tsx prop hashes at `5b0a84aa`
 */
const STEP0 = {
  studioEditorTs: { sha256: '12d0dd84851c2c46ff4942e9840d4ccc80286157aaf5badc05941668d89ef87c', length: 40079 },
  prepaintScriptBar: { sha256: 'a1073f292f1e1d12350cadf12908959c7f78356cf742afdc3c6d92247695e0aa', length: 1971 },
  // Updated in E-T Fix Round 1 after removing bare `KeyS` from `EVERYDAY.split` (exact -24 bytes = 2 × `<kbd>S</kbd>` across all 4 surfaces).
  sampleKo: { sha256: '664e8e5ae0e8aa9efc21d12112e6fab3564198c4b6d4288a552a907dfcdde52d', length: 42220 },
  realKo: { sha256: '81572517a2695382b9803f7201ba8a7501c3e77b4c585d95032f6ada3c4d221f', length: 14542 },
  sampleEn: { sha256: '9223f3ebdcb89657254554ecd00d4691069fbcf14a3f594f24e3f34a62274c4a', length: 43163 },
  realEn: { sha256: '2d1d68adeb562ec9b4def27237b50f62b897ad54fa6b78eb62c257593033e3cc', length: 15165 },
  pageSamplePropsNoCopy: { sha256: '13635d4d52f27db308d83b021a9f1d99c9b5d0568b44570579e0cc13354898c9', length: 293 },
  pageRealPropsNoCopy: { sha256: 'dfe502af0c585d38f0869cb8838803ad067629b6ff984b9bb1fbba1496b66d16', length: 1798 },
} as const;

const SOURCE: EditorSource = {
  key: `a:${ASSET}`,
  kind: 'asset',
  id: ASSET,
  label: 'runway walk.mp4',
  srcUrl: composeStreamUrl(ORG, 'asset', ASSET),
  thumbUrl: '/api/brand-studio/media/thumb.jpg',
  seconds: 5.7,
  durationMs: 5705,
  createdAt: '2026-11-20T10:00:00.000Z',
};

const REAL = {
  organizationId: ORG,
  organizationName: 'Sample Brand',
  canEdit: true,
  sources: [SOURCE],
  sampleBase: `/brand/studio/editor?sample=1&organizationId=${ORG}`,
};

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/brand/studio/editor',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('@/components/brand-studio/route-context', () => ({
  studioRouteContext: vi.fn(async () => ({
    viewer: { userId: USER, email: 'member@brand.example' },
    choice: { id: ORG, name: 'Sample Brand', role: 'owner' },
    dict: getDictionary('ko'),
    locale: 'ko',
    access: { staff: false },
    deps: { sql: { query: vi.fn() } },
  })),
}));
vi.mock('@/lib/brand-studio/media-store', () => ({
  createStudioMediaStore: () => ({ url: (key: string) => `/media/${key}` }),
}));
vi.mock('@/lib/brand-studio/open-project-server', () => ({
  loadStudioSpine: vi.fn(async () => null),
}));
vi.mock('@/lib/brand-studio/repo', async () => {
  const actual = await vi.importActual<typeof import('@/lib/brand-studio/repo')>('@/lib/brand-studio/repo');
  return {
    ...actual,
    assetsOf: vi.fn(async () => [
      { id: ASSET, kind: 'video', role: null, name: 'runway walk.mp4', tags: [], storage_key: 'a.mp4', thumb_key: 'a.jpg', width: 720, height: 1280, duration_ms: 5705, source: 'upload', created_at: new Date('2026-11-20T10:00:00Z') },
    ]),
    jobsOf: vi.fn(async () => []),
    viewsOf: vi.fn(async () => []),
  };
});

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

function serializePropsWithoutCopy(props: Record<string, unknown>) {
  const { copy: _copy, ...rest } = props;
  return JSON.stringify({ propKeys: Object.keys(props).sort(), data: rest });
}

function serializeAllProps(props: Record<string, unknown>) {
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(props).sort()) {
    sorted[key] = props[key];
  }
  return JSON.stringify(sorted);
}

describe('BRAND_STUDIO_EDITOR_V2_CHAT switch (shared orgListSwitchOpen semantics)', () => {
  it('defaults off, never opens for blank org ids, opens all orgs on empty list or * / all when on, and restricts to listed orgs case-insensitively', () => {
    for (const value of [undefined, '', 'off', 'ON', 'true', '1', ' on']) {
      expect(brandStudioEditorV2ChatOpenFor(ORG, { BRAND_STUDIO_EDITOR_V2_CHAT: value })).toBe(false);
    }
    // Blank org id never opens
    for (const blank of [null, undefined, '', '   ']) {
      expect(brandStudioEditorV2ChatOpenFor(blank, { BRAND_STUDIO_EDITOR_V2_CHAT: 'on', BRAND_STUDIO_EDITOR_V2_CHAT_ORGS: '*' })).toBe(false);
    }
    // Shared orgListSwitchOpen meaning: on + empty/unset list or */all = every org
    expect(brandStudioEditorV2ChatOpenFor(ORG, { BRAND_STUDIO_EDITOR_V2_CHAT: 'on' })).toBe(true);
    expect(brandStudioEditorV2ChatOpenFor(ORG, { BRAND_STUDIO_EDITOR_V2_CHAT: 'on', BRAND_STUDIO_EDITOR_V2_CHAT_ORGS: '' })).toBe(true);
    expect(brandStudioEditorV2ChatOpenFor(ORG, { BRAND_STUDIO_EDITOR_V2_CHAT: 'on', BRAND_STUDIO_EDITOR_V2_CHAT_ORGS: '*' })).toBe(true);
    expect(brandStudioEditorV2ChatOpenFor(ORG, { BRAND_STUDIO_EDITOR_V2_CHAT: 'on', BRAND_STUDIO_EDITOR_V2_CHAT_ORGS: 'ALL' })).toBe(true);

    // Explicit org list restricts to listed orgs (case-insensitive)
    expect(brandStudioEditorV2ChatOpenFor(ORG, { BRAND_STUDIO_EDITOR_V2_CHAT: 'on', BRAND_STUDIO_EDITOR_V2_CHAT_ORGS: OTHER })).toBe(false);
    expect(brandStudioEditorV2ChatOpenFor(ORG.toUpperCase(), { BRAND_STUDIO_EDITOR_V2_CHAT: 'on', BRAND_STUDIO_EDITOR_V2_CHAT_ORGS: ` ${OTHER} , ${ORG} ` })).toBe(true);
  });
});

describe('Step 0 closed-switch parity & open-switch page gate', () => {
  beforeEach(() => {
    vi.stubEnv('BRAND_STUDIO_EDITOR_V2', 'on');
    vi.stubEnv('BRAND_STUDIO_EDITOR_V2_ORGS', ORG);
    vi.stubEnv('BRAND_WORKSPACE_PROTOTYPE_LAYER', 'on');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps messages/studio-editor.ts and closed pre-paint script byte-identical to main 5b0a84aa and renders byte-identical SSR markup when closed (with and without nonce)', () => {
    const currentStudioEditor = readFileSync(join(ROOT, 'messages/studio-editor.ts'), 'utf8').replace(/\r\n/g, '\n');
    expect({ sha256: sha(currentStudioEditor), length: currentStudioEditor.length }).toEqual(STEP0.studioEditorTs);

    const prepaintBar = layoutPrepaintScript('bar');
    expect({ sha256: sha(prepaintBar), length: prepaintBar.length }).toEqual(STEP0.prepaintScriptBar);

    const sampleKo = renderToStaticMarkup(
      h(EditorV2, {
        copy: studioEditorKo,
        currentEditorHref: `/brand/studio/compose?classic=1&organizationId=${ORG}`,
        initialWorkspace: 'cut',
        real: null,
      }),
    );
    const realKo = renderToStaticMarkup(
      h(EditorV2, {
        copy: studioEditorKo,
        currentEditorHref: `/brand/studio/compose?classic=1&organizationId=${ORG}`,
        initialWorkspace: 'cut',
        real: REAL,
      }),
    );
    const sampleEn = renderToStaticMarkup(
      h(EditorV2, {
        copy: studioEditorEn,
        currentEditorHref: `/brand/studio/compose?classic=1&organizationId=${ORG}`,
        initialWorkspace: 'cut',
        real: null,
      }),
    );
    const realEn = renderToStaticMarkup(
      h(EditorV2, {
        copy: studioEditorEn,
        currentEditorHref: `/brand/studio/compose?classic=1&organizationId=${ORG}`,
        initialWorkspace: 'cut',
        real: REAL,
      }),
    );

    expect({
      sampleKo: { sha256: sha(sampleKo), length: sampleKo.length },
      realKo: { sha256: sha(realKo), length: realKo.length },
      sampleEn: { sha256: sha(sampleEn), length: sampleEn.length },
      realEn: { sha256: sha(realEn), length: realEn.length },
    }).toEqual({
      sampleKo: STEP0.sampleKo,
      realKo: STEP0.realKo,
      sampleEn: STEP0.sampleEn,
      realEn: STEP0.realEn,
    });

    // Closed-org SSR WITH a CSP nonce emits the exact 1,971-char 5b0a84aa pre-paint script (B1)
    // and ZERO Batch 3 attachment controls or draggable material attributes.
    const closedWithNonce = renderToStaticMarkup(
      h(EditorV2, {
        copy: studioEditorKo,
        currentEditorHref: `/brand/studio/compose?classic=1&organizationId=${ORG}`,
        initialWorkspace: 'cut',
        real: REAL,
        nonce: 'closed-parity-nonce',
      }),
    );
    const scriptMatch = closedWithNonce.match(/<script[^>]*data-ev-prepaint=""[^>]*>([\s\S]*?)<\/script>/);
    expect(scriptMatch).not.toBeNull();
    const emittedScript = scriptMatch![1]!;
    expect({ sha256: sha(emittedScript), length: emittedScript.length }).toEqual(STEP0.prepaintScriptBar);
    expect(closedWithNonce).not.toContain('data-editor-chat-attach');
    expect(closedWithNonce).not.toContain('draggable="true"');
  });

  it('sends zero new chat strings and zero new prop keys in closed-org page data (hashing copy + every prop), and opens realChat + chatCopy only when open', async () => {
    const Page = (await import('@/app/(brand)/brand/studio/editor/page')).default;

    // Closed: exact Step 0 page props AND full serialized props (including copy) have zero new keys or strings
    const closedReal = (await Page({ searchParams: Promise.resolve({ organizationId: ORG }) })) as ReactElement<Record<string, unknown>>;
    const closedSample = (await Page({ searchParams: Promise.resolve({ organizationId: ORG, sample: '1' }) })) as ReactElement<Record<string, unknown>>;

    const realNoCopy = serializePropsWithoutCopy(closedReal.props);
    const sampleNoCopy = serializePropsWithoutCopy(closedSample.props);
    expect({ sha256: sha(realNoCopy), length: realNoCopy.length }).toEqual(STEP0.pageRealPropsNoCopy);
    expect({ sha256: sha(sampleNoCopy), length: sampleNoCopy.length }).toEqual(STEP0.pageSamplePropsNoCopy);

    // Full serialized payload including copy
    const closedRealAll = serializeAllProps(closedReal.props);
    const closedSampleAll = serializeAllProps(closedSample.props);
    expect(Object.keys(closedReal.props).sort()).toEqual([
      'autoDownload',
      'copy',
      'currentEditorHref',
      'exportPath',
      'homeHref',
      'initialWorkspace',
      'keep',
      'nonce',
      'real',
    ]);
    expect(Object.keys(closedSample.props).sort()).toEqual([
      'autoDownload',
      'copy',
      'currentEditorHref',
      'exportPath',
      'initialWorkspace',
      'nonce',
      'real',
    ]);
    expect('realChat' in closedReal.props).toBe(false);
    expect('chatCopy' in closedReal.props).toBe(false);
    expect('realChat' in closedSample.props).toBe(false);
    expect('chatCopy' in closedSample.props).toBe(false);

    // Every unique new chat string (not already present in main's studioEditor) must be completely absent from closed payloads
    const baselineEditorText = JSON.stringify(studioEditorKo) + JSON.stringify(studioEditorEn);
    const uniqueNewChatStrings = [
      ...Object.values(studioEditorChatKo),
      ...Object.values(studioEditorChatEn),
    ].filter((val) => !baselineEditorText.includes(val));
    expect(uniqueNewChatStrings.length).toBeGreaterThan(20);
    for (const phrase of uniqueNewChatStrings) {
      expect(closedRealAll.includes(phrase), `closedReal leaked "${phrase}"`).toBe(false);
      expect(closedSampleAll.includes(phrase), `closedSample leaked "${phrase}"`).toBe(false);
    }

    // Closed by org list -> identical full serialized payload hash (including copy)
    vi.stubEnv('BRAND_STUDIO_EDITOR_V2_CHAT', 'on');
    vi.stubEnv('BRAND_STUDIO_EDITOR_V2_CHAT_ORGS', OTHER);
    vi.stubEnv('BRAND_STUDIO_EDIT_ASSIST', 'on');
    const unlistedReal = (await Page({ searchParams: Promise.resolve({ organizationId: ORG }) })) as ReactElement<Record<string, unknown>>;
    expect(sha(serializeAllProps(unlistedReal.props))).toBe(sha(closedRealAll));

    // Global kill switch BRAND_STUDIO_EDIT_ASSIST=off while org chat is open -> keeps panel open with assistEnabled: false (local fallback, zero fetch)
    const koDict = getDictionary('ko');
    const expectedUploadCopy = {
      errors: koDict.brandStudio.errors,
      unapprovedUpload: koDict.brandStudio.unapprovedUpload,
      uploadFailed: koDict.brandStudio.uploadFailed,
    };
    vi.stubEnv('BRAND_STUDIO_EDITOR_V2_CHAT_ORGS', ORG);
    vi.stubEnv('BRAND_STUDIO_EDIT_ASSIST', 'off');
    const killedReal = (await Page({ searchParams: Promise.resolve({ organizationId: ORG }) })) as ReactElement<Record<string, unknown>>;
    expect(killedReal.props.realChat).toEqual({
      userId: USER,
      filmId: 'own',
      assistEnabled: false,
      locale: 'ko',
      uploadCopy: expectedUploadCopy,
    });
    expect(killedReal.props.chatCopy).toBe(koDict.studioEditorChat);

    // Open -> real mode gets realChat ({ userId, filmId, assistEnabled: true, locale, uploadCopy }) + chatCopy; sample mode stays byte-identical to closed!
    vi.stubEnv('BRAND_STUDIO_EDIT_ASSIST', 'on');
    const opened = (await Page({ searchParams: Promise.resolve({ organizationId: ORG }) })) as ReactElement<Record<string, unknown>>;
    expect(opened.props.realChat).toEqual({
      userId: USER,
      filmId: 'own',
      assistEnabled: true,
      locale: 'ko',
      uploadCopy: expectedUploadCopy,
    });
    expect(opened.props.chatCopy).toBe(koDict.studioEditorChat);

    const openedSample = (await Page({ searchParams: Promise.resolve({ organizationId: ORG, sample: '1' }) })) as ReactElement<Record<string, unknown>>;
    expect(sha(serializeAllProps(openedSample.props))).toBe(sha(closedSampleAll));
  });
});
