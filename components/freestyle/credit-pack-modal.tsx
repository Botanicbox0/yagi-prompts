'use client';

import { useEffect, useState } from 'react';
import {
  FREESTYLE_CREDIT_PACKS,
  FREESTYLE_CREDIT_PACK_MAX_UNITS,
  FREESTYLE_CREDIT_PACK_MIN_UNITS,
  buildFreestyleCreditPack,
  parseFreestyleCreditPackId,
  type FreestyleCreditPackId,
} from '@/lib/freestyle/credit-packs';
import type { Locale } from '@/lib/i18n/config';
import { formatKrw } from '@/lib/i18n/format';
import { getFreestyleCopy } from '@/messages/freestyle-studio';

export interface CreditPackModalProps {
  open: boolean;
  locale: Locale;
  signedIn: boolean;
  sessionId: string | null;
  initialPackId?: FreestyleCreditPackId;
  theme?: 'light' | 'dark';
  onClose: () => void;
}

export function CreditPackModal({
  open,
  locale,
  signedIn,
  sessionId,
  initialPackId = 'pack_3k',
  theme = 'dark',
  onClose,
}: CreditPackModalProps) {
  const dark = theme === 'dark';
  const copy = getFreestyleCopy(locale);
  const initialUnits = parseFreestyleCreditPackId(initialPackId)?.units ?? 3;
  const [selectedUnits, setSelectedUnits] = useState<number>(initialUnits);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedUnits(parseFreestyleCreditPackId(initialPackId)?.units ?? 3);
      setErrorCode(null);
      setBusy(false);
    }
  }, [open, initialPackId]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const selectedPack = buildFreestyleCreditPack(selectedUnits) ?? FREESTYLE_CREDIT_PACKS[1]!;
  const numLocale = locale === 'en' ? 'en-US' : 'ko-KR';

  function updateUnits(nextUnits: number) {
    if (!Number.isFinite(nextUnits)) return;
    const clamped = Math.max(
      FREESTYLE_CREDIT_PACK_MIN_UNITS,
      Math.min(FREESTYLE_CREDIT_PACK_MAX_UNITS, Math.round(nextUnits)),
    );
    setSelectedUnits(clamped);
  }

  async function startCheckout() {
    if (busy) return;
    if (!signedIn) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(`/${locale}/direct`)}`);
      return;
    }
    setBusy(true);
    setErrorCode(null);
    try {
      const res = await fetch('/api/billing/toss/credit-packs/orders', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          units: selectedPack.units,
          packId: selectedPack.id,
          locale,
          returnSessionId: sessionId,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        checkoutUrl?: string;
      };
      if (res.status === 401) {
        window.location.assign(`/auth/signin?next=${encodeURIComponent(`/${locale}/direct`)}`);
        return;
      }
      if (!res.ok || !data.ok || !data.checkoutUrl) {
        setErrorCode(data.code ?? 'unavailable');
        setBusy(false);
        return;
      }
      window.location.assign(data.checkoutUrl);
    } catch {
      setErrorCode('unavailable');
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="freestyle-topup-title"
      data-freestyle-topup-modal
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#08080A]/75 p-0 backdrop-blur-[8px] sm:items-center sm:p-4"
    >
      <div
        className={`max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[20px] border p-6 sm:rounded-[20px] ${
          dark
            ? 'border-white/[0.12] bg-[#101013] text-[#EFEFF1]'
            : 'border-[#E4E4E7] bg-white text-[#09090B]'
        }`}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="freestyle-topup-title" className={`text-xl font-bold ${dark ? 'text-[#EFEFF1]' : 'text-[#09090B]'}`}>
              {copy.topupModalTitle}
            </h2>
            <p className={`mt-1 text-sm ${dark ? 'text-[#EFEFF1]/65' : 'text-[#52525B]'}`}>
              {copy.topupModalSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.closeLabel}
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-medium ${
              dark
                ? 'bg-[#17171C] text-[#EFEFF1] hover:bg-white/[0.12]'
                : 'bg-[#F4F4F5] text-[#09090B] hover:bg-[#E4E4E7]'
            }`}
          >
            ✕
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          {FREESTYLE_CREDIT_PACKS.map((pack) => {
            const active = selectedUnits === pack.units;
            const badgeText =
              pack.badge === 'popular'
                ? copy.topupPopularBadge
                : pack.badge === 'best_value'
                  ? copy.topupBestBadge
                  : null;
            return (
              <button
                key={pack.id}
                type="button"
                data-credit-pack-option={pack.id}
                aria-pressed={active}
                onClick={() => updateUnits(pack.units)}
                className={[
                  'flex w-full flex-col items-start justify-between gap-1 rounded-[14px] border p-3.5 text-left transition-colors duration-[160ms]',
                  dark
                    ? active
                      ? 'border-[#EFEFF1]/45 bg-[#17171C]'
                      : 'border-white/[0.08] bg-[#17171C]/60 hover:border-white/[0.2]'
                    : active
                      ? 'border-[#09090B] bg-[#F4F4F5]'
                      : 'border-[#E4E4E7] bg-white hover:border-[#09090B]/30',
                ].join(' ')}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className={`text-sm font-bold tabular-nums ${dark ? 'text-[#EFEFF1]' : 'text-[#09090B]'}`}>
                    {pack.credits.toLocaleString(numLocale)} cr
                  </span>
                  {badgeText && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        dark ? 'bg-[#EFEFF1] text-[#09090B]' : 'bg-[#09090B] text-white'
                      }`}
                    >
                      {badgeText}
                    </span>
                  )}
                </div>
                <span className={`text-xs font-semibold tabular-nums ${dark ? 'text-[#EFEFF1]/65' : 'text-[#52525B]'}`}>
                  {formatKrw(pack.amountKrw, locale)}
                </span>
              </button>
            );
          })}
        </div>

        <div
          className={`mt-4 rounded-[14px] border p-4 ${
            dark ? 'border-white/[0.08] bg-[#17171C]' : 'border-[#E4E4E7] bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={`text-xs font-semibold ${dark ? 'text-[#EFEFF1]' : 'text-[#09090B]'}`}>
              {copy.topupCustomLabel}
            </span>
            <span className={`text-[11px] tabular-nums ${dark ? 'text-[#EFEFF1]/55' : 'text-[#71717A]'}`}>
              {copy.topupUnitRateHint}
            </span>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              data-credit-pack-decrement
              disabled={selectedUnits <= FREESTYLE_CREDIT_PACK_MIN_UNITS}
              onClick={() => updateUnits(selectedUnits - 1)}
              className={`inline-flex h-11 min-w-[76px] items-center justify-center rounded-full border px-3 text-xs font-semibold tabular-nums disabled:opacity-40 ${
                dark
                  ? 'border-white/[0.12] bg-[#101013] text-[#EFEFF1] hover:border-white/[0.24]'
                  : 'border-[#E4E4E7] bg-[#F4F4F5] text-[#09090B] hover:bg-[#E4E4E7]'
              }`}
            >
              -1,000
            </button>
            <div
              className={`flex min-w-0 flex-1 items-center justify-center gap-2 rounded-full border px-3 py-1.5 ${
                dark ? 'border-white/[0.12] bg-[#08080A]' : 'border-[#E4E4E7] bg-[#FAFAFA]'
              }`}
            >
              <input
                type="number"
                min={FREESTYLE_CREDIT_PACK_MIN_UNITS}
                max={FREESTYLE_CREDIT_PACK_MAX_UNITS}
                step={1}
                aria-label={copy.topupCustomLabel}
                data-credit-pack-units-input
                value={selectedUnits}
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10);
                  if (!Number.isNaN(parsed)) updateUnits(parsed);
                }}
                className={`w-14 bg-transparent text-center text-sm font-bold tabular-nums focus:outline-none ${
                  dark ? 'text-[#EFEFF1]' : 'text-[#09090B]'
                }`}
              />
              <span className={`text-xs font-medium tabular-nums ${dark ? 'text-[#EFEFF1]/65' : 'text-[#52525B]'}`}>
                × 1,000 cr = {selectedPack.credits.toLocaleString(numLocale)} cr
              </span>
            </div>
            <button
              type="button"
              data-credit-pack-increment
              disabled={selectedUnits >= FREESTYLE_CREDIT_PACK_MAX_UNITS}
              onClick={() => updateUnits(selectedUnits + 1)}
              className={`inline-flex h-11 min-w-[76px] items-center justify-center rounded-full border px-3 text-xs font-semibold tabular-nums disabled:opacity-40 ${
                dark
                  ? 'border-white/[0.12] bg-[#101013] text-[#EFEFF1] hover:border-white/[0.24]'
                  : 'border-[#E4E4E7] bg-[#F4F4F5] text-[#09090B] hover:bg-[#E4E4E7]'
              }`}
            >
              +1,000
            </button>
          </div>
          <p className={`mt-2.5 text-xs font-semibold tabular-nums ${dark ? 'text-[#EFEFF1]' : 'text-[#09090B]'}`}>
            {copy.topupSelectedSummaryPattern
              .replace('{credits}', selectedPack.credits.toLocaleString(numLocale))
              .replace('{amount}', formatKrw(selectedPack.amountKrw, locale))}
          </p>
        </div>

        <p
          className={`mt-4 rounded-[12px] p-3 text-xs leading-relaxed ${
            dark ? 'bg-[#17171C] text-[#EFEFF1]/65' : 'bg-[#F4F4F5] text-[#52525B]'
          }`}
        >
          {copy.topupModalValidity} · {copy.topupModalDeductionNote}
        </p>

        {errorCode && (
          <p role="alert" className={`mt-3 text-xs font-medium ${dark ? 'text-[#FF8CC6]' : 'text-[#B91C1C]'}`}>
            {copy.errors[errorCode] ?? copy.errors.unavailable}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className={`inline-flex min-h-11 items-center rounded-full border px-5 text-sm font-medium ${
              dark
                ? 'border-white/[0.12] bg-[#17171C] text-[#EFEFF1] hover:border-white/[0.24]'
                : 'border-[#E4E4E7] bg-white text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            {copy.cancelLabel}
          </button>
          <button
            type="button"
            data-credit-pack-submit
            disabled={busy}
            onClick={() => void startCheckout()}
            className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F] disabled:opacity-45"
          >
            {signedIn
              ? `${formatKrw(selectedPack.amountKrw, locale)} · ${copy.topupPayCta}`
              : copy.signInCta}
          </button>
        </div>
      </div>
    </div>
  );
}
