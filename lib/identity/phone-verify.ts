import 'server-only';
import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { SqlRunner } from '@/lib/db/sql-runner';

/**
 * Creator Trust & Anti-Sybil Verification (Migration 0251/0252).
 *
 * - Mandatory ISO-3166-1 alpha-2 country selection (`profiles.country_code`) for global tax/campaign routing.
 * - One-phone-per-account SMS OTP verification (`profiles.phone_sha256` unique index + `phone_verification_challenges`).
 * - Supports Solapi (KR domestic) and Twilio (global) via env keys; local/test modes return `devPreviewCode`
 *   so Playwright E2E and Vitest run deterministically without spending SMS credits.
 */

export interface CountryOption {
  code: string;
  dial: string;
  nameKo: string;
  nameEn: string;
}

export const CREATOR_COUNTRY_OPTIONS: readonly CountryOption[] = [
  { code: 'KR', dial: '+82', nameKo: '대한민국', nameEn: 'South Korea' },
  { code: 'US', dial: '+1', nameKo: '미국', nameEn: 'United States' },
  { code: 'JP', dial: '+81', nameKo: '일본', nameEn: 'Japan' },
  { code: 'TW', dial: '+886', nameKo: '대만', nameEn: 'Taiwan' },
  { code: 'SG', dial: '+65', nameKo: '싱가포르', nameEn: 'Singapore' },
  { code: 'HK', dial: '+852', nameKo: '홍콩', nameEn: 'Hong Kong' },
  { code: 'TH', dial: '+66', nameKo: '태국', nameEn: 'Thailand' },
  { code: 'ID', dial: '+62', nameKo: '인도네시아', nameEn: 'Indonesia' },
  { code: 'VN', dial: '+84', nameKo: '베트남', nameEn: 'Vietnam' },
  { code: 'PH', dial: '+63', nameKo: '필리핀', nameEn: 'Philippines' },
  { code: 'MY', dial: '+60', nameKo: '말레이시아', nameEn: 'Malaysia' },
  { code: 'GB', dial: '+44', nameKo: '영국', nameEn: 'United Kingdom' },
  { code: 'CA', dial: '+1', nameKo: '캐나다', nameEn: 'Canada' },
  { code: 'AU', dial: '+61', nameKo: '호주', nameEn: 'Australia' },
  { code: 'DE', dial: '+49', nameKo: '독일', nameEn: 'Germany' },
  { code: 'FR', dial: '+33', nameKo: '프랑스', nameEn: 'France' },
] as const;

const COUNTRY_CODE_RE = /^[A-Z]{2}$/;
const MAX_SENDS_PER_24H = 5;
const MAX_OTP_ATTEMPTS = 5;
const OTP_TTL_MS = 5 * 60 * 1000;

export interface CreatorTrustStatus {
  schemaReady: boolean;
  countryCode: string | null;
  phoneMasked: string | null;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  snsUrl: string | null;
}

export async function profileTrustSchemaReady(sql: SqlRunner): Promise<boolean> {
  try {
    const { rows } = await sql.query<{ ok: boolean }>(
      `select (
        to_regclass('public.phone_verification_challenges') is not null
        and exists (
          select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'profiles' and column_name = 'country_code'
        )
        and exists (
          select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'profiles' and column_name = 'phone_sha256'
        )
      ) as ok`,
    );
    return Boolean(rows[0]?.ok);
  } catch {
    return false;
  }
}

export function normalizeCountryCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const code = raw.trim().toUpperCase();
  return COUNTRY_CODE_RE.test(code) ? code : null;
}

