import 'server-only';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Server-only AES-256-GCM encryption for sensitive maker payout KYC fields (bank account number,
 * Korean resident/business tax ID). Ciphertexts are stored in `platform_payout_profiles.*_enc`
 * while UI surfaces receive ONLY masked previews (`***-***-1234`).
 */

const ALGO = 'aes-256-gcm';
const PREFIX = 'v1:';

function deriveKey(env: Record<string, string | undefined> = process.env): Buffer {
  const raw =
    env.PAYOUT_KYC_SECRET?.trim() ||
    env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    (env.PLAYBOOK_MODE === 'local' || env.NODE_ENV === 'test' ? 'twings-local-payout-kyc-dev-key' : '');
  if (!raw) {
    throw new Error('payout_crypto_key_missing');
  }
  return createHash('sha256').update(`twings:payout-kyc:v1:${raw}`).digest();
}

export function encryptPayoutSecret(
  plaintext: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const key = deriveKey(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
}

export function decryptPayoutSecret(
  payload: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (!payload || !payload.startsWith(PREFIX)) return null;
  const parts = payload.slice(PREFIX.length).split('.');
  if (parts.length !== 3) return null;
  try {
    const key = deriveKey(env);
    const iv = Buffer.from(parts[0]!, 'base64url');
    const tag = Buffer.from(parts[1]!, 'base64url');
    const data = Buffer.from(parts[2]!, 'base64url');
    const decipher = createDecipheriv(ALGO, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function maskBankAccount(raw: string): string {
  const digits = raw.replace(/[^0-9A-Za-z]/g, '');
  if (digits.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function maskTaxId(raw: string): string {
  const clean = raw.replace(/[^0-9A-Za-z]/g, '');
  if (clean.length <= 6) return '***';
  return `${clean.slice(0, 6)}-${'*'.repeat(Math.max(4, clean.length - 6))}`;
}
