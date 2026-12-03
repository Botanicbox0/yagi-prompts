import { mkdtempSync, rmSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  downloadOutputs,
  downloadStudioFile,
  studioDownloadFilename,
  studioDownloadHref,
  studioImageProxyUrl,
} from '@/components/brand-studio/gallery/download';
import { Viewer, type ViewerActions, type ViewerItem } from '@/components/brand-studio/viewer';
import { GET as serveStudioMedia } from '@/app/api/brand-studio/media/[...key]/route';
import { createLocalMediaStore, studioMediaAttachmentHeader } from '@/lib/brand-studio/media-store';
import { asset, copyFor, id, job, output } from './fixtures';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const PAGE_ORIGIN = 'https://brand.twings.app';
const R2_IMAGE_URL = `https://media.twings.app/st/${HASH_A}.png`;
const R2_VIDEO_URL = `https://media.twings.app/st/${HASH_B}.mp4`;

const noop = () => {};
const viewerActions: ViewerActions = {
  regionEdit: async () => true,
  rerun: noop,
  toVideo: noop,
  reference: noop,
  save: noop,
  campaign: noop,
  finalize: noop,
  reuse: noop,
  remove: async () => true,
};

interface RecordedAnchor {
  href: string;
  download: string;
  target: string;
  rel: string;
  clicked: boolean;
  removed: boolean;
}

function stubBrowserDownloadEnv() {
  const anchors: RecordedAnchor[] = [];
  const createdBlobs: Blob[] = [];
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;

  vi.stubGlobal('location', { origin: PAGE_ORIGIN, href: `${PAGE_ORIGIN}/brand/studio` });
  vi.stubGlobal('document', {
    body: {
      appendChild: noop,
    },
    createElement: (tag: string) => {
      expect(tag).toBe('a');
      const record: RecordedAnchor = {
        href: '',
        download: '',
        target: '',
        rel: '',
        clicked: false,
        removed: false,
      };
      anchors.push(record);
      return {
        style: {} as CSSStyleDeclaration,
        set href(v: string) {
          record.href = v;
        },
        get href() {
          return record.href;
        },
        set download(v: string) {
          record.download = v;
        },
        get download() {
          return record.download;
        },
        set target(v: string) {
          record.target = v;
        },
        get target() {
          return record.target;
        },
        set rel(v: string) {
          record.rel = v;
        },
        get rel() {
          return record.rel;
        },
        click() {
          record.clicked = true;
        },
        remove() {
          record.removed = true;
        },
      };
    },
  });
  URL.createObjectURL = vi.fn((obj: Blob | MediaSource) => {
    createdBlobs.push(obj as Blob);
    return `blob:${PAGE_ORIGIN}/mock-${createdBlobs.length}`;
  });
  URL.revokeObjectURL = vi.fn();

  return {
    anchors,
    createdBlobs,
    restore: () => {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    },
  };
}

