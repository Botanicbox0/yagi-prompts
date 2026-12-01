import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrandAssetHub } from '@/components/brand-studio/asset-hub';
import type { StudioLibrary } from '@/components/brand-studio/seams';
import type {
  StudioAssetView,
  StudioBrandProjectCounts,
  StudioBrandProjectFiles,
  StudioBrandProjectOverview,
  StudioJobView,
} from '@/lib/brand-studio/contracts';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { mountDom, type MountedDom } from '@/tests/brands/_dom-harness';
import { ORG, asset, id, job, output, studioState } from '../ui/fixtures';

const mockState = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => mockState,
  usePathname: () => '/brand/library',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/components/brand-studio/rail/use-library', () => ({
  useStudioLibrary: () => stubLibrary(),
}));

function stubLibrary(patch: Partial<StudioLibrary> = {}): StudioLibrary {
  return {
    ready: true,
    folders: [],
    liked: new Set(),
    likedItems: [],
    folderItems: () => null,
    openFolder: () => {},
    toggleLike: async () => true,
    createFolder: async () => null,
    renameFolder: async () => true,
    deleteFolder: async () => true,
    addToFolder: async () => true,
    removeFromFolder: async () => true,
    ...patch,
  };
}

const emptyCounts = (patch: Partial<StudioBrandProjectCounts> = {}): StudioBrandProjectCounts => ({
  image: 0,
  video: 0,
  sound: 0,
  upload: 0,
  film: 0,
  ...patch,
});

const P1 = id(0xa1);
const P2 = id(0xa2);
const P_DONE = id(0xa3);

function buildPage(
  jobs: StudioJobView[],
  assets: StudioAssetView[],
): StudioBrandProjectFiles {
  return {
    ok: true,
    items: [
      ...jobs.map((j) => ({ type: 'job' as const, id: j.id, createdAt: j.createdAt })),
      ...assets.map((a) => ({ type: 'asset' as const, id: a.id, createdAt: a.createdAt })),
    ],
    jobs,
    assets,
    films: [],
    next: null,
  };
}

function makeFixtureWorld() {
  const jImg = job(1, {
    id: id(0x2101),
    kind: 'image',
    prompt: 'Campaign key visual',
    outputs: [output(1, { id: id(0x1101), jobId: id(0x2101), kind: 'image' })],
    brandProjectId: P1,
  });
  const jMus = job(2, {
    id: id(0x2102),
    kind: 'music',
    prompt: 'Studio groove BGM',
    outputs: [
      output(2, {
        id: id(0x1102),
        jobId: id(0x2102),
        kind: 'audio',
        url: 'https://media.example/st/music-2.mp3',
        thumbUrl: null,
        width: null,
        height: null,
        seconds: 15,
      }),
    ],
    brandProjectId: P1,
  });
  const aImg = asset(1, { id: id(0x3101), kind: 'image', name: 'Hero still', brandProjectId: P1 });
  const aVid = asset(2, {
    id: id(0x3102),
    kind: 'video',
    name: 'Clip teaser',
    url: 'https://media.example/st/clip-2.mp4',
    thumbUrl: 'https://media.example/st/clip-2.jpg',
    seconds: 6,
    brandProjectId: P1,
  });
  const aAud = asset(3, {
    id: id(0x3103),
    kind: 'audio',
    name: 'Voiceover take',
    url: 'https://media.example/st/vo-3.mp3',
    thumbUrl: null,
    width: null,
    height: null,
    seconds: 12,
    brandProjectId: P1,
  });
  const p2Asset = asset(4, { id: id(0x3104), kind: 'image', name: 'Winter look', brandProjectId: P2 });

  const logoAsset = asset(5, {
    id: id(0x3105),
    kind: 'image',
    role: 'logo',
    name: 'Official Wordmark',
    width: 1200,
    height: 300,
  });
  const personAsset = asset(6, {
    id: id(0x3106),
    kind: 'image',
    role: 'person',
    name: 'Fixed Model Minsu',
  });
  const unfiledOther = asset(7, {
    id: id(0x3107),
    kind: 'image',
    role: 'other',
    name: 'Loose reference',
  });

  const overview: StudioBrandProjectOverview = {
    ok: true,
    projects: [
      {
        project: { id: P1, title: 'Autumn Launch', origin: 'self', lastActivityAt: '2026-11-26T10:00:00.000Z' },
        counts: emptyCounts({ image: 1, sound: 1, upload: 3 }),
        covers: [],
        status: 'open',
        selectable: true,
      },
      {
        project: { id: P2, title: 'Winter Pop-up', origin: 'team', lastActivityAt: '2026-11-25T10:00:00.000Z' },
        counts: emptyCounts({ upload: 1 }),
        covers: [],
        status: 'open',
        selectable: true,
      },
      {
        project: { id: P_DONE, title: 'Closed Archive', origin: 'self', lastActivityAt: '2026-11-20T10:00:00.000Z' },
        counts: emptyCounts({ upload: 1 }),
        covers: [],
        status: 'completed',
        selectable: false,
      },
    ],
    unfiled: { counts: emptyCounts({ upload: 1 }), covers: [] },
    brandMaterials: {
      count: 2,
      byRole: { logo: 1, person: 1, product: 0, style: 0, place: 0 },
      covers: [],
    },
    finished: { counts: emptyCounts({ upload: 1 }) },
    totals: { active: 2, all: 3 },
    listed: { active: 2, all: 3 },
  };

  return {
    jImg,
    jMus,
    aImg,
    aVid,
    aAud,
    p2Asset,
    logoAsset,
    personAsset,
    unfiledOther,
    overview,
    pageP1: buildPage([jImg, jMus], [aImg, aVid, aAud]),
    pageP2: buildPage([], [p2Asset]),
    pageDone: buildPage([], [asset(8, { id: id(0x3108), name: 'Done asset', brandProjectId: P_DONE })]),
    pageMaterials: buildPage([], [logoAsset, personAsset]),
  };
}

