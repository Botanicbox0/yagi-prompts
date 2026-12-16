'use client';

import { useMemo, useState } from 'react';
import { COST_ASSUMPTIONS } from '@/lib/twings/cost-model';
import {
  CREDIT_NET_KRW,
  FOUNDER_CREDIT_PLANS,
  IMAGE_MARGIN,
  NET_SHARE,
  STORE_FEE_RATE_SMALL_BUSINESS,
  STORE_FEE_RATE_STANDARD,
  VIDEO_MARGIN,
} from '@/lib/twings/template-price';
import { SUBSCRIPTION_PLANS, SUBSCRIPTION_PLAN_IDS } from '@/lib/creator-subscriptions/plans';
import { STORE_IAP_PACKS } from '@/lib/mobile/iap/catalog';
import { quoteVideo, type VideoModelKey } from '@/lib/video/models';
import { IMAGE_ENGINES, type ImageEngineId } from '@/lib/images/engines';

export type PaymentChannel = 'web_toss' | 'google_play_15' | 'ios_small_15' | 'ios_standard_30';

interface VideoModelRow {
  id: string;
  label: string;
  source: 'Sunra' | 'BytePlus ModelArk' | 'Kling Official';
  model: VideoModelKey;
  resolutions: Array<'480p' | '720p' | '1080p'>;
  note: string;
}

const VIDEO_MODEL_ROWS: readonly VideoModelRow[] = [
  {
    id: 'happywan',
    label: 'HappyWan (주력 기본)',
    source: 'Sunra',
    model: 'happywan',
    resolutions: ['480p', '720p', '1080p'],
    note: '최대 45초 · 자연 현장음 · 10초 720p 기준 최저 단가',
  },
  {
    id: 'seedance-2.5',
    label: 'Seedance 2.5',
    source: 'BytePlus ModelArk',
    model: 'seedance-2.5',
    resolutions: ['480p', '720p', '1080p'],
    note: '프롬프트 최대 20,000자 · 멀티컷·고난도 안무 특화',
  },
  {
    id: 'seedance-2.0',
    label: 'Seedance 2.0',
    source: 'BytePlus ModelArk',
    model: 'seedance-2.0',
    resolutions: ['480p', '720p', '1080p'],
    note: '15초 이하 안정형 멀티컷 엔진',
  },
  {
    id: 'magi-2',
    label: 'MAGI-2 (1080p 전용)',
    source: 'Sunra',
    model: 'magi-2',
    resolutions: ['1080p'],
    note: '네이티브 1080p 고정 단가 · 인물 립싱크/감정선',
  },
];

const IMAGE_MODEL_IDS: readonly { id: ImageEngineId; source: string; note: string }[] = [
  { id: 'seedream-5.5', source: 'BytePlus ModelArk', note: '실사 인물·패션 화보 기본 모델' },
  { id: 'gpt-image-2.6-flare', source: 'OpenAI / Sunra', note: '타이포·포스터·레이아웃 고속 모델' },
  { id: 'gpt-image-2.6-sunburst', source: 'OpenAI / Sunra', note: '고정밀 타이포·에디토리얼 포스터' },
  { id: 'nano-banana-3', source: 'Google Gemini / Sunra', note: '의상 앞/뒤 2패널 시트 기본 모델' },
  { id: 'nano-banana-pro', source: 'Google Gemini / Sunra', note: '복합 인물 구도·고해상도 2K 화보' },
];

const CHANNEL_META: Record<PaymentChannel, { label: string; feeRate: number; short: string }> = {
  web_toss: { label: '웹 결제 (Toss PG 3.4%)', feeRate: 1 - NET_SHARE, short: 'Web 3.4%' },
  google_play_15: { label: 'Google Play (구독 Day-1 15%)', feeRate: STORE_FEE_RATE_SMALL_BUSINESS, short: 'Play 15%' },
  ios_small_15: { label: 'Apple iOS Small Business (15%)', feeRate: STORE_FEE_RATE_SMALL_BUSINESS, short: 'iOS 15%' },
  ios_standard_30: { label: 'Apple iOS Standard (30%)', feeRate: STORE_FEE_RATE_STANDARD, short: 'iOS 30%' },
};

