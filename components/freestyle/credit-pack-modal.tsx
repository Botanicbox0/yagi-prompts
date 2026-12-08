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
  onClose: () => void;
}

export function CreditPackModal({
  open,
  locale,
  signedIn,
  sessionId,
  initialPackId = 'pack_3k',
  onClose,
}: CreditPackModalProps) {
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#09090B]/45 p-0 sm:items-center sm:p-4"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[20px] border border-[#E4E4E7] bg-white p-6 sm:rounded-[20px]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="freestyle-topup-title" className="text-xl font-bold text-[#09090B]">
              {copy.topupModalTitle}
            </h2>
            <p className="mt-1 text-sm text-[#52525B]">{copy.topupModalSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.closeLabel}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F4F4F5] text-sm font-medium text-[#09090B] hover:bg-[#E4E4E7]"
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
                  active
                    ? 'border-[#09090B] bg-[#F4F4F5]'
                    : 'border-[#E4E4E7] bg-white hover:border-[#09090B]/30',
                ].join(' ')}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-bold tabular-nums text-[#09090B]">
                    {pack.credits.toLocaleString(numLocale)} cr
                  </span>
                  {badgeText && (
                    <span className="rounded-full bg-[#09090B] px-2 py-0.5 text-[10px] font-semibold text-white">
                      {badgeText}
                    </span>
                  )}
                </div>
                <span className="text-xs font-semibold tabular-nums text-[#52525B]">
                  {formatKrw(pack.amountKrw, locale)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-[14px] border border-[#E4E4E7] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#09090B]">{copy.topupCustomLabel}</span>
            <span className="text-[11px] tabular-nums text-[#71717A]">{copy.topupUnitRateHint}</span>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              data-credit-pack-decrement
              disabled={selectedUnits <= FREESTYLE_CREDIT_PACK_MIN_UNITS}
              onClick={() => updateUnits(selectedUnits - 1)}
              className="inline-flex h-11 min-w-[76px] items-center justify-center rounded-full border border-[#E4E4E7] bg-[#F4F4F5] px-3 text-xs font-semibold tabular-nums text-[#09090B] hover:bg-[#E4E4E7] disabled:opacity-40"
            >
              -1,000
            </button>
            <div className="flex min-w-0 flex-1 items-center justify-center gap-2 rounded-full border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5">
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
                className="w-14 bg-transparent text-center text-sm font-bold tabular-nums text-[#09090B] focus:outline-none"
              />
              <span className="text-xs font-medium tabular-nums text-[#52525B]">
                × 1,000 cr = {selectedPack.credits.toLocaleString(numLocale)} cr
              </span>
            </div>
            <button
              type="button"
              data-credit-pack-increment
              disabled={selectedUnits >= FREESTYLE_CREDIT_PACK_MAX_UNITS}
              onClick={() => updateUnits(selectedUnits + 1)}
              className="inline-flex h-11 min-w-[76px] items-center justify-center rounded-full border border-[#E4E4E7] bg-[#F4F4F5] px-3 text-xs font-semibold tabular-nums text-[#09090B] hover:bg-[#E4E4E7] disabled:opacity-40"
            >
              +1,000
            </button>
          </div>
          <p className="mt-2.5 text-xs font-semibold tabular-nums text-[#09090B]">
            {copy.topupSelectedSummaryPattern
              .replace('{credits}', selectedPack.credits.toLocaleString(numLocale))
              .replace('{amount}', formatKrw(selectedPack.amountKrw, locale))}
          </p>
        </div>

        <p className="mt-4 rounded-[12px] bg-[#F4F4F5] p-3 text-xs leading-relaxed text-[#52525B]">
          {copy.topupModalValidity} · {copy.topupModalDeductionNote}
        </p>

        {errorCode && (
          <p role="alert" className="mt-3 text-xs font-medium text-[#B91C1C]">
            {copy.errors[errorCode] ?? copy.errors.unavailable}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center rounded-full border border-[#E4E4E7] bg-white px-5 text-sm font-medium text-[#09090B] hover:bg-[#F4F4F5]"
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
