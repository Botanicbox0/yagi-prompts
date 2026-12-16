import { createHash, randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArkAssetsClient } from '@/lib/ark/assets';
import type { ArkClient } from '@/lib/ark/client';
import { loadRenderJob } from '@/lib/renders/repo';
import { createSubscriptionRenderJob, runRenderPass } from '@/lib/renders/service';
import type { RenderStore } from '@/lib/renders/store';
import { viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

/**
 * A finished monthly make stays finished when the maker's royalty cannot be written.
 *
 * The royalty is accrued inside the transaction that marks the render succeeded and consumes the member's
 * credits, and it is best effort (`.catch(() => undefined)`). But a statement that fails inside a Postgres
 * transaction aborts the whole transaction: swallowing the JavaScript error let the callback return, `COMMIT`
 * was answered with `ROLLBACK`, and the render's success and the credit settlement were silently undone — the
 * film stored, the job still `running`, picked up and collected again by every later pass.
 */
const NOW = new Date('2026-10-09T12:00:00Z');
const viewer = viewerOf('free');
const ownPhoto = { bytes: new Uint8Array([255, 216, 255, 1, 2]), mime: 'image/jpeg' };
const FILM = 'neon-alley-dolly';

describe('a finished monthly make and its maker royalty', () => {
  let h: PromptHarness;
  let store: RenderStore;
  let objects: Map<string, Uint8Array>;
  let periodId: string;

  beforeEach(async () => {
    vi.stubEnv('PREMIUM_EDIT_REQUESTS_PER_PERIOD', '30');
    h = await promptHarness();
    objects = new Map();
    store = {
      name: 'local',
      async put(key, bytes) { objects.set(key, bytes); },
      async read(key) { const bytes = objects.get(key); if (!bytes) throw Error('missing'); return bytes; },
      async url() { return null; },
      async delete(key) { objects.delete(key); },
    };
    await h.db.exec('create role service_role nologin bypassrls; create role anon nologin; create role authenticated nologin; grant select,insert,update,delete on creator_subscription_renders to service_role;');
    await h.sql.query("update prompt_items set engine='seedance-2.5',runtime_seconds=10,aspect_default='9:16' where slug=$1", [FILM]);
    await h.sql.query("insert into identity_groups(user_id,status,group_id,verified_at) values($1,'active','own-face-group',$2)", [viewer.userId, NOW]);
    await h.sql.query("insert into identity_assets(user_id,group_id,asset_id,photo_sha256,status) values($1,'own-face-group','own-face-asset',$2,'Active')", [viewer.userId, createHash('sha256').update(ownPhoto.bytes).digest('hex')]);

    // A paid Creator month.
    const subscriptionId = randomUUID();
    periodId = randomUUID();
    await h.sql.query(`insert into creator_subscriptions(id,user_id,environment,plan_id,plan_version,amount_krw,monthly_units,consent_version,consent_at,locale,customer_key,status,current_period_index,expires_at)
      values($1,$2,'test','creator','creator-2026-12-07-v2',24900,2180,'v3',$3,'ko',$4,'active',0,$5)`, [subscriptionId, viewer.userId, NOW, randomUUID(), new Date('2026-11-09T12:00:00Z')]);
    await h.sql.query(`insert into creator_subscription_periods(id,subscription_id,period_index,environment,starts_at,ends_at,amount_krw,monthly_units,status,paid_at)
      values($1,$2,0,'test',$3,$4,24900,2180,'paid',$3)`, [periodId, subscriptionId, NOW, new Date('2026-11-09T12:00:00Z')]);

    // The template is an outside maker's accepted format: a finished make owes them a royalty.
    const makerId = randomUUID();
    await h.sql.query('insert into auth.users (id) values ($1)', [makerId]);
    await h.sql.query('insert into profiles (id, email) values ($1, $2)', [makerId, `maker-${makerId.slice(0, 8)}@example.test`]);
    await h.sql.query("insert into platform_creators (user_id, active, contract_version, payout) values ($1, true, 'fixture-v1', 'external')", [makerId]);
    await h.sql.query(
      `insert into platform_formats (id, user_id, title, recipe, medium, status, template_id, royalty_krw)
       select $1, $2, 'Neon alley fixture', '', 'video', 'accepted', id, 0 from prompt_items where slug = $3`,
      [randomUUID(), makerId, FILM],
    );
  });

  afterEach(async () => {
    await h.close();
    vi.unstubAllEnvs();
  });

  /** One make, from the order to the pass that collects the finished film. */
  async function makeAndFinish(): Promise<string> {
    const created = await createSubscriptionRenderJob(
      { sql: h.sql, store, environment: 'test', now: NOW, mode: 'liveness' },
      viewer,
      { requestId: randomUUID(), templateSlug: FILM, ownFaceConsent: true, photo: ownPhoto, locale: 'ko' },
    );
    if (!created.ok) throw new Error(`make refused: ${created.code}`);
    const ark = {
      async createVideoTask() { return { id: 'video-task' }; },
      async getVideoTask() { return { id: 'video-task', model: 'dreamina-seedance-2-5-260628', status: 'succeeded', videoUrl: 'https://provider.test/output.mp4', completionTokens: 123456, error: null, createdAt: null, updatedAt: null }; },
    } as unknown as ArkClient;
    const passDeps = {
      sql: h.sql,
      store,
      environment: 'test' as const,
      now: NOW,
      mode: 'liveness' as const,
      notifier: null,
      siteUrl: 'https://twings.test',
      tossGateway: null,
      releaseAfterUse: false,
      assets: {} as ArkAssetsClient,
      engines: { ark, fetch: async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'video/mp4' } }) },
    };
    await runRenderPass(passDeps, { jobId: created.id });
    await runRenderPass(passDeps, { limit: 0 });
    return created.id;
  }

  const usageState = async (renderId: string) =>
    (await h.sql.query<{ state: string }>('select state from creator_subscription_usage where render_ref = $1', [renderId])).rows[0]?.state;
  const period = async () =>
    (await h.sql.query<{ reserved_units: number; consumed_units: number }>('select reserved_units, consumed_units from creator_subscription_periods where id = $1', [periodId])).rows[0]!;
  const royalties = async (renderId: string) =>
    (await h.sql.query<{ n: number }>('select count(*)::int as n from platform_credit_royalties where render_id = $1', [renderId])).rows[0]!.n;

  it('accrues the royalty with the finish (the path under test really writes it)', async () => {
    const renderId = await makeAndFinish();
    expect((await loadRenderJob(h.sql, renderId))!.status).toBe('succeeded');
    expect(await usageState(renderId)).toBe('consumed');
    expect(await royalties(renderId)).toBe(1);
  });

  it('keeps the render succeeded and the credits consumed when the royalty write fails', async () => {
    // Any statement failure will do (a constraint, a lock timeout, a statement timeout): every new row is refused.
    await h.db.exec('alter table platform_credit_royalties add constraint royalty_write_refused check (false) not valid');

    const renderId = await makeAndFinish();

    const job = (await loadRenderJob(h.sql, renderId))!;
    // Was: `running`, with the film already stored — the success was rolled back with the failed insert.
    expect(job.status).toBe('succeeded');
    expect(job.resultKey).toBe(`${renderId}/result.mp4`);
    expect(objects.has(`${renderId}/result.mp4`)).toBe(true);
    // Was: `reserved` — the member's credits neither consumed nor released.
    expect(await usageState(renderId)).toBe('consumed');
    const units = await period();
    expect(units.reserved_units).toBe(0);
    expect(units.consumed_units).toBeGreaterThan(0);
    // Only the royalty itself is missing.
    expect(await royalties(renderId)).toBe(0);
  });
});
