import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EngineArchitectureMap } from '@/components/loom/engine-architecture-map';
import {
  UnitEconomicsSimulator,
  netRevenueShareForChannel,
} from '@/components/loom/unit-economics-simulator';
import { COST_ASSUMPTIONS } from '@/lib/twings/cost-model';
import {
  NET_SHARE,
  STORE_FEE_RATE_SMALL_BUSINESS,
  STORE_FEE_RATE_STANDARD,
} from '@/lib/twings/template-price';

describe('UnitEconomicsSimulator & EngineArchitectureMap SSOT parity', () => {
  it('avoids double VAT deduction on web_toss while preserving VAT + store fee on mobile stores', () => {
    expect(netRevenueShareForChannel('web_toss')).toBeCloseTo(NET_SHARE, 10);
    expect(Math.round(4900 * netRevenueShareForChannel('web_toss'))).toBe(4288);

    const starterNet = 4900 * netRevenueShareForChannel('web_toss');
    const starterMaxCost = 430 * 10 * 0.92;
    const starterMarginPct = ((starterNet - starterMaxCost) / starterNet) * 100;
    expect(starterMarginPct).toBeGreaterThan(7.5);

    expect(netRevenueShareForChannel('google_play_15')).toBeCloseTo(
      (1 - STORE_FEE_RATE_SMALL_BUSINESS) / (1 + COST_ASSUMPTIONS.vatRate),
      10,
    );
    expect(netRevenueShareForChannel('ios_small_15')).toBeCloseTo(
      (1 - STORE_FEE_RATE_SMALL_BUSINESS) / (1 + COST_ASSUMPTIONS.vatRate),
      10,
    );
    expect(netRevenueShareForChannel('ios_standard_30')).toBeCloseTo(
      (1 - STORE_FEE_RATE_STANDARD) / (1 + COST_ASSUMPTIONS.vatRate),
      10,
    );
  });

  it('renders GPT Image 2.6 Sunburst and Flare identically at 13 cr and Starter web net settlement at 4,288원', () => {
    const html = renderToStaticMarkup(createElement(UnitEconomicsSimulator, { theme: 'dark' }));

    // Both 2.6 Flare & Sunburst price at $0.084 -> 118원 /장 · 13 cr (never the stale 92 cr)
    expect(html).toContain('GPT IMAGE 2.6 FLARE');
    expect(html).toContain('GPT IMAGE 2.6 SUNBURST');
    const matches13Cr = html.match(/118원 \/장 · 13 cr/g) ?? [];
    expect(matches13Cr.length).toBeGreaterThanOrEqual(2);
    expect(html).not.toContain('92 cr');

    // Web Starter (4,900원): net settlement 4,288원, margin 7.7% (no double VAT -> never 3,898원)
    expect(html).toContain('4,288원');
    expect(html).toContain('순마진 7.7%');
    expect(html).not.toContain('3,898원');
  });

  it('displays live FX 1,400원 SSOT and 20,000-char Seedance 2.5 limit in EngineArchitectureMap', () => {
    const html = renderToStaticMarkup(createElement(EngineArchitectureMap));

    expect(html).toContain('FX 1,400원');
    expect(html).not.toContain('FX 1,380원');
    expect(html).toContain('~1,470원');
    expect(html).toContain('160크레딧');
    expect(html).toContain('20,000자');
  });
});
