import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlRunner } from '@/lib/db/sql-runner';

const ORG = 'a0000000-0000-4000-8000-0000000000a1';

vi.mock('@/lib/auth/viewer', () => ({
  getViewer: vi.fn(async () => ({
    userId: 'f0000000-0000-4000-8000-000000000001',
    email: 'lead@example.com',
    tier: 'pro',
    isAdmin: false,
    locale: 'ko',
  })),
}));

vi.mock('@/lib/auth/verified-email', () => ({
  getVerifiedEmail: vi.fn(async () => 'lead@example.com'),
}));

const preMigrationSql = {
  async query<T extends Record<string, unknown> = Record<string, unknown>>(): Promise<{ rows: T[] }> {
    // Returns zero rows for information_schema checks (simulating pre-0212 DB).
    return { rows: [] };
  },
  async transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
    return fn(preMigrationSql);
  },
} as unknown as SqlRunner;

vi.mock('@/lib/db/connect', () => ({
  getSqlRunner: vi.fn(async () => preMigrationSql),
}));

vi.mock('@/components/brand-workspace/scope', () => ({
  brandScope: vi.fn(async () => ({
    selection: { state: 'selected', organizationId: ORG },
    choice: {
      id: ORG,
      name: 'Test Org',
      role: 'owner',
      denied: [],
      isSandboxed: false,
    },
    choices: [],
    projectOrganizations: {},
  })),
}));

vi.mock('@/lib/brands/workspace/campaign-ops', () => ({
  campaignOpsOpenForViewer: vi.fn(() => true),
}));

vi.mock('@/lib/brands/meetings/google-calendar', () => ({
  fetchCalendarBusyWindows: vi.fn(async () => []),
  createCalendarEvent: vi.fn(async () => ({ eventId: null, meetUrl: null })),
}));

import { GET } from '@/app/api/brand-meetings/slots/route';

describe('GET /api/brand-meetings/slots pre-0212 fallback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 200 with default availability slots even when 0212 migration has not been applied yet', async () => {
    const req = new NextRequest(`http://localhost/api/brand-meetings/slots?organizationId=${ORG}&days=14`);
    const res = await GET(req);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; slots: Array<{ kstDate: string; kstTime: string }> };
    expect(body.ok).toBe(true);
    expect(Array.isArray(body.slots)).toBe(true);
    expect(body.slots.length).toBeGreaterThan(0);
  });
});
