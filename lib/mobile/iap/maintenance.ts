import 'server-only';
import { getSqlRunner } from '@/lib/db/connect';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { closeExpiredAppleSubscriptions } from './apple-subscriptions';

/**
 * The store side of the subscription tick. It needs no card-payment configuration and makes no network
 * call, so it runs on every authorized tick, whether or not card subscriptions are configured or approved
 * on this deployment. It never throws: a failure here must not stop the card-side maintenance beside it.
 */
export async function runStoreSubscriptionMaintenance(sql?: SqlRunner | null, now = new Date()): Promise<{ closed: number }> {
  try {
    const runner = sql ?? await getSqlRunner();
    if (!runner) return { closed: 0 };
    return { closed: await closeExpiredAppleSubscriptions(runner, now) };
  } catch {
    return { closed: 0 };
  }
}
