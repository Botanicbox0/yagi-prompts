import { NextResponse, type NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import {
  buildAdminMcpSnippets,
  listAdminMcpTokens,
  mintAdminMcpToken,
  revokeAdminMcpToken,
} from '@/lib/admin/mcp-tokens';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
} as const;

function notFound(): NextResponse {
  return new NextResponse(null, { status: 404, headers: HEADERS });
}

function sameOrigin(request: NextRequest): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin' || site === 'none';
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  try {
    return new URL(origin).host === request.headers.get('host');
  } catch {
    return false;
  }
}

export async function GET(): Promise<NextResponse> {
  let viewer;
  try {
    viewer = await requireAdmin();
  } catch {
    return notFound();
  }

  const sql = await getSqlRunner();
  if (!sql) {
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: HEADERS });
  }

  const listed = await listAdminMcpTokens(sql, viewer);
  if (!listed.ok) return notFound();

  return NextResponse.json(
    {
      ok: true,
      schemaReady: listed.schemaReady,
      tokens: listed.tokens,
      snippets: buildAdminMcpSnippets('https://admin.twings.app'),
    },
    { headers: HEADERS },
  );
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let viewer;
  try {
    viewer = await requireAdmin();
  } catch {
    return notFound();
  }
  if (!sameOrigin(request)) return notFound();

  const sql = await getSqlRunner();
  if (!sql) {
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: HEADERS });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'bad_request' }, { status: 400, headers: HEADERS });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400, headers: HEADERS });
  }

  if (body.action === 'mint') {
    const minted = await mintAdminMcpToken(sql, viewer, {
      clientId: body.clientId,
      label: body.label,
    });
    if (!minted.ok) {
      const status =
        minted.code === 'schema_not_ready' ? 503 : minted.code === 'limit_reached' ? 429 : 400;
      return NextResponse.json({ error: minted.code }, { status, headers: HEADERS });
    }
    return NextResponse.json(
      { ok: true, token: minted.token, record: minted.record },
      { headers: HEADERS },
    );
  }

  if (body.action === 'revoke') {
    const tokenId = typeof body.tokenId === 'string' ? body.tokenId.trim() : '';
    const revoked = await revokeAdminMcpToken(sql, viewer, tokenId);
    if (!revoked.ok) {
      const status = revoked.code === 'not_found' ? 404 : 400;
      return NextResponse.json({ error: revoked.code }, { status, headers: HEADERS });
    }
    return NextResponse.json({ ok: true }, { headers: HEADERS });
  }

  return NextResponse.json({ error: 'unknown_action' }, { status: 400, headers: HEADERS });
}
