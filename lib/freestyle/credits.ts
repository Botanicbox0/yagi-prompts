import 'server-only';
import { randomUUID } from 'node:crypto';
import { oncePerDatabase } from '@/lib/db/schema-ready';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { FreestyleCreditBalanceView } from './contracts';

export type FreestyleBillingEnvironment = 'test' | 'live';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function freestyleBillingEnvironment(
  gatewayKind: 'test' | 'live' | 'fake' | null | undefined,
  env: Record<string, string | undefined> = process.env,
): FreestyleBillingEnvironment {
  if (gatewayKind === 'live') return 'live';
  if (gatewayKind === 'test' || gatewayKind === 'fake') return 'test';
  return env.VERCEL_ENV === 'production' && env.TOSS_SECRET_KEY?.startsWith('live_gsk_') ? 'live' : 'test';
}

interface SubRow {
  id: string;
  plan_id: string;
  current_period_index: number;
}

interface PeriodRow {
  id: string;
  monthly_units: number;
  reserved_units: number;
  consumed_units: number;
  starts_at: Date | string;
  ends_at: Date | string;
  status: string;
}

interface PackRow {
  id: string;
  credits_total: number;
  credits_reserved: number;
  credits_consumed: number;
  expires_at: Date | string;
  status: string;
}

