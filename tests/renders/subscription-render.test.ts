import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscriptionTemplateEligibility } from '@/lib/premium-editing/eligibility';
import { loadPromptBySlug } from '@/lib/prompts/repo';
import { loadTemplateRecipe } from '@/lib/recipes/repo';
import { loadRenderJob } from '@/lib/renders/repo';
import { createSubscriptionRenderJob } from '@/lib/renders/service';
import type { RenderStore } from '@/lib/renders/store';
import { totalReferenceVideoSeconds } from '@/lib/renders/studio-reference-contract';
import { listPromptReferences } from '@/lib/renders/studio-references';
import { subscriptionQuoteResolutions } from '@/lib/twings/subscription-credits';
import { viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

/**
 * What a monthly make reserves (lib/renders/service.ts `createSubscriptionRenderJob`), on a real Postgres:
 *
 *   · the credits reserved are the credits the access call shows, for a recipe film at every resolution and
 *     for a film that bills fixed reference video;
 *   · an image-only plan starts nothing that runs a film step, and nothing is reserved;
 *   · a make whose price changed since the member saw it is refused before the reservation;
 *   · a retry of the same request is the same job, charged once, and never re-priced;
 *   · the row keeps what the make was quoted at, and on which basis.
 */

const NOW = new Date('2026-10-09T12:00:00Z');
const ENDS = new Date('2026-11-09T12:00:00Z');
const viewer = viewerOf('free');
const ownPhoto = { bytes: new Uint8Array([255, 216, 255, 1, 2]), mime: 'image/jpeg' };
const FILM = 'neon-alley-dolly';
const IMAGE = 'static-portrait-window-light';
const request = (slug = FILM) => ({ requestId: randomUUID(), templateSlug: slug, ownFaceConsent: true, photo: ownPhoto, locale: 'ko' });

const filmRecipe = (duration = 10, resolution: '720p' | '1080p' = '1080p') => ({
  version: 2,
  slots: { selfie: { kind: 'image', source: 'user', required: true } },
  steps: [{ id: 'film', kind: 'video', engine: 'seedance-2.5', inputs: ['selfie'], prompt: 'The person in {{selfie}} walks through a neon alley at night.', params: { aspect: '9:16', duration, resolution } }],
  output: { from: 'film' },
});

describe('monthly make: the credits reserved, the image-only plan, and a changed price', () => {
  let h: PromptHarness;
  let store: RenderStore;
  beforeEach(async () => {
    vi.stubEnv('PREMIUM_EDIT_REQUESTS_PER_PERIOD', '30');
    h = await promptHarness();
    const objects = new Map<string, Uint8Array>();
    store = { name: 'local', async put(key, bytes) { objects.set(key, bytes); }, async read(key) { const bytes = objects.get(key); if (!bytes) throw Error('missing'); return bytes; }, async url() { return null; }, async delete(key) { objects.delete(key); } };
    await h.db.exec('create role service_role nologin bypassrls; create role anon nologin; create role authenticated nologin; grant select,insert,update,delete on creator_subscription_renders to service_role;');
    await h.sql.query(`update prompt_items set engine='seedance-2.5',runtime_seconds=10,aspect_default='9:16' where slug=$1`, [FILM]);
    await h.sql.query(`update prompt_items set engine='nano-banana-2.1',aspect_default='3:4',media='{}'::jsonb where slug=$1`, [IMAGE]);
    await h.sql.query("insert into identity_groups(user_id,status,group_id,verified_at) values($1,'active','own-face-group',$2)", [viewer.userId, NOW]);
  });
  afterEach(async () => { await h.close(); vi.unstubAllEnvs(); });

  const deps = () => ({ sql: h.sql, store, environment: 'test' as const, now: NOW, mode: 'liveness' as const });
  async function paid(plan: 'starter' | 'creator' | 'pro' | 'ultra') {
    const sid = randomUUID(), pid = randomUUID();
    const [amount, units] = { starter: [4900, 430], creator: [24900, 2180], pro: [49000, 4300], ultra: [99000, 8700] }[plan] as [number, number];
    await h.sql.query(`update creator_subscriptions set status='ended' where user_id=$1 and status not in ('ended','refunded')`, [viewer.userId]);
    await h.sql.query(`insert into creator_subscriptions(id,user_id,environment,plan_id,plan_version,amount_krw,monthly_units,consent_version,consent_at,locale,customer_key,status,current_period_index,expires_at,image_only_ack_at,image_only_ack_version)
      values($1,$2,'test',$3,'creator-2026-12-07-v2',$4,$5,'v3',$6,'ko',$7,'active',0,$8,$9,$10)`, [sid, viewer.userId, plan, amount, units, NOW, randomUUID(), ENDS, plan === 'starter' ? NOW : null, plan === 'starter' ? 'v3' : null]);
    await h.sql.query(`insert into creator_subscription_periods(id,subscription_id,period_index,environment,starts_at,ends_at,amount_krw,monthly_units,status,paid_at)
      values($1,$2,0,'test',$3,$4,$5,$6,'paid',$3)`, [pid, sid, NOW, ENDS, amount, units]);
    return pid;
  }
  const reserved = async (pid: string) => Number((await h.sql.query<{ reserved_units: number }>('select reserved_units from creator_subscription_periods where id=$1', [pid])).rows[0]!.reserved_units);
  const count = async (table: string) => Number((await h.sql.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]!.n);
  const nothingWritten = async (pid: string) => {
    expect(await reserved(pid)).toBe(0);
    expect(await count('creator_subscription_usage')).toBe(0);
    expect(await count('creator_subscription_renders')).toBe(0);
    expect(await count('render_jobs')).toBe(0);
  };
  const setRecipe = (slug: string, recipe: unknown) => h.sql.query('update prompt_items set recipe=$2::jsonb where slug=$1', [slug, recipe === null ? null : JSON.stringify(recipe)]);
  /** What `/api/renders/access` shows for this template (the same call, the same inputs). */
  async function shown(slug: string, resolution: string | null, selectedFrames: number[] | null = null) {
    const template = (await loadPromptBySlug(h.sql, slug))!;
    const recipe = await loadTemplateRecipe(h.sql, template.id);
    const fixedReferenceVideoSeconds = !recipe && template.medium === 'video' ? totalReferenceVideoSeconds(await listPromptReferences(h.sql, template.id)) : 0;
    return {
      eligibility: subscriptionTemplateEligibility(template, resolution, { recipe, fixedReferenceVideoSeconds, selectedFrames }),
      resolutions: subscriptionQuoteResolutions(template, recipe),
    };
  }

  it('an image-only plan starts no make that runs a film step: refused under the plan check, nothing reserved', async () => {
    const pid = await paid('starter');
    // A film template without a recipe.
    expect(await createSubscriptionRenderJob(deps(), viewer, request())).toEqual({ ok: false, code: 'video_plan_required' });
    await nothingWritten(pid);
    // A film template WITH a recipe: the recipe's film step decides, at every resolution a member could ask for.
    await setRecipe(FILM, filmRecipe());
    expect((await shown(FILM, null)).eligibility).toMatchObject({ requiresVideo: true, quote: { basis: 'recipe' } });
    for (const resolution of [undefined, '480p', '720p', '1080p']) {
      expect(await createSubscriptionRenderJob(deps(), viewer, { ...request(), ...(resolution ? { resolution } : {}) }), String(resolution)).toEqual({ ok: false, code: 'video_plan_required' });
    }
    await nothingWritten(pid);
    // A row that calls itself an image while its recipe delivers a film is closed for every plan: the row's medium
    // never turns a film into something an image-only plan can make.
    await setRecipe(IMAGE, filmRecipe());
    expect((await shown(IMAGE, null)).eligibility).toBeNull();
    expect(await createSubscriptionRenderJob(deps(), viewer, request(IMAGE))).toEqual({ ok: false, code: 'unsupported_template' });
    await nothingWritten(pid);
    const creatorPid = await paid('creator');
    expect(await createSubscriptionRenderJob(deps(), viewer, request(IMAGE))).toEqual({ ok: false, code: 'unsupported_template' });
    await nothingWritten(creatorPid);
    // The image-only plan still makes an image, at exactly the credits shown.
    await setRecipe(IMAGE, null);
    const starterAgain = await paid('starter');
    const image = await createSubscriptionRenderJob(deps(), viewer, request(IMAGE));
    expect(image.ok).toBe(true);
    expect(await reserved(starterAgain)).toBe((await shown(IMAGE, null)).eligibility!.quote.credits);
    expect((await shown(IMAGE, null)).eligibility).toMatchObject({ requiresVideo: false, quote: { credits: 8, basis: 'template' } });
  });

  it('reserves, for a recipe film, the credits shown at each resolution — the recipe’s, not the row’s', async () => {
    // The row says 5 s; the recipe makes 10 s. Written at 1080p; a member may order the 480p draft.
    await h.sql.query('update prompt_items set runtime_seconds=5 where slug=$1', [FILM]);
    await setRecipe(FILM, filmRecipe(10, '1080p'));
    const { resolutions } = await shown(FILM, null);
    expect(resolutions).toEqual(['480p', '720p', '1080p']);
    const expected: Record<string, number> = { '480p': 154, '720p': 345, '1080p': 847 };
    for (const resolution of resolutions) {
      const pid = await paid('ultra');
      const display = (await shown(FILM, resolution)).eligibility!;
      expect(display.quote).toMatchObject({ credits: expected[resolution], basis: 'recipe' });
      const made = await createSubscriptionRenderJob(deps(), viewer, { ...request(), resolution, expectedCredits: display.quote.credits });
      expect(made.ok, resolution).toBe(true); if (!made.ok) return;
      expect(await reserved(pid), resolution).toBe(display.quote.credits);
      expect(await loadRenderJob(h.sql, made.id)).toMatchObject({ resolution });
      const row = (await h.sql.query<{ quoted_credits: number; quoted_provider_usd: string; quote_basis: string }>(
        'select quoted_credits,quoted_provider_usd,quote_basis from creator_subscription_renders where render_ref=$1', [made.id])).rows[0]!;
      expect(row).toMatchObject({ quoted_credits: display.quote.credits, quote_basis: 'recipe' });
      expect(Number(row.quoted_provider_usd)).toBeCloseTo(display.quote.providerUsd, 4);
    }
    // No resolution named: the default the member is shown (720p), not what the recipe was written at.
    const pid = await paid('ultra');
    expect((await shown(FILM, null)).eligibility).toMatchObject({ resolution: '720p', quote: { credits: 345 } });
    const made = await createSubscriptionRenderJob(deps(), viewer, request());
    expect(made.ok).toBe(true); if (!made.ok) return;
    expect(await reserved(pid)).toBe(345);
    expect(await loadRenderJob(h.sql, made.id)).toMatchObject({ resolution: '720p' });
  });

  it('adds a film’s fixed reference video to the credits, the same on the screen and in the ledger', async () => {
    const before = (await shown(FILM, '720p')).eligibility!.quote.credits;
    expect(before).toBe(345);
    const template = (await loadPromptBySlug(h.sql, FILM))!;
    const assetId = `ast_${'a'.repeat(32)}`;
    await h.sql.query(
      `insert into studio_reference_assets (id, kind, role, label, storage_key, mime, bytes, sha256, duration_seconds, reusable)
       values ($1, 'video', 'motion', 'Motion clip', $2, 'video/mp4', 102400, $3, 11.4, true)`,
      [assetId, `11111111-1111-4111-8111-111111111111/${assetId}.mp4`, 'b'.repeat(64)],
    );
    await h.sql.query(`insert into prompt_item_references (prompt_id, asset_id, position, slot_key, mode) values ($1, $2, 1, '@Video1', 'reference')`, [template.id, assetId]);
    expect(totalReferenceVideoSeconds(await listPromptReferences(h.sql, template.id))).toBe(12);

    const display = (await shown(FILM, '720p')).eligibility!;
    expect(display.quote.credits).toBeGreaterThan(before);
    expect(display.quote.basis).toBe('template');
    const pid = await paid('creator');
    // The credits the row alone would give are no longer the price.
    expect(await createSubscriptionRenderJob(deps(), viewer, { ...request(), resolution: '720p', expectedCredits: before })).toEqual({ ok: false, code: 'price_changed' });
    await nothingWritten(pid);
    const made = await createSubscriptionRenderJob(deps(), viewer, { ...request(), resolution: '720p', expectedCredits: display.quote.credits });
    expect(made.ok).toBe(true); if (!made.ok) return;
    expect(await reserved(pid)).toBe(display.quote.credits);
    const row = (await h.sql.query<{ quoted_credits: number; quote_basis: string }>('select quoted_credits,quote_basis from creator_subscription_renders where render_ref=$1', [made.id])).rows[0];
    expect(row).toEqual({ quoted_credits: display.quote.credits, quote_basis: 'template' });
  });

  it('refuses a make whose credits changed since the member saw them, before anything is reserved', async () => {
    const pid = await paid('creator');
    const seen = (await shown(FILM, '720p')).eligibility!.quote.credits;
    expect(seen).toBe(345);
    // The template is edited after the screen quoted it.
    await h.sql.query('update prompt_items set runtime_seconds=15 where slug=$1', [FILM]);
    const stale = { ...request(), resolution: '720p', expectedCredits: seen };
    expect(await createSubscriptionRenderJob(deps(), viewer, stale)).toEqual({ ok: false, code: 'price_changed' });
    await nothingWritten(pid);
    // The refused request left no trace: the same request id, with the new number, makes the film.
    const now15 = (await shown(FILM, '720p')).eligibility!.quote.credits;
    expect(now15).toBe(517);
    const made = await createSubscriptionRenderJob(deps(), viewer, { ...stale, expectedCredits: now15 });
    expect(made.ok).toBe(true);
    expect(await reserved(pid)).toBe(517);
    // Malformed expectations never reach the ledger.
    for (const expectedCredits of [0, -1, 1.5, Number.NaN]) {
      expect(await createSubscriptionRenderJob(deps(), viewer, { ...request(), expectedCredits }), String(expectedCredits)).toEqual({ ok: false, code: 'bad_request' });
    }
    expect(await reserved(pid)).toBe(517);
    // Without an expectation the server's own quote is charged, as before.
    const plain = await createSubscriptionRenderJob(deps(), viewer, request());
    expect(plain.ok).toBe(true);
    expect(await reserved(pid)).toBe(517 * 2);
  });

  it('a retry of the same request is the same job, charged once, and is never re-priced', async () => {
    const pid = await paid('creator');
    const input = { ...request(), resolution: '720p', expectedCredits: 345 };
    const first = await createSubscriptionRenderJob(deps(), viewer, input);
    expect(first.ok).toBe(true); if (!first.ok) return;
    expect(await createSubscriptionRenderJob(deps(), viewer, input)).toEqual(first);
    expect(await reserved(pid)).toBe(345);
    // The template's price moves after the make was accepted: the retry still answers with the first job.
    await h.sql.query('update prompt_items set runtime_seconds=15 where slug=$1', [FILM]);
    expect(await createSubscriptionRenderJob(deps(), viewer, input)).toEqual(first);
    // The expectation is not part of the request's identity: a retry carrying another number is still that job.
    expect(await createSubscriptionRenderJob(deps(), viewer, { ...input, expectedCredits: 517 })).toEqual(first);
    const { expectedCredits: _dropped, ...without } = input;
    expect(await createSubscriptionRenderJob(deps(), viewer, without)).toEqual(first);
    expect(await reserved(pid)).toBe(345);
    expect(await count('creator_subscription_usage')).toBe(1);
    expect(await count('creator_subscription_renders')).toBe(1);
    expect(await count('render_jobs')).toBe(1);
    // A different make under the same id is still a conflict.
    expect(await createSubscriptionRenderJob(deps(), viewer, { ...input, resolution: '1080p' })).toEqual({ ok: false, code: 'conflict' });
    expect((await h.sql.query('select quoted_credits,quote_basis from creator_subscription_renders')).rows).toEqual([{ quoted_credits: 345, quote_basis: 'template' }]);
  });

  it('records the quote of an image set make on the frames picked, the same as shown', async () => {
    const five = { gallery: [1, 2, 3, 4, 5].map((n) => ({ src: `/${n}.jpg`, mime: 'image/jpeg' })) };
    await h.sql.query('update prompt_items set media=$2::jsonb where slug=$1', [IMAGE, JSON.stringify(five)]);
    const pid = await paid('starter');
    const whole = (await shown(IMAGE, null)).eligibility!;
    const picked = (await shown(IMAGE, null, [0, 3])).eligibility!;
    expect(whole.quote.credits).toBe(40);
    expect(picked).toMatchObject({ selectedFrames: [0, 3], requiresVideo: false });
    expect(picked.quote.credits).toBeLessThan(whole.quote.credits);
    // The whole set's number is not accepted for two frames.
    expect(await createSubscriptionRenderJob(deps(), viewer, { ...request(IMAGE), selectedFrames: [0, 3], expectedCredits: whole.quote.credits })).toEqual({ ok: false, code: 'price_changed' });
    await nothingWritten(pid);
    const made = await createSubscriptionRenderJob(deps(), viewer, { ...request(IMAGE), selectedFrames: [0, 3], expectedCredits: picked.quote.credits });
    expect(made.ok).toBe(true); if (!made.ok) return;
    expect(await reserved(pid)).toBe(picked.quote.credits);
    expect((await loadRenderJob(h.sql, made.id))?.selectedFrames).toEqual([0, 3]);
    expect((await h.sql.query('select quoted_credits,quote_basis from creator_subscription_renders where render_ref=$1', [made.id])).rows[0])
      .toEqual({ quoted_credits: picked.quote.credits, quote_basis: 'template' });
  });

  it('still makes the film on a database without the quote columns (before 0227)', async () => {
    await h.db.exec('alter table creator_subscription_renders drop column quoted_credits, drop column quoted_provider_usd, drop column quote_basis');
    const pid = await paid('creator');
    const made = await createSubscriptionRenderJob(deps(), viewer, { ...request(), expectedCredits: 345 });
    expect(made.ok).toBe(true);
    expect(await reserved(pid)).toBe(345);
    expect(await count('creator_subscription_renders')).toBe(1);
  });
});
