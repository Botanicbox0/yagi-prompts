import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { resetDirectorRateLimitForTest } from '@/lib/a2ui/director/rate-limit';

const ORG = 'a0000000-0000-4000-8000-0000000000c1';
const USER = 'f0000000-0000-4000-8000-0000000000c2';

const state = {
  role: 'owner' as 'owner' | 'editor' | 'viewer' | 'guest' | 'studio',
  denied: [] as string[],
};

vi.mock('@/lib/auth/viewer', () => ({
  getViewer: vi.fn(async () => ({
    userId: USER,
    email: 'lead@example.com',
    tier: 'pro',
    isAdmin: false,
    locale: 'ko',
  })),
}));

vi.mock('@/lib/auth/verified-email', () => ({
  getVerifiedEmail: vi.fn(async () => 'lead@example.com'),
}));

const noopSql = {
  async query<T extends Record<string, unknown> = Record<string, unknown>>(): Promise<{ rows: T[] }> {
    return { rows: [] };
  },
  async transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
    return fn(noopSql);
  },
} as unknown as SqlRunner;

vi.mock('@/lib/db/connect', () => ({
  getSqlRunner: vi.fn(async () => noopSql),
}));

vi.mock('@/components/brand-workspace/scope', () => ({
  brandScope: vi.fn(async () => ({
    selection: { state: 'selected', organizationId: ORG },
    choice: {
      id: ORG,
      name: 'Test Org',
      role: state.role,
      denied: state.denied,
      isSandboxed: false,
    },
    choices: [],
    projectOrganizations: {},
  })),
}));

vi.mock('@/lib/brands/workspace/campaign-ops', () => ({
  campaignOpsOpenForViewer: vi.fn(() => true),
}));

import { POST } from '@/app/api/brand-workspace/campaign-director/route';

function makeDirectorRequest(promptText = '인스타 릴스 30편 원해요') {
  return new NextRequest('https://brand.twings.app/api/brand-workspace/campaign-director', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://brand.twings.app',
      host: 'brand.twings.app',
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify({
      organizationId: ORG,
      promptText,
      locale: 'ko',
    }),
  });
}

describe('POST /api/brand-workspace/campaign-director authorization & rate limit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('A2UI_DIRECTOR_MODE', 'deterministic');
    resetDirectorRateLimitForTest();
    state.role = 'owner';
    state.denied = [];
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rejects viewer role with 403 forbidden without calling LLM', async () => {
    state.role = 'viewer';
    const res = await POST(makeDirectorRequest());
    expect(res.status).toBe(403);
    const json = (await res.json()) as { ok: boolean; code: string };
    expect(json).toEqual({ ok: false, code: 'forbidden' });
  });

  it('allows owner/editor requests and returns 429 after 20 requests/min', async () => {
    for (let i = 0; i < 20; i++) {
      const res = await POST(makeDirectorRequest(`릴스 ${10 + i}편 원해요`));
      expect(res.status, `request ${i + 1}`).toBe(200);
    }
    const blocked = await POST(makeDirectorRequest('21번째 요청'));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBe('60');
    const json = (await blocked.json()) as { ok: boolean; code: string };
    expect(json).toEqual({ ok: false, code: 'rate_limited' });
  });

  it('blocks brand_owned escalation via campaign-director when self_studio is denied', async () => {
    state.denied = ['self_studio'];
    const res = await POST(makeDirectorRequest('우리 템플릿으로 진행하고 싶어요'));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; patch: { templateRoute?: string; intent?: string } };
    expect(json.ok).toBe(true);
    expect(json.patch.templateRoute).not.toBe('brand_owned');
    expect(json.patch.intent).not.toBe('own_template');
  });
});
