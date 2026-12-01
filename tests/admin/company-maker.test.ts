import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { administerPlatform } from '@/lib/creator-platform/admin';
import { dispatchAdminMcpJsonRpc } from '@/lib/admin/mcp-server';
import { hasLinkedPlatformFormat, listCompanyMakers, resolveCompanyMaker } from '@/lib/makers/company';
import { saveMakerProfile } from '@/lib/makers/profile';
import { loadPromptById, loadPromptBySlug } from '@/lib/prompts/repo';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { FIXTURE_USERS } from '@/scripts/fixtures';
import { ADMIN_VIEWER, adminHarness, expectOk, viewerOf, type AdminHarness } from '../helpers/admin';
import { runner } from '../helpers/pglite';

async function pngFile(name = 'poster.png'): Promise<File> {
  const buf = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 247, g: 246, b: 244 } },
  })
    .png()
    .toBuffer();
  return new File([new Uint8Array(buf)], name, { type: 'image/png' });
}

describe('company maker (payout = company) admin attribution & MCP', () => {
  let harness: AdminHarness;
  let root: string;
  let store: RenderStore;

  const companyUser = FIXTURE_USERS.pro.id;
  const externalUser = FIXTURE_USERS.free.id;

  beforeEach(async () => {
    harness = await adminHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-company-maker-'));
    store = createLocalRenderStore(root);
    const sql = runner(harness.db);

    for (const u of Object.values(FIXTURE_USERS)) {
      await sql.query('insert into auth.users (id) values ($1) on conflict (id) do nothing', [u.id]);
      await sql.query(
        'insert into profiles (id, email, display_name, locale, plan, is_admin) values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing',
        [u.id, u.email, u.displayName, u.locale, u.plan, u.isAdmin],
      );
    }

    await administerPlatform(sql, ADMIN_VIEWER, {
      action: 'creator',
      id: companyUser,
      active: true,
      contract: 'company-v1',
      payout: 'company',
      reason: 'Company creative account for studio templates',
    });
    await saveMakerProfile(sql, companyUser, { handle: 'yunseolfromseoul', publicProfile: true });

    await administerPlatform(sql, ADMIN_VIEWER, {
      action: 'creator',
      id: externalUser,
      active: true,
      contract: 'pilot-v1',
      payout: 'external',
      reason: 'External partner account',
    });
    await saveMakerProfile(sql, externalUser, { handle: 'external_artist', publicProfile: true });
  });

  afterEach(async () => {
    await harness.close();
    await rm(root, { recursive: true, force: true });
  });

  it('lists and resolves only active company-payout makers', async () => {
    const sql = runner(harness.db);
    const makers = await listCompanyMakers(sql);
    expect(makers).toHaveLength(1);
    expect(makers[0]).toMatchObject({
      userId: companyUser,
      handle: 'yunseolfromseoul',
      publicProfile: true,
    });

    const byHandle = await resolveCompanyMaker(sql, { handle: '@yunseolfromseoul' });
    expect(byHandle?.userId).toBe(companyUser);

    expect(await resolveCompanyMaker(sql, { handle: 'external_artist' })).toBeNull();
    expect(await resolveCompanyMaker(sql, { userId: externalUser })).toBeNull();
  });

  it('assigns and clears companyMakerId on prompt.create / prompt.update while keeping 0059/0060 guards intact', async () => {
    const sql = runner(harness.db);
    const poster = await pngFile();

    const created = expectOk(
      await harness.run('prompt.create', {
        title: 'Company Maker Studio Film',
        titleKo: '사내 메이커 스튜디오 영상',
        promptText: `Portrait choreography featuring @Image 1.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        useCase: ['mv'],
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '16:9',
        runtimeSeconds: '10',
        priceCents: '800',
        priceKrw: '11400',
        companyMakerId: companyUser,
        poster,
      }),
    );
    expect(created.detail).toBeTruthy();

    const row = await loadPromptBySlug(sql, created.detail!);
    expect(row).not.toBeNull();
    expect(row!.authorId).toBe(companyUser);
    expect(row!.authorHandle).toBe('yunseolfromseoul');
    expect(await hasLinkedPlatformFormat(sql, row!.id)).toBe(false);

    // Omitting companyMakerId in prompt.update preserves existing authorId (backward compatibility).
    expectOk(
      await harness.run('prompt.update', {
        id: row!.id,
        slug: row!.slug,
        title: row!.title,
        titleKo: row!.titleKo!,
        promptText: row!.promptText,
        useCase: ['mv'],
        handle: row!.authorHandle ?? '',
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '16:9',
        runtimeSeconds: '10',
        priceCents: '800',
        priceKrw: '11400',
      }),
    );
    expect((await loadPromptById(sql, row!.id))?.authorId).toBe(companyUser);

    // Explicitly clearing companyMakerId switches back to studio original (null authorId + null authorHandle).
    expectOk(
      await harness.run('prompt.update', {
        id: row!.id,
        slug: row!.slug,
        title: row!.title,
        titleKo: row!.titleKo!,
        promptText: row!.promptText,
        useCase: ['mv'],
        handle: 'yunseolfromseoul',
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '16:9',
        runtimeSeconds: '10',
        priceCents: '800',
        priceKrw: '11400',
        companyMakerId: '',
      }),
    );
    const cleared = await loadPromptById(sql, row!.id);
    expect(cleared?.authorId).toBeNull();
    expect(cleared?.authorHandle).toBeNull();

    // Refuses non-company / inactive maker ids on prompt.create.
    const refused = await harness.run('prompt.create', {
      title: 'Invalid External Attribution',
      titleKo: '외부 귀속 거절 테스트',
      promptText: `Portrait choreography featuring @Image 1.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      useCase: ['mv'],
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      medium: 'video',
      engine: 'seedance-2.5',
      companyMakerId: externalUser,
      poster: await pngFile('poster2.png'),
    });
    expect(refused).toMatchObject({ ok: false, code: 'invalid' });
  });

  it('refuses reassigning authorId or unhiding textVisibility when linked to a platform_formats row', async () => {
    const sql = runner(harness.db);
    const created = expectOk(
      await harness.run('prompt.create', {
        title: 'Linked Format Privacy Guard',
        titleKo: '연결 포맷 보호 테스트',
        promptText: `Portrait choreography featuring @Image 1.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        useCase: ['mv'],
        textVisibility: 'hidden',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        companyMakerId: companyUser,
        poster: await pngFile(),
      }),
    );
    const row = (await loadPromptBySlug(sql, created.detail!))!;
    const formatId = randomUUID();
    await sql.query(
      `insert into platform_formats (id, user_id, title, recipe, example_url, medium, status, template_id, title_ko, royalty_krw)
       values ($1, $2, $3, $4, null, 'video', 'accepted', $5, $6, 0)`,
      [formatId, companyUser, row.title, row.promptText, row.id, row.titleKo],
    );
    expect(await hasLinkedPlatformFormat(sql, row.id)).toBe(true);

    const refusedReassign = await harness.run('prompt.update', {
      id: row.id,
      slug: row.slug,
      title: row.title,
      titleKo: row.titleKo!,
      promptText: row.promptText,
      useCase: ['mv'],
      handle: 'yunseolfromseoul',
      textVisibility: 'hidden',
      models: ['seedance-2.5'],
      medium: 'video',
      engine: 'seedance-2.5',
      companyMakerId: '',
    });
    expect(refusedReassign).toMatchObject({ ok: false, code: 'invalid' });

    const refusedUnhide = await harness.run('prompt.update', {
      id: row.id,
      slug: row.slug,
      title: row.title,
      titleKo: row.titleKo!,
      promptText: row.promptText,
      useCase: ['mv'],
      handle: 'yunseolfromseoul',
      textVisibility: 'public',
      models: ['seedance-2.5'],
      medium: 'video',
      engine: 'seedance-2.5',
    });
    expect(refusedUnhide).toMatchObject({ ok: false, code: 'invalid' });
  });

  it('supports company maker listing & draft attribution via Admin MCP tools', async () => {
    const sql = runner(harness.db);
    const mcpCtx = { sql, store, adminUserId: ADMIN_VIEWER.userId!, origin: 'https://admin.twings.test' };

    const listed = await dispatchAdminMcpJsonRpc(mcpCtx, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'admin_list_company_makers', arguments: {} },
    });
    expect(listed.kind).toBe('json');
    if (listed.kind !== 'json' || Array.isArray(listed.payload)) return;
    expect((listed.payload.result as { structuredContent: { makers: Array<{ handle: string }> } }).structuredContent.makers.map((m) => m.handle)).toEqual([
      'yunseolfromseoul',
    ]);

    const draftRes = await dispatchAdminMcpJsonRpc(mcpCtx, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'admin_create_template_draft',
        arguments: {
          title: 'MCP Company Maker Draft',
          titleKo: 'MCP 사내 메이커 초안',
          promptText: `Dance clip featuring @Image 1.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
          medium: 'video',
          engine: 'seedance-2.5',
          aspectDefault: '16:9',
          runtimeSeconds: 10,
          companyMakerHandle: 'yunseolfromseoul',
          textVisibility: 'hidden',
        },
      },
    });
    expect(draftRes.kind).toBe('json');
    if (draftRes.kind !== 'json' || Array.isArray(draftRes.payload)) return;
    const created = (draftRes.payload.result as { structuredContent: { ok: boolean; id: string; authorId: string; authorHandle: string; textVisibility: string } }).structuredContent;
    expect(created).toMatchObject({
      ok: true,
      authorId: companyUser,
      authorHandle: 'yunseolfromseoul',
      textVisibility: 'hidden',
    });

    const stored = await loadPromptById(sql, created.id);
    expect(stored?.authorId).toBe(companyUser);
    expect(stored?.authorHandle).toBe('yunseolfromseoul');
    expect(stored?.textVisibility).toBe('hidden');
  });

  // Reference unused import check suppression if needed
  it('blocks non-company external creator lookup by viewerId', async () => {
    const ext = viewerOf('free');
    expect(await resolveCompanyMaker(runner(harness.db), { userId: ext.userId })).toBeNull();
  });
});
