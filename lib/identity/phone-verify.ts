import 'server-only';
import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { SqlRunner } from '@/lib/db/sql-runner';

/**
 * Creator Trust & Anti-Sybil Verification v2 (Migrations 0251/0252 + 0253/0254).
 *
 * - Mandatory ISO-3166-1 alpha-2 country selection (`profiles.country_code`) for tax & routing.
 * - Domestic Korea (`KR`, `+82`):
 *     · NHN Cloud KakaoTalk Bizmessage (알림톡 v2.3) with automatic NHN Cloud SMS fallback
 *       in one API call (`resendParameter.isResend = true, resendType = 'SMS'`).
 *     · Optional Solapi fallback if NHN Cloud keys are not yet configured.
 *     · Multi-persona AI influencer support: one verified KR phone number may link up to
 *       `MAX_ACCOUNTS_PER_PHONE` (default 5) TWINGS accounts, while `open_ugc` paid campaigns
 *       enforce 1 participation per `phone_sha256` per campaign to block sybil farming.
 * - Global (`non-KR`):
 *     · Zero international SMS (`international_sms_disabled`) to eliminate SMS pumping / bot toll fraud.
 *     · Verified Google / Apple / Email OAuth identity (`profiles.global_identity_verified_at`)
 *       + per-campaign unique normalized Instagram/SNS URL.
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
export const DEFAULT_MAX_ACCOUNTS_PER_PHONE = 5;
export const MAX_EXTRA_SNS_HANDLES = 5;

export function resolveMaxAccountsPerPhone(env: Record<string, string | undefined> = process.env): number {
  const raw = Number(env.MAX_ACCOUNTS_PER_PHONE ?? '');
  if (Number.isInteger(raw) && raw >= 1 && raw <= 20) return raw;
  return DEFAULT_MAX_ACCOUNTS_PER_PHONE;
}

export type CreatorVerificationMethod = 'kr_phone' | 'global_oauth_email';

export interface CreatorTrustStatus {
  schemaReady: boolean;
  countryCode: string | null;
  phoneMasked: string | null;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  globalIdentityVerified: boolean;
  globalIdentityVerifiedAt: string | null;
  /** True when the user's region-appropriate verification is satisfied (`KR` -> phone, non-`KR` -> global email/OAuth or phone). */
  identityVerified: boolean;
  verificationMethod: CreatorVerificationMethod;
  linkedAccountCount: number;
  maxAccountsPerPhone: number;
  snsUrl: string | null;
  extraSnsUrls: string[];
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

