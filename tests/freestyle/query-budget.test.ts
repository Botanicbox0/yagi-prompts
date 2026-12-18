import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { createMemoryMediaStore } from '@/lib/brand-studio/media-store';
import { createFakeStudioProvider } from '@/lib/brand-studio/provider/fake';
import { createFakeTossGateway } from '@/lib/billing/toss-fake';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { loadFreestyleBootstrap } from '@/lib/freestyle/bootstrap';
import { getFreestyleCreditBalance } from '@/lib/freestyle/credits';
import {
  confirmCreditPackOrder,
  createCreditPackOrder,
  recordCreditPackConsent,
} from '@/lib/freestyle/pack-payments';
import { createFreestyleSession, loadFreestyleSession, startFreestyleGeneration } from '@/lib/freestyle/runner';
import { viewerOf } from '@/tests/helpers/admin';
import { emptyPromptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const USER = viewerOf('free');

/** The same database, with every statement noted. */
function counting(sql: SqlRunner) {
  const log: string[] = [];
  const wrap = (inner: SqlRunner): SqlRunner => ({
    query: (text, params) => {
      log.push(text.replace(/\s+/g, ' ').trim().slice(0, 60));
      return inner.query(text, params);
    },
    transaction: (fn) => inner.transaction((tx) => fn(wrap(tx))),
  });
  return { sql: wrap(sql), log };
}

async function grantTopupPack(h: PromptHarness, now: Date) {
  const gateway = createFakeTossGateway();
  const order = await createCreditPackOrder({ sql: h.sql, gateway, now: () => now }, USER, { units: 15, locale: 'ko' });
  if (!order.ok) throw new Error('order failed');
  await recordCreditPackConsent(h.sql, USER, order.order.id, now);
  gateway.authorize(order.order.id, order.order.amountKrw);
  await confirmCreditPackOrder({ sql: h.sql, gateway, now: () => now }, USER, {
    orderId: order.order.id,
    paymentKey: gateway.keyFor(order.order.id),
    amount: order.order.amountKrw,
  });
}

/**
 * Statement budgets for the studio's two reads. These are round trips to a pool of two connections,
 * on the path of the studio's first paint and of every action in it; a number that goes up here is a
 * regression to explain, not a test to update in passing.
 */
describe('Twing Studio query budget', () => {
  let h: PromptHarness;
  const now = new Date('2026-12-17T04:00:00.000Z');
  const env = { PLAYBOOK_MODE: 'local' };

  beforeEach(async () => {
    h = await emptyPromptHarness();
  });

  afterEach(async () => {
    await h.close();
  });

  it('reads the credit balance in two statements once the schema is known', async () => {
    const c = counting(h.sql);
    await getFreestyleCreditBalance(c.sql, USER.userId!, 'test', now);
    c.log.length = 0;
    await getFreestyleCreditBalance(c.sql, USER.userId!, 'test', now);
    expect(c.log).toHaveLength(2);
    expect(c.log.some((text) => text.includes('to_regclass'))).toBe(false);
  });

  it('reloads a project in four statements and the first paint in eleven', async () => {
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const c = counting(h.sql);
    const deps = { sql: c.sql, media, provider, env, now: () => now };
    const params = { presetSlug: null, sessionId: null, fromRenderId: null };

    // First call on a database answers the "has the migration landed?" probes; they are not asked again.
    await loadFreestyleBootstrap(deps, USER.userId!, params);
    c.log.length = 0;

    const reloaded = await loadFreestyleSession(deps, USER.userId!, session!.id);
    expect(reloaded?.id).toBe(session!.id);
    expect(c.log).toHaveLength(4);

    c.log.length = 0;
    const first = await loadFreestyleBootstrap(deps, USER.userId!, params);
    expect(first.activeSession?.id).toBe(session!.id);
    expect(first.sessions.map((s) => s.id)).toEqual([session!.id]);
    expect(first.fromRender).toBeNull();
    // balance 2 + selfie 1 + pets 2 + published templates 1 + project list 1 + project 4
    expect(c.log).toHaveLength(11);
    // The only probe left is the pet library's own (lib/identity), which this budget does not own.
    expect(c.log.filter((text) => text.includes('to_regclass'))).toEqual([
      "select to_regclass('public.identity_pets') is not null as ok",
    ]);
  });

  it('opens the named project without waiting for the project list', async () => {
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const older = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko', title: 'older' }, media);
    await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko', title: 'newer' }, media);
    const deps = { sql: h.sql, media, provider, env, now: () => now };

    const named = await loadFreestyleBootstrap(deps, USER.userId!, { presetSlug: null, sessionId: older!.id, fromRenderId: null });
    expect(named.activeSession?.id).toBe(older!.id);
    expect(named.sessions).toHaveLength(2);

    const notUuid = await loadFreestyleBootstrap(deps, USER.userId!, { presetSlug: null, sessionId: 'nope', fromRenderId: 'nope' });
    expect(notUuid.activeSession?.title).toBe('newer');
    expect(notUuid.fromRender).toEqual({ status: 'not_found', run: null });
  });

  it('brings the two live runs of a Compare-2 up to date together, and shows what the polls returned', async () => {
    await grantTopupPack(h, now);
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const deps = { sql: h.sql, media, provider, env, now: () => now };
    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const started = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'image',
      mode: 'compare_two',
      modelId: 'seedream-5.5',
      secondaryModelId: 'nano-banana-2.1',
      prompt: 'Clean daylight portrait',
      costConfirmed: true,
    });
    expect(started.ok).toBe(true);

    // Hold every provider status call open until both have been asked: sequential polling would deadlock here.
    const realStatus = provider.status.bind(provider);
    let open = 0;
    let peak = 0;
    let releaseBoth!: () => void;
    const bothAsked = new Promise<void>((resolve) => { releaseBoth = resolve; });
    vi.spyOn(provider, 'status').mockImplementation(async (taskId) => {
      open += 1;
      peak = Math.max(peak, open);
      if (open === 2) releaseBoth();
      await Promise.race([bothAsked, new Promise((resolve) => setTimeout(resolve, 2_000))]);
      open -= 1;
      return realStatus(taskId);
    });

    const loaded = await loadFreestyleSession(deps, USER.userId!, session!.id);
    expect(peak).toBe(2);
    expect(loaded?.runs.map((run) => run.status)).toEqual(['succeeded', 'succeeded']);
    expect(loaded?.runs.every((run) => Boolean(run.outputUrl))).toBe(true);
  });
});