describe('studio media gateway ?download=1 Content-Disposition support', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('adds attachment Content-Disposition with sanitized filename and enforces real key extension when download=1', async () => {
    const storageRoot = mkdtempSync(path.join(tmpdir(), 'twings-media-dl-'));
    cleanups.push(() => rmSync(storageRoot, { recursive: true, force: true }));

    vi.stubEnv('BRAND_STUDIO_V2', 'on');
    vi.stubEnv('PLAYBOOK_MODE', 'local');
    vi.stubEnv('STORAGE_LOCAL_ROOT', storageRoot);

    const store = createLocalMediaStore(storageRoot);
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
    const { key } = await store.put(pngBytes, 'image/png');
    const segments = key.split('/');

    const plainReq = new NextRequest(`https://brand.twings.app/api/brand-studio/media/${key}`);
    const plainRes = await serveStudioMedia(plainReq, { params: Promise.resolve({ key: segments }) });
    expect(plainRes.status).toBe(200);
    expect(plainRes.headers.get('content-disposition')).toBeNull();

    const dlReq = new NextRequest(`https://brand.twings.app/api/brand-studio/media/${key}?download=1`);
    const dlRes = await serveStudioMedia(dlReq, { params: Promise.resolve({ key: segments }) });
    expect(dlRes.status).toBe(200);
    const defaultDisposition = dlRes.headers.get('content-disposition') ?? '';
    expect(defaultDisposition.startsWith('attachment;')).toBe(true);
    expect(defaultDisposition).toMatch(/\.png["';]/);

    const namedReq = new NextRequest(
      `https://brand.twings.app/api/brand-studio/media/${key}?download=1&name=${encodeURIComponent('제품 수정.exe')}`,
    );
    const namedRes = await serveStudioMedia(namedReq, { params: Promise.resolve({ key: segments }) });
    expect(namedRes.status).toBe(200);
    const namedDisposition = namedRes.headers.get('content-disposition') ?? '';
    expect(namedDisposition.startsWith('attachment;')).toBe(true);
    expect(namedDisposition).not.toContain('.exe');
    expect(namedDisposition).toContain("filename*=UTF-8''");
    expect(namedDisposition).toContain(encodeURIComponent('제품 수정.png'));

    expect(studioMediaAttachmentHeader(`st/${HASH_A}.png`, '../bad/name.webp')).toMatch(
      /^attachment; filename=".*\.png"; filename\*=UTF-8''.*\.png$/,
    );
  });
});

describe('same-origin download helpers & cross-origin fallback behavior', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('maps cross-origin studio images to same-origin /api/brand-studio/media proxy and leaves videos null', () => {
    expect(studioImageProxyUrl(R2_IMAGE_URL, PAGE_ORIGIN)).toBe(`/api/brand-studio/media/st/${HASH_A}.png`);
    expect(studioImageProxyUrl(`/api/brand-studio/media/st/${HASH_A}.webp`, PAGE_ORIGIN)).toBe(
      `/api/brand-studio/media/st/${HASH_A}.webp`,
    );
    expect(studioImageProxyUrl(R2_VIDEO_URL, PAGE_ORIGIN)).toBeNull();

    const out = output(1, { url: R2_IMAGE_URL });
    const filename = studioDownloadFilename(out, 'image/png');
    expect(filename).toBe(`twings-${out.id.slice(0, 8)}.png`);
    expect(studioDownloadHref(R2_IMAGE_URL, filename, PAGE_ORIGIN)).toBe(
      `/api/brand-studio/media/st/${HASH_A}.png?download=1&name=${encodeURIComponent(filename)}`,
    );
    expect(studioDownloadHref(R2_VIDEO_URL, `twings-${out.id.slice(0, 8)}.mp4`, PAGE_ORIGIN)).toBe(R2_VIDEO_URL);
  });

  it('fetches cross-origin region_edit image via same-origin proxy and downloads blob without opening a new tab', async () => {
    const env = stubBrowserDownloadEnv();
    cleanups.push(env.restore);

    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/png' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const editedOutput = output(7, { url: R2_IMAGE_URL });
    const res = await downloadStudioFile(editedOutput);

    expect(res).toEqual({ fallback: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/brand-studio/media/st/${HASH_A}.png`);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ credentials: 'same-origin' });

    expect(env.anchors).toHaveLength(1);
    expect(env.anchors[0]).toMatchObject({
      href: `blob:${PAGE_ORIGIN}/mock-1`,
      download: `twings-${editedOutput.id.slice(0, 8)}.png`,
      target: '',
      clicked: true,
    });
  });

  it('falls back to same-origin ?download=1 URL without target="_blank" when proxy fetch fails for a studio image', async () => {
    const env = stubBrowserDownloadEnv();
    cleanups.push(env.restore);

    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 500 })));

    const editedOutput = output(8, { url: R2_IMAGE_URL });
    const expectedName = `twings-${editedOutput.id.slice(0, 8)}.png`;
    const res = await downloadStudioFile(editedOutput);

    expect(res).toEqual({ fallback: false });
    expect(env.anchors).toHaveLength(1);
    expect(env.anchors[0]).toMatchObject({
      href: `/api/brand-studio/media/st/${HASH_A}.png?download=1&name=${encodeURIComponent(expectedName)}`,
      download: expectedName,
      target: '',
      clicked: true,
    });
  });

  it('fetches cross-origin video via cors=1 with credentials=omit and downloads blob without target="_blank"', async () => {
    const env = stubBrowserDownloadEnv();
    cleanups.push(env.restore);

    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(new Uint8Array([4, 5, 6]), { status: 200, headers: { 'content-type': 'video/mp4' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const videoOutput = output(9, { kind: 'video', url: R2_VIDEO_URL });
    const results = await downloadOutputs([videoOutput]);

    expect(results).toEqual({ fallback: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${R2_VIDEO_URL}?cors=1`);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ credentials: 'omit' });
    expect(env.anchors[0]).toMatchObject({
      href: `blob:${PAGE_ORIGIN}/mock-1`,
      download: `twings-${videoOutput.id.slice(0, 8)}.mp4`,
      target: '',
      clicked: true,
    });
  });
});

