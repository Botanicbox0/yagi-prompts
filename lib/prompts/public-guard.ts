/**
 * Guards against shipping internal QA markers (`TEST ONLY`, `[Local fixture]`, etc.) into public
 * consumer surfaces or live cloud template publications. Pure helper safe in client or server.
 */

export const FORBIDDEN_PUBLIC_MARKERS = [
  'TEST ONLY',
  '[Local fixture]',
  'RECIPE V2',
  'STAGE 01',
  '{{selfie}}',
] as const;

export const PUBLISH_BLOCKED_TEST_MARKERS = [
  'TEST ONLY',
  '[Local fixture]',
] as const;

export function findForbiddenPublicMarkers(
  text: string,
  markers: readonly string[] = FORBIDDEN_PUBLIC_MARKERS,
): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  return markers.filter((marker) => lower.includes(marker.toLowerCase()));
}

export function assertNoTestMarkersForCloudPublish(
  fields: ReadonlyArray<string | null | undefined>,
  env: Record<string, string | undefined> = process.env,
): string[] {
  if (env.PLAYBOOK_MODE !== 'cloud') return [];
  const combined = fields
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .join('\n');
  return findForbiddenPublicMarkers(combined, PUBLISH_BLOCKED_TEST_MARKERS);
}
