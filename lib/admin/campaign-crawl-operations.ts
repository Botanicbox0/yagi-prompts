import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { adminCampaignPath } from '@/lib/campaigns/links';
import { campaignOpsV2Ready } from '@/lib/campaigns/ops-v2-schema';
import {
  approveDraft,
  loadApplicationById,
  loadApplicationsForCampaign,
  loadCampaignById,
} from '@/lib/campaigns/repo';
import {
  computeCappedCampaignBonus,
  computePayout,
  needsMetrics,
} from '@/lib/campaigns/state';
import { normalizeBrandPostUrl } from '@/lib/brands/workspace/schemas';
import { TEAM_PROJECTS } from '@/lib/brands/project-origin';
import {
  importBrandExternalPosts,
  updateBrandPostMetrics,
} from '@/lib/brands/workspace/service';
import { fail, ok, type AdminContext } from './context';
import * as f from './form';
import type { AdminOperation, ParseResult } from './operations';

function parsed<T>(schema: z.ZodType<T>, value: unknown): ParseResult<T> {
  const res = schema.safeParse(value);
  if (res.success) return { ok: true, value: res.data };
  return {
    ok: false,
    detail: res.error.issues.slice(0, 4).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; '),
  };
}

function nonNegIntOrNull(raw: string | undefined): number | null {
  const cleaned = (raw ?? '').trim().replace(/[,\s]/g, '');
  if (!cleaned) return null;
  if (!/^\d+$/.test(cleaned)) return null;
  const val = Number.parseInt(cleaned, 10);
  return Number.isSafeInteger(val) && val >= 0 ? val : null;
}

interface ParsedSnapshotLine {
  applicationId?: string;
  postUrl?: string;
  views: number;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  viewsApproximate: boolean;
  evidenceUrl: string | null;
}