export function normalizePhoneE164(raw: string, countryCode?: string | null): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const cc = normalizeCountryCode(countryCode) ?? 'KR';
  let digits = trimmed.replace(/[^\d+]/g, '');

  if (digits.startsWith('00')) {
    digits = `+${digits.slice(2)}`;
  }

  if (digits.startsWith('+')) {
    const body = digits.slice(1).replace(/\D/g, '');
    if (body.length < 8 || body.length > 15) return null;
    // Strip redundant trunk 0 on KR/JP mobile numbers (+82010... -> +8210...)
    if (body.startsWith('820') && body.length >= 11) {
      return `+82${body.slice(3)}`;
    }
    return `+${body}`;
  }

  const onlyDigits = digits.replace(/\D/g, '');
  if (onlyDigits.length < 7 || onlyDigits.length > 15) return null;
  const country = CREATOR_COUNTRY_OPTIONS.find((c) => c.code === cc);
  const dialDigits = (country?.dial ?? '+82').replace('+', '');
  const withoutTrunkZero = onlyDigits.startsWith('0') ? onlyDigits.slice(1) : onlyDigits;
  const combined = `${dialDigits}${withoutTrunkZero}`;
  if (combined.length < 8 || combined.length > 15) return null;
  return `+${combined}`;
}

export function maskPhoneE164(e164: string): string {
  const digits = e164.replace(/[^\d]/g, '');
  if (digits.length < 6) return '***';
  const last4 = digits.slice(-4);
  if (digits.startsWith('8210') && digits.length >= 11) {
    return `+82-10-****-${last4}`;
  }
  const head = digits.slice(0, Math.min(3, digits.length - 4));
  return `+${head}-****-${last4}`;
}

export function hashPhoneE164(
  e164: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const pepper =
    env.PHONE_HASH_PEPPER?.trim() ||
    env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    'twings-local-phone-pepper-v1';
  return createHmac('sha256', pepper).update(e164).digest('hex');
}

function hashOtpCode(code: string, challengeId: string): string {
  return createHash('sha256').update(`${challengeId}:${code}`).digest('hex');
}

export async function loadCreatorTrustStatus(
  sql: SqlRunner,
  userId: string,
): Promise<CreatorTrustStatus> {
  const ready = await profileTrustSchemaReady(sql);
  if (!ready) {
    const snsRes = await sql
      .query<{ sns_url: string | null }>(`select sns_url from profiles where id = $1`, [userId])
      .catch(() => ({ rows: [] as Array<{ sns_url: string | null }> }));
    return {
      schemaReady: false,
      countryCode: null,
      phoneMasked: null,
      phoneVerified: false,
      phoneVerifiedAt: null,
      snsUrl: snsRes.rows[0]?.sns_url ?? null,
    };
  }

  const { rows } = await sql.query<{
    country_code: string | null;
    phone_e164_masked: string | null;
    phone_verified_at: Date | string | null;
    sns_url: string | null;
  }>(
    `select country_code, phone_e164_masked, phone_verified_at, sns_url
       from profiles
      where id = $1`,
    [userId],
  );
  const row = rows[0];
  return {
    schemaReady: true,
    countryCode: row?.country_code ?? null,
    phoneMasked: row?.phone_e164_masked ?? null,
    phoneVerified: Boolean(row?.phone_verified_at),
    phoneVerifiedAt: row?.phone_verified_at ? new Date(row.phone_verified_at).toISOString() : null,
    snsUrl: row?.sns_url ?? null,
  };
}

export async function saveUserCountry(
  sql: SqlRunner,
  userId: string,
  rawCountry: string,
): Promise<{ ok: true; countryCode: string } | { ok: false; code: 'schema_not_ready' | 'invalid_country' }> {
  if (!(await profileTrustSchemaReady(sql))) return { ok: false, code: 'schema_not_ready' };
  const countryCode = normalizeCountryCode(rawCountry);
  if (!countryCode) return { ok: false, code: 'invalid_country' };
  await sql.query(`update profiles set country_code = $2 where id = $1`, [userId, countryCode]);
  return { ok: true, countryCode };
}

