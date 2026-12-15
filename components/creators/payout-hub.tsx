'use client';

import { useState } from 'react';
import type { Locale } from '@/lib/i18n/config';
import type { MakerPayoutSummary, MakerPayoutTaxType } from '@/lib/creator-platform/payouts-service';

function won(n: number): string {
  return `${Math.round(n).toLocaleString('ko-KR')}원`;
}

function previewTaxBreakdown(grossKrw: number, taxType: MakerPayoutTaxType) {
  const gross = Math.max(0, Math.floor(grossKrw));
  if (taxType === 'kr_business_vat') {
    const vat = Math.floor(gross * 0.1);
    return { withholding: 0, vat, net: gross + vat };
  }
  if (taxType === 'global_usd') {
    return { withholding: 0, vat: 0, net: gross };
  }
  const incomeTax = Math.floor((gross * 0.03) / 10) * 10;
  const localTax = Math.floor((gross * 0.003) / 10) * 10;
  const withholding = incomeTax + localTax;
  return { withholding, vat: 0, net: Math.max(0, gross - withholding) };
}

export function MakerPayoutHub({
  initial,
  locale,
}: {
  initial: MakerPayoutSummary;
  locale: Locale;
}) {
  const isKo = locale !== 'en';
  const [summary, setSummary] = useState<MakerPayoutSummary>(initial);
  const [editingProfile, setEditingProfile] = useState(!initial.profile);
  const [confirmAction, setConfirmAction] = useState<'request_cash' | 'convert_credits' | null>(null);
  const [taxType, setTaxType] = useState<MakerPayoutTaxType>(initial.profile?.taxType ?? 'kr_individual_3_3');
  const [countryCode, setCountryCode] = useState(initial.profile?.countryCode ?? 'KR');
  const [legalName, setLegalName] = useState(initial.profile?.legalName ?? '');
  const [bankName, setBankName] = useState(initial.profile?.bankName ?? '');
  const [accountNumber, setAccountNumber] = useState('');
  const [taxId, setTaxId] = useState('');
  const [globalMethod, setGlobalMethod] = useState<'paypal' | 'wise' | 'stripe_connect'>(
    initial.profile?.globalPayoutMethod ?? 'wise',
  );
  const [globalHandle, setGlobalHandle] = useState(initial.profile?.globalPayoutHandle ?? '');
  const [busy, setBusy] = useState<'profile' | 'cash' | 'credits' | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  if (!summary.schemaReady || summary.isCompanyAccount) return null;

  const bonusPct = Math.round((summary.bonusMultiplier - 1) * 100);
  const canConvertCredits = summary.accruedKrw >= summary.minCreditConversionKrw;
  const canRequestCash = Boolean(summary.profile) && summary.accruedKrw >= summary.minCashPayoutKrw;
  const previewBonusCredits = Math.floor((summary.accruedKrw * summary.bonusMultiplier) / 10);
  const cashTax = previewTaxBreakdown(summary.accruedKrw, summary.profile?.taxType ?? taxType);

  const cashDisabledReason = !summary.profile
    ? isKo
      ? '계좌 정보를 먼저 등록해 주세요.'
      : 'Add your payout details first.'
    : summary.accruedKrw < summary.minCashPayoutKrw
      ? isKo
        ? `${won(summary.minCashPayoutKrw)}부터 현금 출금을 신청할 수 있어요 (현재 ${won(summary.accruedKrw)}).`
        : `Cash withdrawal starts at ${won(summary.minCashPayoutKrw)} (current ${won(summary.accruedKrw)}).`
      : null;

  const creditDisabledReason =
    summary.accruedKrw < summary.minCreditConversionKrw
      ? isKo
        ? `${won(summary.minCreditConversionKrw)}부터 크레딧으로 전환할 수 있어요.`
        : `Credit conversion starts at ${won(summary.minCreditConversionKrw)}.`
      : null;

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy('profile');
    setFeedback(null);
    try {
      const res = await fetch('/api/makers/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_profile',
          taxType,
          countryCode: taxType === 'global_usd' ? countryCode : 'KR',
          legalName,
          bankName: taxType === 'global_usd' ? null : bankName,
          accountNumber: taxType === 'global_usd' ? null : accountNumber || undefined,
          taxId: taxType === 'global_usd' ? null : taxId || undefined,
          globalPayoutMethod: taxType === 'global_usd' ? globalMethod : null,
          globalPayoutHandle: taxType === 'global_usd' ? globalHandle : null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        summary?: MakerPayoutSummary;
      };
      if (!res.ok || !json.ok || !json.summary) {
        setFeedback({
          tone: 'err',
          text: isKo
            ? '정산 정보를 저장하지 못했어요. 입력값을 확인한 뒤 다시 시도해 주세요.'
            : 'Could not save payout details. Please check your entries and try again.',
        });
        return;
      }
      setSummary(json.summary);
      setAccountNumber('');
      setTaxId('');
      setEditingProfile(false);
      setFeedback({
        tone: 'ok',
        text: isKo ? '정산 계좌와 세무 정보가 안전하게 저장됐어요.' : 'Payout and tax details saved securely.',
      });
    } catch {
      setFeedback({
        tone: 'err',
        text: isKo ? '네트워크 오류가 발생했어요. 잠시 후 다시 시도해 주세요.' : 'Network error. Please try again.',
      });
    } finally {
      setBusy(null);
    }
  }

  async function executePayout(action: 'request_cash' | 'convert_credits') {
    setBusy(action === 'convert_credits' ? 'credits' : 'cash');
    setFeedback(null);
    try {
      const res = await fetch('/api/makers/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        bonusCreditsGranted?: number;
        netPayoutKrw?: number;
        summary?: MakerPayoutSummary;
      };
      if (!res.ok || !json.ok || !json.summary) {
        setFeedback({
          tone: 'err',
          text: isKo
            ? '요청을 처리하지 못했어요. 잔액과 등록된 계좌 정보를 확인해 주세요.'
            : 'Request could not be completed. Please check your balance and payout info.',
        });
        return;
      }
      setSummary(json.summary);
      setConfirmAction(null);
      setFeedback({
        tone: 'ok',
        text:
          action === 'convert_credits'
            ? isKo
              ? `${(json.bonusCreditsGranted ?? 0).toLocaleString('ko-KR')} 크레딧(+${bonusPct}% 보너스 포함)이 스튜디오 지갑에 즉시 충전됐어요.`
              : `${(json.bonusCreditsGranted ?? 0).toLocaleString('en-US')} credits (+${bonusPct}% bonus) added instantly.`
            : isKo
              ? `현금 출금 신청이 접수됐어요(예상 실수령 ${won(json.netPayoutKrw ?? 0)}). 검토 후 영업일 3일 이내 송금됩니다.`
              : `Withdrawal submitted (${won(json.netPayoutKrw ?? 0)} estimated net after tax).`,
      });
    } catch {
      setFeedback({
        tone: 'err',
        text: isKo ? '네트워크 오류가 발생했어요. 잠시 후 다시 시도해 주세요.' : 'Network error. Please try again.',
      });
    } finally {
      setBusy(null);
    }
  }

  const profileTaxLabel = summary.profile
    ? summary.profile.taxType === 'kr_business_vat'
      ? isKo
        ? '사업자 세금계산서'
        : 'KR Business VAT'
      : summary.profile.taxType === 'global_usd'
        ? isKo
          ? '해외 정산'
          : 'Global payout'
        : isKo
          ? '개인 3.3% 원천징수'
          : 'KR Individual (3.3%)'
    : '';

  return (
    <section
      id="payouts"
      data-maker-payout-hub
      className="space-y-5 rounded-2xl border border-[#09090B]/[0.08] bg-white p-5 sm:p-7"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#09090B]">
            {isKo ? '정산 · 출금 관리' : 'Earnings & Payouts'}
          </h2>
          <p className="mt-1 text-sm text-[#63636B]">
            {isKo
              ? `템플릿 수익의 80%를 현금으로 출금하거나 +${bonusPct}% 보너스 크레딧으로 바로 전환할 수 있어요.`
              : `Withdraw your 80% template share as cash, or convert instantly to +${bonusPct}% bonus credits.`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditingProfile((prev) => !prev)}
          data-payout-profile-toggle
          className="inline-flex min-h-10 items-center rounded-full border border-[#09090B]/15 bg-white px-4 text-xs font-semibold text-[#09090B] hover:border-[#09090B]/40"
        >
          {editingProfile
            ? isKo
              ? '계좌 설정 닫기'
              : 'Close details'
            : summary.profile
              ? isKo
                ? '정산 계좌 수정'
                : 'Edit payout info'
              : isKo
                ? '정산 계좌 등록'
                : 'Set up payout info'}
        </button>
      </div>

      {/* Compact 3-stat monochrome summary strip */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
        <div className="rounded-xl border border-[#09090B]/[0.07] bg-[#F8F9FA] p-3.5 sm:p-4">
          <p className="text-xs font-medium text-[#63636B]">{isKo ? '출금 가능 잔액' : 'Available balance'}</p>
          <p data-payout-accrued className="mt-1 font-mono text-2xl font-bold text-[#09090B] tabular-nums">
            {won(summary.accruedKrw)}
          </p>
          <p className="mt-1 text-[11px] text-[#71717A]">
            {isKo
              ? `현금 ${won(summary.minCashPayoutKrw)}~ · 크레딧 ${won(summary.minCreditConversionKrw)}~`
              : `Cash from ${won(summary.minCashPayoutKrw)} · Credits from ${won(summary.minCreditConversionKrw)}`}
          </p>
        </div>
        <div className="rounded-xl border border-[#09090B]/[0.07] bg-[#F8F9FA] p-3.5 sm:p-4">
          <p className="text-xs font-medium text-[#63636B]">{isKo ? '출금 심사 대기' : 'Pending payout'}</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#09090B] tabular-nums">
            {won(summary.reservedKrw)}
          </p>
          <p className="mt-1 text-[11px] text-[#71717A]">
            {isKo ? `적립 ${summary.creditRoyaltyCount}건` : `${summary.creditRoyaltyCount} earnings`}
          </p>
        </div>
        <div className="rounded-xl border border-[#09090B]/[0.07] bg-[#F8F9FA] p-3.5 sm:p-4">
          <p className="text-xs font-medium text-[#63636B]">{isKo ? '누적 정산 완료' : 'Total settled'}</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#09090B] tabular-nums">
            {won(summary.paidTotalKrw)}
          </p>
          <p className="mt-1 text-[11px] text-[#71717A]">
            {summary.convertedCreditsTotal > 0
              ? isKo
                ? `+ 전환 ${summary.convertedCreditsTotal.toLocaleString('ko-KR')} 크레딧`
                : `+ ${summary.convertedCreditsTotal.toLocaleString('en-US')} bonus credits`
              : isKo
                ? `크레딧 전환 시 +${bonusPct}% 즉시 지급`
                : `+${bonusPct}% instant credit bonus`}
          </p>
        </div>
      </div>

      {/* Primary: Cash withdrawal, Secondary: +10% Credit conversion */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-payout-request-cash
            disabled={!canRequestCash || busy !== null}
            onClick={() => setConfirmAction(confirmAction === 'request_cash' ? null : 'request_cash')}
            className="inline-flex min-h-11 items-center rounded-full bg-[#09090B] px-5 text-sm font-semibold text-white transition-colors hover:bg-black/85 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy === 'cash'
              ? isKo
                ? '신청 중...'
                : 'Submitting...'
              : isKo
                ? '현금 출금 신청'
                : 'Request Cash Withdrawal'}
          </button>
          <button
            type="button"
            data-payout-convert-credits
            disabled={!canConvertCredits || busy !== null}
            onClick={() => setConfirmAction(confirmAction === 'convert_credits' ? null : 'convert_credits')}
            className="inline-flex min-h-11 items-center rounded-full border border-[#09090B]/20 bg-white px-5 text-sm font-semibold text-[#09090B] transition-colors hover:border-[#09090B] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy === 'credits'
              ? isKo
                ? '전환 중...'
                : 'Converting...'
              : isKo
                ? `+${bonusPct}% 크레딧 전환`
                : `Convert (+${bonusPct}% credits)`}
          </button>
          {summary.profile ? (
            <span className="text-xs text-[#63636B]">
              {summary.profile.taxType === 'global_usd'
                ? `${summary.profile.globalPayoutMethod ?? 'global'} · ${summary.profile.globalPayoutHandle ?? ''}`
                : `${summary.profile.bankName ?? ''} ${summary.profile.accountNumberMasked ?? ''} (${profileTaxLabel})`}
            </span>
          ) : null}
        </div>

        {(cashDisabledReason || creditDisabledReason) && (
          <p className="text-xs text-[#71717A]">
            {cashDisabledReason ?? creditDisabledReason}
          </p>
        )}

        {/* Inline irreversible action confirmation strip */}
        {confirmAction && (
          <div
            data-payout-confirm-bar={confirmAction}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#09090B]/15 bg-[#F8F9FA] px-4 py-3 text-xs"
          >
            <p className="font-medium text-[#09090B]">
              {confirmAction === 'request_cash'
                ? isKo
                  ? `세전 ${won(summary.accruedKrw)}${
                      cashTax.withholding > 0
                        ? ` · 3.3% 공제 ${won(cashTax.withholding)}`
                        : cashTax.vat > 0
                          ? ` · 부가세 +${won(cashTax.vat)}`
                          : ''
                    } · 예상 실수령 ${won(cashTax.net)} — 신청 후 되돌릴 수 없어요.`
                  : `Gross ${won(summary.accruedKrw)} · Est. net ${won(cashTax.net)} — this cannot be undone.`
                : isKo
                  ? `${won(summary.accruedKrw)} → ${previewBonusCredits.toLocaleString('ko-KR')} 크레딧(+${bonusPct}%) 즉시 전환 — 전환 후 현금으로 되돌릴 수 없어요.`
                  : `Convert ${won(summary.accruedKrw)} into ${previewBonusCredits.toLocaleString('en-US')} credits (+${bonusPct}%) — cannot be undone.`}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-full border border-[#09090B]/15 bg-white px-3.5 py-1.5 font-medium text-[#52525B]"
              >
                {isKo ? '취소' : 'Cancel'}
              </button>
              <button
                type="button"
                data-payout-confirm-submit
                disabled={busy !== null}
                onClick={() => void executePayout(confirmAction)}
                className="rounded-full bg-[#09090B] px-4 py-1.5 font-semibold text-white hover:bg-black/85 disabled:opacity-40"
              >
                {confirmAction === 'request_cash'
                  ? isKo
                    ? '출금 확정'
                    : 'Confirm withdrawal'
                  : isKo
                    ? '크레딧 전환 확정'
                    : 'Confirm conversion'}
              </button>
            </div>
          </div>
        )}
      </div>

      {feedback ? (
        <p
          role="status"
          data-payout-feedback
          className={`rounded-xl px-4 py-3 text-sm ${
            feedback.tone === 'ok'
              ? 'border border-[#09090B]/10 bg-[#F6F6F7] text-[#09090B]'
              : 'border border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {feedback.text}
        </p>
      ) : null}

      {editingProfile ? (
        <form onSubmit={saveProfile} data-payout-profile-form className="space-y-4 rounded-xl border border-[#09090B]/10 bg-[#FAFAFB] p-5">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={isKo ? '세무 유형' : 'Tax type'}>
            {(
              [
                ['kr_individual_3_3', isKo ? '국내 개인 (3.3% 원천징수)' : 'KR Individual (3.3% withholding)'],
                ['kr_business_vat', isKo ? '국내 사업자 (세금계산서 +10%)' : 'KR Business (Tax invoice +10%)'],
                ['global_usd', isKo ? '해외 정산 (Wise · PayPal · 최소 $50)' : 'Global Payout (Wise / PayPal, min $50)'],
              ] as const
            ).map(([code, label]) => (
              <button
                key={code}
                type="button"
                role="radio"
                aria-checked={taxType === code}
                onClick={() => setTaxType(code)}
                className={`min-h-10 rounded-full border px-3.5 text-xs font-medium transition-colors ${
                  taxType === code
                    ? 'border-[#09090B] bg-[#09090B] text-white'
                    : 'border-[#09090B]/15 bg-white text-[#09090B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-[#09090B]">
              {isKo ? '예금주 실명 / 법인명' : 'Legal name'}
              <input
                type="text"
                required
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder={isKo ? '예: 홍길동' : 'Full legal name'}
                className="mt-1 min-h-10 w-full rounded-xl border border-[#09090B]/15 bg-white px-3 text-sm"
              />
            </label>
            {taxType === 'global_usd' ? (
              <label className="block text-xs font-medium text-[#09090B]">
                {isKo ? '거주 국가 코드 (2글자)' : 'Country code (2 letters)'}
                <input
                  type="text"
                  required
                  maxLength={2}
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                  placeholder="US"
                  className="mt-1 min-h-10 w-full rounded-xl border border-[#09090B]/15 bg-white px-3 font-mono text-sm uppercase"
                />
              </label>
            ) : (
              <label className="block text-xs font-medium text-[#09090B]">
                {isKo ? '은행명' : 'Bank name'}
                <input
                  type="text"
                  required
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder={isKo ? '예: 카카오뱅크, 토스뱅크, 국민은행' : 'Bank name'}
                  className="mt-1 min-h-10 w-full rounded-xl border border-[#09090B]/15 bg-white px-3 text-sm"
                />
              </label>
            )}
            {taxType === 'global_usd' ? (
              <>
                <label className="block text-xs font-medium text-[#09090B]">
                  {isKo ? '정산 수단' : 'Payout method'}
                  <select
                    value={globalMethod}
                    onChange={(e) => setGlobalMethod(e.target.value as 'paypal' | 'wise' | 'stripe_connect')}
                    className="mt-1 min-h-10 w-full rounded-xl border border-[#09090B]/15 bg-white px-3 text-sm"
                  >
                    <option value="wise">Wise</option>
                    <option value="paypal">PayPal</option>
                    <option value="stripe_connect">Stripe Connect</option>
                  </select>
                </label>
                <label className="block text-xs font-medium text-[#09090B]">
                  {isKo ? '수취 계정 이메일 / ID' : 'Payout email / handle'}
                  <input
                    type="text"
                    required
                    value={globalHandle}
                    onChange={(e) => setGlobalHandle(e.target.value)}
                    placeholder="creator@example.com"
                    className="mt-1 min-h-10 w-full rounded-xl border border-[#09090B]/15 bg-white px-3 text-sm"
                  />
                </label>
              </>
            ) : (
              <>
                <label className="block text-xs font-medium text-[#09090B]">
                  {isKo ? '계좌번호 (암호화 보관)' : 'Account number (encrypted)'}
                  <input
                    type="text"
                    required={!summary.profile?.accountNumberMasked}
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    placeholder={
                      summary.profile?.accountNumberMasked
                        ? isKo
                          ? `등록됨 (${summary.profile.accountNumberMasked}) · 변경 시 새 번호 입력`
                          : `Saved (${summary.profile.accountNumberMasked}) · enter to replace`
                        : isKo
                          ? '숫자만 입력'
                          : 'Digits only'
                    }
                    className="mt-1 min-h-10 w-full rounded-xl border border-[#09090B]/15 bg-white px-3 font-mono text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-[#09090B]">
                  {taxType === 'kr_business_vat'
                    ? isKo
                      ? '사업자등록번호 (세금계산서 발행용)'
                      : 'Business registration number'
                    : isKo
                      ? '세무 신고 번호 (3.3% 원천징수 · 선택)'
                      : 'Tax ID (optional)'}
                  <input
                    type="password"
                    value={taxId}
                    onChange={(e) => setTaxId(e.target.value)}
                    placeholder={
                      summary.profile?.taxIdMasked
                        ? isKo
                          ? '등록 완료 · 변경 시에만 입력'
                          : 'Saved · enter only to replace'
                        : isKo
                          ? '암호화 보관'
                          : 'Encrypted'
                    }
                    className="mt-1 min-h-10 w-full rounded-xl border border-[#09090B]/15 bg-white px-3 font-mono text-sm"
                  />
                </label>
              </>
            )}
          </div>
          <button
            type="submit"
            disabled={busy !== null}
            className="inline-flex min-h-10 items-center rounded-full bg-[#09090B] px-5 text-xs font-semibold text-white hover:bg-black/85 disabled:opacity-40"
          >
            {busy === 'profile' ? (isKo ? '저장 중...' : 'Saving...') : isKo ? '정산 정보 저장' : 'Save payout info'}
          </button>
        </form>
      ) : null}

      {summary.requests.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[#63636B]">
            {isKo ? '최근 출금 · 전환 내역' : 'Recent requests'}
          </h3>
          <ul className="divide-y divide-[#09090B]/[0.07] rounded-xl border border-[#09090B]/[0.07]">
            {summary.requests.map((r) => {
              const dateLabel = new Date(r.createdAt).toLocaleDateString(isKo ? 'ko-KR' : 'en-US', {
                month: 'short',
                day: 'numeric',
              });
              const statusTone =
                r.status === 'paid'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : r.status === 'rejected'
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-[#09090B]/12 bg-[#F6F6F7] text-[#09090B]';
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <div>
                    <span className="font-semibold text-[#09090B]">
                      {r.kind === 'credit_bonus'
                        ? isKo
                          ? `${r.bonusCreditsGranted.toLocaleString('ko-KR')} 크레딧 (${won(r.grossKrw)} 전환)`
                          : `${r.bonusCreditsGranted.toLocaleString('en-US')} credits (${won(r.grossKrw)} converted)`
                        : isKo
                          ? `${won(r.netPayoutKrw)} 실수령 (세전 ${won(r.grossKrw)})`
                          : `${won(r.netPayoutKrw)} net (gross ${won(r.grossKrw)})`}
                    </span>
                    <p className="text-xs text-[#63636B]">
                      {dateLabel} · {r.destinationSummary}
                    </p>
                  </div>
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusTone}`}>
                    {r.status === 'paid'
                      ? isKo
                        ? '완료'
                        : 'Paid'
                      : r.status === 'approved'
                        ? isKo
                          ? '승인됨'
                          : 'Approved'
                        : r.status === 'rejected'
                          ? isKo
                            ? '반려 (잔액 복구)'
                            : 'Rejected'
                          : isKo
                            ? '검토 대기'
                            : 'Pending'}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
