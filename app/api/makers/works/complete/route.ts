import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { readBoundedBody } from '@/lib/creator-subscriptions/http';
import { revalidateMakerProfile } from '@/lib/cache';
import { creativeGate } from '@/lib/makers/access';
import { loadMakerSettings } from '@/lib/makers/profile';
import { makerBlogOpen } from '@/lib/posts/flag';
import { getRenderStore } from '@/lib/renders/store';
import { completeMakerWorkUpload, WorkError } from '@/lib/makers/works';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const STATUS: Record<string, number> = {
  sign_in_required: 401,
  forbidden: 403,
  not_open: 403,
  not_found: 404,
  too_large: 413,
  bad_file: 415,
  limit_reached: 409,
  invalid: 400,
  unavailable: 503,
};

export async function POST(request: Request) {
  if (!makerBlogOpen()) return json({ code: 'not_open' }, 404);
  if (!isSameOrigin(request)) return json({ code: 'forbidden' }, 403);
  const viewer = await getViewer();
  if (!viewer.userId) return json({ code: 'sign_in_required' }, 401);
  const sql = await getSqlRunner();
  if (!sql) return json({ code: 'unavailable' }, 503);
  const access = await creativeGate(sql, viewer.userId);
  if (!access.ok) return json({ code: access.code }, STATUS[access.code] ?? 403);

  try {
    const raw = await readBoundedBody(request, 8_000);
    if (!raw) return json({ code: 'too_large' }, 413);
    let body: { uploadId?: unknown; mime?: unknown; title?: unknown; caption?: unknown; link?: unknown; portfolioVisible?: unknown };
    try {
      body = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      return json({ code: 'invalid' }, 400);
    }
    const store = await getRenderStore();
    const { work, unchanged } = await completeMakerWorkUpload(sql, store, {
      userId: access.userId,
      uploadId: body.uploadId,
      mime: body.mime,
      title: body.title,
      caption: body.caption,
      link: body.link,
      ...(typeof body.portfolioVisible === 'boolean' ? { portfolioVisible: body.portfolioVisible } : {}),
    });
    const settings = await loadMakerSettings(sql, access.userId);
    if (settings?.handle) revalidateMakerProfile([settings.handle]);
    return json({ ok: true, work, unchanged }, unchanged ? 200 : 201);
  } catch (error) {
    if (error instanceof WorkError) return json({ code: error.code }, STATUS[error.code] ?? 409);
    return json({ code: 'unavailable' }, 503);
  }
}
