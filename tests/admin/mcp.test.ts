import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  authenticateAdminMcpToken,
  hashAdminMcpToken,
  listAdminMcpTokens,
  mintAdminMcpToken,
  revokeAdminMcpToken,
} from '@/lib/admin/mcp-tokens';
import { dispatchAdminMcpJsonRpc } from '@/lib/admin/mcp-server';
import { loadPromptById } from '@/lib/prompts/repo';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { ADMIN_VIEWER } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

async function makeTransparentLogoPng(): Promise<string> {
  const buf = await sharp({
    create: { width: 64, height: 24, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0.9 } },
  })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buf.toString('base64')}`;
}

describe('Admin MCP tokens & server (twadm_)', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-admin-mcp-'));
    store = createLocalRenderStore(root);
  });

  afterEach(async () => {
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  it('mints twadm_ tokens with SHA-256 hash storage, live is_admin re-check, and revocation', async () => {
    const minted = await mintAdminMcpToken(h.sql, ADMIN_VIEWER, {
      clientId: 'claude',
      label: 'Dana MacBook',
    });
    expect(minted.ok).toBe(true);
    if (!minted.ok) return;
    expect(minted.token).toMatch(/^twadm_[0-9a-f]{48}$/);
    expect(minted.record.tokenPrefix).toBe(minted.token.slice(0, 14));

    // Database stores hash ONLY — never raw token.
    const row = (
      await h.sql.query<{ token_hash: string; token_prefix: string }>(
        'select token_hash, token_prefix from admin_mcp_tokens where id = $1',
        [minted.record.id],
      )
    ).rows[0]!;
    expect(row.token_hash).toBe(hashAdminMcpToken(minted.token));
    expect(row.token_hash).not.toBe(minted.token);

    // Authenticates when is_admin = true.
    const authed = await authenticateAdminMcpToken(h.sql, minted.token);
    expect(authed.ok).toBe(true);
    if (authed.ok) {
      expect(authed.userId).toBe(ADMIN_VIEWER.userId);
      expect(authed.clientId).toBe('claude');
    }

    // Demoting profile to is_admin = false immediately returns 404.
    await h.sql.query('update profiles set is_admin = false where id = $1', [ADMIN_VIEWER.userId]);
    const demoted = await authenticateAdminMcpToken(h.sql, minted.token);
    expect(demoted).toEqual({ ok: false, status: 404, code: 'not_found' });

    // Restore admin & revoke token -> returns 401.
    await h.sql.query('update profiles set is_admin = true where id = $1', [ADMIN_VIEWER.userId]);
    const listedBefore = await listAdminMcpTokens(h.sql, ADMIN_VIEWER);
    expect(listedBefore.ok && listedBefore.tokens).toHaveLength(1);

    const revoked = await revokeAdminMcpToken(h.sql, ADMIN_VIEWER, minted.record.id);
    expect(revoked).toEqual({ ok: true });

    const afterRevoke = await authenticateAdminMcpToken(h.sql, minted.token);
    expect(afterRevoke).toEqual({ ok: false, status: 401, code: 'unauthorized' });
  });

  it('implements initialize, 8 tools, SOTA resource, PNG logo upload, pending draft creation with audit, and price lock', async () => {
    const ctx = {
      sql: h.sql,
      store,
      adminUserId: ADMIN_VIEWER.userId!,
      origin: 'https://admin.twings.app',
    };

    const init = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26' },
    });
    expect(init.kind).toBe('json');
    if (init.kind === 'json' && !Array.isArray(init.payload)) {
      expect(init.payload.result).toMatchObject({
        protocolVersion: '2025-03-26',
        serverInfo: { name: 'twings-admin' },
      });
    }

    const listedTools = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    expect(listedTools.kind).toBe('json');
    if (listedTools.kind === 'json' && !Array.isArray(listedTools.payload)) {
      const tools = (listedTools.payload.result as { tools: Array<{ name: string }> }).tools;
      expect(tools).toHaveLength(8);
      expect(tools.some((t) => t.name === 'admin_list_company_makers')).toBe(true);
    }

    const resList = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 3,
      method: 'resources/list',
    });
    expect(resList.kind).toBe('json');
    const resRead = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/read',
      params: { uri: 'twings://admin/guidelines/sota' },
    });
    if (resRead.kind === 'json' && !Array.isArray(resRead.payload)) {
      const contents = (resRead.payload.result as { contents: Array<{ text: string }> }).contents;
      expect(contents[0]?.text).toContain('15,000 characters');
    }

    // Upload transparent PNG logo (role = 'logo') + create pending draft with fixedReferenceIds + postProcessSpec.
    const pngDataUrl = await makeTransparentLogoPng();
    const uploadRes = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'admin_upload_reference_asset',
        arguments: {
          mode: 'base64',
          label: 'Brand Watermark Logo',
          role: 'logo',
          reusable: true,
          containsPerson: false,
          dataBase64: pngDataUrl,
        },
      },
    });
    expect(uploadRes.kind).toBe('json');
    const uploadedPayload =
      uploadRes.kind === 'json' && !Array.isArray(uploadRes.payload)
        ? JSON.parse((uploadRes.payload.result as { content: Array<{ text: string }> }).content[0]!.text)
        : null;
    expect(uploadedPayload?.ok).toBe(true);
    expect(uploadedPayload?.asset?.role).toBe('logo');
    const logoAssetId = String(uploadedPayload.asset.id);

    const createRes = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'admin_create_template_draft',
        arguments: {
          title: 'Neon Alley Logo Test',
          titleKo: '네온 골목 로고 테스트',
          medium: 'video',
          cast: 'solo',
          engine: 'seedance-2.5',
          aspectDefault: '9:16',
          runtimeSeconds: 5,
          useCase: ['brand-ad'],
          promptText: `${TEMPLATE_STYLING_DEFAULT_BLOCK}\n\n@Image1 walks forward past wet neon reflections while holding @Image2 cleanly.`,
          fixedReferenceIds: [logoAssetId],
          postProcessSpec: {
            version: 1,
            enabled: true,
            renderer: 'ffmpeg',
            letterboxBlack: true,
            audioLoudness: 'reels_music_9lufs',
            logo: {
              assetId: logoAssetId,
              position: 'bottom_center',
              widthPct: 18,
              opacity: 0.92,
              timing: 'ending',
              endingSeconds: 2.5,
              fadeInSec: 0.35,
            },
            subtitles: [
              {
                id: 'sub-1',
                text: 'TWINGS STUDIO',
                startSec: 0.2,
                endSec: 2.8,
                position: 'safe_bottom',
                style: 'clean_sans',
                animation: 'fade',
              },
            ],
          },
        },
      },
    });
    const createdPayload =
      createRes.kind === 'json' && !Array.isArray(createRes.payload)
        ? JSON.parse((createRes.payload.result as { content: Array<{ text: string }> }).content[0]!.text)
        : null;
    expect(createdPayload).toMatchObject({ ok: true, status: 'pending' });
    const draftId = String(createdPayload.id);

    const loaded = await loadPromptById(h.sql, draftId);
    expect(loaded?.status).toBe('pending');
    expect(loaded?.postProcessSpec?.enabled).toBe(true);
    expect(loaded?.postProcessSpec?.logo?.assetId).toBe(logoAssetId);

    const auditRows = (
      await h.sql.query<{ action: string }>(
        'select action from platform_audit where entity_id = $1 order by created_at asc',
        [draftId],
      )
    ).rows;
    expect(auditRows.some((r) => r.action === 'mcp.prompt.createDraft')).toBe(true);

    // Refuses price edits on published templates.
    const pubId = (
      await h.sql.query<{ id: string }>("select id from prompt_items where status = 'published' limit 1")
    ).rows[0]!.id;
    const priceEdit = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'admin_update_template_draft',
        arguments: {
          id: pubId,
          suggestedPriceKrw: 9900,
        },
      },
    });
    const pricePayload =
      priceEdit.kind === 'json' && !Array.isArray(priceEdit.payload)
        ? JSON.parse((priceEdit.payload.result as { content: Array<{ text: string }> }).content[0]!.text)
        : null;
    expect(pricePayload?.ok).toBe(false);
    expect(pricePayload?.code).toBe('price_locked');

    // Rejects undeclared {{variable}} in subtitles over MCP
    const badVarRes = await dispatchAdminMcpJsonRpc(ctx, {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'admin_validate_template_draft',
        arguments: {
          medium: 'video',
          promptText: `${TEMPLATE_STYLING_DEFAULT_BLOCK}\n\n@Image1 walks cleanly down a street.`,
          postProcessSpec: {
            version: 1,
            enabled: true,
            renderer: 'ffmpeg',
            overlays: [{ id: 'ov-1', assetId: logoAssetId, position: 'full_frame', startSec: 0, endSec: 5 }],
            userInputs: [{ key: 'participant_name', labelKo: '출연자 이름', labelEn: 'Your Name', required: true, maxLength: 20 }],
            subtitles: [{ id: 's1', text: '{{wrong_key}}', startSec: 0, endSec: 3 }],
          },
        },
      },
    });
    const badVarPayload =
      badVarRes.kind === 'json' && !Array.isArray(badVarRes.payload)
        ? JSON.parse((badVarRes.payload.result as { content: Array<{ text: string }> }).content[0]!.text)
        : null;
    expect(badVarPayload?.ok).toBe(false);
    expect(badVarPayload?.message).toContain('undeclared variable');
  });
});
