import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Viewer } from '@/lib/auth/identity';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const gateway = vi.hoisted(() => ({
  sql: null as SqlRunner | null,
  store: null as RenderStore | null,
  viewer: { userId: null, email: null, isAdmin: false, tier: 'anon', locale: 'ko' } as Viewer,
}));

vi.mock('@/lib/db/connect', () => ({ getSqlRunner: async () => gateway.sql }));
vi.mock('@/lib/renders/store', async (orig) => ({
  ...(await orig<typeof import('@/lib/renders/store')>()),
  getRenderStore: async () => gateway.store!,
}));
vi.mock('@/lib/auth/viewer', () => ({
  getViewer: async () => gateway.viewer,
  requireAdmin: async () => {
    if (!gateway.viewer.isAdmin) throw new Error('forbidden');
    return gateway.viewer;
  },
}));

import { GET as listAssets, POST as postAsset } from '@/app/api/admin/reference-assets/route';
import { PATCH as patchAsset } from '@/app/api/admin/reference-assets/[id]/route';
import { GET as getAssetMedia } from '@/app/api/admin/reference-assets/[id]/media/route';

async function samplePng(): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: 4, height: 4, channels: 3, background: { r: 100, g: 120, b: 140 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

describe('admin reference-assets API security and lifecycle', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-ref-api-'));
    store = createLocalRenderStore(root);
    gateway.sql = h.sql;
    gateway.store = store;
    gateway.viewer = viewerOf('admin');
  });

  afterEach(async () => {
    gateway.sql = null;
    gateway.store = null;
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  it('refuses anonymous and non-admin callers with 404 on every endpoint', async () => {
    for (const tier of ['anon', 'free', 'pro'] as const) {
      gateway.viewer = tier === 'anon'
        ? { userId: null, email: null, isAdmin: false, tier: 'anon', locale: 'ko' }
        : viewerOf(tier);

      const getRes = await listAssets(new NextRequest('https://admin.twings.test/api/admin/reference-assets'));
      expect(getRes.status).toBe(404);

      const postRes = await postAsset(
        new NextRequest('https://admin.twings.test/api/admin/reference-assets', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
          body: JSON.stringify({ action: 'presign', mime: 'image/png', bytes: 100 }),
        }),
      );
      expect(postRes.status).toBe(404);

      const patchRes = await patchAsset(
        new NextRequest(`https://admin.twings.test/api/admin/reference-assets/ast_${'a'.repeat(32)}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
          body: JSON.stringify({ reusable: true }),
        }),
        { params: Promise.resolve({ id: `ast_${'a'.repeat(32)}` }) },
      );
      expect(patchRes.status).toBe(404);

      const mediaRes = await getAssetMedia(
        new Request(`https://admin.twings.test/api/admin/reference-assets/ast_${'a'.repeat(32)}/media`),
        { params: Promise.resolve({ id: `ast_${'a'.repeat(32)}` }) },
      );
      expect(mediaRes.status).toBe(404);
    }
  });

  it('uploads an image via multipart, toggles reusable via PATCH, and serves private media bytes', async () => {
    const png = await samplePng();
    const form = new FormData();
    form.set('file', new File([Buffer.from(png)], 'gloss.png', { type: 'image/png' }));
    form.set('label', 'Lip Gloss');
    form.set('role', 'product');
    form.set('reusable', 'false');

    const uploadRes = await postAsset(
      new NextRequest('https://admin.twings.test/api/admin/reference-assets', {
        method: 'POST',
        headers: { 'sec-fetch-site': 'same-origin' },
        body: form,
      }),
    );
    expect(uploadRes.status).toBe(200);
    const uploadJson = (await uploadRes.json()) as { ok: boolean; asset: { id: string; reusable: boolean } };
    expect(uploadJson.ok).toBe(true);
    expect(uploadJson.asset.reusable).toBe(false);

    // Initially reusable list is empty.
    const emptyList = await (
      await listAssets(new NextRequest('https://admin.twings.test/api/admin/reference-assets'))
    ).json();
    expect(emptyList.assets).toEqual([]);

    // Promote to reusable library.
    const patchRes = await patchAsset(
      new NextRequest(`https://admin.twings.test/api/admin/reference-assets/${uploadJson.asset.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
        body: JSON.stringify({ reusable: true }),
      }),
      { params: Promise.resolve({ id: uploadJson.asset.id }) },
    );
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).asset.reusable).toBe(true);

    const listed = await (
      await listAssets(new NextRequest('https://admin.twings.test/api/admin/reference-assets'))
    ).json();
    expect(listed.assets).toHaveLength(1);

    const mediaRes = await getAssetMedia(
      new Request(`https://admin.twings.test/api/admin/reference-assets/${uploadJson.asset.id}/media`),
      { params: Promise.resolve({ id: uploadJson.asset.id }) },
    );
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get('cache-control')).toBe('private, no-store');
    expect(mediaRes.headers.get('content-type')).toMatch(/^image\/(png|jpeg)$/);
  });
});
