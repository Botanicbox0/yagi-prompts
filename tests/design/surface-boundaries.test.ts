import { describe, expect, it } from 'vitest';
import { checkSurfaceBoundaries } from '../../scripts/check-surface-boundaries';

describe('TWINGS 3-surface UI import boundaries', () => {
  it('blocks consumer from importing admin/(brand) and brand from importing admin', () => {
    const result = checkSurfaceBoundaries(process.cwd());
    expect(result.checkedFiles).toBeGreaterThan(100);
    expect(result.allowlistedLegacyEdges).toBeLessThanOrEqual(2);
    expect(result.violations).toEqual([]);
  });
});
