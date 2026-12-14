import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { DurationSlider } from '@/components/ui/duration-slider';
import { mountDom } from '@/tests/brands/_dom-harness';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

describe('DurationSlider primitive', () => {
  it('renders inline scrubber with clamped value, milestone ticks, clickable snap, and keyboard nav', async () => {
    const seen: number[] = [];
    function Harness() {
      const [sec, setSec] = useState(22);
      return (
        <DurationSlider
          variant="inline"
          min={2}
          max={45}
          value={sec}
          label="Total duration"
          onChange={(next) => {
            seen.push(next);
            setSec(next);
          }}
        />
      );
    }

    const dom = await mountDom(<Harness />);
    cleanups.push(() => dom.unmount());

    const slider = dom.query('[role="slider"]')!;
    expect(slider).toBeTruthy();
    expect(slider.getAttribute('aria-valuemin')).toBe('2');
    expect(slider.getAttribute('aria-valuemax')).toBe('45');
    expect(slider.getAttribute('aria-valuenow')).toBe('22');
    expect(dom.query('[data-duration-readout]')?.textContent).toBe('22s');

    // Click milestone tick 30
    await dom.click('[data-duration-tick="30"]');
    expect(slider.getAttribute('aria-valuenow')).toBe('30');
    expect(dom.query('[data-duration-readout]')?.textContent).toBe('30s');

    // Keyboard steps: ArrowRight (+1), ArrowLeft (-1), PageUp (+5), Home (2), End (45)
    await dom.keyDown('ArrowRight', { target: slider });
    expect(slider.getAttribute('aria-valuenow')).toBe('31');

    await dom.keyDown('ArrowLeft', { target: slider });
    expect(slider.getAttribute('aria-valuenow')).toBe('30');

    await dom.keyDown('PageUp', { target: slider });
    expect(slider.getAttribute('aria-valuenow')).toBe('35');

    await dom.keyDown('Home', { target: slider });
    expect(slider.getAttribute('aria-valuenow')).toBe('2');

    await dom.keyDown('End', { target: slider });
    expect(slider.getAttribute('aria-valuenow')).toBe('45');
    expect(seen).toEqual([30, 31, 30, 35, 2, 45]);
  });

  it('supports popover trigger chip, dialog open, tick selection, and Escape dismissal', async () => {
    function PopoverHarness() {
      const [sec, setSec] = useState(5);
      return (
        <DurationSlider
          variant="popover"
          min={2}
          max={45}
          value={sec}
          label="총 길이"
          formatValue={(n) => `${n}초`}
          onChange={setSec}
          data-control="seconds"
        />
      );
    }

    const dom = await mountDom(<PopoverHarness />);
    cleanups.push(() => dom.unmount());

    const trigger = dom.query('[data-duration-chip-trigger]')!;
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(dom.query('[data-duration-popover]')).toBeNull();

    await dom.click('[data-duration-chip-trigger]');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(dom.query('[data-duration-popover]')?.getAttribute('role')).toBe('dialog');

    await dom.click('[data-duration-tick="20"]');
    expect(trigger.textContent).toContain('20초');

    await dom.keyDown('Escape', { target: trigger });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(dom.query('[data-duration-popover]')).toBeNull();
  });
});
