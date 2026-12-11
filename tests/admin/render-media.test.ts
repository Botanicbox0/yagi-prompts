import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Viewer } from '@/lib/auth/identity';
import { insertRenderJob, mergeRenderCompiledPromptStep, saveRenderCompiledPrompt } from '@/lib/renders/repo';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { insertJobRecipe, insertJobOutputs } from '@/lib/recipes/repo';
import { storeMakerFile } from '@/lib/recipes/assets';
import { parseRecipe } from '@/lib/recipes/schema';
import { replacePromptReferences, storeStudioReferenceBytes } from '@/lib/renders/studio-references';
import { upsertRenderFeedback } from '@/lib/renders/feedback';
import { createStudioOrganization, createStudioProject } from '@/lib/brands/workspace/service';
import { createProductionContract, createProductionTemplate } from '@/lib/brands/production/service';
import { configureCampaignProduction } from '@/lib/campaigns/production';
import { FIXTURE_USERS } from '@/scripts/fixtures';
import { viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';
import { adminRenderMediaHref, loadAdminRenderMediaSummary, resolveAdminTemplatePreview } from '@/lib/admin/render-media';

const gateway = vi.hoisted(() => ({
  sql: null as SqlRunner | null,
  store: null as RenderStore | null,
  viewer: { userId: null, email: null, isAdmin: false, tier: 'anon', locale: 'ko' } as Viewer,
}));

vi.mock('@/lib/db/connect', () => ({ getSqlRunner: async () => gateway.sql }));
vi.mock('@/lib/renders/store', async (orig) => ({
  ...(await orig<typeof import('@/lib/renders/store')>()),
  getRenderStore: async () => gateway.store!,
}));
vi.mock('@/lib/auth/viewer', () => ({ getViewer: async () => gateway.viewer }));

import { GET } from '@/app/api/admin/renders/[id]/media/route';

const TEMPLATE = 'neon-alley-dolly';
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 4, 5, 6]);
const MP4_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 7, 8, 9]);
const FRAME2_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 2, 2, 2]);
const PET_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 9, 9, 9]);

