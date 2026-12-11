/**
 * Warm-instance bounded per-user rate limit for the multimodal campaign director endpoint.
 * Prevents abuse / runaway loops without requiring extra DB tables.
 */

const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_USER = 20;
const MAX_TRACKED_USERS = 4096;

const userBuckets = new Map<string, number[]>();

export function allowDirectorRequest(userId: string, now: number = Date.now()): boolean {
  const cutoff = now - WINDOW_MS;
  for (const [key, stamps] of userBuckets) {
    const active = stamps.filter((t) => t > cutoff);
    if (active.length === 0) {
      userBuckets.delete(key);
    } else if (active.length !== stamps.length) {
      userBuckets.set(key, active);
    }
  }

  const existing = userBuckets.get(userId) ?? [];
  const active = existing.filter((t) => t > cutoff);
  if (active.length >= MAX_REQUESTS_PER_USER) {
    userBuckets.set(userId, active);
    return false;
  }
  if (!userBuckets.has(userId) && userBuckets.size >= MAX_TRACKED_USERS) {
    return false;
  }
  userBuckets.set(userId, [...active, now]);
  return true;
}

export function resetDirectorRateLimitForTest(): void {
  userBuckets.clear();
}
