import type { Metadata } from "next";
import { brandContext } from "@/components/brand-workspace/context";
import { brandScope, selectedAccess } from "@/components/brand-workspace/scope";
import { BrandUnavailable } from "@/components/brand-workspace/brand-unavailable";
import { CreatorPoolView, type CreatorPoolShowcase } from "@/components/brand-workspace/creator-pool";
import { campaignOpsStartHref } from "@/components/brand-workspace/campaign-ops/model";
import { campaignOpsOpenForViewer } from "@/lib/brands/workspace/campaign-ops";
import { loadCreatorPool, parsePoolQuery, type CreatorPool } from "@/lib/brands/creator-pool";
import { influencersOpen } from "@/lib/influencers/rules";
import { poolVisible } from "@/lib/brands/workspace/selection";

export async function generateMetadata(): Promise<Metadata> {
  const { b } = await brandContext();
  return { title: b.creatorPool.title };
}

/**
 * The creator pool (docs/PLATFORM-2.0.md §16.5, §17.3) for the selected brand. Owners and editors
 * only; "being prepared" while TWINGS_INFLUENCERS is off. Filters are a plain GET form, so a link
 * to a filtered pool opens the same pool.
 */
export default async function CreatorPoolPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [search, { sql, viewer, verifiedEmail, b, dict, locale }] = await Promise.all([searchParams, brandContext()]);
  if (!sql) return <p role="alert">{b.unavailable}</p>;
  const query = parsePoolQuery(search);
  const { selection, choice, projectOrganizations } = await brandScope({ sql, verifiedEmail }, viewer, search.organizationId);
  const opsOpen = selection.state !== "unavailable" && choice ? campaignOpsOpenForViewer(choice) : false;
  const showcase: CreatorPoolShowcase | undefined =
    opsOpen && choice
      ? {
          copy: dict.campaignOps.creatorsShowcase,
          startHref: campaignOpsStartHref("campaigns", choice.id),
          canRequest: selectedAccess(choice, Object.values(projectOrganizations).filter((id) => id === choice.id)).canRequest,
        }
      : undefined;

  if (!influencersOpen()) {
    return (
      <CreatorPoolView
        pool={{ state: "closed" }}
        query={query}
        b={b}
        locale={locale}
        organizationId={opsOpen && choice ? choice.id : ""}
        {...(showcase ? { showcase } : {})}
      />
    );
  }
  if (selection.state === "unavailable") return <BrandUnavailable b={b} />;
  if (!choice) return <p className="bw-note" data-creator-pool="none">{b.creatorPool.noBrand}</p>;
  const pool: CreatorPool = poolVisible(choice)
    ? await loadCreatorPool({ sql }, viewer, choice.id, query)
    : { state: "forbidden" };
  return (
    <CreatorPoolView
      pool={pool}
      query={query}
      b={b}
      locale={locale}
      organizationId={choice.id}
      {...(showcase ? { showcase } : {})}
    />
  );
}
