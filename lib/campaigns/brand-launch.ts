import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SqlRunner } from '@/lib/db/sql-runner';

/**
 * Brand Project -> Consumer Multi-Creator Campaign Launch Bridge (0251/0252).
 *
 * Bridges `brand.twings.app` (`brand_projects`) into consumer `twings.app` (`campaigns`),
 * supporting both mass-participation `open_ugc` (up to 5,000 creators, instant auto-select)
 * and curated `brand_selects` campaigns with live creator application & post counts.
 */

export interface BrandLinkedCampaignSummary {
  campaignId: string;
  slug: string;
  titleKo: string;
  titleEn: string;
  status: string;
  selectionMode: 'brand_selects' | 'open_ugc';
  participantCap: number;
  appliedCount: number;
  selectedCount: number;
  postedCount: number;
  brandProjectId: string;
  publicUrlPath: string;
}

export async function brandCampaignLinkSchemaReady(sql: SqlRunner): Promise<boolean> {
  try {
    const { rows } = await sql.query<{ ok: boolean }>(
      `select exists (
         select 1 from information_schema.columns
          where table_schema = 'public' and table_name = 'campaigns' and column_name = 'brand_project_id'
       ) as ok`,
    );
    return Boolean(rows[0]?.ok);
  } catch {
    return false;
  }
}

export async function listBrandProjectCampaigns(
  sql: SqlRunner,
  brandProjectIds: readonly string[],
): Promise<Map<string, BrandLinkedCampaignSummary>> {
  const out = new Map<string, BrandLinkedCampaignSummary>();
  if (brandProjectIds.length === 0) return out;
  if (!(await brandCampaignLinkSchemaReady(sql))) return out;

  const { rows } = await sql.query<{
    id: string;
    slug: string;
    title: { ko?: string; en?: string } | null;
    status: string;
    selection_mode: string | null;
    participant_cap: number | null;
    slots: number;
    brand_project_id: string;
    applied_count: number;
    selected_count: number;
    posted_count: number;
  }>(
    `select c.id,
            c.slug,
            c.title,
            c.status,
            c.selection_mode,
            c.participant_cap,
            c.slots,
            c.brand_project_id,
            count(a.id)::int as applied_count,
            count(a.id) filter (where a.status in ('selected','posted','verified','paid'))::int as selected_count,
            count(a.id) filter (where a.status in ('posted','verified','paid'))::int as posted_count
       from campaigns c
       left join campaign_applications a on a.campaign_id = c.id
      where c.brand_project_id = any($1::uuid[])
      group by c.id
      order by c.created_at desc`,
    [brandProjectIds],
  );

  for (const row of rows) {
    if (out.has(row.brand_project_id)) continue;
    const mode = row.selection_mode === 'open_ugc' ? 'open_ugc' : 'brand_selects';
    out.set(row.brand_project_id, {
      campaignId: row.id,
      slug: row.slug,
      titleKo: row.title?.ko ?? row.title?.en ?? row.slug,
      titleEn: row.title?.en ?? row.title?.ko ?? row.slug,
      status: row.status,
      selectionMode: mode,
      participantCap: Number(row.participant_cap ?? row.slots ?? 50),
      appliedCount: Number(row.applied_count ?? 0),
      selectedCount: Number(row.selected_count ?? 0),
      postedCount: Number(row.posted_count ?? 0),
      brandProjectId: row.brand_project_id,
      publicUrlPath: `/ko/campaigns/${row.slug}`,
    });
  }
  return out;
}

export async function launchCampaignFromBrandProject(
  sql: SqlRunner,
  input: {
    brandProjectId: string;
    slug?: string;
    selectionMode: 'open_ugc' | 'brand_selects';
    participantCap: number;
    perPostKrw: number;
    platforms?: ReadonlyArray<'instagram' | 'tiktok' | 'youtube'>;
    styleSlug?: string | null;
    publishImmediately?: boolean;
    now?: Date;
  },
): Promise<
  | { ok: true; campaignId: string; slug: string; status: string; participantCap: number }
  | { ok: false; code: string }
> {
  if (!(await brandCampaignLinkSchemaReady(sql))) {
    return { ok: false, code: 'schema_not_ready' };
  }
  const cap = Math.max(1, Math.min(5000, Math.round(input.participantCap)));
  const perPostCents = Math.max(0, Math.round((Math.max(0, input.perPostKrw) / 1400) * 100));
  const now = input.now ?? new Date();

  const projRes = await sql.query<{
    id: string;
    title: string;
    objective: string;
    brand_name: string | null;
  }>(
    `select bp.id,
            bp.title,
            bp.objective,
            bo.name as brand_name
       from brand_projects bp
       left join brand_organizations bo on bo.id = bp.organization_id
      where bp.id = $1 and bp.client_visible = true
      limit 1`,
    [input.brandProjectId],
  );
  const project = projRes.rows[0];
  if (!project) return { ok: false, code: 'brand_project_not_found' };

  const existing = await sql.query<{
    id: string;
    slug: string;
    status: string;
    participant_cap: number | null;
    slots: number;
  }>(
    `select id, slug, status, participant_cap, slots
       from campaigns
      where brand_project_id = $1
      limit 1`,
    [project.id],
  );
  if (existing.rows[0]) {
    const row = existing.rows[0];
    return {
      ok: true,
      campaignId: row.id,
      slug: row.slug,
      status: row.status,
      participantCap: Number(row.participant_cap ?? row.slots),
    };
  }

  const baseSlug =
    (input.slug?.trim() || project.title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'brand-campaign';
  const slug = `${baseSlug}-${randomUUID().slice(0, 6)}`;
  const status = input.publishImmediately ? 'recruiting' : 'draft';
  const platforms = input.platforms && input.platforms.length > 0 ? [...input.platforms] : ['instagram'];
  const appsClose = new Date(now.getTime() + 14 * 86_400_000);
  const postDeadline = new Date(now.getTime() + 21 * 86_400_000);
  const campaignId = randomUUID();
  const title = project.title.trim() || '브랜드 캠페인';
  const summary =
    project.objective?.trim() ||
    `${project.brand_name || '브랜드'}의 크리에이터 참여 캠페인입니다. 안내된 포맷으로 영상을 제작해 SNS에 게시하세요.`;

  await sql.query(
    `insert into campaigns (
       id, slug, status, title, summary, brief, host_name, host_kind,
       style_slug, platforms, deliverable, slots, selection_mode, participant_cap,
       payout, requirements, applications_close_at, post_deadline_at,
       brand_project_id, published_at, created_at, updated_at
     ) values (
       $1, $2, $3, $4::jsonb, $5::jsonb, $5::jsonb, $6, 'brand',
       $7, $8::text[], 'reel', $9, $10, $9,
       $11::jsonb, $12::jsonb, $13, $14,
       $15, $16, $17, $17
     )`,
    [
      campaignId,
      slug,
      status,
      JSON.stringify({ ko: title, en: title }),
      JSON.stringify({ ko: summary, en: summary }),
      project.brand_name || 'TWINGS Brand',
      input.styleSlug ?? null,
      platforms,
      cap,
      input.selectionMode,
      JSON.stringify({ kind: 'fixed', fixedCents: perPostCents, currency: 'KRW' }),
      JSON.stringify({ disclosure: true }),
      appsClose,
      postDeadline,
      project.id,
      input.publishImmediately ? now : null,
      now,
    ],
  );

  return { ok: true, campaignId, slug, status, participantCap: cap };
}
