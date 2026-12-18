import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '@/lib/auth/identity';
import { makeSingleConnectionRunner, type SqlRunner } from '@/lib/db/sql-runner';
import { viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

/**
 * `GET /api/renders/access` is asked on every template page a signed-in person opens, and again whenever they
 * change the frames they picked. For a member it quotes the make at each resolution — and used to re-read the
 * member's monthly capacity from the database once for the default quote and once more per resolution, the
 * same statement each time, for a number the subscription summary it had just loaded already carried.
 */
const state = vi.hoisted(() => ({ sql: null as unknown, viewer: null as unknown }));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({
  revalidatePath: () => undefined,
  revalidateTag: () => undefined,
  unstable_cache: <T,>(fn: T) => fn,
}));
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  // Outside a request there is no scope to defer to; the recipe-open write is not what this file measures.
  after: () => undefined,
}));
vi.mock('@/lib/auth/viewer', () => ({ getViewer: async () => state.viewer as Viewer }));
vi.mock('@/lib/db/connect', () => ({ getSqlRunner: async () => state.sql as SqlRunner }));
vi.mock('@/lib/creator-subscriptions/cached-availability', () => ({
  cachedSubscriptionAvailability: async () => ({ status: 'open' }),
}));

import { GET } from '@/app/api/renders/access/route';

const FILM = 'neon-alley-dolly';
const MONTHLY_UNITS = 2180;
const viewer = viewerOf('free');

describe('GET /api/renders/access for a member', () => {
  let h: PromptHarness;
  let log: string[];
  /** Statements issued while another was still in flight: the reads that no longer wait their turn. */
  let beside: string[];

  beforeEach(async () => {
    h = await promptHarness();
    log = [];
    beside = [];
    let inFlight = 0;
    state.viewer = viewer;
    state.sql = makeSingleConnectionRunner(async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => {
      const statement = text.replace(/\s+/g, ' ').trim();
      log.push(statement);
      if (inFlight > 0) beside.push(statement);
      inFlight += 1;
      try {
        const res = await h.db.query<T>(text, params as never[]);
        return { rows: res.rows as T[] };
      } finally {
        inFlight -= 1;
      }
    });
    await h.sql.query("update prompt_items set engine='seedance-2.5',runtime_seconds=10,aspect_default='9:16' where slug=$1", [FILM]);

    // A paid Creator month on the live ledger, around the real clock the route reads.
    const now = Date.now();
    const subscriptionId = randomUUID();
    await h.sql.query(`insert into creator_subscriptions(id,user_id,environment,plan_id,plan_version,amount_krw,monthly_units,consent_version,consent_at,locale,customer_key,status,current_period_index,expires_at)
      values($1,$2,'live','creator','creator-2026-12-07-v2',24900,$3,'v3',$4,'ko',$5,'active',0,$6)`, [subscriptionId, viewer.userId, MONTHLY_UNITS, new Date(now - 86_400_000), randomUUID(), new Date(now + 29 * 86_400_000)]);
    await h.sql.query(`insert into creator_subscription_periods(id,subscription_id,period_index,environment,starts_at,ends_at,amount_krw,monthly_units,status,paid_at)
      values($1,$2,0,'live',$3,$4,24900,$5,'paid',$3)`, [randomUUID(), subscriptionId, new Date(now - 86_400_000), new Date(now + 29 * 86_400_000), MONTHLY_UNITS]);
  });

  afterEach(async () => {
    await h.close();
    vi.unstubAllEnvs();
  });

  const ask = async () => {
    log.length = 0;
    beside.length = 0;
    const response = await GET(new Request(`https://twings.app/api/renders/access?template=${FILM}&locale=ko`));
    return (await response.json()) as {
      live: boolean;
      subscription: { hasAccess: boolean; monthlyCredits: number } | null;
      subscriptionCreditsRequired: number | null;
      subscriptionCreditsByResolution: Record<string, number> | null;
      subscriptionUsePercent: number | null;
      subscriptionUseByResolution: Record<string, number> | null;
    };
  };
  const capacityReads = () => log.filter((text) => /^select p\.monthly_units from creator_subscriptions/.test(text));

  it('shows the share of the month each resolution takes, from the capacity it already read', async () => {
    await ask();
    const body = await ask();

    expect(body.live).toBe(true);
    expect(body.subscription).toMatchObject({ hasAccess: true, monthlyCredits: MONTHLY_UNITS });
    // The numbers are the same as before: this make's units over the paid period's own capacity.
    const credits = body.subscriptionCreditsRequired!;
    expect(credits).toBeGreaterThan(0);
    expect(body.subscriptionUsePercent).toBeCloseTo((credits / MONTHLY_UNITS) * 100, 10);
    const byResolution = body.subscriptionCreditsByResolution!;
    expect(Object.keys(byResolution).sort()).toEqual(['1080p', '480p', '720p']);
    for (const [resolution, resolutionCredits] of Object.entries(byResolution)) {
      expect(body.subscriptionUseByResolution![resolution], resolution).toBeCloseTo((resolutionCredits / MONTHLY_UNITS) * 100, 10);
    }

    // Was 4: once for the default quote and once per resolution, the identical statement.
    expect(capacityReads()).toHaveLength(0);
  });

  it('answers a member on a film in a fixed number of statements', async () => {
    await ask();
    await ask();
    // Warm (schema probes already answered). A number that goes up here is a round trip added to every
    // template page a signed-in person opens.
    expect(log).toHaveLength(WARM_STATEMENTS);

    // Reads of the same template that do not depend on each other go out together, not one after another:
    // the recipe the make is quoted on beside the recipe the reader is shown, and the maker's royalty beside
    // the template's fixed reference video.
    // (Which of a pair leaves first is not the point: one of the two is issued while the other is in flight.)
    const recipeRead = (text: string) => /^select (to_jsonb\(p\.\*\)->'recipe' as recipe|p\.recipe,p\.disclosure,p\.presentation)/.test(text);
    const royaltyOrReferences = (text: string) => /from platform_formats f join platform_creators|from prompt_item_references/.test(text);
    expect(log.filter(recipeRead)).toHaveLength(2);
    expect(beside.filter(recipeRead)).toHaveLength(1);
    expect(log.filter(royaltyOrReferences)).toHaveLength(2);
    expect(beside.filter(royaltyOrReferences)).toHaveLength(1);
  });
});

/** Measured on this change: 16 before, the four capacity reads gone. */
const WARM_STATEMENTS = 12;
