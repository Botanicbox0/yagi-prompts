import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { platformReady } from '@/lib/creator-platform/service';
import { payoutOpsSchemaReady } from '@/lib/creator-platform/payouts-service';
import { makeSingleConnectionRunner, type SqlRunner } from '@/lib/db/sql-runner';
import { creativeCoverReady, creativeProfilesReady, makerProfilesReady } from '@/lib/makers/profile';
import { loadTemplateOriginalInstagram } from '@/lib/posts/public';
import { postsReady } from '@/lib/posts/repo';
import { subscriptionUsageTrackingPresent } from '@/lib/premium-editing/repo';
import { loadPromptCatalog } from '@/lib/prompts/catalog';
import { loadPublicTemplateExamples } from '@/lib/prompts/public-examples';
import { loadPublicTemplateAssets } from '@/lib/prompts/template-assets';
import { loadPublicRecipe } from '@/lib/recipes/public';
import { recipeSchemaReady } from '@/lib/recipes/repo';
import { photoCheckColumnsReady, slotSchemaReady } from '@/lib/renders/cast-inputs';
import { studioReferencesSchemaReady } from '@/lib/renders/studio-references';
import { emptyPromptHarness, promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

/**
 * "Has this migration landed?" probes are asked once per database (lib/db/schema-ready.ts): a positive answer is
 * kept for the pool and every transaction pinned from it, a negative one never is. The read-path budgets below are
 * round trips to a pool of two connections on the template page and the catalogue; a number that goes up here is a
 * regression to explain, not a test to update in passing.
 */

/**
 * The harness database through `makeSingleConnectionRunner` — the runner `tests/helpers/pglite.ts` builds — with every
 * statement noted. Built here rather than wrapped around `h.sql` so a pinned `transaction()` shares the runner's
 * cache root, exactly as a pooled transaction does in production.
 */
function counting(db: PGlite) {
  const log: string[] = [];
  const sql = makeSingleConnectionRunner(async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => {
    log.push(text.replace(/\s+/g, ' ').trim());
    const res = await db.query<T>(text, params as never[]);
    return { rows: res.rows as T[] };
  });
  return { sql, log };
}

const isCatalogProbe = (text: string) => /to_regclass|pg_attribute|information_schema/.test(text);

type Probe = (sql: SqlRunner) => Promise<boolean>;

/** Each memoized probe, with the smallest schema that makes it answer yes on an empty database. */
const PROBES: Array<[name: string, probe: Probe, create: string]> = [
  ['recipeSchemaReady', recipeSchemaReady, 'create table render_job_recipes(id int); create table render_job_outputs(id int);'],
  ['postsReady', postsReady, 'create table creator_posts(id int); create table creator_post_templates(id int);'],
  ['platformReady', platformReady, 'create table platform_redemptions(id int);'],
  ['makerProfilesReady', makerProfilesReady, 'create table platform_creators(handle text, public_profile boolean, bio text);'],
  ['creativeCoverReady', creativeCoverReady, 'create table platform_creators(cover_key text);'],
  [
    'creativeProfilesReady',
    creativeProfilesReady,
    `create table platform_creators(display_name text, links jsonb, avatar_key text);
     create table maker_works(id int); create table maker_tokens(id int); create table recipe_unlocks(id int);`,
  ],
  [
    'studioReferencesSchemaReady',
    studioReferencesSchemaReady,
    'create table studio_reference_assets(id int); create table prompt_item_references(id int); create table render_job_references(id int);',
  ],
  [
    'payoutOpsSchemaReady',
    payoutOpsSchemaReady,
    'create table platform_payout_profiles(id int); create table platform_payout_requests(id int); create table platform_credit_royalties(id int);',
  ],
  ['subscriptionUsageTrackingPresent', subscriptionUsageTrackingPresent, 'create table creator_subscription_usage(render_ref text, state text);'],
  ['slotSchemaReady', slotSchemaReady, 'create table render_slot_inputs(id int);'],
  ['photoCheckColumnsReady', photoCheckColumnsReady, 'create table render_slot_inputs(photo_check jsonb, photo_checked_at timestamptz);'],
];

describe('schema probes are asked once per database', () => {
  let h: PromptHarness;

  beforeEach(async () => {
    h = await emptyPromptHarness();
  });

  afterEach(async () => {
    await h.close();
  });

  it.each(PROBES)('%s: one statement, then none — also inside a pinned transaction', async (_name, probe) => {
    const c = counting(h.db);
    expect(await probe(c.sql)).toBe(true);
    expect(c.log).toHaveLength(1);

    c.log.length = 0;
    expect(await probe(c.sql)).toBe(true);
    expect(c.log).toHaveLength(0);

    expect(await c.sql.transaction((tx) => probe(tx))).toBe(true);
    expect(c.log).toEqual(['begin', 'commit']);
  });
});

describe('a negative answer is never kept', () => {
  let bare: PGlite;

  beforeAll(async () => {
    bare = new PGlite();
    await bare.waitReady;
  });

  afterAll(async () => {
    await bare.close();
  });

  beforeEach(async () => {
    await bare.exec('drop schema public cascade; create schema public;');
  });

  it.each(PROBES)('%s: asked again after "no", and the migration counts on the very next call', async (_name, probe, create) => {
    const c = counting(bare);
    expect(await probe(c.sql)).toBe(false);
    expect(await probe(c.sql)).toBe(false);
    expect(c.log).toHaveLength(2);

    await bare.exec(create);
    c.log.length = 0;
    expect(await probe(c.sql)).toBe(true);
    expect(c.log).toHaveLength(1);

    c.log.length = 0;
    expect(await probe(c.sql)).toBe(true);
    expect(c.log).toHaveLength(0);
  });
});

describe('warm read-path statement budgets', () => {
  let h: PromptHarness;
  let templateId: string;
  const labels = { selfie: 'My photo', reference: 'Ref {n}', step: 'Step {n}' };

  beforeEach(async () => {
    h = await promptHarness();
    const { rows } = await h.sql.query<{ id: string }>(
      `select id from prompt_items where status = 'published' and audience = 'public' order by slug limit 1`,
    );
    templateId = rows[0]!.id;
  });

  afterEach(async () => {
    await h.close();
  });

  it('reads the catalogue in eight statements once the schema is known (fifteen before the memo)', async () => {
    const c = counting(h.db);
    await loadPromptCatalog(c.sql, { publicUrl: () => null });
    c.log.length = 0;
    const catalog = await loadPromptCatalog(c.sql, { publicUrl: () => null });
    expect(catalog.totals.published).toBeGreaterThan(0);
    expect(c.log).toHaveLength(8);
    // The only probe left is lib/prompts/repo.ts's own (0208), which this change does not own.
    expect(c.log.filter(isCatalogProbe)).toEqual([expect.stringContaining("attname = 'catalog_listed'")]);
  });

  it('reads a template page showcase, its examples, its recipe and its original post without asking the catalog again', async () => {
    vi.stubEnv('TWINGS_MAKER_BLOG', 'on');
    try {
      const c = counting(h.db);
      const twice = async (read: () => Promise<unknown>) => {
        c.log.length = 0;
        await read();
        const cold = c.log.length;
        c.log.length = 0;
        await read();
        return { cold, warm: [...c.log] };
      };
      const assets = await twice(() => loadPublicTemplateAssets(c.sql, templateId));
      const examples = await twice(() => loadPublicTemplateExamples(c.sql, templateId));
      const recipe = await twice(() => loadPublicRecipe(c.sql, templateId, labels));
      const original = await twice(() => loadTemplateOriginalInstagram(c.sql, templateId));

      // The first read on a database still asks; `recipe` finds 0059 already answered by the showcase.
      expect({ assets: assets.cold, examples: examples.cold, recipe: recipe.cold, original: original.cold })
        .toEqual({ assets: 6, examples: 2, recipe: 1, original: 2 });
      // Before the memo every read cost what its first one does: assets 6, examples 2, recipe 2, original post 2.
      expect({ assets: assets.warm.length, examples: examples.warm.length, recipe: recipe.warm.length, original: original.warm.length })
        .toEqual({ assets: 2, examples: 1, recipe: 1, original: 1 });
      expect([...assets.warm, ...examples.warm, ...recipe.warm, ...original.warm].filter(isCatalogProbe)).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