async function deliverSmsOtp(
  e164: string,
  code: string,
  locale: 'ko' | 'en',
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch,
): Promise<{ ok: true; channel: 'solapi' | 'twilio' | 'local_preview' } | { ok: false; code: string }> {
  const message =
    locale === 'en'
      ? `[TWINGS] Your verification code is ${code}. Valid for 5 minutes.`
      : `[TWINGS] 본인 확인 인증번호는 [${code}]입니다. (5분간 유효)`;

  const solapiKey = env.SOLAPI_API_KEY?.trim();
  const solapiSecret = env.SOLAPI_API_SECRET?.trim();
  const solapiSender = env.SOLAPI_SENDER?.trim();
  if (solapiKey && solapiSecret && solapiSender && e164.startsWith('+82')) {
    const date = new Date().toISOString();
    const salt = randomUUID().replace(/-/g, '').slice(0, 16);
    const sig = createHmac('sha256', solapiSecret).update(`${date}${salt}`).digest('hex');
    const localTo = `0${e164.slice(3)}`;
    const res = await fetchImpl('https://api.solapi.com/messages/v4/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `HMAC-SHA256 apiKey=${solapiKey}, date=${date}, salt=${salt}, signature=${sig}`,
      },
      body: JSON.stringify({
        message: { to: localTo, from: solapiSender, text: message },
      }),
    });
    if (!res.ok) return { ok: false, code: 'sms_delivery_failed' };
    return { ok: true, channel: 'solapi' };
  }

  const twilioSid = env.TWILIO_ACCOUNT_SID?.trim();
  const twilioToken = env.TWILIO_AUTH_TOKEN?.trim();
  const twilioFrom = env.TWILIO_FROM?.trim();
  if (twilioSid && twilioToken && twilioFrom) {
    const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
    const form = new URLSearchParams({ To: e164, From: twilioFrom, Body: message });
    const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    if (!res.ok) return { ok: false, code: 'sms_delivery_failed' };
    return { ok: true, channel: 'twilio' };
  }

  const isLocalOrTest = env.PLAYBOOK_MODE === 'local' || env.NODE_ENV === 'test' || env.NODE_ENV === 'development';
  if (isLocalOrTest) {
    return { ok: true, channel: 'local_preview' };
  }
  return { ok: false, code: 'sms_provider_not_configured' };
}

export async function sendPhoneVerificationOtp(
  sql: SqlRunner,
  input: {
    userId: string;
    rawPhone: string;
    countryCode?: string | null;
    locale?: 'ko' | 'en';
  },
  deps: {
    env?: Record<string, string | undefined>;
    fetch?: typeof fetch;
    now?: Date;
  } = {},
): Promise<
  | {
      ok: true;
      challengeId: string;
      phoneMasked: string;
      expiresAt: string;
      devPreviewCode?: string;
    }
  | { ok: false; code: string }
> {
  if (!(await profileTrustSchemaReady(sql))) return { ok: false, code: 'schema_not_ready' };
  const env = deps.env ?? process.env;
  const now = deps.now ?? new Date();
  const e164 = normalizePhoneE164(input.rawPhone, input.countryCode);
  if (!e164) return { ok: false, code: 'invalid_phone' };

  const phoneHash = hashPhoneE164(e164, env);
  const phoneMasked = maskPhoneE164(e164);

  // Anti-sybil: block binding a phone already verified on another TWINGS account.
  const existing = await sql.query<{ id: string }>(
    `select id from profiles where phone_sha256 = $1 and id <> $2 limit 1`,
    [phoneHash, input.userId],
  );
  if (existing.rows.length > 0) {
    return { ok: false, code: 'phone_already_bound' };
  }

  const recent = await sql.query<{ n: number }>(
    `select count(*)::int as n from phone_verification_challenges
      where user_id = $1 and created_at >= $2`,
    [input.userId, new Date(now.getTime() - 24 * 60 * 60 * 1000)],
  );
  if (Number(recent.rows[0]?.n ?? 0) >= MAX_SENDS_PER_24H) {
    return { ok: false, code: 'rate_limited' };
  }

  const code = String(randomInt(100_000, 1_000_000));
  const challengeId = randomUUID();
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS);

  const sent = await deliverSmsOtp(
    e164,
    code,
    input.locale ?? 'ko',
    env,
    deps.fetch ?? globalThis.fetch,
  );
  if (!sent.ok) return { ok: false, code: sent.code };

  await sql.query(
    `insert into phone_verification_challenges (
       id, user_id, phone_sha256, phone_masked, code_hash, attempts, expires_at, created_at
     ) values ($1, $2, $3, $4, $5, 0, $6, $7)`,
    [challengeId, input.userId, phoneHash, phoneMasked, hashOtpCode(code, challengeId), expiresAt, now],
  );

  return {
    ok: true,
    challengeId,
    phoneMasked,
    expiresAt: expiresAt.toISOString(),
    ...(sent.channel === 'local_preview' ? { devPreviewCode: code } : {}),
  };
}

