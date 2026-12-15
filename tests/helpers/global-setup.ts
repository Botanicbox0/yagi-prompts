import { performance } from 'node:perf_hooks';
import {
  ensureCoreSnapshot,
  ensurePromptsSnapshot,
  pruneStaleVitestSnapshots,
} from './pglite-snapshot';

export default async function setup(): Promise<void> {
  const t0 = performance.now();
  await pruneStaleVitestSnapshots();
  await ensureCoreSnapshot();
  await ensurePromptsSnapshot();
  const elapsed = Math.round(performance.now() - t0);
  console.log(`[vitest-pglite] snapshots ready (${elapsed}ms)`);
}
