import 'server-only';
import { NextResponse } from 'next/server';
import { getViewer, type Viewer } from '@/lib/auth/viewer';
import { getTossGateway } from '@/lib/billing/toss-gateway';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { getSqlRunner } from '@/lib/db/connect';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { freestyleStudioOpen } from './flags';
import type { FreestyleDeps } from './runner';

export const FREESTYLE_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
} as const;

export { isSameOrigin };

export function freestyleJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: FREESTYLE_HEADERS });
}

export function freestyleErrorStatus(code: string): number {
  switch (code) {
    case 'sign_in_required':
      return 401;
    case 'insufficient_credits':
      return 402;
    case 'forbidden':
    case 'rights_required':
    case 'store_checkout_unavailable':
    case 'happywan_person_ref_gated':
    case 'starter_video_blocked':
      return 403;
    case 'not_found':
    case 'not_open':
      return 404;
    case 'fashion_face_mask_required':
    case 'cost_confirmation_required':
      return 409;
    case 'too_large':
      return 413;
    case 'provider_rejected':
    case 'provider_copyright':
      return 422;
    case 'rate_limited':
      return 429;
    case 'unavailable':
    case 'provider_unavailable':
      return 503;
    default:
      return 400;
  }
}

export type FreestyleRouteAuth =
  | {
      ok: true;
      viewer: Viewer & { userId: string };
      sql: SqlRunner;
      deps: FreestyleDeps;
    }
  | {
      ok: false;
      response: NextResponse;
    };

export async function requireFreestyleRoute(
  request?: Request,
  options: { requireSameOrigin?: boolean } = {},
): Promise<FreestyleRouteAuth> {
  if (!freestyleStudioOpen()) {
    return { ok: false, response: freestyleJson({ ok: false, code: 'not_found' }, 404) };
  }
  if (options.requireSameOrigin && request && !isSameOrigin(request)) {
    return { ok: false, response: freestyleJson({ ok: false, code: 'forbidden' }, 403) };
  }
  const viewer = await getViewer();
  if (!viewer.userId) {
    return { ok: false, response: freestyleJson({ ok: false, code: 'sign_in_required' }, 401) };
  }
  const sql = await getSqlRunner();
  if (!sql) {
    return { ok: false, response: freestyleJson({ ok: false, code: 'unavailable' }, 503) };
  }
  const gateway = getTossGateway();
  return {
    ok: true,
    viewer: viewer as Viewer & { userId: string },
    sql,
    deps: {
      sql,
      gatewayKind: gateway?.kind ?? null,
    },
  };
}