export async function confirmPhoneVerificationOtp(
  sql: SqlRunner,
  input: {
    userId: string;
    challengeId: string;
    code: string;
    countryCode?: string | null;
  },
  deps: { now?: Date } = {},
): Promise<
  | { ok: true; phoneMasked: string; countryCode: string | null }
  | { ok: false; code: string }
> {
  if (!(await profileTrustSchemaReady(sql))) return { ok: false, code: 'schema_not_ready' };
  const now = deps.now ?? new Date();
  const cleanCode = input.code.replace(/\D/g, '');
  if (cleanCode.length !== 6) return { ok: false, code: 'invalid_code' };

  return sql.transaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      phone_sha256: string;
      phone_masked: string;
      code_hash: string;
      attempts: number;
      expires_at: Date | string;
      verified_at: Date | string | null;
    }>(
      `select id, phone_sha256, phone_masked, code_hash, attempts, expires_at, verified_at
         from phone_verification_challenges
        where id = $1 and user_id = $2
        for update`,
      [input.challengeId, input.userId],
    );
    const ch = res.rows[0];
    if (!ch) return { ok: false as const, code: 'challenge_not_found' };
    if (ch.verified_at) return { ok: false as const, code: 'already_consumed' };
    if (new Date(ch.expires_at).getTime() <= now.getTime()) return { ok: false as const, code: 'expired' };
    if (ch.attempts >= MAX_OTP_ATTEMPTS) return { ok: false as const, code: 'too_many_attempts' };

    const expectedBuf = Buffer.from(ch.code_hash, 'hex');
    const actualBuf = Buffer.from(hashOtpCode(cleanCode, ch.id), 'hex');
    const matched = expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf);
    if (!matched) {
      await tx.query(
        `update phone_verification_challenges set attempts = attempts + 1 where id = $1`,
        [ch.id],
      );
      return { ok: false as const, code: 'wrong_code' };
    }

    const dup = await tx.query<{ id: string }>(
      `select id from profiles where phone_sha256 = $1 and id <> $2 limit 1`,
      [ch.phone_sha256, input.userId],
    );
    if (dup.rows.length > 0) {
      return { ok: false as const, code: 'phone_already_bound' };
    }

    const cc = normalizeCountryCode(input.countryCode);
    await tx.query(
      `update phone_verification_challenges set verified_at = $2 where id = $1`,
      [ch.id, now],
    );
    await tx.query(
      `update profiles
          set phone_e164_masked = $2,
              phone_sha256 = $3,
              phone_verified_at = $4,
              country_code = coalesce($5, country_code)
        where id = $1`,
      [input.userId, ch.phone_masked, ch.phone_sha256, now, cc],
    );
    const updated = await tx.query<{ country_code: string | null }>(
      `select country_code from profiles where id = $1`,
      [input.userId],
    );
    return {
      ok: true as const,
      phoneMasked: ch.phone_masked,
      countryCode: updated.rows[0]?.country_code ?? cc,
    };
  });
}