function parseBatchLines(batch: string): ParsedSnapshotLine[] | null {
  const lines = batch
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  const result: ParsedSnapshotLine[] = [];
  for (const line of lines) {
    const parts = line.includes('\t')
      ? line.split('\t').map((p) => p.trim())
      : line.split(',').map((p) => p.trim());
    if (parts[0]?.toLowerCase() === 'posturl' || parts[0]?.toLowerCase() === 'post_url') {
      continue;
    }
    if (parts.length < 2) return null;
    const views = nonNegIntOrNull(parts[1]);
    if (views === null) return null;
    const rawEvidence = parts[7]?.trim() || null;
    if (rawEvidence && !/^https?:\/\//i.test(rawEvidence)) return null;
    const approxToken = (parts[6] ?? '').toLowerCase();
    result.push({
      postUrl: parts[0],
      views,
      likes: nonNegIntOrNull(parts[2]),
      comments: nonNegIntOrNull(parts[3]),
      shares: nonNegIntOrNull(parts[4]),
      saves: nonNegIntOrNull(parts[5]),
      viewsApproximate: approxToken === 'true' || approxToken === '1' || approxToken === 'approx',
      evidenceUrl: rawEvidence,
    });
  }
  return result.length > 0 ? result : null;
}

interface SnapshotRecordInput {
  campaignId: string;
  rows: ParsedSnapshotLine[];
}

const snapshotRecord: AdminOperation<SnapshotRecordInput> = {
  parse(form) {
    const campaignId = f.str(form, 'campaignId');
    if (!z.string().uuid().safeParse(campaignId).success) {
      return { ok: false, detail: 'campaignId: valid uuid required' };
    }
    const batch = f.text(form, 'batch');
    if (batch.trim()) {
      const rows = parseBatchLines(batch);
      if (!rows) {
        return {
          ok: false,
          detail: 'batch: each line requires postUrl, views[, likes, comments, shares, saves, viewsApproximate, evidenceUrl]',
        };
      }
      return { ok: true, value: { campaignId, rows } };
    }
    const applicationId = f.str(form, 'applicationId') || undefined;
    const postUrl = f.str(form, 'postUrl') || undefined;
    const views = nonNegIntOrNull(f.str(form, 'views'));
    if ((!applicationId && !postUrl) || views === null) {
      return { ok: false, detail: 'applicationId or postUrl, plus non-negative views required' };
    }
    if (applicationId && !z.string().uuid().safeParse(applicationId).success) {
      return { ok: false, detail: 'applicationId: invalid uuid' };
    }
    const evidenceUrl = f.str(form, 'evidenceUrl') || null;
    if (evidenceUrl && !/^https?:\/\//i.test(evidenceUrl)) {
      return { ok: false, detail: 'evidenceUrl: must start with http(s)://' };
    }
    return {
      ok: true,
      value: {
        campaignId,
        rows: [
          {
            applicationId,
            postUrl,
            views,
            likes: nonNegIntOrNull(f.str(form, 'likes')),
            comments: nonNegIntOrNull(f.str(form, 'comments')),
            shares: nonNegIntOrNull(f.str(form, 'shares')),
            saves: nonNegIntOrNull(f.str(form, 'saves')),
            viewsApproximate: f.bool(form, 'viewsApproximate'),
            evidenceUrl,
          },
        ],
      },
    };
  },
  async run(ctx: AdminContext, input) {
    if (!(await campaignOpsV2Ready(ctx.sql))) return fail('not_available_yet');
    const campaign = await loadCampaignById(ctx.sql, input.campaignId);
    if (!campaign) return fail('notFound');

    const apps = await loadApplicationsForCampaign(ctx.sql, campaign.id);
    const byId = new Map(apps.map((a) => [a.id, a]));
    const byUrl = new Map<string, (typeof apps)[number]>();
    const byCanonicalKey = new Map<string, (typeof apps)[number]>();

    for (const app of apps) {
      if (!app.postUrl) continue;
      byUrl.set(app.postUrl.trim(), app);
      const norm = normalizeBrandPostUrl(app.postUrl);
      if (norm) byCanonicalKey.set(`${norm.platform}:${norm.postId}`, app);
    }

    const matched: Array<{
      line: ParsedSnapshotLine;
      app: (typeof apps)[number];
      postUrl: string;
      platform: 'instagram' | 'tiktok' | 'youtube';
    }> = [];

    for (const line of input.rows) {
      let app = line.applicationId ? byId.get(line.applicationId) : undefined;
      if (!app && line.postUrl) {
        app = byUrl.get(line.postUrl.trim());
        if (!app) {
          const norm = normalizeBrandPostUrl(line.postUrl);
          if (norm) app = byCanonicalKey.get(`${norm.platform}:${norm.postId}`);
        }
      }
      if (!app || !app.postUrl) {
        return fail('notFound', line.postUrl ?? line.applicationId ?? 'application post not found');
      }
      const norm = normalizeBrandPostUrl(app.postUrl);
      const plat =
        app.postPlatform ??
        (norm && norm.platform !== 'x' ? norm.platform : null) ??
        'instagram';
      matched.push({ line, app, postUrl: app.postUrl, platform: plat });
    }

    const nowIso = new Date().toISOString();
    const snapshotIds: Array<{ snapshotId: string; postUrl: string; line: ParsedSnapshotLine; app: (typeof apps)[number] }> = [];

    await ctx.sql.transaction(async (sql) => {
      await sql.query(`select id from campaigns where id = $1 for update`, [campaign.id]);
      const runningBonuses = new Map(apps.map((a) => [a.id, a.computedBonusCents ?? 0]));

      for (const item of matched) {
        const { app, line, postUrl, platform } = item;
        let remainingCap: number | null = null;
        if (campaign.budgetCapCents !== null) {
          let otherBonusSum = 0;
          for (const [otherId, bonus] of runningBonuses.entries()) {
            if (otherId !== app.id) otherBonusSum += bonus;
          }
          remainingCap = Math.max(0, campaign.budgetCapCents - otherBonusSum);
        }

        const payoutCalc = campaign.payout
          ? computeCappedCampaignBonus(campaign.payout, { views: line.views }, remainingCap)
          : { cents: 0, flatCents: 0, variableCents: 0, floored: false, capped: false };

        runningBonuses.set(app.id, payoutCalc.variableCents);

        const snapshotId = randomUUID();
        await sql.query(
          `insert into campaign_post_snapshots
             (id, campaign_id, application_id, post_url, platform, views, likes, comments, shares, saves,
              views_approximate, source, evidence_url, computed_payout_cents, measured_at, recorded_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'manual_crawl', $12, $13, $14::timestamptz, $15)`,
          [
            snapshotId,
            campaign.id,
            app.id,
            postUrl,
            platform,
            line.views,
            line.likes,
            line.comments,
            line.shares,
            line.saves,
            line.viewsApproximate,
            line.evidenceUrl,
            payoutCalc.cents,
            nowIso,
            ctx.viewer.userId,
          ],
        );

        await sql.query(
          `update campaign_applications
              set views_snapshot = $2,
                  latest_likes = $3,
                  latest_comments = $4,
                  latest_shares = $5,
                  latest_saves = $6,
                  metrics_measured_at = $7::timestamptz,
                  computed_bonus_cents = $8,
                  metrics_source = 'admin'
            where id = $1`,
          [
            app.id,
            line.views,
            line.likes,
            line.comments,
            line.shares,
            line.saves,
            nowIso,
            payoutCalc.variableCents,
          ],
        );

        snapshotIds.push({ snapshotId, postUrl, line, app });
      }
    });

    // Sync recorded snapshots into any active linked brand_projects so the brand performance dashboard
    // reflects studio-measured counts immediately using canonical workspace validation & revision checks.
    const linkedProjects = (
      await ctx.sql.query<{ project_id: string }>(
        `select bp.id as project_id
           from brand_projects bp
          where bp.status = 'active'
            and ${TEAM_PROJECTS('bp')}
            and bp.id in (
              select project_id from campaign_collaboration_links where campaign_id = $1
              union
              select bpc.project_id
                from campaign_productions cp
                join brand_production_contracts bpc on bpc.id = cp.contract_id
               where cp.campaign_id = $1
            )`,
        [campaign.id],
      )
    ).rows;

    for (const lp of linkedProjects) {
      for (const item of snapshotIds) {
        const norm = normalizeBrandPostUrl(item.postUrl);
        if (!norm) continue;
        await importBrandExternalPosts(
          { sql: ctx.sql },
          ctx.viewer,
          {
            projectId: lp.project_id,
            requestId: randomUUID(),
            verification: 'manual',
            posts: [{ url: norm.url, publishedAt: item.app.postedAt ?? null }],
          },
        );
        const postRow = (
          await ctx.sql.query<{ id: string; metric_revision: number }>(
            `select id, metric_revision
               from brand_posts
              where project_id = $1 and platform = $2 and platform_post_id = $3`,
            [lp.project_id, norm.platform, norm.postId],
          )
        ).rows[0];
        if (!postRow) continue;

        const metricRes = await updateBrandPostMetrics(
          { sql: ctx.sql },
          ctx.viewer,
          {
            projectId: lp.project_id,
            postId: postRow.id,
            requestId: randomUUID(),
            expectedRevision: Number(postRow.metric_revision),
            verification: 'manual',
            metricsSource: 'studio_review',
            measuredAt: nowIso,
            views: item.line.views,
            viewsApproximate: item.line.viewsApproximate,
            likes: item.line.likes,
            comments: item.line.comments,
            shares: item.line.shares,
            saves: item.line.saves,
          },
        );
        if (metricRes.ok) {
          await ctx.sql.query(
            `update campaign_post_snapshots set brand_post_id = $2 where id = $1`,
            [item.snapshotId, postRow.id],
          );
        }
      }
    }

    return ok('saved', {
      detail: `${snapshotIds.length} snapshots`,
      to: adminCampaignPath(campaign.id),
    });
  },
};

const LockSchema = z.object({
  id: z.string().uuid(),
  overrideEarly: z.boolean().default(false),
});

const snapshotLock: AdminOperation<z.infer<typeof LockSchema>> = {
  parse(form) {
    return parsed(LockSchema, {
      id: f.str(form, 'id'),
      overrideEarly: f.bool(form, 'overrideEarly'),
    });
  },
  async run(ctx: AdminContext, input) {
    if (!(await campaignOpsV2Ready(ctx.sql))) return fail('not_available_yet');
    const app = await loadApplicationById(ctx.sql, input.id);
    if (!app) return fail('notFound');
    const campaign = await loadCampaignById(ctx.sql, app.campaignId);
    if (!campaign || !campaign.payout) return fail('notFound');

    if (app.status !== 'posted' && app.status !== 'verified') {
      return fail('badTransition', `${app.status}: cannot lock settlement`);
    }
    if (
      app.settlementLockAt &&
      Date.now() < Date.parse(app.settlementLockAt) &&
      !input.overrideEarly
    ) {
      return fail('notReleasable', app.settlementLockAt);
    }
    if (needsMetrics(campaign.payout) && app.viewsSnapshot === null) {
      return fail('metricsRequired');
    }

    const apps = await loadApplicationsForCampaign(ctx.sql, campaign.id);
    let remainingCap: number | null = null;
    if (campaign.budgetCapCents !== null) {
      const otherBonus = apps
        .filter((a) => a.id !== app.id)
        .reduce((sum, a) => sum + (a.computedBonusCents ?? 0), 0);
      remainingCap = Math.max(0, campaign.budgetCapCents - otherBonus);
    }

    const totalCents =
      app.viewsSnapshot !== null
        ? computeCappedCampaignBonus(campaign.payout, { views: app.viewsSnapshot }, remainingCap).cents
        : computePayout(campaign.payout, { views: 0 }).cents;

    await ctx.sql.transaction(async (sql) => {
      const latestSnap = (
        await sql.query<{ id: string }>(
          `select id from campaign_post_snapshots
            where application_id = $1
            order by measured_at desc
            limit 1`,
          [app.id],
        )
      ).rows[0];
      if (latestSnap) {
        await sql.query(
          `update campaign_post_snapshots
              set locked_for_settlement = true,
                  computed_payout_cents = $2
            where id = $1`,
          [latestSnap.id, totalCents],
        );
      }
      await sql.query(
        `update campaign_applications
            set payout_cents = $2
          where id = $1`,
        [app.id, totalCents],
      );
    });

    return ok('saved', {
      detail: String(totalCents),
      to: adminCampaignPath(campaign.id),
    });
  },
};

const DraftApproveSchema = z.object({ id: z.string().uuid() });

const draftApprove: AdminOperation<z.infer<typeof DraftApproveSchema>> = {
  parse(form) {
    return parsed(DraftApproveSchema, { id: f.str(form, 'id') });
  },
  async run(ctx: AdminContext, input) {
    if (!(await campaignOpsV2Ready(ctx.sql))) return fail('not_available_yet');
    const app = await loadApplicationById(ctx.sql, input.id);
    if (!app) return fail('notFound');
    const approved = await approveDraft(ctx.sql, app.id, ctx.viewer.userId!);
    if (!approved) return fail('badTransition', 'no pending draft available for approval');
    return ok('approved', { to: adminCampaignPath(app.campaignId) });
  },
};

export const CAMPAIGN_CRAWL_OPERATIONS = {
  'campaign.snapshot.record': snapshotRecord,
  'campaign.snapshot.lock': snapshotLock,
  'campaign.draft.approve': draftApprove,
} as const;
