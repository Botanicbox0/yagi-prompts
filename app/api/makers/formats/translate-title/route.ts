import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { readBoundedBody } from '@/lib/creator-subscriptions/http';
import { PlatformError } from '@/lib/creator-platform/contract';
import { openMakerEnabled, platformAccess } from '@/lib/creator-platform/runtime';
import { TranslateTitleRequestSchema } from '@/lib/makers/format-ai-contract';
import { enforceMakerAiRateLimit, translateFormatTitle } from '@/lib/makers/format-ai';
import { makerGate } from '@/lib/recipes/maker';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;
const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const STATUS: Record<string, number> = {
  sign_in_required: 401,
  forbidden: 403,
  not_open: 403,
  rate_limited: 429,
  too_large: 413,
  invalid: 400,
  unavailable: 503,
};

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return json({ code: 'forbidden' }, 403);
  const viewer = await getViewer();
  if (!viewer.userId) return json({ code: 'sign_in_required' }, 401);

  const bytes = await readBoundedBody(request, 2_000);
  if (!bytes) return json({ code: 'too_large' }, 413);

  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return json({ code: 'invalid' }, 400);
  }
  const parsed = TranslateTitleRequestSchema.safeParse(raw);
  if (!parsed.success) return json({ code: 'invalid' }, 400);

  try {
    const sql = await getSqlRunner();
    if (!sql) return json({ code: 'unavailable' }, 503);
    const [access, openMaker] = await Promise.all([platformAccess(sql), openMakerEnabled(sql)]);
    const userId = await makerGate(sql, viewer, { creators: access.creators || openMaker });
    const allowed = await enforceMakerAiRateLimit(sql, userId);
    if (!allowed) return json({ code: 'rate_limited' }, 429);

    const translated = await translateFormatTitle(parsed.data.text);
    if (!translated.ok) {
      return json({ ok: false, code: translated.code, detectedLanguage: translated.detectedLanguage }, 200);
    }
    return json(translated);
  } catch (error) {
    if (error instanceof PlatformError) return json({ code: error.code }, STATUS[error.code] ?? 409);
    return json({ code: 'unavailable' }, 503);
  }
}
