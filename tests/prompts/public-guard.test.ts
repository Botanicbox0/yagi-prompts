import { describe, expect, it } from 'vitest';
import {
  assertNoTestMarkersForCloudPublish,
  findForbiddenPublicMarkers,
  FORBIDDEN_PUBLIC_MARKERS,
  PUBLISH_BLOCKED_TEST_MARKERS,
} from '@/lib/prompts/public-guard';

describe('public-guard markers & cloud publish block', () => {
  it('detects internal pipeline and test markers case-insensitively', () => {
    expect(findForbiddenPublicMarkers('Clean studio portrait photography.')).toEqual([]);
    expect(
      findForbiddenPublicMarkers('test only [local fixture] recipe v2 stage 01 {{selfie}}'),
    ).toEqual([...FORBIDDEN_PUBLIC_MARKERS]);
    expect(
      findForbiddenPublicMarkers('RECIPE V2 teaser only', PUBLISH_BLOCKED_TEST_MARKERS),
    ).toEqual([]);
  });

  it('blocks TEST ONLY and [Local fixture] only when PLAYBOOK_MODE=cloud', () => {
    const fields = ['Editorial Portrait', '[Local fixture] smoky makeup prompt', 'TEST ONLY note'];
    expect(assertNoTestMarkersForCloudPublish(fields, { PLAYBOOK_MODE: 'local' })).toEqual([]);
    expect(assertNoTestMarkersForCloudPublish(fields, { PLAYBOOK_MODE: 'cloud' })).toEqual([
      'TEST ONLY',
      '[Local fixture]',
    ]);
    expect(
      assertNoTestMarkersForCloudPublish(['Clean Portrait', null, undefined], {
        PLAYBOOK_MODE: 'cloud',
      }),
    ).toEqual([]);
  });
});
