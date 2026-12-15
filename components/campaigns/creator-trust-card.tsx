'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { CreatorTrustStatus } from '@/lib/identity/phone-verify';

const COUNTRY_LIST = [
  { code: 'KR', labelKo: '대한민국 (+82)', labelEn: 'South Korea (+82)' },
  { code: 'US', labelKo: '미국 (+1)', labelEn: 'United States (+1)' },
  { code: 'JP', labelKo: '일본 (+81)', labelEn: 'Japan (+81)' },
  { code: 'TW', labelKo: '대만 (+886)', labelEn: 'Taiwan (+886)' },
  { code: 'SG', labelKo: '싱가포르 (+65)', labelEn: 'Singapore (+65)' },
  { code: 'HK', labelKo: '홍콩 (+852)', labelEn: 'Hong Kong (+852)' },
  { code: 'TH', labelKo: '태국 (+66)', labelEn: 'Thailand (+66)' },
  { code: 'ID', labelKo: '인도네시아 (+62)', labelEn: 'Indonesia (+62)' },
  { code: 'VN', labelKo: '베트남 (+84)', labelEn: 'Vietnam (+84)' },
  { code: 'PH', labelKo: '필리핀 (+63)', labelEn: 'Philippines (+63)' },
  { code: 'GB', labelKo: '영국 (+44)', labelEn: 'United Kingdom (+44)' },
  { code: 'CA', labelKo: '캐나다 (+1)', labelEn: 'Canada (+1)' },
  { code: 'AU', labelKo: '호주 (+61)', labelEn: 'Australia (+61)' },
  { code: 'DE', labelKo: '독일 (+49)', labelEn: 'Germany (+49)' },
  { code: 'FR', labelKo: '프랑스 (+33)', labelEn: 'France (+33)' },
] as const;

export interface CreatorTrustCardProps {
  locale: 'ko' | 'en';
  initial: CreatorTrustStatus;
  compact?: boolean;
  socialHref?: string;
}

