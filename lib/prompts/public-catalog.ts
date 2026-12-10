import 'server-only';
import { unstable_cache } from 'next/cache';
import { publicMediaCacheKey } from '@/lib/content/asset-url';
import { resolveRuntimeMode } from '@/lib/runtime-mode';
import { CATALOG_TTL_SECONDS, PROMPTS_TAG } from '@/lib/cache';
import { getSqlRunner } from '@/lib/db/connect';
import { readPublicProjection } from '@/lib/db/read-policy';
import { coupleTemplatesOpen, petTemplatesOpen, templateLookOpen } from '@/lib/flags';
import { EMPTY_PROMPT_CATALOG, loadPromptCatalog, type PromptCatalog } from './catalog';
import { PROMPT_CATALOG_CACHE_VERSION } from './cache-version';

export { PROMPT_CATALOG_CACHE_VERSION };

/**
 * PLAN §13.2 — the cached prompt catalog.
 *
 * Exactly the posture `lib/content/public-catalog.ts` established for playbooks, and for exactly
 * the same reason: this is the ONE read the static surfaces make, so tag `prompts` + a 1h TTL floor
 * is what lets `/[locale]/prompts` and the landing stay static and still be correct within the hour
 * if an invalidation is ever lost.
 *
 * No database configured ⇒ the empty catalog, never a throw: `npm run build` must survive a machine
 * with no database at all (CI does exactly that). A CONFIGURED database that fails to read throws
 * instead — the F4 policy (`lib/db/read-policy.ts`): stale-good beats cached-empty.
 */

async function readPromptCatalog(): Promise<PromptCatalog> {
  return readPublicProjection(await getSqlRunner(), EMPTY_PROMPT_CATALOG, (sql) =>
    loadPromptCatalog(sql, { coupleOpen: coupleTemplatesOpen(), petOpen: petTemplatesOpen() }),
  );
}

/**
 * M7 — the runtime mode is part of the cache KEY, not just of the read.
 *
 * `unstable_cache` results persist in `.next/cache` ACROSS BUILDS, so without this a build that
 * switched data sources would serve the previous source's catalog: locally, a cloud build reusing
 * the local fixtures (or the reverse, which breaks the anon sweep); on Vercel, the first deploy
 * after repointing `DATABASE_URL`. Keying by mode makes the two caches disjoint — cheaper, and far
 * less surprising, than remembering to purge.
 */
/**
 * The VERSION moves with the projection's SHAPE, not just with the data source (2026-08-15).
 *
 * `modelLabel: string` became `modelLabels: string[]` and the build crashed on
 * `undefined.join(...)` — a v1 entry rendered by v2 code. The identical trap caught the contests
 * catalog the same morning, which is the whole argument for writing it on both: a cache that
 * outlives a deploy also outlives a type. **Bump this string in the same commit as any change to
 * `PromptCard`.**
 */
/**
 * 2026-10-21 (`v4-price-5pct`): prices changed in the database, not in `PromptCard`'s shape, and the
 * Vercel data cache carried the old catalog straight into the next deployment — the template pages
 * kept showing 8,900원 while checkout charged the new server price, the one mismatch a PG review
 * rejects outright ("상품 금액과 결제 금액이 상이"). The edge-cache purge API is not available on
 * this plan, and the admin "Refresh caches" button revalidates `catalog`, not `prompts`. A bulk
 * price change made outside the admin form needs this bump too.
 */
/** 2026-10-26 (`v8-prom-queen-hero-restored`): `you-are-a-prom-queen` 16:9 featured hero & `city-fashion-montage` 4:3 dimensions. */
/** 2026-10-27 (`v9-set-gallery`): `PromptCard.gallery`, a set template's example frames. */
/** 2026-10-29 (`v10-fashion-show-arrival`): `@yunseolfromseoul` maker profile & `fashion-show-arrival` template. */
/** 2026-10-29 (`v11-recipe-hub`): `PromptCard.recipeOpen`, `PublicMaker.bioEn`/`openRecipeCount`. */
/** 2026-10-29 (`v12-creative-cover`): `PublicMaker` carries the 0065 profile (name, place, links, avatar…) and the 0071 cover; both addresses are `/creative-media/…`. */
/** 2026-11-02 (`v13-remove-goldfish-daydream`): drop duplicate `aquarium-goldfish-daydream` from the catalog cache. */
/** 2026-11-11 (`v14-cast`): `PromptCard.cast`; couple and pet templates leave the projection while their flag is off (both part of the key). */
/** 2026-11-15 (`v15-rule-prices`): five creative templates moved to their rule price in the database (founder: no raise on company templates), `lens-portal-tutu` runtime 17 → 15 s. */
/** 2026-11-24 (`v16-template-styling`): `PromptCard.styling` (docs/PERSONAL-STUDIO.md §3.4.9, S2), read from the prompts the compile reads. */
/** 2026-11-25 (`v17-template-look`): `PromptCard.look` (docs/PERSONAL-STUDIO.md §3.4.10), only while `TWINGS_TEMPLATE_LOOK=on` (part of the key). */
/** 2026-11-25 (`v18-edits-closed`): `PromptCard.editsClosed`, a template whose text leaves no room for a buyer's edits (lib/prompts/prompt-length.ts). */
/** 2026-11-28 (`v19-catalog-listed`): `prompt_items.catalog_listed` (0208) omits unlisted blog-make formats from the public storefront catalog (`./cache-version.ts`). */
/** 2026-12-08 (`v20-subscription-credits`): `PromptCard.subscriptionCredits`, the member's credits quoted with the recipe and fixed reference video (lib/twings/subscription-credits.ts). */
/** 2026-12-10 (`v22-template-text-inputs`): `PromptCard.textInputs` (0236) public projection for templates with customer text inputs (`you-are-a-prom-queen`). */

/** The cache key: every input that changes the projection's shape, so a flag flip never serves the other shape. */
export function promptCatalogCacheKey(): string[] {
  return [
    'prompt-catalog',
    PROMPT_CATALOG_CACHE_VERSION,
    resolveRuntimeMode(),
    publicMediaCacheKey(),
    coupleTemplatesOpen() ? 'couple-on' : 'couple-off',
    petTemplatesOpen() ? 'pet-on' : 'pet-off',
    templateLookOpen() ? 'look-on' : 'look-off',
  ];
}

export const getPromptCatalog = unstable_cache(
  readPromptCatalog,
  promptCatalogCacheKey(),
  {
    tags: [PROMPTS_TAG],
    revalidate: CATALOG_TTL_SECONDS,
  },
);
