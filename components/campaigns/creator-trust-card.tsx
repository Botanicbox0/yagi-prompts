'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { CreatorTrustStatus } from '@/lib/identity/phone-verify';

const COUNTRY_LIST = [
  { code: 'KR', labelKo: '대한민국 (+82 · 카카오 알림톡)', labelEn: 'South Korea (+82 · Kakao Alimtalk)' },
  { code: 'US', labelKo: '미국 (이메일·소셜 인증)', labelEn: 'United States (Email / Social)' },
  { code: 'JP', labelKo: '일본 (이메일·소셜 인증)', labelEn: 'Japan (Email / Social)' },
  { code: 'TW', labelKo: '대만 (이메일·소셜 인증)', labelEn: 'Taiwan (Email / Social)' },
  { code: 'SG', labelKo: '싱가포르 (이메일·소셜 인증)', labelEn: 'Singapore (Email / Social)' },
  { code: 'HK', labelKo: '홍콩 (이메일·소셜 인증)', labelEn: 'Hong Kong (Email / Social)' },
  { code: 'TH', labelKo: '태국 (이메일·소셜 인증)', labelEn: 'Thailand (Email / Social)' },
  { code: 'ID', labelKo: '인도네시아 (이메일·소셜 인증)', labelEn: 'Indonesia (Email / Social)' },
  { code: 'VN', labelKo: '베트남 (이메일·소셜 인증)', labelEn: 'Vietnam (Email / Social)' },
  { code: 'PH', labelKo: '필리핀 (이메일·소셜 인증)', labelEn: 'Philippines (Email / Social)' },
  { code: 'GB', labelKo: '영국 (이메일·소셜 인증)', labelEn: 'United Kingdom (Email / Social)' },
  { code: 'CA', labelKo: '캐나다 (이메일·소셜 인증)', labelEn: 'Canada (Email / Social)' },
  { code: 'AU', labelKo: '호주 (이메일·소셜 인증)', labelEn: 'Australia (Email / Social)' },
  { code: 'DE', labelKo: '독일 (이메일·소셜 인증)', labelEn: 'Germany (Email / Social)' },
  { code: 'FR', labelKo: '프랑스 (이메일·소셜 인증)', labelEn: 'France (Email / Social)' },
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
  const [snsHandles, setSnsHandles] = useState<string[]>(() => {
    const list = [initial.snsUrl, ...(initial.extraSnsUrls ?? [])].filter((v): v is string => Boolean(v));
    return list.length > 0 ? list : [];
  });
  const [newHandleInput, setNewHandleInput] = useState<string>('');
  const [busy, setBusy] = useState<'country' | 'send' | 'verify' | 'global' | 'sns' | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [fieldOk, setFieldOk] = useState<string | null>(null);
  const otpInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  if (!status.schemaReady) return null;

  const activeCountry = country || status.countryCode || '';
  const isDomesticKr = !activeCountry || activeCountry === 'KR';
  const countryDone = Boolean(status.countryCode);
  const identityDone = status.identityVerified;
  const snsDone = Boolean(status.snsUrl) || snsHandles.length > 0;
  const allReady = countryDone && identityDone;
  const countryLabel =
    COUNTRY_LIST.find((c) => c.code === status.countryCode)?.[isKo ? 'labelKo' : 'labelEn']?.split(' (')[0] ??
    status.countryCode ??
    '';

  async function handleCountryChange(nextCode: string) {
    setCountry(nextCode);
    setChallengeId(null);
    setDevCodeHint(null);
    setOtpCode('');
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
    if (!activeCountry) {
      setFieldError(isKo ? '먼저 거주 국가를 선택해 주세요.' : 'Please choose your country first.');
      return;
    }
    setBusy('send');
    setFieldError(null);
    setFieldOk(null);
    setDevCodeHint(null);
    try {
      if (!status.countryCode && activeCountry) {
        await fetch('/api/identity/trust', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'save_country', countryCode: activeCountry }),
        }).catch(() => undefined);
      }
      const res = await fetch('/api/identity/trust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_otp',
          phone: phoneInput,
          countryCode: activeCountry,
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
          data.code === 'phone_account_limit_reached'
            ? isKo
              ? `이 번호는 최대 연동 한도(${status.maxAccountsPerPhone}개 계정)에 도달했어요. 스튜디오 추가 한도가 필요하면 문의해 주세요.`
              : `This phone has reached the ${status.maxAccountsPerPhone}-account limit.`
            : data.code === 'international_sms_disabled'
              ? isKo
                ? '해외 거주 크리에이터는 문자 대신 이메일·소셜 계정 인증을 이용해 주세요.'
                : 'International creators verify via Google/Apple/Email instead of SMS.'
              : data.code === 'rate_limited'
                ? isKo
                  ? '인증번호 발송 한도를 초과했어요. 잠시 후 다시 시도해 주세요.'
                  : 'Too many attempts. Please try again later.'
                : data.code === 'invalid_phone'
                  ? isKo
                    ? '국내 휴대폰 번호 형식을 확인해 주세요. (예: 010-1234-5678)'
                    : 'Please check your Korean mobile number format.'
                  : isKo
                    ? '알림톡·문자 발송이 잠시 원활하지 않아요. 잠시 후 다시 시도해 주세요.'
                    : 'Verification delivery is temporarily unavailable.';
        setFieldError(msg);
        return;
      }
      setChallengeId(data.challengeId);
      setResendCooldown(60);
      setDevCodeHint(data.devPreviewCode ?? null);
      setFieldOk(
        isKo
          ? `${data.phoneMasked ?? ''}로 카카오 알림톡 인증번호를 보냈어요. (미수신 시 문자로 자동 발송 · 5분 유효)`
          : `Sent a 6-digit code via Kakao Alimtalk (SMS fallback) to ${data.phoneMasked ?? ''}.`,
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
          countryCode: activeCountry,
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

  async function handleVerifyGlobalIdentity() {
    if (!activeCountry || activeCountry === 'KR') return;
    setBusy('global');
    setFieldError(null);
    setFieldOk(null);
    try {
      const res = await fetch('/api/identity/trust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_global_identity',
          countryCode: activeCountry,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: CreatorTrustStatus;
        code?: string;
      };
      if (!res.ok || !data.ok || !data.status) {
        setFieldError(
          isKo
            ? '로그인된 Google·Apple 또는 인증된 이메일 계정으로만 글로벌 인증을 완료할 수 있어요.'
            : 'Please sign in with a verified Google, Apple, or confirmed email account.',
        );
        return;
      }
      setStatus(data.status);
      setEditingVerified(false);
      setFieldOk(isKo ? '글로벌 계정 인증이 완료됐어요.' : 'Global account verified.');
      router.refresh();
    } catch {
      setFieldError(isKo ? '네트워크 오류가 발생했습니다.' : 'Network error.');
    } finally {
      setBusy(null);
    }
  }

  async function handleAddSnsHandle() {
    const val = newHandleInput.trim();
    if (!val) return;
    const nextList = [...snsHandles, val];
    setBusy('sns');
    setFieldError(null);
    setFieldOk(null);
    try {
      const res = await fetch('/api/identity/trust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_sns_handles', handles: nextList }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: CreatorTrustStatus;
        code?: string;
      };
      if (!res.ok || !data.ok || !data.status) {
        setFieldError(
          data.code === 'too_many_sns_handles'
            ? isKo
              ? 'SNS 페르소나는 계정당 최대 5개까지 등록할 수 있어요.'
              : 'Up to 5 SNS personas can be saved per account.'
            : isKo
              ? 'Instagram·TikTok·YouTube 주소 또는 @핸들 형식으로 입력해 주세요.'
              : 'Enter a valid Instagram, TikTok, YouTube URL or @handle.',
        );
        return;
      }
      setStatus(data.status);
      const updated = [data.status.snsUrl, ...(data.status.extraSnsUrls ?? [])].filter((v): v is string => Boolean(v));
      setSnsHandles(updated);
      setNewHandleInput('');
      setFieldOk(isKo ? 'SNS 페르소나 계정이 추가됐어요.' : 'SNS persona saved.');
      router.refresh();
    } catch {
      setFieldError(isKo ? '네트워크 오류가 발생했습니다.' : 'Network error.');
    } finally {
      setBusy(null);
    }
  }

  async function handleRemoveSnsHandle(target: string) {
    const nextList = snsHandles.filter((h) => h !== target);
    setBusy('sns');
    setFieldError(null);
    try {
      const res = await fetch('/api/identity/trust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_sns_handles', handles: nextList }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: CreatorTrustStatus };
      if (res.ok && data.ok && data.status) {
        setStatus(data.status);
        setSnsHandles([data.status.snsUrl, ...(data.status.extraSnsUrls ?? [])].filter((v): v is string => Boolean(v)));
        router.refresh();
      }
    } finally {
      setBusy(null);
    }
  }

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
          {status.phoneVerified && status.phoneMasked ? (
            <span className="font-mono text-[#52525B]" data-trust-phone-verified="true">
              · {status.phoneMasked}
              {status.linkedAccountCount > 1
                ? isKo
                  ? ` (${status.linkedAccountCount}/${status.maxAccountsPerPhone} 계정)`
                  : ` (${status.linkedAccountCount}/${status.maxAccountsPerPhone} accts)`
                : ''}
            </span>
          ) : (
            <span className="text-[#52525B]" data-trust-global-verified="true">
              · {isKo ? '글로벌 이메일·소셜 인증' : 'Verified Email / Social'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!compact && (
            <a href={socialHref} className="text-xs font-medium text-[#09090B] underline underline-offset-4">
              {snsDone ? (isKo ? 'SNS 페르소나 관리' : 'Manage SNS') : isKo ? 'Instagram 연결' : 'Link Instagram'}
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
          {(countryDone ? 1 : 0) + (identityDone ? 1 : 0)} / 2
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

        {/* Step 2: Domestic KR Kakao Alimtalk + Auto SMS Fallback OR Global Zero-SMS Email/OAuth Verification */}
        {isDomesticKr ? (
          <div className="rounded-xl border border-[#ECECEF] bg-[#FAFAFB] p-3.5" data-trust-channel="kr_alimtalk">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#09090B]">
                  {isKo ? '2. 국내 휴대폰 본인 확인' : '2. Korean mobile verification'}
                </span>
                <span className="rounded-full bg-[#09090B] px-2 py-0.5 text-[10px] font-semibold text-white">
                  {isKo ? '카카오 알림톡 · 문자 대체' : 'Kakao Alimtalk'}
                </span>
              </div>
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
            <p className="mt-1.5 text-[11px] leading-relaxed text-[#71717A]">
              {isKo
                ? `AI 버추얼 인플루언서·다중 채널 운영 시 휴대폰 1대로 최대 ${status.maxAccountsPerPhone}개 계정까지 인증할 수 있어요. (자동 선발 캠페인은 캠페인당 1회 참여)`
                : `AI virtual-influencer studios may verify up to ${status.maxAccountsPerPhone} accounts per mobile number (open auto-selected campaigns allow 1 slot per phone).`}
            </p>

            <div className="mt-2.5 space-y-2.5">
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
                  placeholder="010-1234-5678"
                  className="min-h-11 flex-1 rounded-xl border border-[#D4D4D8] bg-white px-3 text-sm text-[#09090B] outline-none focus:border-[#09090B] disabled:bg-[#F4F4F5] disabled:text-[#71717A]"
                />
                {!challengeId ? (
                  <button
                    type="button"
                    data-trust-send-otp
                    disabled={busy !== null || !activeCountry || phoneInput.trim().length < 7}
                    onClick={() => void handleSendOtp()}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-[#09090B] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    {busy === 'send' ? (isKo ? '보내는 중...' : 'Sending...') : isKo ? '알림톡 인증번호 받기' : 'Send code'}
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
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-[#ECECEF] bg-[#FAFAFB] p-3.5" data-trust-channel="global_oauth_email">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#09090B]">
                {isKo ? '2. 글로벌 계정 인증 (이메일 · Google / Apple)' : '2. Global Account Verification (Email · Google / Apple)'}
              </span>
              <span className="rounded-full bg-[#09090B] px-2 py-0.5 text-[10px] font-semibold text-white">
                {isKo ? '문자 불필요' : 'No SMS required'}
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
              {isKo
                ? '해외 거주 크리에이터는 국제 문자 없이 현재 로그인된 Google·Apple 또는 인증된 이메일 계정으로 즉시 참여 인증을 완료합니다.'
                : 'Creators outside South Korea verify instantly using their signed-in Google, Apple, or confirmed email account — no SMS needed.'}
            </p>
            <button
              type="button"
              data-trust-verify-global
              disabled={busy !== null}
              onClick={() => void handleVerifyGlobalIdentity()}
              className="mt-3 inline-flex min-h-11 items-center justify-center rounded-xl bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-40"
            >
              {busy === 'global'
                ? isKo
                  ? '확인 중...'
                  : 'Verifying...'
                : isKo
                  ? '로그인 계정으로 즉시 인증 완료'
                  : 'Verify with signed-in account'}
            </button>
          </div>
        )}

        {/* Multi-Persona Instagram / SNS handles (AI Influencers & Multi-Channel Studios) */}
        {!compact && (
          <div className="rounded-xl border border-[#ECECEF] bg-[#FAFAFB] p-3.5" data-trust-sns-personas>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#09090B]">
                {isKo ? '연동 Instagram · AI 인플루언서 채널 (최대 5개)' : 'Linked Instagram & AI Persona Channels (up to 5)'}
              </span>
              <span className="font-mono text-[11px] text-[#71717A]">{snsHandles.length} / 5</span>
            </div>
            {snsHandles.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {snsHandles.map((handle) => (
                  <li
                    key={handle}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#D4D4D8] bg-white px-2.5 py-1 text-[11px] text-[#09090B]"
                  >
                    <span className="max-w-[200px] truncate font-mono">{handle.replace(/^https?:\/\//, '')}</span>
                    <button
                      type="button"
                      aria-label="Remove handle"
                      disabled={busy !== null}
                      onClick={() => void handleRemoveSnsHandle(handle)}
                      className="text-[#71717A] hover:text-[#09090B]"
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {snsHandles.length < 5 && (
              <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  data-trust-sns-input
                  value={newHandleInput}
                  onChange={(e) => setNewHandleInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newHandleInput.trim()) {
                      e.preventDefault();
                      void handleAddSnsHandle();
                    }
                  }}
                  placeholder="@ai_persona_handle 또는 https://instagram.com/..."
                  className="min-h-10 flex-1 rounded-xl border border-[#D4D4D8] bg-white px-3 text-xs text-[#09090B] outline-none focus:border-[#09090B]"
                />
                <button
                  type="button"
                  data-trust-sns-add
                  disabled={busy !== null || !newHandleInput.trim()}
                  onClick={() => void handleAddSnsHandle()}
                  className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl border border-[#09090B] bg-white px-3.5 text-xs font-semibold text-[#09090B] hover:bg-[#09090B] hover:text-white disabled:opacity-40"
                >
                  {isKo ? '+ 채널 추가' : '+ Add handle'}
                </button>
              </div>
            )}
          </div>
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
    </section>
  );
}
