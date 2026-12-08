import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { administerPlatform } from '@/lib/creator-platform/admin';
import { dispatchAdminMcpJsonRpc } from '@/lib/admin/mcp-server';
import { isPubliclyVisible } from '@/lib/prompts/access';
import { publishPromptMedia, stagePromptUpload } from '@/lib/prompts/media';
import {
  insertPrompt,
  loadAllPrompts,
  loadMakerPublishedPrompts,
  loadPromptById,
  loadPublishedPrompts,
  loadPublishedPromptsBySlugs,
  loadRelatedPrompts,
  loadTrashedPrompts,
  promptSoftDeleteSchemaReady,
} from '@/lib/prompts/repo';
import { parsePromptMedia } from '@/lib/prompts/schemas';
import {
  daysUntilPurge,
  PROMPT_TRASH_GRACE_DAYS,
  restorePrompt,
  runPromptPurgePass,
  trashPrompt,
} from '@/lib/prompts/trash';
import { createLocalRenderStore } from '@/lib/renders/store';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { FIXTURE_USERS } from '@/scripts/fixtures';
import { ADMIN_VIEWER, adminHarness, expectOk, type AdminHarness } from '../helpers/admin';
import { runner } from '../helpers/pglite';

async function pngFile(name = 'poster.png', shade = 240): Promise<File> {
  const buf = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: shade, g: shade, b: shade } },
  })
    .png()
    .toBuffer();
  return new File([new Uint8Array(buf)], name, { type: 'image/png' });
}

