import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveViewer } from '@/lib/auth/identity';
import { insertPrompt } from '@/lib/prompts/repo';
import { viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const mocks = vi.hoisted(() => ({ viewer: vi.fn(), sql: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/viewer', () => ({ getViewer: mocks.viewer }));
vi.mock('@/lib/db/connect', () => ({ getSqlRunner: mocks.sql }));

import { GET as accessGET } from '@/app/api/renders/access/route';

const STAFF = resolveViewer(
  { id: 'f0000000-0000-4000-8000-000000000077', email: 'teammate@yagiworkshop.xyz' },
  { isAdmin: false, locale: 'ko', email: 'teammate@yagiworkshop.xyz', subscriptionStatus: null },
  { emailVerified: true },
);

describe('GET /api/renders/access for @yagiworkshop.xyz staff', () => {
  let h: PromptHarness;

  beforeEach(async () => {
    vi.stubEnv('SUNRA_API_KEY', 'test-sunra-key');
    h = await promptHarness();
    mocks.sql.mockResolvedValue(h.sql);
    await h.sql.query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [STAFF.userId]);
    await h.sql.query(
      `insert into profiles (id, email, locale, is_admin) values ($1, $2, 'ko', false) on conflict (id) do nothing`,
      [STAFF.userId, STAFF.email],
    );
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await h.close();
  });

  it('grants live=true, charge=false, identityRequired=false for pending & published Sunra templates', async () => {
    await insertPrompt(h.sql, {
      id: randomUUID(),
      slug: 'pending-access-check',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'Pending',
      titleKo: null,
      promptText: '@image1 walks.',
      textVisibility: 'hidden',
      media: null,
      useCase: [],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 5,
      priceCents: 0,
      priceKrw: 0,
    });

    mocks.viewer.mockResolvedValue(STAFF);
    const staffRes = await (await accessGET(new Request('https://twings.app/api/renders/access?template=pending-access-check&locale=ko'))).json();
    expect(staffRes).toMatchObject({
      live: true,
      charge: false,
      identityRequired: false,
      identity: 'not_needed',
      signedIn: true,
    });

    mocks.viewer.mockResolvedValue(viewerOf('free'));
    const customerRes = await (await accessGET(new Request('https://twings.app/api/renders/access?template=neon-alley-dolly&locale=ko'))).json();
    expect(customerRes.identityRequired).toBe(false); // virtual mode vs liveness: check charge if open
    expect(customerRes.charge).toBe(false); // RENDER_PIPELINE_PUBLIC is off in unit test env -> live is false
    expect(customerRes.live).toBe(false);
  });
});