describe('viewer & action handlers direct download regression', () => {
  it('renders Viewer download anchor for uploaded-asset region_edit using same-origin ?download=1 and NO target="_blank"', () => {
    const uploaded = asset(3, { name: 'uploaded-model.png', url: `https://media.twings.app/st/${HASH_B}.png` });
    const regionEdited = output(12, { url: R2_IMAGE_URL });
    const regionJob = job(12, { kind: 'region_edit', parentAssetId: uploaded.id, outputs: [regionEdited] });
    const items: ViewerItem[] = [{ type: 'output', output: regionEdited, job: regionJob }];

    const html = renderToStaticMarkup(
      <Viewer
        items={items}
        index={0}
        copy={copyFor('ko')}
        locale="ko"
        canCreate
        canGenerate
        busy={null}
        notice={null}
        parentOf={() => null}
        parentAssetOf={(aid) => (aid === uploaded.id ? uploaded : null)}
        onIndex={noop}
        onClose={noop}
        actions={viewerActions}
      />,
    );

    const match = /<a[^>]*data-action="download"[^>]*>/.exec(html);
    expect(match).not.toBeNull();
    const anchor = match![0];
    const expectedName = `twings-${regionEdited.id.slice(0, 8)}.png`;
    expect(anchor).toContain(`href="/api/brand-studio/media/st/${HASH_A}.png?download=1&amp;name=${encodeURIComponent(expectedName)}"`);
    expect(anchor).toContain(`download="${expectedName}"`);
    expect(anchor).not.toContain('target="_blank"');
  });

  it('removes raw window.open("_blank") download bypasses from studio-app, workspace, review/stage, and wires sound track-row', () => {
    const root = process.cwd();
    const studioApp = readFileSync(path.join(root, 'components/brand-studio/studio-app.tsx'), 'utf8');
    const workspace = readFileSync(path.join(root, 'components/brand-studio/video/workspace.tsx'), 'utf8');
    const trackRow = readFileSync(path.join(root, 'components/brand-studio/sound/track-row.tsx'), 'utf8');
    const reviewStage = readFileSync(path.join(root, 'components/brand-studio/review/stage.tsx'), 'utf8');

    expect(studioApp).not.toMatch(/case\s+"download":\s*\r?\n\s*return\s+void\s+window\.open/);
    expect(workspace).not.toMatch(/case\s+"download":\s*\r?\n\s*return\s+void\s+window\.open/);
    expect(studioApp).toContain('downloadStudioFile');
    expect(workspace).toContain('downloadStudioFile');
    expect(trackRow).toContain('downloadStudioFile');
    expect(reviewStage).toContain('studioImageProxyUrl');
    expect(reviewStage).toContain('studioDownloadHref');
  });
});
