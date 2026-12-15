import type { Metadata } from 'next';
import { AdminShell } from '@/components/admin/chrome';
import { AdminPageHeader } from '@/components/admin/patterns';
import { PricingMatrixPanel } from '@/components/admin/pricing-matrix-panel';
import { UnitEconomicsSimulator } from '@/components/loom/unit-economics-simulator';
import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { loadAllPrompts } from '@/lib/prompts/repo';
import { parseRecipe, type Recipe } from '@/lib/recipes/schema';
import { getCachedLiveUsdKrwRate } from '@/lib/twings/fx-live';
import { evaluateFxThresholdAlert } from '@/lib/twings/fx-rate-alert';
import { buildModelPricingMatrix } from '@/lib/twings/model-pricing-matrix';
import {
  formatRepricingReportCsv,
  formatRepricingReportMarkdown,
  simulateTemplateRepricingFx1380,
  type RepriceTemplateInput,
} from '@/lib/twings/reprice-fx1380';
import { templateImageSetInfo } from '@/lib/twings/selective-frames';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getLocaleFromHeaders());
  return { title: dict.adminConsole.pricing.title };
}

export default async function AdminPricingPage() {
  await requireAdmin();
  const [locale, sql, fxQuote] = await Promise.all([
    getLocaleFromHeaders(),
    getSqlRunner(),
    getCachedLiveUsdKrwRate(),
  ]);

  const dict = getDictionary(locale);
  const copy = dict.adminConsole.pricing;
  const uiLocale: 'ko' | 'en' = locale === 'en' ? 'en' : 'ko';

  const prompts = sql ? await loadAllPrompts(sql) : [];
  const promptIds = prompts.map((p) => p.id);

  const recipeByPromptId = new Map<string, Recipe>();
  const refVideoSecByPromptId = new Map<string, number>();
  const payoutByUserId = new Map<string, 'company' | 'creator'>();

  if (sql && promptIds.length > 0) {
    const { rows: schemaCheck } = await sql.query<{
      has_recipe_col: boolean;
      has_refs: boolean;
      has_creators: boolean;
    }>(
      `select
         exists (
           select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'prompt_items' and column_name = 'recipe'
         ) as has_recipe_col,
         (to_regclass('public.prompt_item_references') is not null
          and to_regclass('public.studio_reference_assets') is not null) as has_refs,
         to_regclass('public.platform_creators') is not null as has_creators`,
    );
    const flags = schemaCheck[0];

    if (flags?.has_recipe_col) {
      const { rows: recipeRows } = await sql.query<{ id: string; recipe: unknown }>(
        `select id, to_jsonb(p.*)->'recipe' as recipe
           from prompt_items p
          where id = any($1::uuid[])
            and (to_jsonb(p.*)->'recipe') is not null`,
        [promptIds],
      );
      for (const r of recipeRows) {
        const parsed = parseRecipe(r.recipe, { studio: true });
        if (parsed.ok) recipeByPromptId.set(r.id, parsed.recipe);
      }
    }

    if (flags?.has_refs) {
      const { rows: refRows } = await sql.query<{ prompt_id: string; total_sec: number | string }>(
        `select r.prompt_id, coalesce(sum(coalesce(a.duration_seconds, 0)), 0) as total_sec
           from prompt_item_references r
           join studio_reference_assets a on a.id = r.asset_id
          where r.prompt_id = any($1::uuid[])
            and a.kind = 'video'
          group by r.prompt_id`,
        [promptIds],
      );
      for (const r of refRows) {
        const sec = Number(r.total_sec);
        if (Number.isFinite(sec) && sec > 0) refVideoSecByPromptId.set(r.prompt_id, sec);
      }
    }

    const authorIds = Array.from(
      new Set(prompts.map((p) => p.authorId).filter((id): id is string => Boolean(id))),
    );
    if (flags?.has_creators && authorIds.length > 0) {
      const { rows: creatorRows } = await sql.query<{ user_id: string; payout: string | null }>(
        `select user_id, to_jsonb(c.*)->>'payout' as payout
           from platform_creators c
          where user_id = any($1::uuid[])`,
        [authorIds],
      );
      for (const c of creatorRows) {
        payoutByUserId.set(c.user_id, c.payout === 'company' ? 'company' : 'creator');
      }
    }
  }

  const repriceInputs: RepriceTemplateInput[] = prompts.map((p) => {
    const recipe = recipeByPromptId.get(p.id) ?? null;
    const imageFrames =
      p.medium === 'image' ? templateImageSetInfo(p, recipe).totalFrames : undefined;
    return {
      id: p.id,
      slug: p.slug,
      title: p.title,
      titleKo: p.titleKo,
      status: p.status,
      source: p.source,
      payoutMode: p.authorId ? (payoutByUserId.get(p.authorId) ?? 'creator') : 'company',
      medium: p.medium,
      engine: p.engine,
      runtimeSeconds: p.runtimeSeconds,
      aspectDefault: p.aspectDefault,
      priceKrw: p.priceKrw,
      price1080Krw: p.price1080Krw,
      recipe,
      referenceVideoSeconds: refVideoSecByPromptId.get(p.id) ?? 0,
      ...(imageFrames !== undefined ? { imageFrames } : {}),
    };
  });

  const matrix = buildModelPricingMatrix();
  const report = simulateTemplateRepricingFx1380(repriceInputs, {
    liveFxKrwPerUsd: fxQuote.rateKrwPerUsd,
  });
  const fxAlert = evaluateFxThresholdAlert({ liveKrwPerUsd: fxQuote.rateKrwPerUsd });
  const csvContent = formatRepricingReportCsv(report);
  const markdownContent = formatRepricingReportMarkdown(report);

  return (
    <AdminShell dict={dict.admin} locale={locale} active="pricing">
      <AdminPageHeader
        eyebrow={copy.eyebrow}
        title={copy.title}
        lede={copy.lede}
        count={String(report.summary.quotedRows)}
      />
      <PricingMatrixPanel
        locale={uiLocale}
        copy={copy}
        matrix={matrix}
        fxQuote={fxQuote}
        fxAlertTriggered={fxAlert.triggered}
        fxAlertDeltaKrw={fxAlert.deltaKrwPerUsd}
        report={report}
        csvContent={csvContent}
        markdownContent={markdownContent}
      />
      <div className="mt-6">
        <UnitEconomicsSimulator theme="light" />
      </div>
    </AdminShell>
  );
}
