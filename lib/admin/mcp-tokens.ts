import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Viewer } from '@/lib/auth/identity';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { MCP_CLIENT_IDS } from '@/lib/brand-studio/mcp/clients';

/**
 * Admin-only MCP Bearer tokens (`twadm_<48 hex>`, `admin_mcp_tokens`, migration 0216).
 *
 * Security model:
 *  - Raw tokens are returned once at mint time and NEVER stored in the database;
 *    only SHA-256 `token_hash` and `token_prefix` (`twadm_<8 hex>`) persist.
 *  - Every token resolution re-verifies live `profiles.is_admin = true` AND
 *    checks `revoked_at is null`, so demoted or revoked operators lose access at once.
 *  - Never accepts browser cookies; scoped solely for `https://admin.twings.app/api/mcp`.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ADMIN_MCP_RAW_TOKEN_RE = /^twadm_[0-9a-f]{48}$/;

export interface AdminMcpTokenWire {
  id: string;
  clientId: string;
  label: string;
  tokenPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  createdAt: string;
}

interface AdminMcpTokenRow {
  id: string;
  user_id: string;
  client_id: string;
  label: string;
  token_prefix: string;
  token_hash: string;
  scopes: string[];
  last_used_at: Date | string | null;
  revoked_at: Date | string | null;
  created_at: Date | string;
}

function iso(v: Date | string | null | undefined): string | null {
  if (v == null) return null;
  return v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString();
}

export function hashAdminMcpToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function generateRawAdminMcpToken(): {
  rawToken: string;
  tokenPrefix: string;
  tokenHash: string;
} {
  const hex = randomBytes(24).toString('hex');
  const rawToken = `twadm_${hex}`;
  return {
    rawToken,
    tokenPrefix: rawToken.slice(0, 14),
    tokenHash: hashAdminMcpToken(rawToken),
  };
}

function tokenWireOf(row: AdminMcpTokenRow): AdminMcpTokenWire {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    label: String(row.label),
    tokenPrefix: String(row.token_prefix),
    scopes: Array.isArray(row.scopes) ? row.scopes.map(String) : ['templates:draft', 'references:write'],
    lastUsedAt: iso(row.last_used_at),
    createdAt: iso(row.created_at) ?? new Date(0).toISOString(),
  };
}

export async function adminMcpSchemaReady(sql: SqlRunner): Promise<boolean> {
  try {
    const { rows } = await sql.query<{ t: string | null }>(
      "select to_regclass('public.admin_mcp_tokens')::text as t",
    );
    return Boolean(rows[0]?.t);
  } catch {
    return false;
  }
}

export const AdminMcpTokenCreateSchema = z.object({
  clientId: z.string().trim().min(1).max(40).default('claude'),
  label: z.string().trim().min(1).max(80).optional(),
});

export async function listAdminMcpTokens(
  sql: SqlRunner,
  viewer: Viewer,
): Promise<{ ok: true; schemaReady: boolean; tokens: AdminMcpTokenWire[] } | { ok: false; code: 'forbidden' }> {
  if (!viewer.isAdmin || !viewer.userId) return { ok: false, code: 'forbidden' };
  if (!(await adminMcpSchemaReady(sql))) {
    return { ok: true, schemaReady: false, tokens: [] };
  }
  const { rows } = await sql.query<AdminMcpTokenRow>(
    `select id, user_id, client_id, label, token_prefix, token_hash, scopes, last_used_at, revoked_at, created_at
       from admin_mcp_tokens
      where user_id = $1 and revoked_at is null
      order by created_at desc, id
      limit 50`,
    [viewer.userId],
  );
  return { ok: true, schemaReady: true, tokens: rows.map(tokenWireOf) };
}

export async function mintAdminMcpToken(
  sql: SqlRunner,
  viewer: Viewer,
  raw: unknown,
): Promise<
  | { ok: true; token: string; record: AdminMcpTokenWire }
  | { ok: false; code: 'forbidden' | 'invalid' | 'schema_not_ready' | 'limit_reached' }
> {
  if (!viewer.isAdmin || !viewer.userId) return { ok: false, code: 'forbidden' };
  const parsed = AdminMcpTokenCreateSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, code: 'invalid' };
  if (!(await adminMcpSchemaReady(sql))) return { ok: false, code: 'schema_not_ready' };

  const countRow = (
    await sql.query<{ n: number }>(
      `select count(*)::int as n from admin_mcp_tokens where user_id = $1 and revoked_at is null`,
      [viewer.userId],
    )
  ).rows[0];
  if (Number(countRow?.n ?? 0) >= 25) return { ok: false, code: 'limit_reached' };

  const safeClientId = (MCP_CLIENT_IDS as readonly string[]).includes(parsed.data.clientId)
    ? parsed.data.clientId
    : parsed.data.clientId.replace(/[^a-z0-9_-]/gi, '-').slice(0, 40) || 'claude';
  const label = (parsed.data.label ?? `${safeClientId} admin MCP`).slice(0, 80);
  const { rawToken, tokenPrefix, tokenHash } = generateRawAdminMcpToken();

  const { rows } = await sql.query<AdminMcpTokenRow>(
    `insert into admin_mcp_tokens (user_id, client_id, label, token_prefix, token_hash)
     values ($1, $2, $3, $4, $5)
     returning *`,
    [viewer.userId, safeClientId, label, tokenPrefix, tokenHash],
  );
  return { ok: true, token: rawToken, record: tokenWireOf(rows[0]!) };
}

export async function revokeAdminMcpToken(
  sql: SqlRunner,
  viewer: Viewer,
  tokenId: string,
): Promise<{ ok: true } | { ok: false; code: 'forbidden' | 'invalid' | 'not_found' }> {
  if (!viewer.isAdmin || !viewer.userId) return { ok: false, code: 'forbidden' };
  if (!UUID_RE.test(tokenId)) return { ok: false, code: 'invalid' };
  if (!(await adminMcpSchemaReady(sql))) return { ok: false, code: 'not_found' };

  const { rows } = await sql.query<{ id: string }>(
    `update admin_mcp_tokens
        set revoked_at = now()
      where id = $1 and user_id = $2 and revoked_at is null
      returning id`,
    [tokenId, viewer.userId],
  );
  if (!rows[0]) return { ok: false, code: 'not_found' };
  return { ok: true };
}

export type AdminMcpAuthResult =
  | { ok: true; userId: string; email: string; tokenId: string; clientId: string; scopes: string[] }
  | { ok: false; status: 401 | 404; code: 'unauthorized' | 'not_found' };

export async function authenticateAdminMcpToken(
  sql: SqlRunner,
  rawToken: string | null,
): Promise<AdminMcpAuthResult> {
  if (!rawToken || !ADMIN_MCP_RAW_TOKEN_RE.test(rawToken)) {
    return { ok: false, status: 401, code: 'unauthorized' };
  }
  if (!(await adminMcpSchemaReady(sql))) {
    return { ok: false, status: 404, code: 'not_found' };
  }

  const hash = hashAdminMcpToken(rawToken);
  const { rows } = await sql.query<{
    id: string;
    user_id: string;
    client_id: string;
    scopes: string[];
    is_admin: boolean;
    email: string | null;
  }>(
    `select t.id, t.user_id, t.client_id, t.scopes, p.is_admin, p.email
       from admin_mcp_tokens t
       join profiles p on p.id = t.user_id
      where t.token_hash = $1
        and t.revoked_at is null
      limit 1`,
    [hash],
  );
  const row = rows[0];
  if (!row) return { ok: false, status: 401, code: 'unauthorized' };
  if (!row.is_admin) return { ok: false, status: 404, code: 'not_found' };

  await sql.query('update admin_mcp_tokens set last_used_at = now() where id = $1', [row.id]).catch(() => undefined);

  return {
    ok: true,
    tokenId: String(row.id),
    userId: String(row.user_id),
    email: String(row.email ?? ''),
    clientId: String(row.client_id),
    scopes: Array.isArray(row.scopes) ? row.scopes.map(String) : ['templates:draft', 'references:write'],
  };
}

export interface AdminMcpClientSnippet {
  clientId: string;
  label: string;
  configText: string;
}

export function buildAdminMcpSnippets(origin = 'https://admin.twings.app'): AdminMcpClientSnippet[] {
  const endpoint = `${origin.replace(/\/+$/, '')}/api/mcp`;
  return [
    {
      clientId: 'claude',
      label: 'Claude Code (.mcp.json)',
      configText: JSON.stringify(
        {
          mcpServers: {
            'twings-admin': {
              type: 'http',
              url: endpoint,
              headers: {
                Authorization: 'Bearer <YOUR_TWADM_TOKEN>',
              },
            },
          },
        },
        null,
        2,
      ),
    },
    {
      clientId: 'codex',
      label: 'Codex (~/.codex/config.toml)',
      configText: [
        '[mcp_servers.twings-admin]',
        `url = "${endpoint}"`,
        'bearer_token_env_var = "TWINGS_ADMIN_MCP_TOKEN"',
      ].join('\n'),
    },
    {
      clientId: 'antigravity',
      label: 'Antigravity (mcp_config.json)',
      configText: JSON.stringify(
        {
          mcpServers: {
            'twings-admin': {
              serverUrl: endpoint,
              headers: {
                Authorization: 'Bearer <YOUR_TWADM_TOKEN>',
              },
            },
          },
        },
        null,
        2,
      ),
    },
  ];
}