let mounted: MountedDom | null = null;
const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

beforeEach(() => {
  mockState.replace.mockReset();
  mockState.push.mockReset();
  mockState.refresh.mockReset();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function stubStudioFetch(
  world: ReturnType<typeof makeFixtureWorld>,
  opts: { conflictAssetIds?: Set<string> } = {},
) {
  const ops: Array<{ operation: string; input: Record<string, unknown> }> = [];
  const fetchSpy = vi.fn(async (inputUrl: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof inputUrl === 'string' ? inputUrl : inputUrl.toString();
    if (url.startsWith('/api/brand-studio/state') || (url.startsWith('/api/brand-studio?') && (!init?.method || init.method === 'GET'))) {
      return new Response(JSON.stringify(studioState({ assets: [world.aImg, world.aVid, world.aAud, world.logoAsset, world.personAsset] })), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url === '/api/brand-studio') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { operation: string; input: Record<string, unknown> };
      ops.push(body);
      if (body.operation === 'project.files') {
        const scope = body.input.scope as { kind: string; brandProjectId?: string };
        const mediaKind = body.input.mediaKind as 'image' | 'video' | 'audio' | undefined;
        let base: StudioBrandProjectFiles = world.pageP1;
        if (scope.kind === 'brand_materials') base = world.pageMaterials;
        else if (scope.brandProjectId === P2) base = world.pageP2;
        else if (scope.brandProjectId === P_DONE) base = world.pageDone;

        if (!mediaKind) {
          return new Response(JSON.stringify(base), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        const jobs = base.jobs.filter((j) =>
          mediaKind === 'audio' ? j.kind === 'music' || j.kind === 'sound_effect' : j.kind === mediaKind,
        );
        const assets = base.assets.filter((a) => a.kind === mediaKind);
        return new Response(JSON.stringify(buildPage(jobs, assets)), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (body.operation === 'project.overview') {
        return new Response(JSON.stringify(world.overview), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (body.operation === 'asset.delete') {
        const assetId = String(body.input.assetId);
        if (opts.conflictAssetIds?.has(assetId)) {
          return new Response(JSON.stringify({ ok: false, code: 'conflict' }), { status: 409, headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (body.operation === 'output.delete') {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchSpy);
  return { ops, fetchSpy };
}

describe('brand assets UX: direct project picker, 브랜드 에셋 rename/contain, single + bulk delete', () => {
  it('renders direct project picker (no back loop), switches projects, and filters image/video/audio uniformly', async () => {
    const ko = getDictionary('ko');
    const en = getDictionary('en');
    expect(ko.studioLibrary.hub.spine.tabMaterials).toBe('브랜드 에셋');
    expect(en.studioLibrary.hub.spine.tabMaterials).toBe('Brand assets');

    const world = makeFixtureWorld();
    const { ops } = stubStudioFetch(world);

    mounted = await mountDom(
      <BrandAssetHub
        organizationId={ORG}
        studioCopy={ko.brandStudio}
        libraryCopy={ko.studioLibrary}
        initialState={studioState({ assets: [world.aImg, world.aVid, world.aAud, world.logoAsset, world.personAsset] })}
        deliverableCount={0}
        deliverablesNode={null}
        deliverables={[]}
        canOpenStudio={true}
        injectedLibrary={stubLibrary()}
        spine={{
          overview: world.overview,
          filter: 'active',
          canMove: true,
          copy: ko.projectSpine,
          filmMeta: ko.studioVideo.workspace.projects.meta,
        }}
        initialSpine={{
          tab: 'by_project',
          openedScope: { kind: 'project', brandProjectId: P1 },
          page: world.pageP1,
        }}
      />,
    );
    await flush();

    // Direct project picker shown; inline ScopeView has NO back button.
    const picker = mounted.query('[data-asset-hub-project-picker]');
    expect(picker).not.toBeNull();
    expect(mounted.query('[data-asset-hub-scope-back]')).toBeNull();
    expect(mounted.query(`[data-asset-hub-project-pick="${P1}"]`)?.getAttribute('aria-pressed')).toBe('true');
    expect(mounted.query(`[data-asset-hub-project-pick="${P2}"]`)?.getAttribute('aria-pressed')).toBe('false');

    // Switch project directly from pill strip.
    await mounted.click(`[data-asset-hub-project-pick="${P2}"]`);
    await flush();
    expect(ops.some((o) => o.operation === 'project.files' && (o.input.scope as { brandProjectId?: string }).brandProjectId === P2)).toBe(true);
    expect(mounted.query(`[data-asset-hub-card="a:${world.p2Asset.id}"]`)).not.toBeNull();

    // Switch back to P1 and filter by audio / video / image.
    await mounted.click(`[data-asset-hub-project-pick="${P1}"]`);
    await flush();
    expect(mounted.query('[data-asset-hub-scope-kind="all"]')).not.toBeNull();
    expect(mounted.query('[data-asset-hub-scope-kind="image"]')).not.toBeNull();
    expect(mounted.query('[data-asset-hub-scope-kind="video"]')).not.toBeNull();
    expect(mounted.query('[data-asset-hub-scope-kind="audio"]')?.textContent).toContain('오디오');

    await mounted.click('[data-asset-hub-scope-kind="audio"]');
    await flush();
    expect(ops.some((o) => o.operation === 'project.files' && o.input.mediaKind === 'audio')).toBe(true);
    expect(mounted.query(`[data-asset-hub-card="a:${world.aAud.id}"]`)).not.toBeNull();
    expect(mounted.query(`[data-asset-hub-card="o:${world.jMus.outputs[0]!.id}"]`)).not.toBeNull();
    expect(mounted.query(`[data-asset-hub-card="o:${world.jImg.outputs[0]!.id}"]`)).toBeNull();

    // Project search filtering and no-match message.
    await mounted.setValue('[data-asset-hub-project-search]', 'NoSuchProject');
    await flush();
    expect(mounted.query('[data-asset-hub-project-no-match]')?.textContent).toBe(ko.studioLibrary.hub.spine.projectPickerNoMatch);
  });

  it('supports ?tab=brand_materials initial tab and uncropped data-contain on logos', () => {
    const ko = getDictionary('ko');
    const world = makeFixtureWorld();
    const html = renderToStaticMarkup(
      <BrandAssetHub
        organizationId={ORG}
        studioCopy={ko.brandStudio}
        libraryCopy={ko.studioLibrary}
        initialState={studioState({ assets: [world.logoAsset, world.personAsset] })}
        deliverableCount={0}
        deliverablesNode={null}
        deliverables={[]}
        canOpenStudio={true}
        injectedLibrary={stubLibrary()}
        spine={{
          overview: world.overview,
          filter: 'active',
          canMove: true,
          copy: ko.projectSpine,
          filmMeta: ko.studioVideo.workspace.projects.meta,
        }}
        initialSpine={{ tab: 'brand_materials' }}
      />,
    );
    expect(html).toContain('aria-selected="true" data-asset-hub-tab="brand_materials"');
    expect(html).toContain('브랜드 에셋');

    const withTiles = renderToStaticMarkup(
      <BrandAssetHub
        organizationId={ORG}
        studioCopy={ko.brandStudio}
        libraryCopy={ko.studioLibrary}
        initialState={studioState({ assets: [world.logoAsset, world.personAsset] })}
        deliverableCount={0}
        deliverablesNode={null}
        deliverables={[]}
        canOpenStudio={true}
        injectedLibrary={stubLibrary()}
        spine={{
          overview: world.overview,
          filter: 'active',
          canMove: true,
          copy: ko.projectSpine,
          filmMeta: ko.studioVideo.workspace.projects.meta,
        }}
        initialSpine={{
          tab: 'brand_materials',
          openedScope: { kind: 'brand_materials' },
          page: world.pageMaterials,
        }}
      />,
    );
    expect(withTiles).toContain('data-contain=""');
  });

  it('deletes an individual asset via tile menu dialog and hides delete controls for viewers and finished projects', async () => {
    const ko = getDictionary('ko');
    const world = makeFixtureWorld();
    const { ops } = stubStudioFetch(world);

    mounted = await mountDom(
      <BrandAssetHub
        organizationId={ORG}
        studioCopy={ko.brandStudio}
        libraryCopy={ko.studioLibrary}
        initialState={studioState({ canCreate: true, assets: [world.aImg] })}
        deliverableCount={0}
        deliverablesNode={null}
        deliverables={[]}
        canOpenStudio={true}
        injectedLibrary={stubLibrary()}
        spine={{
          overview: world.overview,
          filter: 'active',
          canMove: true,
          copy: ko.projectSpine,
          filmMeta: ko.studioVideo.workspace.projects.meta,
        }}
        initialSpine={{
          tab: 'by_project',
          openedScope: { kind: 'project', brandProjectId: P1 },
          page: buildPage([], [world.aImg]),
        }}
      />,
    );
    await flush();

    // Open tile `...` menu and choose `지우기`.
    await mounted.click(`[data-asset-hub-card="a:${world.aImg.id}"] button[aria-haspopup="menu"]`);
    await flush();
    const menuItems = mounted.queryAll('[role="menuitem"]');
    const deleteItem = menuItems.find((el) => el.textContent?.includes(ko.studioLibrary.uploads.delete));
    expect(deleteItem).toBeDefined();
    await mounted.click(deleteItem!);
    await flush();

    const dialog = mounted.query('[data-asset-hub-single-delete]');
    expect(dialog).not.toBeNull();
    await mounted.click('[data-asset-hub-single-delete-yes]');
    await flush();

    expect(ops.filter((o) => o.operation === 'asset.delete' && o.input.assetId === world.aImg.id)).toHaveLength(1);

    // Also open HubDetail inline SpineAssetDelete on an uploaded asset and delete.
    await mounted.click(`[data-asset-hub-card="a:${world.aImg.id}"] [data-asset-hub-open]`);
    await flush();
    await mounted.click('[data-asset-hub-asset-delete]');
    await flush();
    await mounted.click('[data-asset-hub-asset-delete-yes]');
    await flush();
    expect(ops.filter((o) => o.operation === 'asset.delete' && o.input.assetId === world.aImg.id)).toHaveLength(2);
    await mounted.unmount();

    // Viewer (`canCreate: false`) cannot select or delete; finished project retains move selection but hides delete actions.
    const viewerHtml = renderToStaticMarkup(
      <BrandAssetHub
        organizationId={ORG}
        studioCopy={ko.brandStudio}
        libraryCopy={ko.studioLibrary}
        initialState={studioState({ canCreate: false, assets: [world.aImg] })}
        deliverableCount={0}
        deliverablesNode={null}
        deliverables={[]}
        canOpenStudio={false}
        injectedLibrary={stubLibrary()}
        spine={{
          overview: world.overview,
          filter: 'active',
          canMove: false,
          copy: ko.projectSpine,
          filmMeta: ko.studioVideo.workspace.projects.meta,
        }}
        initialSpine={{
          tab: 'by_project',
          openedScope: { kind: 'project', brandProjectId: P1 },
          page: buildPage([], [world.aImg]),
        }}
      />,
    );
    expect(viewerHtml).not.toContain('data-asset-hub-select');

    mounted = await mountDom(
      <BrandAssetHub
        organizationId={ORG}
        studioCopy={ko.brandStudio}
        libraryCopy={ko.studioLibrary}
        initialState={studioState({ canCreate: true })}
        deliverableCount={0}
        deliverablesNode={null}
        deliverables={[]}
        canOpenStudio={true}
        injectedLibrary={stubLibrary()}
        spine={{
          overview: { ...world.overview, projects: world.overview.projects.filter((p) => p.project.id === P_DONE) },
          filter: 'all',
          canMove: true,
          copy: ko.projectSpine,
          filmMeta: ko.studioVideo.workspace.projects.meta,
        }}
        initialSpine={{
          tab: 'by_project',
          openedScope: { kind: 'project', brandProjectId: P_DONE },
          page: world.pageDone,
        }}
      />,
    );
    await flush();
    const doneAssetId = world.pageDone.assets[0]!.id;
    await mounted.click(`[data-asset-hub-card="a:${doneAssetId}"] button[aria-haspopup="menu"]`);
    await flush();
    const doneDeleteMenu = mounted.queryAll('[role="menuitem"]').find((el) => el.textContent?.includes(ko.studioLibrary.uploads.delete));
    expect(doneDeleteMenu).toBeUndefined();
    await mounted.click('[data-asset-hub-select]');
    await flush();
    expect(mounted.query('[data-asset-hub-bulk-delete]')).toBeNull();
    expect(mounted.query('[data-asset-hub-move]')).not.toBeNull();
  });

  it('supports select-all/deselect-all and sequential bulk delete with conflict retention', async () => {
    const ko = getDictionary('ko');
    const world = makeFixtureWorld();
    const { ops } = stubStudioFetch(world, { conflictAssetIds: new Set([world.aVid.id]) });

    mounted = await mountDom(
      <BrandAssetHub
        organizationId={ORG}
        studioCopy={ko.brandStudio}
        libraryCopy={ko.studioLibrary}
        initialState={studioState({ canCreate: true, assets: [world.aImg, world.aVid] })}
        deliverableCount={0}
        deliverablesNode={null}
        deliverables={[]}
        canOpenStudio={true}
        injectedLibrary={stubLibrary()}
        spine={{
          overview: world.overview,
          filter: 'active',
          canMove: true,
          copy: ko.projectSpine,
          filmMeta: ko.studioVideo.workspace.projects.meta,
        }}
        initialSpine={{
          tab: 'by_project',
          openedScope: { kind: 'project', brandProjectId: P1 },
          page: buildPage([], [world.aImg, world.aVid]),
        }}
      />,
    );
    await flush();

    // Enter multi-select mode -> select all -> toggle off -> select all again -> bulk delete.
    await mounted.click('[data-asset-hub-select]');
    await mounted.click('[data-asset-hub-select-all]');
    expect(mounted.query('[data-asset-hub-select-all]')?.textContent).toBe(ko.studioLibrary.hub.spine.clearSelection);
    await mounted.click('[data-asset-hub-select-all]');
    expect(mounted.query('[data-asset-hub-select-all]')?.textContent).toBe(ko.studioLibrary.hub.spine.selectAll);
    await mounted.click('[data-asset-hub-select-all]');

    await mounted.click('[data-asset-hub-bulk-delete]');
    expect(mounted.query('[data-asset-hub-bulk-delete-confirm]')).not.toBeNull();
    await mounted.click('[data-asset-hub-bulk-delete-yes]');
    await flush();

    const deleteCalls = ops.filter((o) => o.operation === 'asset.delete').map((o) => o.input.assetId);
    expect(deleteCalls.sort()).toEqual([world.aImg.id, world.aVid.id].sort());
    // Failed conflict asset stays selected while succeeded asset is cleared.
    expect(mounted.query('[data-asset-hub-selected-count]')?.textContent).toContain('1');
    const conflictingTile = mounted.query(`[data-asset-hub-card="a:${world.aVid.id}"]`);
    const deletedTile = mounted.query(`[data-asset-hub-card="a:${world.aImg.id}"]`);
    expect(conflictingTile?.querySelector('[aria-pressed="true"], [data-selected]')).not.toBeNull();
    expect(deletedTile?.querySelector('[aria-pressed="true"], [data-selected]')).toBeNull();
  });
});
