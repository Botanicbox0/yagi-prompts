import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getViewer } from '@/lib/auth/viewer';
import { getVerifiedEmail } from '@/lib/auth/verified-email';
import { getSqlRunner } from '@/lib/db/connect';
import { resolveRequestUrl, sameOriginMutation } from '@/lib/routing/surfaces';
import { brandScope } from '@/components/brand-workspace/scope';
import { campaignOpsOpenForViewer } from '@/lib/brands/workspace/campaign-ops';
import {
  cancelMeetingBooking,
  createMeetingBooking,
  listOrganizationMeetings,
} from '@/lib/brands/meetings/service';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: HEADERS });
}

export async function GET(request: NextRequest) {
  const viewer = await getViewer();
  const sql = await getSqlRunner();
  if (!viewer.userId || !sql) return json({ ok: false, code: 'sign_in_required' }, 401);
  const verifiedEmail = await getVerifiedEmail(viewer.userId);
  const orgParam = request.nextUrl.searchParams.get('organizationId') ?? undefined;
  const { choice } = await brandScope({ sql, verifiedEmail }, viewer, orgParam);
  if (!choice || !campaignOpsOpenForViewer(choice)) return json({ ok: false, code: 'not_found' }, 404);
  const result = await listOrganizationMeetings({ sql, verifiedEmail }, viewer, choice.id);
  if (!result.ok) {
    const status = result.code === 'unavailable' || result.code === 'not_found' ? 404 : 400;
    return json(result, status);
  }
  return json(result, 200);
}

const PostActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), input: z.unknown() }),
  z.object({
    action: z.literal('cancel'),
    organizationId: z.string().uuid(),
    bookingId: z.string().uuid(),
  }),
]);

export async function POST(request: NextRequest) {
  const origin = resolveRequestUrl(new URL(request.url), request.headers);
  if (!origin || !sameOriginMutation(origin, request.headers)) {
    return json({ ok: false, code: 'forbidden' }, 403);
  }
  const viewer = await getViewer();
  const sql = await getSqlRunner();
  if (!viewer.userId || !sql) return json({ ok: false, code: 'sign_in_required' }, 401);
  const verifiedEmail = await getVerifiedEmail(viewer.userId);
  const body = await request.json().catch(() => null);
  const parsed = PostActionSchema.safeParse(body);
  if (!parsed.success) return json({ ok: false, code: 'invalid' }, 400);

  if (parsed.data.action === 'create') {
    const result = await createMeetingBooking({ sql, verifiedEmail }, viewer, parsed.data.input);
    if (!result.ok) {
      const status =
        result.code === 'slot_taken'
          ? 409
          : result.code === 'unavailable' || result.code === 'not_found'
            ? 404
            : result.code === 'forbidden'
              ? 403
              : 400;
      return json(result, status);
    }
    return json(result, 201);
  }

  const result = await cancelMeetingBooking(
    { sql, verifiedEmail },
    viewer,
    parsed.data.organizationId,
    parsed.data.bookingId,
  );
  if (!result.ok) {
    const status = result.code === 'forbidden' ? 403 : result.code === 'not_found' || result.code === 'unavailable' ? 404 : 400;
    return json(result, status);
  }
  return json(result, 200);
}