/**
 * Fraction of a VAT-inclusive KRW payment retained after VAT and channel fees.
 * - `web_toss`: `NET_SHARE` already deducts both 10% VAT and 3.4% Toss PG fee (never divide by 1.1 twice).
 * - Store channels: strip 10% VAT first, then deduct the store's 15% or 30% commission.
 */
export function netRevenueShareForChannel(channel: PaymentChannel): number {
  if (channel === 'web_toss') return NET_SHARE;
  return (1 - CHANNEL_META[channel].feeRate) / (1 + COST_ASSUMPTIONS.vatRate);
}

export interface UnitEconomicsSimulatorProps {
  theme?: 'dark' | 'light';
}

export function UnitEconomicsSimulator({ theme = 'dark' }: UnitEconomicsSimulatorProps) {
  const isDark = theme === 'dark';
  const [fx, setFx] = useState<number>(COST_ASSUMPTIONS.krwPerUsd);
  const [marginPct, setMarginPct] = useState<number>(Math.round(VIDEO_MARGIN.target * 100));
  const [channel, setChannel] = useState<PaymentChannel>('web_toss');
  const [currency, setCurrency] = useState<'KRW' | 'USD'>('KRW');
  const [makerRaiseKrw, setMakerRaiseKrw] = useState<number>(0);

  const netShare = netRevenueShareForChannel(channel);
  const marginRate = marginPct / 100;

  const fmtMoney = (usd: number): string => {
    if (currency === 'USD') {
      return `$${usd < 0.1 ? usd.toFixed(4) : usd.toFixed(3)}`;
    }
    return `${Math.round(usd * fx).toLocaleString('ko-KR')}원`;
  };

  const fmtKrwOrUsd = (krw: number): string => {
    if (currency === 'USD') return `$${(krw / fx).toFixed(2)}`;
    return `${Math.round(krw).toLocaleString('ko-KR')}원`;
  };

  const creditsForUsd = (providerUsd: number, includeRaise = true): number => {
    const netUnitKrw = providerUsd * fx;
    const grossNeededKrw = netUnitKrw / Math.max(0.05, 1 - marginRate);
    const baseCr = Math.max(1, Math.ceil(grossNeededKrw / CREDIT_NET_KRW));
    const raiseCr = includeRaise && makerRaiseKrw > 0 ? Math.ceil((makerRaiseKrw * NET_SHARE) / CREDIT_NET_KRW) : 0;
    return baseCr + raiseCr;
  };

  const videoMetrics = useMemo(() => {
    return VIDEO_MODEL_ROWS.map((row) => {
      const perRes = (['480p', '720p', '1080p'] as const).map((res) => {
        if (!row.resolutions.includes(res)) return { res, available: false as const };
        const q10 = quoteVideo({ model: row.model, seconds: 10, resolution: res, aspect: '9:16' });
        if (!q10) return { res, available: false as const };
        const perSecUsd = q10.providerUsd / 10;
        const tenSecUsd = q10.providerUsd;
        return {
          res,
          available: true as const,
          perSecUsd,
          tenSecUsd,
          tenSecCredits: creditsForUsd(tenSecUsd),
          tenSecRetailKrw: Math.ceil((tenSecUsd * fx) / Math.max(0.05, netShare * (1 - marginRate)) / 100) * 100,
        };
      });
      return { ...row, perRes };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fx, marginPct, channel, makerRaiseKrw]);

  const planRows = useMemo(() => {
    return SUBSCRIPTION_PLAN_IDS.map((planId) => {
      const plan = SUBSCRIPTION_PLANS[planId];
      const founderPlan = FOUNDER_CREDIT_PLANS[planId];
      const priceKrw =
        channel === 'web_toss'
          ? plan.amountKrw
          : channel === 'google_play_15'
            ? plan.googlePlayAmountKrw
            : channel === 'ios_small_15'
              ? plan.appStoreAmountKrw
              : plan.appStoreStandard30AmountKrw;
      const netSettlementKrw = priceKrw * netShare;
      const maxProviderCostKrw = (plan.monthlyUnits * CREDIT_NET_KRW) * (1 - VIDEO_MARGIN.target);
      const netMarginPct = netSettlementKrw > 0 ? ((netSettlementKrw - maxProviderCostKrw) / netSettlementKrw) * 100 : 0;
      return {
        planId,
        label: plan.name,
        credits: plan.monthlyUnits,
        priceKrw,
        netSettlementKrw: Math.round(netSettlementKrw),
        netMarginPct,
        happyWan720Count: founderPlan.maxHappyWan10s720p,
        imageCount: Math.floor(plan.monthlyUnits / 7),
      };
    });
  }, [channel, netShare]);

  const cardCls = isDark
    ? 'rounded-2xl border border-white/[0.08] bg-[#101013] p-5 text-[#F4F4F6]'
    : 'rounded-2xl border border-[#E4E4E7] bg-white p-5 text-[#09090B] shadow-[0_1px_2px_rgba(9,9,11,0.04)]';
  const subCardCls = isDark
    ? 'rounded-xl border border-white/[0.08] bg-[#0B0C0E] p-3.5'
    : 'rounded-xl border border-[#ECECEF] bg-[#FAFAFB] p-3.5';
  const mutedCls = isDark ? 'text-[#9CA3AF]' : 'text-[#52525B]';
  const borderCls = isDark ? 'border-white/[0.08]' : 'border-[#ECECEF]';

  return (
    <section data-loom-economics-simulator className="space-y-5">
      <div className={cardCls}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className={`font-mono text-[11px] font-semibold uppercase tracking-wider ${isDark ? 'text-[#60A5FA]' : 'text-[#3063A7]'}`}>
              LIVE SSOT UNIT ECONOMICS · SOURCE · 1S / 10S HOVER · STORE DIFFERENTIAL
            </p>
            <h3 className="mt-1 text-lg font-bold tracking-tight">
              모델별 초당·10초 원가 &amp; 8% 마진 · 스토어 차등가 시뮬레이터
            </h3>
            <p className={`mt-1 text-xs ${mutedCls}`}>
              실제 과금 모듈(<code>template-price.ts</code> · <code>plans.ts</code> · <code>video/models.ts</code>)을 직접 읽어 계산합니다.
              표의 초당 단가에 마우스를 올리면 <strong>10초 원가·권장 크레딧·채널별 소비자가</strong>가 즉시 표시됩니다.
            </p>
          </div>
          <div className="inline-flex rounded-full border border-[#3875C5]/35 bg-[#3875C5]/10 p-0.5 text-xs font-semibold">
            {(['KRW', 'USD'] as const).map((cur) => (
              <button
                key={cur}
                type="button"
                data-sim-currency={cur}
                onClick={() => setCurrency(cur)}
                className={`rounded-full px-3 py-1 transition-colors ${
                  currency === cur
                    ? 'bg-[#3875C5] text-white'
                    : isDark
                      ? 'text-[#D4D4D8] hover:text-white'
                      : 'text-[#3063A7]'
                }`}
              >
                {cur === 'KRW' ? '₩ 원화' : '$ 달러'}
              </button>
            ))}
          </div>
        </div>

        {/* Interactive Controls */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className={subCardCls}>
            <div className="flex items-center justify-between text-xs">
              <span className={mutedCls}>적용 환율 (FX)</span>
              <strong className="font-mono">{fx.toLocaleString('ko-KR')}원/$</strong>
            </div>
            <input
              type="range"
              min={1300}
              max={1500}
              step={10}
              value={fx}
              onChange={(e) => setFx(Number(e.target.value))}
              className="mt-2 w-full accent-[#3875C5]"
            />
            <div className="mt-1 flex justify-between font-mono text-[10px] opacity-60">
              <span>1,300원</span>
              <span>기본 {COST_ASSUMPTIONS.krwPerUsd}원</span>
              <span>1,500원</span>
            </div>
          </div>

          <div className={subCardCls}>
            <div className="flex items-center justify-between text-xs">
              <span className={mutedCls}>목표 플랫폼 마진</span>
              <strong className="font-mono">{marginPct}%</strong>
            </div>
            <input
              type="range"
              min={5}
              max={15}
              step={1}
              value={marginPct}
              onChange={(e) => setMarginPct(Number(e.target.value))}
              className="mt-2 w-full accent-[#3875C5]"
            />
            <div className="mt-1 flex justify-between font-mono text-[10px] opacity-60">
              <span>5% 하한</span>
              <span>이미지 {Math.round(IMAGE_MARGIN.target * 100)}% / 영상 {Math.round(VIDEO_MARGIN.target * 100)}%</span>
              <span>15%</span>
            </div>
          </div>

          <div className={subCardCls}>
            <div className="flex items-center justify-between text-xs">
              <span className={mutedCls}>메이커 추가 가격 설정</span>
              <strong className="font-mono">+{makerRaiseKrw.toLocaleString('ko-KR')}원</strong>
            </div>
            <input
              type="range"
              min={0}
              max={5000}
              step={100}
              value={makerRaiseKrw}
              onChange={(e) => setMakerRaiseKrw(Number(e.target.value))}
              className="mt-2 w-full accent-[#3875C5]"
            />
            <div className="mt-1 flex justify-between font-mono text-[10px] opacity-60">
              <span>0원</span>
              <span>순수익 80% 메이커 정산</span>
              <span>+5,000원</span>
            </div>
          </div>

          <div className={subCardCls}>
            <span className={`block text-xs ${mutedCls}`}>결제 채널 (수수료)</span>
            <select
              data-sim-channel
              value={channel}
              onChange={(e) => setChannel(e.target.value as PaymentChannel)}
              className={`mt-2 w-full rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                isDark
                  ? 'border-white/[0.14] bg-[#131519] text-white'
                  : 'border-[#D4D4D8] bg-white text-[#09090B]'
              }`}
            >
              {(Object.keys(CHANNEL_META) as PaymentChannel[]).map((key) => (
                <option key={key} value={key}>
                  {CHANNEL_META[key].label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Video Models Per-Second + 10s Hover Table */}
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className={`border-b ${borderCls} text-[11px] ${mutedCls}`}>
                <th className="py-2 pr-3 font-semibold">영상 모델 · 공급사</th>
                <th className="py-2 px-3 font-semibold">480p Draft (초당 · hover 10초)</th>
                <th className="py-2 px-3 font-semibold">720p Standard (초당 · hover 10초)</th>
                <th className="py-2 px-3 font-semibold">1080p Master (초당 · hover 10초)</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${borderCls}`}>
              {videoMetrics.map((row) => (
                <tr key={row.id} data-sim-video-model={row.id}>
                  <td className="py-3 pr-3 align-top">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{row.label}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                          row.source === 'Sunra'
                            ? 'bg-[#3875C5]/15 text-[#60A5FA]'
                            : isDark
                              ? 'bg-white/[0.08] text-[#D4D4D8]'
                              : 'bg-[#F4F4F5] text-[#52525B]'
                        }`}
                      >
                        {row.source}
                      </span>
                    </div>
                    <p className={`mt-0.5 text-[11px] ${mutedCls}`}>{row.note}</p>
                  </td>
                  {row.perRes.map((cell) => (
                    <td key={cell.res} className="py-3 px-3 align-top">
                      {cell.available ? (
                        <div
                          title={`10초 원가: ${fmtMoney(cell.tenSecUsd)} · 권장 크레딧: ${cell.tenSecCredits} cr · ${CHANNEL_META[channel].short} 소비자가: ${fmtKrwOrUsd(cell.tenSecRetailKrw)}`}
                          className={`group relative inline-flex cursor-help flex-col rounded-lg border px-2.5 py-1.5 transition-colors ${
                            isDark
                              ? 'border-white/[0.08] bg-[#0B0C0E] hover:border-[#3875C5]'
                              : 'border-[#ECECEF] bg-[#FAFAFB] hover:border-[#3875C5]'
                          }`}
                        >
                          <span className="font-mono text-xs font-bold">
                            {fmtMoney(cell.perSecUsd)} /초
                          </span>
                          <span className={`font-mono text-[10px] ${mutedCls}`}>
                            10초 {fmtMoney(cell.tenSecUsd)} · {cell.tenSecCredits} cr
                          </span>
                          <span
                            className={`pointer-events-none absolute bottom-full left-0 z-20 mb-1.5 hidden w-56 rounded-lg border p-2 font-mono text-[10px] shadow-xl group-hover:block ${
                              isDark
                                ? 'border-[#3875C5]/50 bg-[#09090B] text-[#F4F4F6]'
                                : 'border-[#3875C5]/40 bg-[#09090B] text-white'
                            }`}
                          >
                            10초 원가: {fmtMoney(cell.tenSecUsd)}
                            <br />
                            10초 크레딧: {cell.tenSecCredits} cr
                            <br />
                            {CHANNEL_META[channel].short} 단건가: {fmtKrwOrUsd(cell.tenSecRetailKrw)}
                          </span>
                        </div>
                      ) : (
                        <span className={`font-mono text-[11px] ${mutedCls}`}>—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Image Models Row */}
        <div className={`mt-4 border-t ${borderCls} pt-4`}>
          <p className={`mb-2 text-xs font-semibold ${mutedCls}`}>이미지 엔진별 1장 단가 · 마진 {marginPct}% 기준 크레딧</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {IMAGE_MODEL_IDS.map((item) => {
              const spec = IMAGE_ENGINES[item.id];
              const usd = spec.usdPerRender;
              const cr = creditsForUsd(usd, false);
              return (
                <div key={item.id} className={subCardCls} title={`${item.source} · 10장 원가 ${fmtMoney(usd * 10)} (${cr * 10} cr)`}>
                  <p className="text-xs font-semibold">{spec.label}</p>
                  <p className={`text-[10px] ${mutedCls}`}>{item.source}</p>
                  <p className="mt-1.5 font-mono text-xs font-bold">
                    {fmtMoney(usd)} /장 · {cr} cr
                  </p>
                  <p className={`mt-0.5 text-[10px] ${mutedCls}`}>10장 {fmtMoney(usd * 10)}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Differential Subscription & IAP Store Matrix */}
      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold">
              구독 플랜 &amp; 스토어 차등가 순마진 검증 ({CHANNEL_META[channel].label})
            </h4>
            <p className={`mt-0.5 text-xs ${mutedCls}`}>
              HappyWan 10초 720p(160 cr) 기준 월 최대 제작 편수 및 부가세·스토어 수수료 차감 후 순마진율
            </p>
          </div>
          <span className="rounded-full bg-[#3875C5]/15 px-3 py-1 font-mono text-[11px] font-semibold text-[#60A5FA]">
            목표 순마진 ≥ 8% (iOS 15%·30% &amp; Play 15% 차등 적용)
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {planRows.map((p) => {
            const healthy = p.netMarginPct >= 7.5;
            return (
              <div key={p.planId} data-sim-plan={p.planId} className={subCardCls}>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">{p.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      healthy
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : 'bg-amber-500/15 text-amber-500'
                    }`}
                  >
                    순마진 {p.netMarginPct.toFixed(1)}%
                  </span>
                </div>
                <p className="mt-2 font-mono text-base font-bold">{fmtKrwOrUsd(p.priceKrw)} /월</p>
                <p className={`mt-1 text-[11px] ${mutedCls}`}>
                  {p.credits.toLocaleString('ko-KR')} cr · 이미지 최대 {p.imageCount}장
                  {p.happyWan720Count > 0 ? ` · HappyWan 10s 720p ${p.happyWan720Count}편` : ' · 이미지 전용'}
                </p>
                <p className={`mt-1 font-mono text-[10px] ${mutedCls}`}>
                  정산 순수령(VAT·수수료 제외): {fmtKrwOrUsd(p.netSettlementKrw)}
                </p>
              </div>
            );
          })}
        </div>

        <div className={`mt-4 border-t ${borderCls} pt-3`}>
          <p className={`mb-2 text-[11px] font-semibold ${mutedCls}`}>
            소모성 크레딧 팩 스토어 차등가 (원가 역마진 0% 검증 완료)
          </p>
          <div className="flex flex-wrap gap-2">
            {STORE_IAP_PACKS.map((pack) => {
              const displayKrw =
                channel === 'ios_standard_30' ? pack.standard30RetailKrw : pack.retailKrw;
              return (
                <div key={pack.productId} className={`rounded-lg border px-3 py-1.5 font-mono text-[11px] ${borderCls}`}>
                  <strong>{pack.credits.toLocaleString('ko-KR')} cr</strong> · {fmtKrwOrUsd(displayKrw)}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