describe('admin template trash (30-day recovery) & scheduled purge', () => {
  let harness: AdminHarness;

  beforeEach(async () => {
    harness = await adminHarness();
    const sql = runner(harness.db);
    for (const u of Object.values(FIXTURE_USERS)) {
      await sql.query('insert into auth.users (id) values ($1) on conflict (id) do nothing', [u.id]);
      await sql.query(
        'insert into profiles (id, email, display_name, locale, plan, is_admin) values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing',
        [u.id, u.email, u.displayName, u.locale, u.plan, u.isAdmin],
      );
    }
  });

  afterEach(async () => {
    await harness.close();
  });

  it('requires confirmation, supports deleting every active status, hides from public/admin/MCP, and restores within 30 days', async () => {
    const sql = runner(harness.db);
    expect(await promptSoftDeleteSchemaReady(sql)).toBe(true);

    const createdPub = expectOk(
      await harness.run('prompt.create', {
        title: 'Trashable Published Film',
        titleKo: '삭제 테스트 공개 템플릿',
        promptText: `Portrait choreography featuring @Image 1.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        useCase: ['mv'],
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '16:9',
        runtimeSeconds: '10',
        poster: await pngFile('pub.png'),
      }),
    );
    const pubRow = (await loadPromptById(sql, (await sql.query<{ id: string }>('select id from prompt_items where slug = $1', [createdPub.detail!])).rows[0]!.id))!;

    // Missing _confirm is refused before mutating anything.
    const noConfirm = await harness.run('prompt.delete', { id: pubRow.id });
    expect(noConfirm).toMatchObject({ ok: false, code: 'invalid' });
    expect((await loadPromptById(sql, pubRow.id))?.deletedAt).toBeNull();

    // Trash published template via admin op.
    const trashed = expectOk(
      await harness.run('prompt.delete', { id: pubRow.id, _confirm: '1' }),
    );
    expect(trashed.code).toBe('trashed');
    expect(trashed.to).toBe('/admin/prompts?tab=trash');

    const afterTrash = (await loadPromptById(sql, pubRow.id))!;
    expect(afterTrash.deletedAt).toBeTruthy();
    expect(afterTrash.purgeAfter).toBeTruthy();
    expect(afterTrash.deletedFromStatus).toBe('published');
    expect(afterTrash.status).toBe('archived');
    expect(daysUntilPurge(afterTrash.purgeAfter)).toBe(PROMPT_TRASH_GRACE_DAYS);
    expect(isPubliclyVisible(afterTrash)).toBe(false);

    // Excluded from all active readers and Admin MCP.
    expect((await loadPublishedPrompts(sql)).some((r) => r.id === pubRow.id)).toBe(false);
    expect((await loadPublishedPromptsBySlugs(sql, [pubRow.slug]))).toHaveLength(0);
    expect((await loadAllPrompts(sql)).some((r) => r.id === pubRow.id)).toBe(false);
    expect((await loadRelatedPrompts(sql, { id: randomUUID(), source: 'yagi', useCase: ['mv'] })).some((r) => r.id === pubRow.id)).toBe(false);
    expect((await loadTrashedPrompts(sql)).map((r) => r.id)).toContain(pubRow.id);

    const mcpCtx = { sql, store: createLocalRenderStore(harness.root), adminUserId: ADMIN_VIEWER.userId!, origin: 'https://admin.twings.test' };
    const mcpGet = await dispatchAdminMcpJsonRpc(mcpCtx, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'admin_get_template', arguments: { id: pubRow.id } },
    });
    expect(mcpGet.kind).toBe('json');
    if (mcpGet.kind === 'json' && !Array.isArray(mcpGet.payload)) {
      expect((mcpGet.payload.result as { isError: boolean; structuredContent: { code: string } })).toMatchObject({
        isError: true,
        structuredContent: { code: 'not_found' },
      });
    }

    // Cannot unarchive directly while in trash.
    const unarchiveWhileTrashed = await harness.run('prompt.archive', { id: pubRow.id, archived: 'false' });
    expect(unarchiveWhileTrashed).toMatchObject({ ok: false, code: 'notFound' });

    // Restore via admin op restores original `published` status and removes from trash.
    const restored = expectOk(await harness.run('prompt.restore', { id: pubRow.id }));
    expect(restored.code).toBe('restored');
    const afterRestore = (await loadPromptById(sql, pubRow.id))!;
    expect(afterRestore.status).toBe('published');
    expect(afterRestore.deletedAt).toBeNull();
    expect(afterRestore.purgeAfter).toBeNull();
    expect(afterRestore.deletedFromStatus).toBeNull();
    expect((await loadPublishedPrompts(sql)).some((r) => r.id === pubRow.id)).toBe(true);
    expect((await loadTrashedPrompts(sql))).toHaveLength(0);

    // Also supports deleting pending, archived, and rejected templates cleanly.
    const draftRes = expectOk(
      await harness.run('prompt.create', {
        title: 'Trashable Draft',
        titleKo: '삭제 테스트 초안',
        promptText: `Portrait choreography featuring @Image 1.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        useCase: ['mv'],
        textVisibility: 'pro',
        models: ['seedance-2.5'],
        medium: 'video',
        engine: 'seedance-2.5',
        saveMode: 'draft',
      }),
    );
    const draftId = (await sql.query<{ id: string }>('select id from prompt_items where slug = $1', [draftRes.detail!])).rows[0]!.id;
    expectOk(await harness.run('prompt.delete', { id: draftId, _confirm: '1' }));
    expect((await loadPromptById(sql, draftId))?.deletedFromStatus).toBe('pending');
    expectOk(await harness.run('prompt.restore', { id: draftId }));
    expect((await loadPromptById(sql, draftId))?.status).toBe('pending');

    const rejectedId = randomUUID();
    await insertPrompt(sql, {
      id: rejectedId,
      slug: 'rejected-trash-item',
      source: 'community',
      authorId: FIXTURE_USERS.free.id,
      authorHandle: null,
      status: 'rejected',
      rejectReason: 'Needs better framing',
      models: ['seedance-2.5'],
      title: 'Rejected Trash Item',
      titleKo: null,
      promptText: 'Minimal community prompt text.',
      textVisibility: 'public',
      media: null,
      useCase: ['mv'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
    });
    expectOk(await harness.run('prompt.delete', { id: rejectedId, _confirm: '1' }));
    expect((await loadPromptById(sql, rejectedId))?.deletedFromStatus).toBe('rejected');
    expectOk(await harness.run('prompt.restore', { id: rejectedId }));
    expect((await loadPromptById(sql, rejectedId))?.status).toBe('rejected');

    // Brand templates cannot be deleted through personal template trash.
    const brandId = randomUUID();
    await sql.query(
      `insert into prompt_items
         (id, slug, audience, source, author_id, author_handle, status, models, title, title_ko,
          prompt_text, text_visibility, media, use_case, featured, medium, engine, published_at)
       values ($1, $2, 'brand', 'yagi', null, null, 'published', $3, $4, $5, $6, 'hidden', null, $7, false, 'video', 'seedance-2.5', now())`,
      [
        brandId,
        'brand-protected-template',
        ['seedance-2.5'],
        'Brand Protected Template',
        '브랜드 보호',
        `Studio film @Image 1.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        ['brand-ad'],
      ],
    );
    expect(await trashPrompt(sql, { id: brandId, actorId: ADMIN_VIEWER.userId! })).toEqual({
      ok: false,
      code: 'notFound',
    });

    // Audit rows written for delete & restore.
    const audits = (
      await sql.query<{ action: string }>(
        "select action from platform_audit where entity_id = $1 and action in ('prompt.delete', 'prompt.restore') order by created_at asc",
        [pubRow.id],
      )
    ).rows.map((r) => r.action);
    expect(audits).toEqual(['prompt.delete', 'prompt.restore']);
  });

  it('refuses restore once 30 days elapse and safely falls back over-limit published templates to archived', async () => {
    const sql = runner(harness.db);

    const id = randomUUID();
    await insertPrompt(sql, {
      id,
      slug: 'over-limit-legacy-film',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      models: ['seedance-2.5'],
      title: 'Over Limit Legacy Film',
      titleKo: '길이 초과 레거시',
      promptText: `${'a'.repeat(15100)} @Image 1.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: null,
      useCase: ['mv'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: 10,
      publishedAt: 'now',
    });

    const deletedAt = new Date('2026-10-01T00:00:00.000Z');
    const trashRes = await trashPrompt(sql, { id, actorId: ADMIN_VIEWER.userId!, now: deletedAt });
    expect(trashRes.ok).toBe(true);

    // At 31 days later, restore is refused cleanly.
    const expiredAt = new Date('2026-11-01T00:00:00.000Z');
    const expiredRestore = await restorePrompt(sql, { id, actorId: ADMIN_VIEWER.userId!, now: expiredAt });
    expect(expiredRestore).toMatchObject({ ok: false, code: 'badTransition' });

    // Within 30 days, restoring an over-15,000-char published template falls back safely to 'archived'.
    const withinWindow = new Date('2026-10-15T00:00:00.000Z');
    const restored = await restorePrompt(sql, { id, actorId: ADMIN_VIEWER.userId!, now: withinWindow });
    expect(restored).toMatchObject({ ok: true, restoredStatus: 'archived' });
    expect((await loadPromptById(sql, id))?.status).toBe('archived');
  });

  it('hard-deletes unreferenced expired trash, preserves shared public files, and scrubs FK-protected rows idempotently', async () => {
    const sql = runner(harness.db);

    // Prepare 3 templates with published media:
    //  1) sharedA + sharedB share exact same image bytes -> identical published content-addressed key!
    //  2) uniqueC has its own unique image -> must be deleted when uniqueC is hard-deleted.
    const sharedFileA = await pngFile('shared.png', 200);
    const sharedFileB = await pngFile('shared.png', 200);
    const uniqueFileC = await pngFile('unique.png', 110);

    const sharedIdA = randomUUID();
    const sharedIdB = randomUUID();
    const uniqueIdC = randomUUID();

    const stageAndPublish = async (id: string, slug: string, file: File) => {
      const staged = await stagePromptUpload(harness.storage, id, 'poster', file);
      if (!staged.ok) throw new Error('stage failed');
      const { media } = await publishPromptMedia(harness.storage, { poster: staged.value.ref });
      await insertPrompt(sql, {
        id,
        slug,
        source: 'yagi',
        authorId: null,
        authorHandle: null,
        status: 'published',
        models: ['seedance-2.5'],
        title: `Template ${slug}`,
        titleKo: `템플릿 ${slug}`,
        promptText: `Portrait choreography @Image 1.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        textVisibility: 'pro',
        media,
        useCase: ['mv'],
        featured: false,
        medium: 'video',
        engine: 'seedance-2.5',
        runtimeSeconds: 10,
        publishedAt: 'now',
      });
      return parsePromptMedia(media).poster!;
    };

    const assetA = await stageAndPublish(sharedIdA, 'shared-active', sharedFileA);
    const assetB = await stageAndPublish(sharedIdB, 'shared-purged', sharedFileB);
    const assetC = await stageAndPublish(uniqueIdC, 'unique-purged', uniqueFileC);
    expect(assetA.published_key).toBe(assetB.published_key);
    expect(assetC.published_key).not.toBe(assetA.published_key);

    // Also create a protected FK template (platform_formats + render_jobs) to test Case 2 tombstone scrub.
    await administerPlatform(sql, ADMIN_VIEWER, {
      action: 'creator',
      id: FIXTURE_USERS.pro.id,
      active: true,
      contract: 'company-v1',
      payout: 'company',
      reason: 'Company creator for FK purge test',
    });
    const protectedId = randomUUID();
    const protectedStaged = await stagePromptUpload(harness.storage, protectedId, 'poster', await pngFile('protected.png', 75));
    if (!protectedStaged.ok) throw new Error('stage failed');
    const protectedMedia = (await publishPromptMedia(harness.storage, { poster: protectedStaged.value.ref })).media;
    await insertPrompt(sql, {
      id: protectedId,
      slug: 'protected-fk-slug',
      source: 'yagi',
      authorId: FIXTURE_USERS.pro.id,
      authorHandle: null,
      status: 'published',
      models: ['seedance-2.5'],
      title: 'Protected FK Template',
      titleKo: '보호 FK 템플릿',
      promptText: `Portrait choreography @Image 1.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'hidden',
      media: protectedMedia,
      useCase: ['mv'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: 10,
      publishedAt: 'now',
    });
    await sql.query(
      `insert into platform_formats (id, user_id, title, recipe, example_url, medium, status, template_id, title_ko, royalty_krw)
       values ($1, $2, 'Protected Format', 'recipe', null, 'video', 'accepted', $3, '보호 포맷', 0)`,
      [randomUUID(), FIXTURE_USERS.pro.id, protectedId],
    );
    await sql.query(
      `insert into render_jobs (id, user_id, template_id, template_slug, medium, engine, aspect, status, result_key, result_mime, share_token, share_expires_at, finished_at)
       values ($1, $2, $3, 'protected-fk-slug', 'video', 'seedance-2.5', '9:16', 'succeeded', 'renders/protected.mp4', 'video/mp4', $4, now() + interval '7 days', now())`,
      [randomUUID(), FIXTURE_USERS.free.id, protectedId, randomUUID()],
    );

    // Trash sharedB, uniqueC, protectedId in the past (expired), and keep another trashed item NOT expired yet.
    const oldDeletedAt = new Date('2026-10-01T00:00:00.000Z');
    await trashPrompt(sql, { id: sharedIdB, actorId: ADMIN_VIEWER.userId!, now: oldDeletedAt });
    await trashPrompt(sql, { id: uniqueIdC, actorId: ADMIN_VIEWER.userId!, now: oldDeletedAt });
    await trashPrompt(sql, { id: protectedId, actorId: ADMIN_VIEWER.userId!, now: oldDeletedAt });

    const recentDeletedAt = new Date('2026-11-10T00:00:00.000Z');
    await trashPrompt(sql, { id: sharedIdA, actorId: ADMIN_VIEWER.userId!, now: recentDeletedAt });

    const deletedPublicKeys: string[] = [];
    const revalidated: string[] = [];
    const runAt = new Date('2026-11-15T00:00:00.000Z'); // > 30d for oldDeletedAt; only 5d for recentDeletedAt!

    const report = await runPromptPurgePass({
      sql,
      storage: harness.storage,
      now: runAt,
      deletePublicObject: async (key) => {
        deletedPublicKeys.push(key);
        return true;
      },
      onRevalidate: (handles) => revalidated.push(...handles),
    });

    expect(report).toMatchObject({
      checked: 3,
      hardDeleted: 2,
      scrubbed: 1,
      failed: 0,
    });
    expect(revalidated.length).toBe(0);

    // Non-expired sharedIdA remains in trash; its shared public object must NOT be deleted!
    expect((await loadPromptById(sql, sharedIdA))?.deletedAt).toBeTruthy();
    expect(deletedPublicKeys).not.toContain(assetA.published_key!);

    // uniqueC & sharedB physically deleted -> slugs freed!
    expect(await loadPromptById(sql, sharedIdB)).toBeNull();
    expect(await loadPromptById(sql, uniqueIdC)).toBeNull();
    expect(deletedPublicKeys).toContain(assetC.published_key!);
    expect(deletedPublicKeys).toContain(parsePromptMedia(protectedMedia).poster!.published_key!);
    expect(await harness.storage.exists('content', assetC.staging_key)).toBe(false);

    // protectedId scrubbed to tombstone -> original slug 'protected-fk-slug' freed, FK children intact!
    const protectedAfter = (await loadPromptById(sql, protectedId))!;
    expect(protectedAfter.purgedAt).toBeTruthy();
    expect(protectedAfter.slug).toMatch(/^purged-/);
    expect(protectedAfter.promptText).toBe('[purged]');
    expect(protectedAfter.media).toBeNull();
    expect(
      (await sql.query('select id from render_jobs where template_id = $1', [protectedId])).rows,
    ).toHaveLength(1);
    expect(
      (await sql.query('select id from platform_formats where template_id = $1', [protectedId])).rows,
    ).toHaveLength(1);

    // Purged slug is completely reusable for a new template.
    await insertPrompt(sql, {
      id: randomUUID(),
      slug: 'protected-fk-slug',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      models: ['seedance-2.5'],
      title: 'Reused Slug Template',
      titleKo: '재사용 슬러그',
      promptText: 'Minimal prompt text for reused slug.',
      textVisibility: 'pro',
      media: null,
      useCase: ['mv'],
      featured: false,
      medium: 'video',
    });

    // Running purge pass again does not re-process already-purged tombstones (zero loop).
    const secondReport = await runPromptPurgePass({
      sql,
      storage: harness.storage,
      now: runAt,
      deletePublicObject: vi.fn(async () => true),
    });
    expect(secondReport).toEqual({
      checked: 0,
      hardDeleted: 0,
      scrubbed: 0,
      storageDeleted: 0,
      failed: 0,
    });

    expect((await loadMakerPublishedPrompts(sql, FIXTURE_USERS.pro.id))).toHaveLength(0);
  });
});
