import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { createMemoryMediaStore } from '@/lib/brand-studio/media-store';
import { createFakeStudioProvider } from '@/lib/brand-studio/provider/fake';
import { createFakeTossGateway } from '@/lib/billing/toss-fake';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { getFreestyleCreditBalance, reserveFreestyleCredits } from '@/lib/freestyle/credits';
import {
  confirmCreditPackOrder,
  createCreditPackOrder,
  recordCreditPackConsent,
} from '@/lib/freestyle/pack-payments';
import {
  createFreestyleSession,
  pollFreestyleRun,
  startFreestyleGeneration,
} from '@/lib/freestyle/runner';
import { viewerOf } from '@/tests/helpers/admin';
import { emptyPromptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const USER = viewerOf('free');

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

/** The same database, but every statement matching `pattern` fails — inside a transaction too. */
function failingOn(sql: SqlRunner, pattern: RegExp): SqlRunner {
  const wrap = (inner: SqlRunner): SqlRunner => ({
    query: (text, params) => (pattern.test(text) ? Promise.reject(new Error('simulated statement failure')) : inner.query(text, params)),
    transaction: (fn) => inner.transaction((tx) => fn(wrap(tx))),
  });
  return wrap(sql);
}

async function reservedCount(sql: SqlRunner): Promise<number> {
  const { rows } = await sql.query<{ n: number }>(
    "select count(*)::int as n from user_credit_reservations where state = 'reserved'",
  );
  return rows[0]!.n;
}

describe('Twing Studio: a reservation never outlives the run that owns it', () => {
  let h: PromptHarness;
  const now = new Date('2026-12-17T03:00:00.000Z');
  const env = { PLAYBOOK_MODE: 'local' };

  beforeEach(async () => {
    h = await emptyPromptHarness();
    await grantTopupPack(h, now);
  });

  afterEach(async () => {
    await h.close();
  });

  it('refuses a messageId that is not a message of this session before any credit moves', async () => {
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const deps = { sql: h.sql, media, provider, env, now: () => now };
    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const before = await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', now);
    const submit = vi.spyOn(provider, 'submit');

    const result = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'image',
      mode: 'single',
      prompt: 'Clean daylight portrait',
      costConfirmed: true,
      messageId: randomUUID(),
    });

    const nonUuid = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'image',
      mode: 'single',
      prompt: 'Clean daylight portrait',
      costConfirmed: true,
      messageId: 'not-a-uuid',
    });

    expect(result).toEqual({ ok: false, code: 'invalid' });
    expect(nonUuid).toEqual({ ok: false, code: 'invalid' });
    expect(submit).not.toHaveBeenCalled();
    expect(await reservedCount(h.sql)).toBe(0);
    expect(await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', now)).toEqual(before);
  });

  it('leaves no reserved credits behind when the run row cannot be written (single image)', async () => {
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const before = await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', now);
    const submit = vi.spyOn(provider, 'submit');

    await expect(
      startFreestyleGeneration(
        { sql: failingOn(h.sql, /insert into freestyle_runs/i), media, provider, env, now: () => now },
        USER.userId!,
        session!.id,
        { medium: 'image', mode: 'single', prompt: 'Clean daylight portrait', costConfirmed: true },
      ),
    ).rejects.toThrow('simulated statement failure');

    expect(submit).not.toHaveBeenCalled();
    expect(await reservedCount(h.sql)).toBe(0);
    expect(await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', now)).toEqual(before);
  });

  it('leaves no reserved credits and no orphan run behind when a Compare-2 run row cannot be written', async () => {
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const before = await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', now);

    // The first of the two inserts lands, the second fails.
    let inserts = 0;
    const flaky: SqlRunner = (() => {
      const wrap = (inner: SqlRunner): SqlRunner => ({
        query: (text, params) => {
          if (/insert into freestyle_runs/i.test(text) && ++inserts === 2) {
            return Promise.reject(new Error('simulated statement failure'));
          }
          return inner.query(text, params);
        },
        transaction: (fn) => inner.transaction((tx) => fn(wrap(tx))),
      });
      return wrap(h.sql);
    })();

    await expect(
      startFreestyleGeneration({ sql: flaky, media, provider, env, now: () => now }, USER.userId!, session!.id, {
        medium: 'image',
        mode: 'compare_two',
        modelId: 'seedream-5.5',
        secondaryModelId: 'nano-banana-2.1',
        prompt: 'Clean daylight portrait',
        costConfirmed: true,
      }),
    ).rejects.toThrow('simulated statement failure');

    expect(inserts).toBe(2);
    expect(await reservedCount(h.sql)).toBe(0);
    expect(await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', now)).toEqual(before);
    const { rows } = await h.sql.query<{ n: number }>(
      "select count(*)::int as n from freestyle_runs where session_id = $1 and status in ('queued', 'running')",
      [session!.id],
    );
    expect(rows[0]!.n).toBe(0);
  });

  it('fails a queued run whose submit never recorded a task and releases its credits, once the submit can no longer be alive', async () => {
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const before = await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', now);

    // What a crashed invocation leaves behind: credits reserved, a queued run, no provider task.
    const runId = randomUUID();
    const reserved = await reserveFreestyleCredits(h.sql, {
      runRef: runId,
      userId: USER.userId!,
      environment: 'test',
      credits: 7,
      medium: 'image',
      reason: 'freestyle_image_seedream-5.5',
      now,
    });
    expect(reserved.ok).toBe(true);
    await h.sql.query(
      `insert into freestyle_runs(
         id, session_id, user_id, medium, kind, model_id, aspect, resolution, user_prompt, compiled_prompt,
         provider, status, estimated_credits, created_at, updated_at
       ) values($1, $2, $3, 'image', 'image_gen', 'seedream-5.5', '9:16', '2K', 'p', 'p', 'sunra', 'queued', 7, $4, $4)`,
      [runId, session!.id, USER.userId, now],
    );
    expect(await reservedCount(h.sql)).toBe(1);

    // One minute later the submit may still be running: nothing is touched.
    let clock = new Date(now.getTime() + 60_000);
    const deps = { sql: h.sql, media, provider, env, now: () => clock };
    const early = await pollFreestyleRun(deps, USER.userId!, runId);
    expect(early?.status).toBe('queued');
    expect(await reservedCount(h.sql)).toBe(1);

    // Past any function's lifetime, the run can never get a task: it fails and the credits return.
    clock = new Date(now.getTime() + 11 * 60_000);
    const late = await pollFreestyleRun(deps, USER.userId!, runId);
    expect(late?.status).toBe('failed');
    expect(late?.errorCode).toBe('provider_unavailable');
    expect(await reservedCount(h.sql)).toBe(0);
    expect(await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', clock)).toEqual(before);

    // Idempotent: a second poll changes nothing.
    const again = await pollFreestyleRun(deps, USER.userId!, runId);
    expect(again?.status).toBe('failed');
    expect(await getFreestyleCreditBalance(h.sql, USER.userId!, 'test', clock)).toEqual(before);
  });

  it('does not release credits when provider_task_id lands between the initial read and the abandonment update', async () => {
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 2 });
    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);

    const runId = randomUUID();
    const reserved = await reserveFreestyleCredits(h.sql, {
      runRef: runId,
      userId: USER.userId!,
      environment: 'test',
      credits: 7,
      medium: 'image',
      reason: 'freestyle_image_seedream-5.5',
      now,
    });
    expect(reserved.ok).toBe(true);
    await h.sql.query(
      `insert into freestyle_runs(
         id, session_id, user_id, medium, kind, model_id, aspect, resolution, user_prompt, compiled_prompt,
         provider, status, estimated_credits, created_at, updated_at
       ) values($1, $2, $3, 'image', 'image_gen', 'seedream-5.5', '9:16', '2K', 'p', 'p', 'sunra', 'queued', 7, $4, $4)`,
      [runId, session!.id, USER.userId, now],
    );

    // Simulate a slow submit recording provider_task_id + status='running' right after pollFreestyleRun
    // reads the queued row, just before the abandonment transaction runs.
    let raced = false;
    const racingSql: SqlRunner = (() => {
      const wrap = (inner: SqlRunner): SqlRunner => ({
        query: async (text, params) => {
          if (!raced && /update freestyle_runs/i.test(text) && /provider_task_id is null/i.test(text)) {
            raced = true;
            await h.sql.query(
              "update freestyle_runs set status = 'running', provider_task_id = 'late-task-1', updated_at = $2 where id = $1",
              [runId, new Date(now.getTime() + 11 * 60_000)],
            );
          }
          return inner.query(text, params);
        },
        transaction: (fn) => inner.transaction((tx) => fn(wrap(tx))),
      });
      return wrap(h.sql);
    })();

    const lateClock = new Date(now.getTime() + 11 * 60_000);
    const view = await pollFreestyleRun(
      { sql: racingSql, media, provider, env, now: () => lateClock },
      USER.userId!,
      runId,
    );
    expect(raced).toBe(true);
    expect(view?.status).toBe('running');
    expect(await reservedCount(h.sql)).toBe(1);
  });

  it('does not charge twice for finishing the same draft while the first 1080p is still in flight (concurrent Promise.all)', async () => {
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const deps = { sql: h.sql, media, provider, env, now: () => now };
    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);

    const draft = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'video',
      mode: 'video',
      videoModelId: 'seedance-2.5',
      videoMode: 'blueprint',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Recreate the editorial pacing cleanly',
      costConfirmed: true,
    });
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;
    const polled = await pollFreestyleRun(deps, USER.userId!, draft.runs[0]!.id);
    expect(polled?.canFinalize1080).toBe(true);

    const submit = vi.spyOn(provider, 'submit');
    const finalize = () =>
      startFreestyleGeneration(deps, USER.userId!, session!.id, {
        medium: 'video',
        mode: 'finalize',
        sourceRunId: polled!.id,
        costConfirmed: true,
      });
    const [first, second] = await Promise.all([finalize(), finalize()]);
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    expect(second.runs[0]!.id).toBe(first.runs[0]!.id);
    expect(second.balance).toEqual(first.balance);
    expect(submit).toHaveBeenCalledTimes(1);
    const { rows } = await h.sql.query<{ runs: number; reservations: number }>(
      `select (select count(*)::int from freestyle_runs where source_run_id = $1 and kind = 'video_final') as runs,
              (select count(*)::int from user_credit_reservations where reason = 'freestyle_finalize_1080') as reservations`,
      [polled!.id],
    );
    expect(rows[0]).toEqual({ runs: 1, reservations: 1 });

    // Once that 1080p is done, finishing again is the user's choice and is a new run.
    await pollFreestyleRun(deps, USER.userId!, first.runs[0]!.id);
    const third = await finalize();
    expect(third.ok).toBe(true);
    if (third.ok) expect(third.runs[0]!.id).not.toBe(first.runs[0]!.id);
  });
});
