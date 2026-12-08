import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { ADMIN_VIEWER, adminHarness, viewerOf, type AdminHarness } from '../helpers/admin';
import { runner } from '../helpers/pglite';

const mocks = vi.hoisted(() => ({
  viewer: null as ReturnType<typeof viewerOf> | null,
  sql: null as SqlRunner | null,
}));

vi.mock('@/lib/auth/viewer', () => ({
  requireAdmin: async () => {
    if (!mocks.viewer || mocks.viewer.tier !== 'admin') throw new Error('forbidden');
    return mocks.viewer;
  },
}));

vi.mock('@/lib/db/connect', () => ({
  getSqlRunner: async () => mocks.sql,
}));

vi.mock('@/lib/cache', () => ({
  revalidateMakerProfile: vi.fn(),
}));

import { GET, PATCH, POST } from '@/app/api/admin/company-makers/route';

function req(method: string, body?: unknown, headers?: HeadersInit): NextRequest {
  return new NextRequest('https://admin.twings.app/api/admin/company-makers', {
    method,
    headers: {
      host: 'admin.twings.app',
      'sec-fetch-site': 'same-origin',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...Object.fromEntries(new Headers(headers)),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe('/api/admin/company-makers route', () => {
  let harness: AdminHarness;

  beforeEach(async () => {
    harness = await adminHarness();
    mocks.sql = runner(harness.db);
    mocks.viewer = ADMIN_VIEWER;
    await mocks.sql.query('insert into auth.users (id) values ($1) on conflict (id) do nothing', [
      ADMIN_VIEWER.userId,
    ]);
    await mocks.sql.query(
      `insert into profiles (id, email, display_name, locale, plan, is_admin)
       values ($1, $2, $3, 'ko', 'free', true)
       on conflict (id) do update set is_admin = true`,
      [ADMIN_VIEWER.userId, ADMIN_VIEWER.email, 'Admin'],
    );
  });

  afterEach(async () => {
    await harness.close();
    mocks.sql = null;
    mocks.viewer = null;
  });

  it('conceals route from non-admin viewers with 404 and private no-store headers', async () => {
    for (const tier of ['anon', 'free', 'pro'] as const) {
      mocks.viewer = viewerOf(tier);
      for (const response of [
        await GET(),
        await POST(req('POST', { displayName: 'x' })),
        await PATCH(req('PATCH', { userId: '00000000-0000-4000-8000-000000000001', displayName: 'x' })),
      ]) {
        expect(response.status).toBe(404);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
      }
    }
  });

  it('blocks cross-site and cross-subdomain mutations with 404', async () => {
    const crossSite = await POST(
      req('POST', { displayName: 'ai.creative bakery' }, { 'sec-fetch-site': 'cross-site' }),
    );
    expect(crossSite.status).toBe(404);

    const crossSubdomain = await PATCH(
      req(
        'PATCH',
        { userId: '00000000-0000-4000-8000-000000000001', displayName: 'Updated' },
        { origin: 'https://twings.app', 'sec-fetch-site': 'same-origin' },
      ),
    );
    expect(crossSubdomain.status).toBe(404);
  });

  it('lists, creates, validates conflicts, and renames company makers for admins', async () => {
    const initialList = await GET();
    expect(initialList.status).toBe(200);
    expect(await initialList.json()).toEqual({ ok: true, makers: [] });

    const createdRes = await POST(req('POST', { displayName: 'ai.creative bakery', headline: 'Bakehouse' }));
    expect(createdRes.status).toBe(201);
    const createdJson = (await createdRes.json()) as {
      ok: boolean;
      maker: { userId: string; handle: string; displayName: string };
      makers: Array<{ handle: string }>;
    };
    expect(createdJson.ok).toBe(true);
    expect(createdJson.maker.handle).toBe('ai_creative_bakery');
    expect(createdJson.makers.map((m) => m.handle)).toEqual(['ai_creative_bakery']);

    const conflictRes = await POST(req('POST', { displayName: 'Duplicate', handle: 'ai_creative_bakery' }));
    expect(conflictRes.status).toBe(409);

    const badRes = await POST(req('POST', { displayName: 'Reserved', handle: 'admin' }));
    expect(badRes.status).toBe(400);

    const updatedRes = await PATCH(
      req('PATCH', {
        userId: createdJson.maker.userId,
        displayName: 'Bakery Atelier',
        handle: 'bakery_atelier',
      }),
    );
    expect(updatedRes.status).toBe(200);
    const updatedJson = (await updatedRes.json()) as {
      ok: boolean;
      previousHandle: string;
      syncedTemplateCount: number;
      maker: { displayName: string; handle: string };
    };
    expect(updatedJson).toMatchObject({
      ok: true,
      previousHandle: 'ai_creative_bakery',
      syncedTemplateCount: 0,
      maker: { displayName: 'Bakery Atelier', handle: 'bakery_atelier' },
    });

    const missingRes = await PATCH(
      req('PATCH', { userId: '00000000-0000-4000-8000-000000000099', displayName: 'Missing' }),
    );
    expect(missingRes.status).toBe(404);
  });
});