describe('admin render media gateway and summary', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;
  let templateId: string;

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-admin-render-media-'));
    store = createLocalRenderStore(root);
    gateway.sql = h.sql;
    gateway.store = store;
    gateway.viewer = viewerOf('admin');
    templateId = (
      await h.sql.query<{ id: string }>('select id from prompt_items where slug = $1', [TEMPLATE])
    ).rows[0]!.id;
  });

  afterEach(async () => {
    gateway.sql = null;
    gateway.store = null;
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  const hit = (id: string, query: string) =>
    GET(new Request(`https://admin.twings.test/api/admin/renders/${id}/media?${query}`), {
      params: Promise.resolve({ id }),
    });

  it('refuses non-admins (anon, free, pro) with 404 and private no-store headers', async () => {
    const id = randomUUID();
    const inputKey = `${id}/input.png`;
    const resultKey = `${id}/result.mp4`;
    await store.put(inputKey, PNG_BYTES, 'image/png');
    await store.put(resultKey, MP4_BYTES, 'video/mp4');
    await insertRenderJob(h.sql, {
      id,
      userId: FIXTURE_USERS.free.id,
      templateId,
      templateSlug: TEMPLATE,
      medium: 'video',
      engine: 'seedance-2.0',
      aspect: '9:16',
      locale: 'ko',
      inputKey,
      inputMime: 'image/png',
    });
    await h.sql.query(
      "update render_jobs set status = 'succeeded', result_key = $2, result_mime = 'video/mp4', share_token = $3, share_expires_at = now() + interval '3 days', finished_at = now() where id = $1",
      [id, resultKey, `tok-${id}`],
    );

    for (const tier of ['anon', 'free', 'pro'] as const) {
      gateway.viewer = viewerOf(tier);
      for (const query of ['kind=input', 'kind=result', 'kind=slot&slot=pet']) {
        const res = await hit(id, query);
        expect(res.status, `${tier}:${query}`).toBe(404);
        expect(res.headers.get('cache-control')).toBe('private, no-store');
        expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
      }
    }
  });

  it('refuses invalid params, missing jobs, non-succeeded results, and deleted slots', async () => {
    const id = randomUUID();
    const inputKey = `${id}/input.jpg`;
    await store.put(inputKey, JPG_BYTES, 'image/jpeg');
    await insertRenderJob(h.sql, {
      id,
      userId: FIXTURE_USERS.free.id,
      templateId,
      templateSlug: TEMPLATE,
      medium: 'video',
      engine: 'seedance-2.0',
      aspect: '9:16',
      locale: 'ko',
      inputKey,
      inputMime: 'image/jpeg',
    });
    await h.sql.query(
      `insert into render_slot_inputs (render_id, slot, user_id, template_id, storage_key, mime, expires_at, deleted_at)
       values ($1, 'pet', $2, $3, $4, 'image/jpeg', now() + interval '1 day', now())`,
      [id, FIXTURE_USERS.free.id, templateId, `${id}/slot-pet.jpg`],
    );

    expect((await hit('not-a-uuid', 'kind=input')).status).toBe(404);
    expect((await hit(randomUUID(), 'kind=input')).status).toBe(404);
    expect((await hit(id, 'kind=bogus')).status).toBe(404);
    expect((await hit(id, 'kind=result')).status).toBe(404); // still queued
    expect((await hit(id, 'kind=result&frame=99')).status).toBe(404);
    expect((await hit(id, 'kind=input&poster=1')).status).toBe(404);
    expect((await hit(id, 'kind=slot&slot=pet')).status).toBe(404); // deleted_at is set
  });

  it('streams input bytes and falls back to billing_payments and identity_selfies', async () => {
    // 1. Direct render_jobs.input_key
    const directId = randomUUID();
    const directKey = `${directId}/input.png`;
    await store.put(directKey, PNG_BYTES, 'image/png');
    await insertRenderJob(h.sql, {
      id: directId,
      userId: FIXTURE_USERS.free.id,
      templateId,
      templateSlug: TEMPLATE,
      medium: 'image',
      engine: 'gpt-image-2',
      aspect: '4:5',
      locale: 'ko',
      inputKey: directKey,
      inputMime: 'image/png',
    });
    const res1 = await hit(directId, 'kind=input');
    expect(res1.status).toBe(200);
    expect(res1.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await res1.arrayBuffer())).toEqual(PNG_BYTES);

    // 2. Fallback to billing_payments.input_key
    const payRenderId = randomUUID();
    const payOrderId = randomUUID();
    const payKey = `${payOrderId}/input.jpg`;
    await store.put(payKey, JPG_BYTES, 'image/jpeg');
    await insertRenderJob(h.sql, {
      id: payRenderId,
      userId: FIXTURE_USERS.free.id,
      templateId,
      templateSlug: TEMPLATE,
      medium: 'video',
      engine: 'seedance-2.0',
      aspect: '9:16',
      locale: 'ko',
      inputKey: null,
      inputMime: null,
    });
    await h.sql.query(
      `insert into billing_payments (id, user_id, environment, amount_krw, status, payment_key, template_id, template_slug,
         order_name, aspect, locale, render_ref, input_key, input_mime, render_id, consent_at, approved_at, expires_at)
       values ($1, $2, 'live', 4900, 'paid', $3, $4, $5, 'order', '9:16', 'ko', $6, $7, 'image/jpeg', $6, now(), now(), now() + interval '1 day')`,
      [payOrderId, FIXTURE_USERS.free.id, `live-${payOrderId}`, templateId, TEMPLATE, payRenderId, payKey],
    );
    const res2 = await hit(payRenderId, 'kind=input');
    expect(res2.status).toBe(200);
    expect(res2.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await res2.arrayBuffer())).toEqual(JPG_BYTES);

    // 3. Fallback to identity_selfies.input_key
    const selfieId = randomUUID();
    const selfieRenderId = randomUUID();
    const selfieKey = `${selfieId}/selfie.png`;
    await store.put(selfieKey, PNG_BYTES, 'image/png');
    await h.sql.query(
      `insert into identity_selfies (id, user_id, input_key, sha256, width, height, consent_at, photo_check, photo_checked_at)
       values ($1, $2, $3, $4, 800, 800, now(), '{"status":"retake","issues":["blurry","dark"]}'::jsonb, now())`,
      [selfieId, FIXTURE_USERS.free.id, selfieKey, 'a'.repeat(64)],
    );
    await insertRenderJob(h.sql, {
      id: selfieRenderId,
      userId: FIXTURE_USERS.free.id,
      templateId,
      templateSlug: TEMPLATE,
      medium: 'video',
      engine: 'seedance-2.0',
      aspect: '9:16',
      locale: 'ko',
      inputKey: null,
      inputMime: null,
    });
    await h.sql.query('update render_jobs set identity_selfie_id = $2 where id = $1', [
      selfieRenderId,
      selfieId,
    ]);
    const res3 = await hit(selfieRenderId, 'kind=input');
    expect(res3.status).toBe(200);
    expect(new Uint8Array(await res3.arrayBuffer())).toEqual(PNG_BYTES);

    const selfieSummary = await loadAdminRenderMediaSummary(h.sql, selfieRenderId);
    expect(selfieSummary).toMatchObject({
      renderId: selfieRenderId,
      hasInput: true,
      inputMime: 'image/png',
      selfiePhotoCheck: { status: 'retake', issues: ['blurry', 'dark'] },
    });
    expect(JSON.stringify(selfieSummary)).not.toContain(selfieKey);
  });

  it('streams results, downloads, frames, posters, live slots, and 302 signed URLs in cloud mode', async () => {
    const id = randomUUID();
    const inputKey = `${id}/input.png`;
    const resultKey = `${id}/result.jpg`;
    const frame2Key = `${id}/result-2.jpg`;
    const posterKey = `${id}/poster.jpg`;
    const petKey = `${id}/slot-pet.jpg`;

    await store.put(inputKey, PNG_BYTES, 'image/png');
    await store.put(resultKey, JPG_BYTES, 'image/jpeg');
    await store.put(frame2Key, FRAME2_BYTES, 'image/jpeg');
    await store.put(posterKey, JPG_BYTES, 'image/jpeg');
    await store.put(petKey, PET_BYTES, 'image/jpeg');

    await insertRenderJob(h.sql, {
      id,
      userId: FIXTURE_USERS.free.id,
      templateId,
      templateSlug: TEMPLATE,
      medium: 'image',
      engine: 'gpt-image-2',
      aspect: '4:5',
      locale: 'ko',
      inputKey,
      inputMime: 'image/png',
    });
    await h.sql.query(
      "update render_jobs set status = 'succeeded', result_key = $2, result_mime = 'image/jpeg', poster_key = $3, share_token = 'secret-share-tok', share_expires_at = now() + interval '3 days', finished_at = now() where id = $1",
      [id, resultKey, posterKey],
    );
    await insertJobOutputs(h.sql, id, [
      { stepId: 's1', key: resultKey, mime: 'image/jpeg', bytes: JPG_BYTES.byteLength },
      { stepId: 's2', key: frame2Key, mime: 'image/jpeg', bytes: FRAME2_BYTES.byteLength },
    ]);
    await h.sql.query(
      `insert into render_slot_inputs (render_id, slot, user_id, template_id, storage_key, mime, expires_at)
       values ($1, 'pet', $2, $3, $4, 'image/jpeg', now() + interval '1 day')`,
      [id, FIXTURE_USERS.free.id, templateId, petKey],
    );
    await upsertRenderFeedback(h.sql, {
      renderId: id,
      userId: FIXTURE_USERS.free.id,
      reason: 'face',
      message: '얼굴이 조금 달라 보입니다',
    });

    const downloadRes = await hit(id, 'kind=result&download=1');
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers.get('content-disposition')).toContain('attachment;');
    expect(new Uint8Array(await downloadRes.arrayBuffer())).toEqual(JPG_BYTES);

    const frame2Res = await hit(id, 'kind=result&frame=2');
    expect(frame2Res.status).toBe(200);
    expect(new Uint8Array(await frame2Res.arrayBuffer())).toEqual(FRAME2_BYTES);

    const posterRes = await hit(id, 'kind=result&poster=1');
    expect(posterRes.status).toBe(200);
    expect(new Uint8Array(await posterRes.arrayBuffer())).toEqual(JPG_BYTES);

    const slotRes = await hit(id, 'kind=slot&slot=pet');
    expect(slotRes.status).toBe(200);
    expect(new Uint8Array(await slotRes.arrayBuffer())).toEqual(PET_BYTES);

    // Summary never leaks raw storage keys or share tokens
    const summary = await loadAdminRenderMediaSummary(h.sql, id);
    expect(summary).toMatchObject({
      renderId: id,
      hasInput: true,
      inputMime: 'image/png',
      hasResult: true,
      resultMime: 'image/jpeg',
      hasPoster: true,
      outputCount: 2,
      feedbackMessage: '얼굴이 조금 달라 보입니다',
    });
    expect(summary!.templateVideoUrl).toBe(`/api/admin/media/${encodeURIComponent(`prompt:${templateId}:video`)}`);
    expect(summary!.templatePosterUrl).toBe(`/api/admin/media/${encodeURIComponent(`prompt:${templateId}:poster`)}`);
    expect(summary!.slots).toEqual([{ slot: 'pet', available: true, deletedAt: null }]);
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain(inputKey);
    expect(serialized).not.toContain(resultKey);
    expect(serialized).not.toContain(posterKey);
    expect(serialized).not.toContain('secret-share-tok');
    expect(serialized).not.toContain('content/prompt/');

    expect(resolveAdminTemplatePreview(null, null)).toEqual({ videoUrl: null, posterUrl: null });

    // Cloud signed-URL branch returns 302 Location
    gateway.store = {
      ...store,
      name: 'r2',
      async url(_key, ttlSeconds, opts) {
        expect(ttlSeconds).toBe(300);
        expect(opts?.download).toContain(`twings-${TEMPLATE}-${id.slice(0, 8)}`);
        return 'https://r2.signed.example/result.jpg?sig=1';
      },
    };
    const signedRes = await hit(id, 'kind=result&download=1');
    expect(signedRes.status).toBe(302);
    expect(signedRes.headers.get('location')).toBe('https://r2.signed.example/result.jpg?sig=1');
    expect(signedRes.headers.get('cache-control')).toBe('private, no-store');
  });

  it('builds safe admin media URLs', () => {
    const id = '11111111-2222-4333-8444-555555555555';
    expect(adminRenderMediaHref(id, { kind: 'input' })).toBe(
      `/api/admin/renders/${id}/media?kind=input`,
    );
    expect(adminRenderMediaHref(id, { kind: 'result', frame: 2, download: true })).toBe(
      `/api/admin/renders/${id}/media?kind=result&frame=2&download=1`,
    );
    expect(adminRenderMediaHref(id, { kind: 'result', poster: true, download: true })).toBe(
      `/api/admin/renders/${id}/media?kind=result&poster=1`,
    );
    expect(adminRenderMediaHref(id, { kind: 'slot', slot: 'partner' })).toBe(
      `/api/admin/renders/${id}/media?kind=slot&slot=partner`,
    );
    expect(adminRenderMediaHref(id, { kind: 'reference', pos: 2 })).toBe(
      `/api/admin/renders/${id}/media?kind=reference&pos=2`,
    );
    expect(adminRenderMediaHref(id, { kind: 'recipe_asset', ref: 'ast_11111111111111111111111111111111' })).toBe(
      `/api/admin/renders/${id}/media?kind=recipe_asset&ref=ast_11111111111111111111111111111111`,
    );
  });

  it('serves attached fixed, recipe creator, campaign, and subscription references to admins only (404 to non-admins) and inspects compiled & reconstructed prompts', async () => {
    const id = randomUUID();
    const inputKey = `${id}/input.png`;
    await store.put(inputKey, PNG_BYTES, 'image/png');
    await insertRenderJob(h.sql, {
      id,
      userId: FIXTURE_USERS.free.id,
      templateId,
      templateSlug: TEMPLATE,
      medium: 'video',
      engine: 'seedance-2.5',
      aspect: '9:16',
      resolution: '720p',
      locale: 'ko',
      inputKey,
      inputMime: 'image/png',
    });

    // 1. Fixed reference stored directly via storeStudioReferenceBytes -> render_job_references snapshot
    const realPng = await (await import('sharp')).default({
      create: { width: 64, height: 64, channels: 3, background: { r: 220, g: 190, b: 200 } },
    }).png().toBuffer();
    const storedRef = await storeStudioReferenceBytes(h.sql, store, {
      bytes: new Uint8Array(realPng),
      role: 'product',
      label: 'Test Product Ref',
      containsPerson: false,
      reusable: true,
      createdBy: ADMIN_VIEWER_UUID,
    });
    if (!storedRef.ok) throw new Error('expected studio ref save');
    await replacePromptReferences(h.sql, templateId, [
      { assetId: storedRef.asset.id, role: 'product', mode: 'reference', usageNote: '@image2 product' },
    ]);
    await h.sql.query(
      `insert into render_job_references (render_id, position, asset_id, kind, role, label, storage_key, mime, mode)
       values ($1, 1, $2, 'image', 'product', 'Test Product Ref', $3, $4, 'reference')`,
      [id, storedRef.asset.id, storedRef.asset.storageKey, storedRef.asset.mime],
    );

    // 2. Compiled prompt snapshot persistence + summary inspection
    await saveRenderCompiledPrompt(h.sql, id, {
      v: 1,
      mode: 'single',
      provider: 'sunra',
      engine: 'seedance-2.5',
      capturedAt: '2026-12-10T12:00:00.000Z',
      prompt: '@Image1 holds @Image2 in soft studio light.',
    });

    // 3. Campaign & subscription refs
    const campKey = `${id}/producta.jpg`;
    const subKey = `${id}/referencea.jpg`;
    await store.put(campKey, JPG_BYTES, 'image/jpeg');
    await store.put(subKey, FRAME2_BYTES, 'image/jpeg');
    const adminViewer = viewerOf('admin');
    const prodNow = new Date('2026-10-14T01:00:00Z');
    const orgRes = await createStudioOrganization({ sql: h.sql }, adminViewer, {
      name: 'RefOrg',
      requestId: randomUUID(),
    });
    if (!orgRes.ok) throw new Error(`org create failed: ${orgRes.code}`);
    const projRes = await createStudioProject({ sql: h.sql }, adminViewer, {
      organizationId: orgRes.id,
      title: 'RefProject',
      objective: 'Fixture campaign production project',
      productionMode: 'creator',
      budgetKrw: null,
      requestId: randomUUID(),
    });
    if (!projRes.ok) throw new Error(`project create failed: ${projRes.code}`);
    await h.sql.query(`update brand_projects set status='active', client_visible=true where id=$1`, [projRes.id]);
    const contractRes = await createProductionContract({ sql: h.sql, now: prodNow }, adminViewer, {
      organizationId: orgRes.id,
      projectId: projRes.id,
      title: 'RefContract',
      startsAt: '2026-10-13T00:00:00Z',
      endsAt: '2026-11-01T00:00:00Z',
      limit: 10,
      requestId: randomUUID(),
    });
    if (!contractRes.ok) throw new Error(`contract create failed: ${contractRes.code}`);
    const prodTplRes = await createProductionTemplate({ sql: h.sql, now: prodNow }, adminViewer, {
      contractId: contractRes.id,
      title: 'RefTemplate',
      titleKo: '참조 템플릿',
      promptText: '@Image1 in soft light',
      seconds: 5,
      aspect: '9:16',
      requestId: randomUUID(),
    });
    if (!prodTplRes.ok) throw new Error(`prod tpl failed: ${prodTplRes.code}`);
    const campId = randomUUID();
    const appId = randomUUID();
    await h.sql.query(
      `insert into campaigns (id, slug, status, title, summary, host_name, platforms, slots, applications_close_at, post_deadline_at, payout, published_at, media)
       values ($1, $2, 'selecting', $3::jsonb, $3::jsonb, 'RefBrand', array['instagram'], 10, '2026-10-13', '2026-10-30', $4::jsonb, now(), '{"poster":{"bucket":"public-content","published_key":"camp-ref.jpg"}}')`,
      [campId, `camp-${id.slice(0, 8)}`, JSON.stringify({ en: 'Camp', ko: '캠페인' }), JSON.stringify({ model: 'flat', flatCents: 30000, currency: 'KRW', holdDays: 7 })],
    );
    await h.sql.query(
      `insert into campaign_applications (id, campaign_id, creator_id, status, pitch, sns_url, follower_count, selected_at)
       values ($1, $2, $3, 'selected', 'Selected creator', 'https://instagram.com/test', 100, now())`,
      [appId, campId, FIXTURE_USERS.free.id],
    );
    const cfgRes = await configureCampaignProduction({ sql: h.sql }, adminViewer, {
      campaignId: campId,
      contractId: contractRes.id,
      templateId: prodTplRes.id,
      enabled: true,
      expectedRevision: -1,
      referenceAttachmentIds: [],
    });
    if (!cfgRes.ok) throw new Error(`configureCampaignProduction failed: ${cfgRes.code}`);
    await h.sql.query(
      `insert into brand_production_reservations (render_id, contract_id, template_id, user_id, request_id, fingerprint)
       values ($1, $2, $3, $4, $5, $6)`,
      [id, contractRes.id, prodTplRes.id, FIXTURE_USERS.free.id, randomUUID(), 'camp-fp-1'],
    );
    await h.sql.query(
      `insert into campaign_render_jobs (render_id, application_id, campaign_id, contract_id, template_id, creator_id, reference_keys)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [id, appId, campId, contractRes.id, prodTplRes.id, FIXTURE_USERS.free.id, JSON.stringify([campKey])],
    );
    await h.sql.query(
      `insert into creator_subscription_renders (render_ref, user_id, environment, request_id, fingerprint, base_prompt, runtime_seconds, edit_text, allowed_scopes, reference_keys, guide_version, edit_status, prepared_plan, references_expire_at)
       values ($1, $2, 'test', $3, $4, 'Base prompt', 5, 'Make warm', array['lighting_mood']::text[], $5::jsonb, 'v1', 'prepared', $6::jsonb, now() + interval '1 day')`,
      [
        id,
        FIXTURE_USERS.free.id,
        randomUUID(),
        'a'.repeat(64),
        JSON.stringify([subKey]),
        JSON.stringify({ approved: true, refusal: 'none', changes: [{ scope: 'lighting_mood', value: 'warm' }] }),
      ],
    );

    // Non-admin blocked cleanly (404 + private no-store)
    gateway.viewer = viewerOf('pro');
    for (const query of ['kind=reference&pos=1', 'kind=campaign_ref&pos=1', 'kind=sub_ref&pos=1']) {
      const blocked = await hit(id, query);
      expect(blocked.status).toBe(404);
      expect(blocked.headers.get('cache-control')).toBe('private, no-store');
    }

    // Admin allowed cleanly
    gateway.viewer = viewerOf('admin');
    const refRes = await hit(id, 'kind=reference&pos=1');
    expect(refRes.status).toBe(200);
    const campRes = await hit(id, 'kind=campaign_ref&pos=1');
    expect(campRes.status).toBe(200);
    expect(new Uint8Array(await campRes.arrayBuffer())).toEqual(JPG_BYTES);
    const subRes = await hit(id, 'kind=sub_ref&pos=1');
    expect(subRes.status).toBe(200);
    expect(new Uint8Array(await subRes.arrayBuffer())).toEqual(FRAME2_BYTES);
    expect((await hit(id, 'kind=reference&pos=99')).status).toBe(404);

    const summary = await loadAdminRenderMediaSummary(h.sql, id);
    expect(summary).not.toBeNull();
    expect(summary!.references.map((item) => item.source)).toEqual([
      'fixed_snapshot',
      'campaign_product',
      'subscription_reference',
    ]);
    expect(summary!.promptInspection).toMatchObject({
      source: 'compiled_snapshot',
      mode: 'single',
      promptText: '@Image1 holds @Image2 in soft studio light.',
    });
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain(storedRef.asset.storageKey);
    expect(serialized).not.toContain(campKey);
    expect(serialized).not.toContain(subKey);

    // 4. Multi-step recipe snapshot + recipe_asset serving
    const recipeJobId = randomUUID();
    const formatId = randomUUID();
    await h.sql.query(
      `insert into platform_formats (id, user_id, title, recipe, medium, status, template_id, royalty_krw)
       values ($1, $2, 'Recipe Asset Test', '{{selfie}} beside sunset light.', 'video', 'accepted', $3, 0)`,
      [formatId, ADMIN_VIEWER_UUID, templateId],
    );
    const makerFile = await storeMakerFile(h.sql, store, {
      formatId,
      userId: ADMIN_VIEWER_UUID,
      role: 'reference',
      bytes: new Uint8Array(realPng),
    });
    if (!makerFile.ok) throw new Error(`expected maker asset save: ${makerFile.code}`);
    const checkedRecipe = parseRecipe(
      {
        version: 2,
        slots: {
          selfie: { kind: 'image', source: 'user', required: true },
          backdrop: { kind: 'image', source: 'creator', asset: makerFile.asset.id },
        },
        steps: [
          {
            id: 'clip_1',
            kind: 'video',
            engine: 'seedance-2.5',
            inputs: ['selfie', 'backdrop'],
            params: { aspect: '9:16', duration: 5, resolution: '720p' },
            prompt: 'The person from {{selfie}} stands beside {{backdrop}}.',
          },
        ],
        output: { from: 'clip_1' },
      },
      { studio: true },
    );
    if (!checkedRecipe.ok) {
      throw new Error(`expected valid test recipe: ${JSON.stringify(checkedRecipe.issues)}`);
    }
    await insertRenderJob(h.sql, {
      id: recipeJobId,
      userId: FIXTURE_USERS.free.id,
      templateId,
      templateSlug: TEMPLATE,
      medium: 'video',
      engine: 'seedance-2.5',
      aspect: '9:16',
      resolution: '720p',
      locale: 'ko',
      inputKey: `${recipeJobId}/in.png`,
      inputMime: 'image/png',
    });
    await insertJobRecipe(h.sql, {
      renderId: recipeJobId,
      purpose: 'customer',
      formatId: null,
      recipe: checkedRecipe.recipe,
    });
    await mergeRenderCompiledPromptStep(
      h.sql,
      recipeJobId,
      { provider: 'sunra', engine: 'seedance-2.5', capturedAt: '2026-12-10T12:05:00.000Z' },
      {
        stepId: 'clip_1',
        kind: 'video',
        engine: 'seedance-2.5',
        prompt: '@Image1 beside @Image2. Keep identity.',
        inputs: [
          { handle: '@Image1', name: 'selfie', kind: 'image' },
          { handle: '@Image2', name: 'backdrop', kind: 'image' },
        ],
      },
    );
    const recipeAssetRes = await hit(recipeJobId, `kind=recipe_asset&ref=${makerFile.asset.id}`);
    expect(recipeAssetRes.status).toBe(200);
    const recipeSummary = await loadAdminRenderMediaSummary(h.sql, recipeJobId);
    expect(recipeSummary!.promptInspection.source).toBe('compiled_snapshot');
    expect(recipeSummary!.promptInspection.mode).toBe('recipe');
    expect(recipeSummary!.promptInspection.steps[0]!.prompt).toContain('@Image1 beside @Image2');
    expect(recipeSummary!.references.some((r) => r.source === 'recipe_asset')).toBe(true);
  });
});

const ADMIN_VIEWER_UUID = viewerOf('admin').userId!;
