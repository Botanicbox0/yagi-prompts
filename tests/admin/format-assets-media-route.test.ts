import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '@/lib/auth/identity';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { storeStudioReferenceBytes } from '@/lib/renders/studio-references';
import { ADMIN_VIEWER, viewerOf } from '@/tests/helpers/admin';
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

import { GET as getFormatAssetMedia } from '@/app/api/admin/format-assets/[id]/media/route';
import { GET as getRefAssetMedia } from '@/app/api/admin/reference-assets/[id]/media/route';

async function samplePng(): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: 4, height: 4, channels: 3, background: { r: 10, g: 20, b: 30 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

describe('GET /api/admin/format-assets/[id]/media and reference download security', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-fmt-media-'));
    store = createLocalRenderStore(root);
    gateway.sql = h.sql;
    gateway.store = store;
    gateway.viewer = ADMIN_VIEWER;
    await h.sql.query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [ADMIN_VIEWER.userId]);
    await h.sql.query(
      `insert into profiles (id, email, display_name, locale, is_admin)
       values ($1, $2, 'Admin', 'ko', true) on conflict (id) do nothing`,
      [ADMIN_VIEWER.userId, ADMIN_VIEWER.email],
    );
  });

  afterEach(async () => {
    gateway.sql = null;
    gateway.store = null;
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  it('conceals existence (404 + private, no-store) from anon, free, pro, and invalid handles', async () => {
    const validHandle = 'ast_' + 'f'.repeat(32);

    for (const tier of ['anon', 'free', 'pro'] as const) {
      gateway.viewer =
        tier === 'anon'
          ? { userId: null, email: null, isAdmin: false, tier: 'anon', locale: 'ko' }
          : viewerOf(tier);
      const res = await getFormatAssetMedia(
        new NextRequest(`https://admin.twings.test/api/admin/format-assets/${validHandle}/media`),
        { params: Promise.resolve({ id: validHandle }) },
      );
      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
    }

    gateway.viewer = ADMIN_VIEWER;
    const badRes = await getFormatAssetMedia(
      new NextRequest('https://admin.twings.test/api/admin/format-assets/not-a-handle/media'),
      { params: Promise.resolve({ id: 'not-a-handle' }) },
    );
    expect(badRes.status).toBe(404);
    expect(badRes.headers.get('cache-control')).toBe('private, no-store');
  });

  it('serves platform_format_assets and studio_reference_assets bytes for admins with optional download header', async () => {
    const png = await samplePng();
    const fmtHandle = 'ast_' + '1'.repeat(32);
    const fmtId = randomUUID();
    const key = `${ADMIN_VIEWER.userId}/format-ref-bytes.png`;
    await store.put(key, png, 'image/png');

    await h.sql.query(
      `insert into platform_formats (id, user_id, title, recipe, example_url, medium, status)
       values ($1, $2, 'Draft Format', 'legacy', 'https://example.com', 'video', 'draft')`,
      [fmtId, ADMIN_VIEWER.userId],
    );
    await h.sql.query(
      `insert into platform_format_assets (id, format_id, user_id, role, kind, storage_key, mime, bytes, sha256)
       values ($1, $2, $3, 'reference', 'image', $4, 'image/png', $5, $6)`,
      [fmtHandle, fmtId, ADMIN_VIEWER.userId, key, png.byteLength, 'a'.repeat(64)],
    );

    const inlineRes = await getFormatAssetMedia(
      new NextRequest(`https://admin.twings.test/api/admin/format-assets/${fmtHandle}/media`),
      { params: Promise.resolve({ id: fmtHandle }) },
    );
    expect(inlineRes.status).toBe(200);
    expect(inlineRes.headers.get('content-type')).toBe('image/png');
    expect(inlineRes.headers.get('cache-control')).toBe('private, no-store');
    expect(inlineRes.headers.get('content-disposition')).toBeNull();
    expect(new Uint8Array(await inlineRes.arrayBuffer())).toEqual(png);

    const dlRes = await getFormatAssetMedia(
      new NextRequest(`https://admin.twings.test/api/admin/format-assets/${fmtHandle}/media?download=1`),
      { params: Promise.resolve({ id: fmtHandle }) },
    );
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('content-disposition')).toContain('attachment; filename="twings-asset-');

    const refRes = await storeStudioReferenceBytes(h.sql, store, {
      bytes: png,
      role: 'prop',
      label: 'Studio Logo',
      containsPerson: false,
      reusable: true,
      createdBy: ADMIN_VIEWER.userId,
    });
    expect(refRes.ok).toBe(true);
    if (!refRes.ok) return;

    const storedRefBytes = await store.read(refRes.asset.storageKey);
    const fallbackFmtRes = await getFormatAssetMedia(
      new NextRequest(`https://admin.twings.test/api/admin/format-assets/${refRes.asset.id}/media`),
      { params: Promise.resolve({ id: refRes.asset.id }) },
    );
    expect(fallbackFmtRes.status).toBe(200);
    expect(fallbackFmtRes.headers.get('content-type')).toBe(refRes.asset.mime);
    expect(new Uint8Array(await fallbackFmtRes.arrayBuffer())).toEqual(storedRefBytes);

    const refDlRes = await getRefAssetMedia(
      new NextRequest(`https://admin.twings.test/api/admin/reference-assets/${refRes.asset.id}/media?download=1`),
      { params: Promise.resolve({ id: refRes.asset.id }) },
    );
    expect(refDlRes.status).toBe(200);
    expect(refDlRes.headers.get('content-disposition')).toContain('attachment; filename="twings-ref-');
  });
});