export async function profileTrustV2SchemaReady(sql: SqlRunner): Promise<boolean> {
  try {
    const { rows } = await sql.query<{ ok: boolean }>(
      `select (
        exists (
          select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'profiles' and column_name = 'global_identity_verified_at'
        )
        and exists (
          select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'profiles' and column_name = 'extra_sns_urls'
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

export function verificationMethodForCountry(countryCode: string | null): CreatorVerificationMethod {
  return !countryCode || countryCode === 'KR' ? 'kr_phone' : 'global_oauth_email';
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

export function normalizeSnsIdentityUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Support shorthand `@handle` -> https://instagram.com/handle
  if (/^@[A-Za-z0-9._]{2,40}$/.test(trimmed)) {
    return `https://instagram.com/${trimmed.slice(1).toLowerCase()}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http://') || trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (
    host !== 'instagram.com' &&
    host !== 'tiktok.com' &&
    host !== 'youtube.com' &&
    host !== 'youtu.be' &&
    host !== 'x.com' &&
    host !== 'threads.net'
  ) {
    return null;
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (!cleanPath || cleanPath === '/') return null;
  return `https://${host}${cleanPath.toLowerCase()}`;
}

function hashOtpCode(code: string, challengeId: string): string {
  return createHash('sha256').update(`${challengeId}:${code}`).digest('hex');
}

export async function loadCreatorPhoneHash(sql: SqlRunner, userId: string): Promise<string | null> {
  if (!(await profileTrustSchemaReady(sql))) return null;
  const { rows } = await sql.query<{ phone_sha256: string | null }>(
    `select phone_sha256 from profiles where id = $1`,
    [userId],
  );
  return rows[0]?.phone_sha256 ?? null;
}

export async function loadCreatorTrustStatus(
  sql: SqlRunner,
  userId: string,
  env: Record<string, string | undefined> = process.env,
): Promise<CreatorTrustStatus> {
  const maxAccountsPerPhone = resolveMaxAccountsPerPhone(env);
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
      globalIdentityVerified: false,
      globalIdentityVerifiedAt: null,
      identityVerified: false,
      verificationMethod: 'kr_phone',
      linkedAccountCount: 0,
      maxAccountsPerPhone,
      snsUrl: snsRes.rows[0]?.sns_url ?? null,
      extraSnsUrls: [],
    };
  }

  const v2 = await profileTrustV2SchemaReady(sql);
  const { rows } = v2
    ? await sql.query<{
        country_code: string | null;
        phone_e164_masked: string | null;
        phone_sha256: string | null;
        phone_verified_at: Date | string | null;
        global_identity_verified_at: Date | string | null;
        sns_url: string | null;
        extra_sns_urls: string[] | null;
      }>(
        `select country_code, phone_e164_masked, phone_sha256, phone_verified_at,
                global_identity_verified_at, sns_url, extra_sns_urls
           from profiles
          where id = $1`,
        [userId],
      )
    : await sql
        .query<{
          country_code: string | null;
          phone_e164_masked: string | null;
          phone_sha256: string | null;
          phone_verified_at: Date | string | null;
          sns_url: string | null;
        }>(
          `select country_code, phone_e164_masked, phone_sha256, phone_verified_at, sns_url
             from profiles
            where id = $1`,
          [userId],
        )
        .then((res) => ({
          rows: res.rows.map((r) => ({
            ...r,
            global_identity_verified_at: null,
            extra_sns_urls: [] as string[],
          })),
        }));

  const row = rows[0];
  let linkedAccountCount = 0;
  if (row?.phone_sha256) {
    const cnt = await sql.query<{ n: number }>(
      `select count(*)::int as n from profiles where phone_sha256 = $1`,
      [row.phone_sha256],
    );
    linkedAccountCount = Number(cnt.rows[0]?.n ?? 1);
  }

  const countryCode = row?.country_code ?? null;
  const phoneVerified = Boolean(row?.phone_verified_at);
  const globalIdentityVerified = Boolean(row?.global_identity_verified_at);
  const verificationMethod = verificationMethodForCountry(countryCode);
  const identityVerified =
    verificationMethod === 'kr_phone' ? phoneVerified : globalIdentityVerified || phoneVerified;

  return {
    schemaReady: true,
    countryCode,
    phoneMasked: row?.phone_e164_masked ?? null,
    phoneVerified,
    phoneVerifiedAt: row?.phone_verified_at ? new Date(row.phone_verified_at).toISOString() : null,
    globalIdentityVerified,
    globalIdentityVerifiedAt: row?.global_identity_verified_at
      ? new Date(row.global_identity_verified_at).toISOString()
      : null,
    identityVerified,
    verificationMethod,
    linkedAccountCount,
    maxAccountsPerPhone,
    snsUrl: row?.sns_url ?? null,
    extraSnsUrls: Array.isArray(row?.extra_sns_urls) ? row.extra_sns_urls : [],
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

export async function confirmGlobalAccountIdentity(
  sql: SqlRunner,
  input: {
    userId: string;
    countryCode?: string | null;
    emailVerified: boolean;
  },
  deps: { now?: Date } = {},
): Promise<{ ok: true; countryCode: string | null } | { ok: false; code: string }> {
  if (!(await profileTrustSchemaReady(sql)) || !(await profileTrustV2SchemaReady(sql))) {
    return { ok: false, code: 'schema_not_ready' };
  }
  const cc = normalizeCountryCode(input.countryCode);
  if (cc === 'KR') {
    return { ok: false, code: 'kr_requires_phone_verification' };
  }
  if (!input.emailVerified) {
    return { ok: false, code: 'email_not_verified' };
  }
  const now = deps.now ?? new Date();
  await sql.query(
    `update profiles
        set global_identity_verified_at = $2,
            country_code = coalesce($3, country_code)
      where id = $1`,
    [input.userId, now, cc],
  );
  const { rows } = await sql.query<{ country_code: string | null }>(
    `select country_code from profiles where id = $1`,
    [input.userId],
  );
  return { ok: true, countryCode: rows[0]?.country_code ?? cc };
}

export async function saveCreatorSnsHandles(
  sql: SqlRunner,
  userId: string,
  rawHandles: readonly string[],
): Promise<{ ok: true; primarySnsUrl: string | null; extraSnsUrls: string[] } | { ok: false; code: string }> {
  if (!(await profileTrustV2SchemaReady(sql))) return { ok: false, code: 'schema_not_ready' };
  const normalized: string[] = [];
  for (const item of rawHandles) {
    if (!item || !item.trim()) continue;
    const url = normalizeSnsIdentityUrl(item);
    if (!url) return { ok: false, code: 'invalid_sns_url' };
    if (!normalized.includes(url)) normalized.push(url);
    if (normalized.length > MAX_EXTRA_SNS_HANDLES) {
      return { ok: false, code: 'too_many_sns_handles' };
    }
  }
  const primarySnsUrl = normalized[0] ?? null;
  const extraSnsUrls = normalized.slice(1);
  await sql.query(
    `update profiles
        set sns_url = coalesce($2, sns_url),
            extra_sns_urls = $3::text[]
      where id = $1`,
    [userId, primarySnsUrl, extraSnsUrls],
  );
  return { ok: true, primarySnsUrl, extraSnsUrls };
}

export type OtpDeliveryChannel = 'nhn_alimtalk_sms_fallback' | 'solapi' | 'local_preview';

async function deliverDomesticOtp(
  e164: string,
  code: string,
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch,
): Promise<{ ok: true; channel: OtpDeliveryChannel } | { ok: false; code: string }> {
  // Strictly block international SMS to eliminate global SMS pumping / bot toll-fraud risk.
  if (!e164.startsWith('+82')) {
    return { ok: false, code: 'international_sms_disabled' };
  }

  const localTo = `0${e164.slice(3)}`;
  const fallbackSmsText = `[TWINGS] 본인 확인 인증번호는 [${code}]입니다. 5분 안에 입력해주세요.`;

  // Primary: NHN Cloud KakaoTalk Bizmessage (알림톡 v2.3) + automatic NHN Cloud SMS fallback in one API call.
  const nhnAppKey = env.NHN_ALIMTALK_APP_KEY?.trim();
  const nhnSecretKey = env.NHN_ALIMTALK_SECRET_KEY?.trim();
  const nhnSenderKey = env.NHN_ALIMTALK_SENDER_KEY?.trim();
  const nhnTemplateCode = env.NHN_ALIMTALK_TEMPLATE_CODE?.trim() || 'TWINGS_OTP_V1';
  const nhnSmsSendNo = env.NHN_SMS_SEND_NO?.trim();
  if (nhnAppKey && nhnSecretKey && nhnSenderKey) {
    const baseUrl = (env.NHN_ALIMTALK_BASE_URL?.trim() || 'https://api-alimtalk.cloud.toast.com').replace(/\/+$/, '');
    const recipient: Record<string, unknown> = {
      recipientNo: localTo,
      templateParameter: { code },
    };
    if (nhnSmsSendNo) {
      recipient.resendParameter = {
        isResend: true,
        resendType: 'SMS',
        resendSendNo: nhnSmsSendNo,
        resendContent: fallbackSmsText,
      };
    }
    const res = await fetchImpl(`${baseUrl}/alimtalk/v2.3/appkeys/${encodeURIComponent(nhnAppKey)}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json;charset=UTF-8',
        'X-Secret-Key': nhnSecretKey,
      },
      body: JSON.stringify({
        senderKey: nhnSenderKey,
        templateCode: nhnTemplateCode,
        recipientList: [recipient],
      }),
    });
    if (!res.ok) return { ok: false, code: 'alimtalk_delivery_failed' };
    const data = (await res.json().catch(() => ({}))) as { header?: { isSuccessful?: boolean } };
    if (data?.header && data.header.isSuccessful === false) {
      return { ok: false, code: 'alimtalk_delivery_failed' };
    }
    return { ok: true, channel: 'nhn_alimtalk_sms_fallback' };
  }

  // Secondary domestic fallback: Solapi SMS
  const solapiKey = env.SOLAPI_API_KEY?.trim();
  const solapiSecret = env.SOLAPI_API_SECRET?.trim();
  const solapiSender = env.SOLAPI_SENDER?.trim();
  if (solapiKey && solapiSecret && solapiSender) {
    const date = new Date().toISOString();
    const salt = randomUUID().replace(/-/g, '').slice(0, 16);
    const sig = createHmac('sha256', solapiSecret).update(`${date}${salt}`).digest('hex');
    const res = await fetchImpl('https://api.solapi.com/messages/v4/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `HMAC-SHA256 apiKey=${solapiKey}, date=${date}, salt=${salt}, signature=${sig}`,
      },
      body: JSON.stringify({
        message: { to: localTo, from: solapiSender, text: fallbackSmsText },
      }),
    });
    if (!res.ok) return { ok: false, code: 'sms_delivery_failed' };
    return { ok: true, channel: 'solapi' };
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
      channel: OtpDeliveryChannel;
      devPreviewCode?: string;
    }
  | { ok: false; code: string }
> {
  if (!(await profileTrustSchemaReady(sql))) return { ok: false, code: 'schema_not_ready' };
  const env = deps.env ?? process.env;
  const now = deps.now ?? new Date();
  const normalizedCountry = normalizeCountryCode(input.countryCode);
  if (normalizedCountry && normalizedCountry !== 'KR') {
    return { ok: false, code: 'international_sms_disabled' };
  }
  const e164 = normalizePhoneE164(input.rawPhone, normalizedCountry ?? 'KR');
  if (!e164) return { ok: false, code: 'invalid_phone' };
  if (!e164.startsWith('+82')) {
    return { ok: false, code: 'international_sms_disabled' };
  }

  const phoneHash = hashPhoneE164(e164, env);
  const phoneMasked = maskPhoneE164(e164);
  const maxAccounts = resolveMaxAccountsPerPhone(env);

  // Multi-persona AI influencer support: allow up to `maxAccounts` (default 5) accounts per phone number.
  const existing = await sql.query<{ n: number }>(
    `select count(*)::int as n from profiles where phone_sha256 = $1 and id <> $2`,
    [phoneHash, input.userId],
  );
  if (Number(existing.rows[0]?.n ?? 0) >= maxAccounts) {
    return { ok: false, code: 'phone_account_limit_reached' };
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

  const sent = await deliverDomesticOtp(e164, code, env, deps.fetch ?? globalThis.fetch);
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
    channel: sent.channel,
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
  deps: { now?: Date; env?: Record<string, string | undefined> } = {},
): Promise<
  | { ok: true; phoneMasked: string; countryCode: string | null }
  | { ok: false; code: string }
> {
  if (!(await profileTrustSchemaReady(sql))) return { ok: false, code: 'schema_not_ready' };
  const now = deps.now ?? new Date();
  const maxAccounts = resolveMaxAccountsPerPhone(deps.env ?? process.env);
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

    const dup = await tx.query<{ n: number }>(
      `select count(*)::int as n from profiles where phone_sha256 = $1 and id <> $2`,
      [ch.phone_sha256, input.userId],
    );
    if (Number(dup.rows[0]?.n ?? 0) >= maxAccounts) {
      return { ok: false as const, code: 'phone_account_limit_reached' };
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