/** Spend order of top-up packs: the one that expires first, then the one bought first. */
function byExpiryThenPurchase(a: PackRow & { created_at: Date | string }, b: PackRow & { created_at: Date | string }): number {
  return (
    new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime() ||
    new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
}

interface PackAllocation {
  packId: string;
  credits: number;
}

interface ReservationRow {
  id: string;
  run_ref: string;
  user_id: string;
  environment: FreestyleBillingEnvironment;
  total_credits: number;
  subscription_credits: number;
  pack_credits: number;
  pack_allocations: PackAllocation[];
  state: 'reserved' | 'consumed' | 'released';
}

/** Asked before every balance read, reservation and settlement; kept once it is yes (lib/db/schema-ready.ts). */
export const freestyleCreditTablesReady = oncePerDatabase(async (sql: SqlRunner): Promise<boolean> => {
  try {
    const { rows } = await sql.query<{ ready: boolean }>(
      `select to_regclass('public.user_credit_packs') is not null
          and to_regclass('public.user_credit_pack_orders') is not null
          and to_regclass('public.user_credit_reservations') is not null as ready`,
    );
    return rows[0]?.ready === true;
  } catch {
    return false;
  }
});

export function subscriptionPlanAllowsVideo(planId: string | null | undefined): boolean {
  if (!planId) return false;
  return planId !== 'starter';
}

export async function getFreestyleCreditBalance(
  sql: SqlRunner,
  userId: string,
  environment: FreestyleBillingEnvironment,
  now: Date = new Date(),
): Promise<FreestyleCreditBalanceView> {
  if (!UUID_RE.test(userId)) {
    return {
      subscriptionAvailable: 0,
      subscriptionPlanId: null,
      subscriptionAllowsVideo: false,
      packAvailable: 0,
      totalAvailableForImage: 0,
      totalAvailableForVideo: 0,
      packs: [],
    };
  }

  // The subscription period and the top-up packs are independent reads: one round, not three.
  const [sub, packRows] = await Promise.all([
    sql
      .query<SubRow & PeriodRow>(
        `select s.id, s.plan_id, s.current_period_index,
                p.monthly_units, p.reserved_units, p.consumed_units, p.starts_at, p.ends_at, p.status
           from creator_subscriptions s
           join creator_subscription_periods p
             on p.subscription_id = s.id
            and p.period_index = s.current_period_index
            and p.environment = s.environment
          where s.user_id = $1
            and s.environment = $2
            and s.status in ('active', 'past_due')
            and p.status = 'paid'
          order by s.created_at desc
          limit 1`,
        [userId, environment],
      )
      .then((res) => res.rows[0])
      // Subscription tables unavailable in degraded schema: read top-up packs only.
      .catch(() => undefined),
    freestyleCreditTablesReady(sql).then((ready) =>
      ready
        ? sql
            .query<PackRow>(
              `select id, credits_total, credits_reserved, credits_consumed, expires_at, status
                 from user_credit_packs
                where user_id = $1
                  and environment = $2
                  and status = 'active'
                  and expires_at > $3
                order by expires_at asc, created_at asc`,
              [userId, environment, now],
            )
            .then((res) => res.rows)
        : null,
    ),
  ]);

  let subscriptionAvailable = 0;
  let subscriptionPlanId: string | null = null;
  let subscriptionAllowsVideo = false;
  if (sub && new Date(sub.starts_at) <= now && new Date(sub.ends_at) > now) {
    subscriptionPlanId = sub.plan_id;
    subscriptionAllowsVideo = subscriptionPlanAllowsVideo(sub.plan_id);
    subscriptionAvailable = Math.max(0, sub.monthly_units - sub.reserved_units - sub.consumed_units);
  }

  if (packRows === null) {
    return {
      subscriptionAvailable,
      subscriptionPlanId,
      subscriptionAllowsVideo,
      packAvailable: 0,
      totalAvailableForImage: subscriptionAvailable,
      totalAvailableForVideo: subscriptionAllowsVideo ? subscriptionAvailable : 0,
      packs: [],
    };
  }

  const packs = packRows
    .map((row) => ({
      id: row.id,
      creditsTotal: row.credits_total,
      creditsRemaining: Math.max(0, row.credits_total - row.credits_reserved - row.credits_consumed),
      expiresAt: new Date(row.expires_at).toISOString(),
    }))
    .filter((p) => p.creditsRemaining > 0);

  const packAvailable = packs.reduce((sum, p) => sum + p.creditsRemaining, 0);

  return {
    subscriptionAvailable,
    subscriptionPlanId,
    subscriptionAllowsVideo,
    packAvailable,
    totalAvailableForImage: subscriptionAvailable + packAvailable,
    totalAvailableForVideo: (subscriptionAllowsVideo ? subscriptionAvailable : 0) + packAvailable,
    packs,
  };
}

export type ReserveFreestyleCreditsResult =
  | {
      ok: true;
      bypassed: boolean;
      alreadyReserved: boolean;
      totalCredits: number;
      subscriptionCredits: number;
      packCredits: number;
    }
  | {
      ok: false;
      code: 'insufficient_credits' | 'bad_request' | 'unavailable';
      needed: number;
      available: number;
    };

class InsufficientCreditsRollback extends Error {
  constructor(
    readonly needed: number,
    readonly available: number,
  ) {
    super('insufficient_credits');
  }
}

/**
 * Reserves credits before any generation starts.
 * Deduction priority:
 *   1. Active monthly subscription credits first (Starter cannot be spent on video).
 *   2. Active unexpired top-up credit packs second (FIFO by `expires_at ASC, created_at ASC`).
 *
 * Global lock order:
 *   creator_subscriptions -> creator_subscription_periods -> creator_subscription_usage -> user_credit_packs -> user_credit_reservations.
 * Packs are locked in `id` order here and in `settleFreestyleCredits`, and spent in expiry order
 * after that. Locking them in spend order (as this did) is the reverse of a settlement's order for
 * any two packs whose ids sort the other way, and an account without a subscription has no earlier
 * lock in common to queue behind: a reservation and a two-pack settlement could deadlock.
 */
export async function reserveFreestyleCredits(
  sql: SqlRunner,
  input: {
    runRef: string;
    userId: string;
    environment: FreestyleBillingEnvironment;
    credits: number;
    medium: 'image' | 'video';
    reason: string;
    isStaff?: boolean;
    now?: Date;
  },
): Promise<ReserveFreestyleCreditsResult> {
  if (input.isStaff) {
    return {
      ok: true,
      bypassed: true,
      alreadyReserved: false,
      totalCredits: 0,
      subscriptionCredits: 0,
      packCredits: 0,
    };
  }
  if (!UUID_RE.test(input.userId) || !UUID_RE.test(input.runRef) || !Number.isSafeInteger(input.credits) || input.credits <= 0) {
    return { ok: false, code: 'bad_request', needed: Math.max(0, input.credits), available: 0 };
  }
  if (!(await freestyleCreditTablesReady(sql))) {
    return { ok: false, code: 'unavailable', needed: input.credits, available: 0 };
  }

  const now = input.now ?? new Date();

  try {
    return await sql.transaction(async (tx) => {
      const existing = (
        await tx.query<ReservationRow>(
          'select * from user_credit_reservations where run_ref = $1',
          [input.runRef],
        )
      ).rows[0];
      if (existing) {
        if (
          existing.user_id !== input.userId ||
          existing.environment !== input.environment ||
          existing.total_credits !== input.credits ||
          existing.state === 'released'
        ) {
          return { ok: false, code: 'bad_request', needed: input.credits, available: 0 };
        }
        return {
          ok: true,
          bypassed: false,
          alreadyReserved: true,
          totalCredits: existing.total_credits,
          subscriptionCredits: existing.subscription_credits,
          packCredits: existing.pack_credits,
        };
      }

      let subTake = 0;
      let subAvail = 0;

      const subRow = (
        await tx.query<SubRow>(
          `select id, plan_id, current_period_index
             from creator_subscriptions
            where user_id = $1
              and environment = $2
              and status in ('active', 'past_due')
            order by created_at desc
            limit 1
            for update`,
          [input.userId, input.environment],
        )
      ).rows[0];

      if (subRow && (input.medium === 'image' || subscriptionPlanAllowsVideo(subRow.plan_id))) {
        const periodRow = (
          await tx.query<PeriodRow>(
            `select id, monthly_units, reserved_units, consumed_units, starts_at, ends_at, status
               from creator_subscription_periods
              where subscription_id = $1
                and period_index = $2
                and environment = $3
              for update`,
            [subRow.id, subRow.current_period_index, input.environment],
          )
        ).rows[0];

        if (
          periodRow &&
          periodRow.status === 'paid' &&
          new Date(periodRow.starts_at) <= now &&
          new Date(periodRow.ends_at) > now
        ) {
          subAvail = Math.max(0, periodRow.monthly_units - periodRow.reserved_units - periodRow.consumed_units);
          subTake = Math.min(input.credits, subAvail);
          if (subTake > 0) {
            await tx.query(
              `insert into creator_subscription_usage(render_ref, subscription_id, period_id, user_id, environment, units, created_at)
               values($1, $2, $3, $4, $5, $6, $7)`,
              [input.runRef, subRow.id, periodRow.id, input.userId, input.environment, subTake, now],
            );
            await tx.query(
              'update creator_subscription_periods set reserved_units = reserved_units + $2 where id = $1',
              [periodRow.id, subTake],
            );
          }
        }
      }

      const remainingNeeded = input.credits - subTake;
      const packAllocations: PackAllocation[] = [];
      let packAvailTotal = 0;

      if (remainingNeeded > 0) {
        const packRows = (
          await tx.query<PackRow & { created_at: Date | string }>(
            `select id, credits_total, credits_reserved, credits_consumed, expires_at, created_at, status
               from user_credit_packs
              where user_id = $1
                and environment = $2
                and status = 'active'
                and expires_at > $3
              order by id asc
              for update`,
            [input.userId, input.environment, now],
          )
        ).rows.sort(byExpiryThenPurchase);

        let leftToAllocate = remainingNeeded;
        for (const pack of packRows) {
          const free = Math.max(0, pack.credits_total - pack.credits_reserved - pack.credits_consumed);
          packAvailTotal += free;
          if (leftToAllocate <= 0 || free <= 0) continue;
          const take = Math.min(leftToAllocate, free);
          await tx.query(
            'update user_credit_packs set credits_reserved = credits_reserved + $2, updated_at = $3 where id = $1',
            [pack.id, take, now],
          );
          packAllocations.push({ packId: pack.id, credits: take });
          leftToAllocate -= take;
        }

        if (leftToAllocate > 0) {
          throw new InsufficientCreditsRollback(input.credits, subAvail + packAvailTotal);
        }
      }

      const packTake = packAllocations.reduce((s, a) => s + a.credits, 0);
      await tx.query(
        `insert into user_credit_reservations(
           id, run_ref, user_id, environment, total_credits,
           subscription_credits, pack_credits, pack_allocations, state, reason, created_at
         ) values($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'reserved', $9, $10)`,
        [
          randomUUID(),
          input.runRef,
          input.userId,
          input.environment,
          input.credits,
          subTake,
          packTake,
          JSON.stringify(packAllocations),
          input.reason,
          now,
        ],
      );

      return {
        ok: true,
        bypassed: false,
        alreadyReserved: false,
        totalCredits: input.credits,
        subscriptionCredits: subTake,
        packCredits: packTake,
      };
    });
  } catch (err) {
    if (err instanceof InsufficientCreditsRollback) {
      return {
        ok: false,
        code: 'insufficient_credits',
        needed: err.needed,
        available: err.available,
      };
    }
    throw err;
  }
}

/**
 * Settles a credit reservation into `'consumed'` (success OR provider-billed failure) or
 * `'released'` (unbilled failure / pre-submit rejection).
 *
 * Follows the exact global lock order:
 *   creator_subscriptions -> creator_subscription_periods -> user_credit_packs -> user_credit_reservations.
 */
export async function settleFreestyleCredits(
  sql: SqlRunner,
  runRef: string,
  outcome: 'consumed' | 'released',
  now: Date = new Date(),
): Promise<void> {
  if (!UUID_RE.test(runRef)) return;
  if (!(await freestyleCreditTablesReady(sql))) return;

  const found = (
    await sql.query<ReservationRow>(
      "select * from user_credit_reservations where run_ref = $1 and state = 'reserved'",
      [runRef],
    )
  ).rows[0];
  if (!found) return;

  await sql.transaction(async (tx) => {
    if (found.subscription_credits > 0) {
      const usage = (
        await tx.query<{ subscription_id: string; period_id: string; units: number }>(
          "select subscription_id, period_id, units from creator_subscription_usage where render_ref = $1 and state = 'reserved'",
          [runRef],
        )
      ).rows[0];
      if (usage) {
        await tx.query('select id from creator_subscriptions where id = $1 for update', [usage.subscription_id]);
        await tx.query('select id from creator_subscription_periods where id = $1 for update', [usage.period_id]);
        const updatedUsage = await tx.query<{ units: number }>(
          `update creator_subscription_usage
              set state = $2, settled_at = $3
            where render_ref = $1 and state = 'reserved'
            returning units`,
          [runRef, outcome, now],
        );
        if (updatedUsage.rows.length > 0) {
          await tx.query(
            `update creator_subscription_periods
                set reserved_units = greatest(0, reserved_units - $2),
                    consumed_units = consumed_units + $3
              where id = $1`,
            [usage.period_id, usage.units, outcome === 'consumed' ? usage.units : 0],
          );
        }
      }
    }

    const allocations = Array.isArray(found.pack_allocations) ? found.pack_allocations : [];
    const sortedPackIds = [...new Set(allocations.map((a) => a.packId))].sort();
    if (sortedPackIds.length > 0) {
      await tx.query(
        'select id from user_credit_packs where id = any($1::uuid[]) order by id asc for update',
        [sortedPackIds],
      );
    }

    const settledRes = await tx.query<ReservationRow>(
      `update user_credit_reservations
          set state = $2,
              settled_credits = $3,
              settled_at = $4
        where run_ref = $1 and state = 'reserved'
        returning *`,
      [runRef, outcome, outcome === 'consumed' ? found.total_credits : 0, now],
    );
    if (settledRes.rows.length === 0) return;

    for (const alloc of allocations) {
      if (!UUID_RE.test(alloc.packId) || alloc.credits <= 0) continue;
      await tx.query(
        `update user_credit_packs
            set credits_reserved = greatest(0, credits_reserved - $2),
                credits_consumed = credits_consumed + $3,
                status = case
                  when status = 'active' and (credits_consumed + $3) >= credits_total then 'exhausted'
                  else status
                end,
                updated_at = $4
          where id = $1`,
        [alloc.packId, alloc.credits, outcome === 'consumed' ? alloc.credits : 0, now],
      );
    }
  });
}