export function CreatorTrustCard({
  locale,
  initial,
  compact = false,
  socialHref = '/identity/social',
}: CreatorTrustCardProps) {
  const router = useRouter();
  const isKo = locale !== 'en';
  const [status, setStatus] = useState<CreatorTrustStatus>(initial);
  const [country, setCountry] = useState<string>(initial.countryCode ?? '');
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [devCodeHint, setDevCodeHint] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState<string>('');
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [editingVerified, setEditingVerified] = useState<boolean>(false);
  const [busy, setBusy] = useState<'country' | 'send' | 'verify' | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [fieldOk, setFieldOk] = useState<string | null>(null);
  const otpInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  if (!status.schemaReady) return null;

  const countryDone = Boolean(status.countryCode);
  const phoneDone = status.phoneVerified;
  const snsDone = Boolean(status.snsUrl);
  const allReady = countryDone && phoneDone;
  const countryLabel =
    COUNTRY_LIST.find((c) => c.code === status.countryCode)?.[isKo ? 'labelKo' : 'labelEn'] ??
    status.countryCode ??
    '';

  async function handleCountryChange(nextCode: string) {
    setCountry(nextCode);
    setFieldError(null);
    setFieldOk(null);
    if (!nextCode) return;
    setBusy('country');
    try {
      const res = await fetch('/api/identity/trust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_country', countryCode: nextCode }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: CreatorTrustStatus;
      };
      if (!res.ok || !data.ok || !data.status) {
        setFieldError(isKo ? '거주 국가를 저장하지 못했습니다. 다시 선택해 주세요.' : 'Could not save country.');
        return;
      }
      setStatus(data.status);
      setFieldOk(isKo ? '거주 국가가 저장됐어요.' : 'Country saved.');
      router.refresh();
    } catch {
      setFieldError(isKo ? '네트워크 오류가 발생했습니다.' : 'Network error.');
    } finally {
      setBusy(null);
    }
  }

  async function handleSendOtp() {
    if (!country) {
      setFieldError(isKo ? '먼저 거주 국가를 선택해 주세요.' : 'Please choose your country first.');
      return;
    }
    setBusy('send');
    setFieldError(null);
    setFieldOk(null);
    setDevCodeHint(null);
    try {
      // Ensure country is persisted if user jumped directly to phone OTP
      if (!status.countryCode && country) {
        await fetch('/api/identity/trust', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'save_country', countryCode: country }),
        }).catch(() => undefined);
      }
      const res = await fetch('/api/identity/trust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_otp',
          phone: phoneInput,
          countryCode: country,
          locale,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        challengeId?: string;
        phoneMasked?: string;
        devPreviewCode?: string;
        code?: string;
      };
      if (!res.ok || !data.ok || !data.challengeId) {
        const msg =
          data.code === 'phone_already_bound'
            ? isKo
              ? '이미 다른 계정에 인증된 번호예요. 도움이 필요하면 고객센터로 문의해 주세요.'
              : 'This phone number is already verified on another account.'
            : data.code === 'rate_limited'
              ? isKo
                ? '인증번호 발송 한도를 초과했어요. 잠시 후 다시 시도해 주세요.'
                : 'Too many attempts. Please try again later.'
              : data.code === 'invalid_phone'
                ? isKo
                  ? '휴대폰 번호 형식을 확인해 주세요. (예: 010-1234-5678)'
                  : 'Please check your phone number format.'
                : isKo
                  ? '인증번호 발송이 잠시 원활하지 않아요. 잠시 후 다시 시도해 주세요.'
                  : 'SMS service is temporarily unavailable. Please try again.';
        setFieldError(msg);
        return;
      }
      setChallengeId(data.challengeId);
      setResendCooldown(60);
      setDevCodeHint(data.devPreviewCode ?? null);
      setFieldOk(
        isKo
          ? `${data.phoneMasked ?? ''}로 6자리 인증번호를 보냈어요. (5분 유효)`
          : `Sent a 6-digit code to ${data.phoneMasked ?? ''} (valid 5 min).`,
      );
      window.setTimeout(() => otpInputRef.current?.focus(), 60);
    } catch {
      setFieldError(isKo ? '네트워크 오류가 발생했습니다.' : 'Network error.');
    } finally {
      setBusy(null);
    }
  }

  async function handleVerifyOtp() {
    if (!challengeId || otpCode.replace(/\D/g, '').length !== 6) return;
    setBusy('verify');
    setFieldError(null);
    setFieldOk(null);
    try {
      const res = await fetch('/api/identity/trust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_otp',
          challengeId,
          code: otpCode,
          countryCode: country || status.countryCode,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: CreatorTrustStatus;
        code?: string;
      };
      if (!res.ok || !data.ok || !data.status) {
        setFieldError(
          data.code === 'expired'
            ? isKo
              ? '인증번호가 만료됐어요. 다시 받아 주세요.'
              : 'Code expired. Please request a new one.'
            : isKo
              ? '인증번호가 일치하지 않아요.'
              : 'Incorrect code.',
        );
        return;
      }
      setStatus(data.status);
      setChallengeId(null);
      setDevCodeHint(null);
      setOtpCode('');
      setEditingVerified(false);
      setFieldOk(isKo ? '본인 확인이 완료됐어요.' : 'Verification complete.');
      router.refresh();
    } catch {
      setFieldError(isKo ? '네트워크 오류가 발생했습니다.' : 'Network error.');
    } finally {
      setBusy(null);
    }
  }

  // Collapsed single-line summary once verified
  if (allReady && !editingVerified) {
    return (
      <section
        data-creator-trust-card
        data-trust-ready="true"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E4E7] bg-[#F6F6F7] px-4 py-3.5"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#09090B]">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#09090B] text-[11px] font-bold text-white">
            ✓
          </span>
          <strong className="font-semibold">{isKo ? '참여 인증 완료' : 'Verified'}</strong>
          <span className="text-[#52525B]" data-trust-country={status.countryCode ?? ''}>
            · {countryLabel}
          </span>
          <span className="font-mono text-[#52525B]" data-trust-phone-verified="true">
            · {status.phoneMasked}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {!compact && (
            <a
              href={socialHref}
              className="text-xs font-medium text-[#09090B] underline underline-offset-4"
            >
              {snsDone ? (isKo ? 'SNS 계정 관리' : 'Manage SNS') : isKo ? 'Instagram 연결' : 'Link Instagram'}
            </a>
          )}
          <button
            type="button"
            onClick={() => setEditingVerified(true)}
            className="rounded-full border border-[#D4D4D8] bg-white px-3 py-1 text-[11px] font-medium text-[#52525B] hover:text-[#09090B]"
          >
            {isKo ? '변경' : 'Edit'}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      data-creator-trust-card
      data-trust-ready={allReady ? 'true' : 'false'}
      className={`rounded-2xl border border-[#E4E4E7] bg-white ${compact ? 'p-4' : 'p-5 sm:p-6'} shadow-[0_1px_2px_rgba(9,9,11,0.04)]`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#71717A]">
            {isKo ? '최초 1회 참여 인증' : 'One-Time Creator Check'}
          </p>
          <h2 className="mt-1 text-[16px] font-semibold tracking-tight text-[#09090B]">
            {isKo ? '한 번만 인증하면 모든 캠페인에 바로 지원해요' : 'Verify once to join any campaign'}
          </h2>
        </div>
        <span className="inline-flex items-center rounded-full bg-[#F4F4F5] px-3 py-1 text-xs font-semibold text-[#52525B]">
          {(countryDone ? 1 : 0) + (phoneDone ? 1 : 0)} / 2
        </span>
      </div>

      <div className="mt-4 space-y-4">
        {/* Step 1: Auto-saving Country select */}
        <div className="rounded-xl border border-[#ECECEF] bg-[#FAFAFB] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="creator-country-select" className="text-xs font-semibold text-[#09090B]">
              {isKo ? '1. 거주 국가' : '1. Country of residence'}
            </label>
            {countryDone && (
              <span data-trust-country={status.countryCode ?? ''} className="text-[11px] font-semibold text-[#09090B]">
                ✓ {status.countryCode}
              </span>
            )}
          </div>
          <select
            id="creator-country-select"
            data-trust-country-select
            disabled={busy === 'country'}
            value={country}
            onChange={(e) => void handleCountryChange(e.target.value)}
            className="mt-2 min-h-11 w-full rounded-xl border border-[#D4D4D8] bg-white px-3 text-sm text-[#09090B] outline-none focus:border-[#09090B]"
          >
            <option value="">{isKo ? '국가를 선택하세요' : 'Select your country'}</option>
            {COUNTRY_LIST.map((item) => (
              <option key={item.code} value={item.code}>
                {isKo ? item.labelKo : item.labelEn}
              </option>
            ))}
          </select>
        </div>

        {/* Step 2: Single primary CTA Phone OTP */}
        <div className="rounded-xl border border-[#ECECEF] bg-[#FAFAFB] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#09090B]">
              {isKo ? '2. 휴대폰 번호 확인' : '2. Phone verification'}
            </span>
            {challengeId && (
              <button
                type="button"
                onClick={() => {
                  setChallengeId(null);
                  setOtpCode('');
                  setDevCodeHint(null);
                  setFieldError(null);
                }}
                className="text-[11px] font-medium text-[#52525B] underline underline-offset-4 hover:text-[#09090B]"
              >
                {isKo ? '번호 바꾸기' : 'Change number'}
              </button>
            )}
          </div>

          <div className="mt-2 space-y-2.5">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="tel"
                data-trust-phone-input
                disabled={Boolean(challengeId)}
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !challengeId && phoneInput.trim().length >= 7) {
                    e.preventDefault();
                    void handleSendOtp();
                  }
                }}
                placeholder={country === 'KR' || !country ? '010-1234-5678' : '+1 415 555 0199'}
                className="min-h-11 flex-1 rounded-xl border border-[#D4D4D8] bg-white px-3 text-sm text-[#09090B] outline-none focus:border-[#09090B] disabled:bg-[#F4F4F5] disabled:text-[#71717A]"
              />
              {!challengeId ? (
                <button
                  type="button"
                  data-trust-send-otp
                  disabled={busy !== null || !country || phoneInput.trim().length < 7}
                  onClick={() => void handleSendOtp()}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-[#09090B] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  {busy === 'send' ? (isKo ? '보내는 중...' : 'Sending...') : isKo ? '인증번호 받기' : 'Send code'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy !== null || resendCooldown > 0}
                  onClick={() => void handleSendOtp()}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-[#D4D4D8] bg-white px-4 text-xs font-medium text-[#52525B] hover:text-[#09090B] disabled:opacity-50"
                >
                  {resendCooldown > 0
                    ? isKo
                      ? `다시 받기 (${resendCooldown}초)`
                      : `Resend (${resendCooldown}s)`
                    : isKo
                      ? '다시 받기'
                      : 'Resend'}
                </button>
              )}
            </div>

            {challengeId && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  ref={otpInputRef}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  data-trust-otp-input
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && otpCode.replace(/\D/g, '').length === 6) {
                      e.preventDefault();
                      void handleVerifyOtp();
                    }
                  }}
                  placeholder={isKo ? '6자리 인증번호 입력' : 'Enter 6-digit code'}
                  className="min-h-11 flex-1 rounded-xl border border-[#09090B] bg-white px-3 font-mono text-sm tracking-[0.2em] text-[#09090B] outline-none"
                />
                <button
                  type="button"
                  data-trust-verify-otp
                  disabled={busy !== null || otpCode.replace(/\D/g, '').length !== 6}
                  onClick={() => void handleVerifyOtp()}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-40"
                >
                  {busy === 'verify' ? (isKo ? '확인 중...' : 'Checking...') : isKo ? '확인' : 'Confirm'}
                </button>
              </div>
            )}

            {devCodeHint && (
              <p data-trust-dev-code={devCodeHint} className="font-mono text-[11px] text-[#52525B]">
                {isKo ? `로컬 테스트 인증번호: ${devCodeHint}` : `Local test code: ${devCodeHint}`}
              </p>
            )}

            {fieldError && (
              <p role="alert" data-trust-notice="err" className="text-xs font-medium text-rose-600">
                {fieldError}
              </p>
            )}
            {fieldOk && (
              <p role="status" data-trust-notice="ok" className="text-xs font-medium text-[#09090B]">
                {fieldOk}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
