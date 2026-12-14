import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import sharp from 'sharp';
import { BRAND_STORIES } from '@/lib/campaigns/brand-stories';
import { DEFAULT_LOCAL_SNAPSHOT } from '@/lib/db/connect-shared';
import {
  ALL_ATLAS_CAPTURE_SCREENS,
  SCREEN_ATLAS,
  type ScreenAtlasEntry,
  type ScreenAuthRole,
  type ScreenSurface,
} from '@/lib/design/screen-atlas';
import { RUNTIME_MODE_ENV } from '@/lib/runtime-mode';
import { FIXTURE_USERS } from './fixtures';

const SHOTS_DIR = resolve('docs/design/atlas-shots');
const MANIFEST_PATH = join(SHOTS_DIR, 'manifest.json');
const ATLAS_SHARE_TOKEN = 'AtlasShareToken_0123456789abcdef0123456789a'; // 43 chars matching SHARE_TOKEN

type ViewportChoice = 'desktop' | 'mobile';

interface CliOptions {
  baseUrl: string | null;
  role: ScreenAuthRole | 'all';
  surface: ScreenSurface | 'all';
  screenIds: Set<string> | null;
  viewport: ViewportChoice | 'both';
  concurrency: number;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    baseUrl: null,
    role: 'all',
    surface: 'all',
    screenIds: null,
    viewport: 'both',
    concurrency: 2,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--base-url' && argv[i + 1]) opts.baseUrl = argv[++i]!.replace(/\/$/, '');
    else if (arg === '--role' && argv[i + 1]) opts.role = argv[++i]! as CliOptions['role'];
    else if (arg === '--surface' && argv[i + 1]) opts.surface = argv[++i]! as CliOptions['surface'];
    else if (arg === '--screen' && argv[i + 1]) {
      const ids = argv[++i]!
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
      opts.screenIds = ids.length > 0 ? new Set(ids) : null;
    } else if (arg === '--viewport' && argv[i + 1]) opts.viewport = argv[++i]! as CliOptions['viewport'];
    else if (arg === '--concurrency' && argv[i + 1]) {
      opts.concurrency = Math.max(1, Math.min(4, Number(argv[++i]!) || 2));
    }
  }
  return opts;
}

function findBrowserExecutable(): string {
  const candidates: string[] = [];
  if (process.env.CHROME_BIN) candidates.push(process.env.CHROME_BIN);

  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const msPlaywright = join(localAppData, 'ms-playwright');
    if (existsSync(msPlaywright)) {
      const dirs = readdirSync(msPlaywright)
        .filter((name) => name.startsWith('chromium-'))
        .sort()
        .reverse();
      for (const dir of dirs) {
        candidates.push(join(msPlaywright, dir, 'chrome-win64', 'chrome.exe'));
        candidates.push(join(msPlaywright, dir, 'chrome-win', 'chrome.exe'));
      }
    }
  }

  candidates.push(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe',
    '/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  );

  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  throw new Error(
    'No Chromium/Chrome/Edge executable found. Set CHROME_BIN to your browser binary path.',
  );
}

async function getFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        const port = address.port;
        server.close(() => resolvePort(port));
      } else {
        server.close(() => reject(new Error('Failed to obtain free port')));
      }
    });
  });
}

async function queryScalar(
  db: PGlite,
  sql: string,
  params: unknown[] = [],
): Promise<string | null> {
  try {
    const res = await db.query<Record<string, unknown>>(sql, params as never[]);
    const row = res.rows[0];
    if (!row) return null;
    const firstVal = Object.values(row)[0];
    return typeof firstVal === 'string' && firstVal.trim() ? firstVal : null;
  } catch {
    return null;
  }
}

async function seedStep(label: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.warn(`[atlas:capture] Seed skipped (${label}): ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Create an ephemeral capture-only snapshot in %TEMP% so dynamic routes (renders, reviews,
 * storyboards, shares, creator posts, formats, passes, public campaigns, checkouts) render
 * real states during capture without modifying the repository's `.pglite/catalog.tar.gz`.
 */
async function prepareCaptureDatabase(): Promise<string | null> {
  const basePath = resolve(process.env.PLAYBOOK_LOCAL_DB ?? DEFAULT_LOCAL_SNAPSHOT);
  if (!existsSync(basePath)) return null;

  const bytes = await readFile(basePath);
  const db = new PGlite({ loadDataDir: new Blob([new Uint8Array(bytes)]) });
  await db.waitReady;

  try {
    const promptId = await queryScalar(
      db,
      "select id from prompt_items where status = 'published' order by created_at asc limit 1",
    );
    const brandOrgId = await queryScalar(
      db,
      "select id from brand_organizations where name not ilike '%morphic%' order by created_at asc limit 1",
    );
    const brandProjectId = await queryScalar(
      db,
      brandOrgId
        ? 'select id from brand_projects where organization_id = $1 order by created_at asc limit 1'
        : 'select id from brand_projects order by created_at asc limit 1',
      brandOrgId ? [brandOrgId] : [],
    );
    const contractId = await queryScalar(
      db,
      'select id from brand_production_contracts order by created_at asc limit 1',
    );
    const prodTemplateId = await queryScalar(
      db,
      'select id from brand_production_templates order by created_at asc limit 1',
    );

    const renderId = 'dd000000-0000-4000-8000-000000000001';
    const studioRenderId = 'dd000000-0000-4000-8000-000000000009';
    const brandAssetId = 'ee000000-0000-4000-8000-00000000000a';
    const reviewId = 'ee000000-0000-4000-8000-000000000001';
    const storyboardId = 'ee000000-0000-4000-8000-000000000002';
    const campaignId = 'cc000000-0000-4000-8000-0000000000c1';
    const applicationId = 'cc000000-0000-4000-8000-0000000000a1';
    const brandApplicationId = 'cc000000-0000-4000-8000-0000000000a2';

    if (promptId) {
      await seedStep('render_jobs', async () => {
        await db.query(
          `insert into render_jobs (
             id, user_id, template_id, template_slug, medium, engine, aspect, locale,
             status, result_key, result_mime, share_token, share_expires_at, finished_at
           ) values
             ($1, $2, $3, 'neon-alley-dolly', 'video', 'seedance-2.5', '9:16', 'ko',
              'succeeded', 'atlas-sample-result.mp4', 'video/mp4', $4, now() + interval '3 days', now()),
             ($5, $2, $3, 'neon-alley-dolly', 'video', 'seedance-2.5', '9:16', 'ko',
              'succeeded', 'atlas-brand-result.mp4', 'video/mp4', 'AtlasBrandShare_0123456789abcdef0123456789a', now() + interval '3 days', now())
           on conflict (id) do nothing`,
          [renderId, FIXTURE_USERS.free.id, promptId, ATLAS_SHARE_TOKEN, studioRenderId],
        );
      });
    }

    if (promptId && contractId && prodTemplateId) {
      await seedStep('brand_production_reservations', async () => {
        await db.query(
          `insert into brand_production_reservations (
             render_id, contract_id, template_id, user_id, request_id, fingerprint, released_at
           ) values ($1, $2, $3, $4, 'dd000000-0000-4000-8000-000000000002', 'atlas-sample-fp', now())
           on conflict do nothing`,
          [studioRenderId, contractId, prodTemplateId, FIXTURE_USERS.free.id],
        );
      });
    }

    await seedStep('platform_creators_free', async () => {
      await db.query(
        `insert into platform_creators (
           user_id, active, approved_by, contract_version, handle, public_profile, display_name, headline
         ) values ($1, true, $2, 'v1', 'atlasmaker', true, 'Atlas Maker', 'Local screen review profile')
         on conflict (user_id) do update set active = true`,
        [FIXTURE_USERS.free.id, FIXTURE_USERS.admin.id],
      );
    });

    await seedStep('creator_posts', async () => {
      await db.query(
        `insert into creator_posts (id, user_id, slug, title, summary, blocks, status, published_at)
         values
           ('aa000000-0000-4000-8000-000000000001', $1, 'atlas-sample-note', '네온 골목 돌리 촬영 레시피 노트', '야간 조명과 카메라 무빙 프롬프트 세팅을 정리했습니다.', '[{"kind":"text","body":"자연스러운 얼굴 보존을 위해 정면 셀카를 기준으로 조명을 맞췄습니다."}]'::jsonb, 'published', now()),
           ('aa000000-0000-4000-8000-000000000002', $2, 'atlas-editor-draft', '아틀라스 제작 노트 초안', '편집기 미리보기용 로컬 초안입니다.', '[{"kind":"text","body":"초안 본문 예시"}]'::jsonb, 'draft', null)
         on conflict (id) do nothing`,
        [FIXTURE_USERS.pro.id, FIXTURE_USERS.free.id],
      );
    });

    await seedStep('platform_formats', async () => {
      await db.query(
        `insert into platform_formats (id, user_id, title, title_ko, recipe, medium, status)
         values (
           'aa000000-0000-4000-8000-0000000000f1', $1, 'Atlas Sample Format', '[아틀라스] 샘플 포맷',
           '{"steps":[]}', 'video', 'draft'
         ) on conflict (id) do nothing`,
        [FIXTURE_USERS.free.id],
      );
    });

    await seedStep('public_campaign_and_participation', async () => {
      await db.query(
        `insert into campaigns (
           id, slug, status, title, summary, host_name, host_kind, style_slug,
           platforms, deliverable, slots, applications_close_at, post_deadline_at, published_at, payout, audience
         ) values (
           $1, 'atlas-open-campaign', 'recruiting',
           '{"ko":"[아틀라스] 공개 릴스 캠페인","en":"[Atlas] Public Reels Campaign"}'::jsonb,
           '{"ko":"공개 모집 상태의 캠페인 상세·지원·제작 화면 확인용 로컬 샘플입니다.","en":"Local sample campaign for open detail, apply, and make routes."}'::jsonb,
           '[Local fixture] Sample brand', 'brand', 'neon-alley-dolly',
           '{instagram,tiktok}', 'reel', 10, now() + interval '14 days', now() + interval '28 days', now(),
           '{"model":"flat","flatCents":150000,"currency":"KRW","holdDays":7}'::jsonb, 'public'
         ) on conflict (id) do nothing`,
        [campaignId],
      );

      if (brandProjectId) {
        await db.query(
          'insert into campaign_collaboration_links (campaign_id, project_id, created_by) values ($1, $2, $3) on conflict do nothing',
          [campaignId, brandProjectId, FIXTURE_USERS.admin.id],
        );
      }
      if (contractId && prodTemplateId) {
        await db.query(
          'insert into campaign_productions (campaign_id, contract_id, template_id, updated_by) values ($1, $2, $3, $4) on conflict do nothing',
          [campaignId, contractId, prodTemplateId, FIXTURE_USERS.admin.id],
        );
      }

      await db.query(
        `insert into campaign_applications (
           id, campaign_id, creator_id, status, pitch, sns_url, follower_count, selected_at
         ) values
           ($1, $2, $3, 'selected', '[아틀라스] 선정 완료 크리에이터 참여 예시입니다.',
            'https://www.instagram.com/local.atlas.creator/', 6200, now()),
           ($4, $2, $5, 'selected', '[아틀라스] 브랜드 참여자 상세 검수용 크리에이터 예시입니다.',
            'https://www.instagram.com/local.atlas.brandview/', 9400, now())
         on conflict (id) do nothing`,
        [applicationId, campaignId, FIXTURE_USERS.free.id, brandApplicationId, FIXTURE_USERS.pro.id],
      );
    });

    if (brandOrgId && brandProjectId) {
      await seedStep('brand_studio_assets_and_review', async () => {
        await db.query(
          `insert into brand_studio_assets (
             id, organization_id, kind, role, name, mime, size_bytes, storage_key, status, created_by
           ) values (
             $1, $2, 'video', 'other', 'atlas-sample-cut.mp4', 'video/mp4', 1048576, 'atlas-sample-cut.mp4', 'ready', $3
           ) on conflict (id) do nothing`,
          [brandAssetId, brandOrgId, FIXTURE_USERS.admin.id],
        );

        await db.query(
          `insert into brand_studio_reviews (
             id, organization_id, project_id, asset_id, title, status, created_by, created_role
           ) values ($1, $2, $3, $4, '[아틀라스] 샘플 시안 리뷰', 'open', $5, 'studio')
           on conflict (id) do nothing`,
          [reviewId, brandOrgId, brandProjectId, brandAssetId, FIXTURE_USERS.admin.id],
        );
      });

      await seedStep('brand_storyboards', async () => {
        await db.query(
          `insert into brand_storyboards (id, organization_id, project_id, lineage_id, version, title, status, shared_at, shared_by, created_by, created_role)
           values ($1, $2, $3, 'ee000000-0000-4000-8000-000000000003', 1, '[아틀라스] 샘플 스토리보드', 'shared', now(), $4, $4, 'studio')
           on conflict (id) do nothing`,
          [storyboardId, brandOrgId, brandProjectId, FIXTURE_USERS.admin.id],
        );
      });

      await seedStep('brand_room_shares', async () => {
        const shareHash = createHash('sha256').update(ATLAS_SHARE_TOKEN, 'utf8').digest('hex');
        await db.query(
          `insert into brand_room_shares (
             id, token_hash, organization_id, project_id, kind, target_id, allow_comments, allow_download, expires_at, created_by, created_role
           ) values (
             'ee000000-0000-4000-8000-000000000004', $1, $2, $3, 'storyboard', $4, true, false, now() + interval '30 days', $5, 'studio'
           ) on conflict (id) do nothing`,
          [shareHash, brandOrgId, brandProjectId, storyboardId, FIXTURE_USERS.admin.id],
        );
      });

      await seedStep('brand_template_passes', async () => {
        await db.query(
          `insert into brand_template_passes (
             id, organization_id, project_id, code, title, style_slug, contract_title, contract_body, contract_version, status, created_by
           ) values (
             'ee000000-0000-4000-8000-000000000005', $1, $2, 'ATLASPASS01', '[아틀라스] 브랜드 템플릿 패스', 'neon-alley-dolly',
             '브랜드 캠페인 사용 동의', '아틀라스 로컬 화면 검수용 패스입니다.', 'v1', 'active', $3
           ) on conflict (id) do nothing`,
          [brandOrgId, brandProjectId, FIXTURE_USERS.admin.id],
        );
      });

      await seedStep('campaign_funding_payments', async () => {
        const caseId = 'cc000000-0000-4000-8000-0000000000f1';
        const quoteId = 'cc000000-0000-4000-8000-0000000000e3';
        const orderId = 'cc000000-0000-4000-8000-0000000000e4';
        await db.query(
          `insert into campaign_funding_cases (id, campaign_id, project_id, organization_id)
           values ($1, $2, $3, $4) on conflict (id) do nothing`,
          [caseId, campaignId, brandProjectId, brandOrgId],
        );
        await db.query(
          `insert into campaign_funding_quotes (
             id, case_id, revision, total_krw, tax_basis, terms_summary, terms_ref, valid_until, created_by, request_id
           ) values (
             $1, $2, 1, 3300000, 'included', '[아틀라스] 샘플 캠페인 예산 견적입니다.', 'atlas-terms-v1',
             '2099-01-01T00:00:00Z', $3, 'cc000000-0000-4000-8000-0000000000e1'
           ) on conflict (id) do nothing`,
          [quoteId, caseId, FIXTURE_USERS.admin.id],
        );
        await db.query(
          `insert into campaign_funding_payments (
             id, case_id, quote_id, environment, amount_krw, order_name, status, expires_at, created_by, request_id
           ) values (
             $1, $2, $3, 'test', 3300000, '[아틀라스] 캠페인 예치금', 'pending', '2099-01-01T00:00:00Z', $4,
             'cc000000-0000-4000-8000-0000000000e2'
           ) on conflict (id) do nothing`,
          [orderId, caseId, quoteId, FIXTURE_USERS.free.id],
        );
      });
    }

    await seedStep('supabase_roles_for_subscription_probe', async () => {
      await db.exec(`
        do $$ begin
          if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
          if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
          if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
        end $$;
        revoke all on table creator_subscriptions, creator_subscription_periods, creator_subscription_usage, creator_subscription_key_cleanup from public, anon, authenticated;
        grant select, insert, update on table creator_subscriptions, creator_subscription_periods, creator_subscription_usage, creator_subscription_key_cleanup to service_role;
      `);
    });

    await seedStep('creator_subscriptions', async () => {
      await db.query(
        `insert into creator_subscriptions (
           id, user_id, environment, plan_id, plan_version, amount_krw, monthly_units,
           consent_version, consent_at, image_only_ack_at, image_only_ack_version,
           locale, customer_key, status, expires_at
         ) values (
           'ff000000-0000-4000-8000-000000000001', $1, 'test', 'starter', 'v1', 19900, 20,
           'v1', now(), now(), 'v1', 'ko', 'atlas-cust-admin', 'awaiting_auth', '2099-01-01T00:00:00Z'
         ) on conflict (id) do nothing`,
        [FIXTURE_USERS.admin.id],
      );
    });

    await seedStep('user_credit_pack_orders', async () => {
      await db.query(
        `insert into user_credit_pack_orders (
           id, user_id, environment, pack_id, amount_krw, credits, customer_key, locale, status, expires_at
         ) values (
           'ff000000-0000-4000-8000-000000000002', $1, 'test', 'pack_1k', 11500, 1000, 'atlas-cust-free', 'ko', 'pending', now() + interval '3 days'
         ) on conflict (id) do nothing`,
        [FIXTURE_USERS.free.id],
      );
    });

    if (promptId) {
      await seedStep('billing_payments', async () => {
        await db.query(
          `insert into billing_payments (
             id, user_id, provider, environment, payment_type, amount_krw, status,
             template_id, template_slug, aspect, render_ref, input_key, input_mime,
             order_name, locale, expires_at
           ) values (
             'ff000000-0000-4000-8000-000000000003', $1, 'toss', 'test', 'NORMAL', 9900, 'pending',
             $2, 'neon-alley-dolly', '9:16', 'ff000000-0000-4000-8000-000000000004',
             'atlas-sample-input.jpg', 'image/jpeg', 'TWINGS 네온 골목 돌리', 'ko', now() + interval '3 days'
           ) on conflict (id) do nothing`,
          [FIXTURE_USERS.free.id, promptId],
        );
      });
    }

    const dumpBlob = await db.dumpDataDir('gzip');
    const outDbPath = join(os.tmpdir(), `twings-atlas-capture-db-${Date.now()}.tar.gz`);
    await writeFile(outDbPath, new Uint8Array(await dumpBlob.arrayBuffer()));
    return outDbPath;
  } finally {
    await db.close();
  }
}

async function resolveSeededTokens(snapshotPathArg?: string | null): Promise<Record<string, string>> {
  const tokens: Record<string, string> = {};
  if (BRAND_STORIES[0]?.slug) {
    tokens.storySlug = BRAND_STORIES[0].slug;
  }

  const snapshotPath = resolve(snapshotPathArg ?? process.env.PLAYBOOK_LOCAL_DB ?? DEFAULT_LOCAL_SNAPSHOT);
  if (!existsSync(snapshotPath)) return tokens;

  const bytes = await readFile(snapshotPath);
  const db = new PGlite({ loadDataDir: new Blob([new Uint8Array(bytes)]) });
  await db.waitReady;

  try {
    const promptId = await queryScalar(
      db,
      "select id from prompt_items where status = 'published' order by created_at asc limit 1",
    );
    if (promptId) tokens.promptId = promptId;

    const brandOrgId = await queryScalar(
      db,
      "select id from brand_organizations where name not ilike '%morphic%' order by created_at asc limit 1",
    );
    if (brandOrgId) tokens.brandOrgId = brandOrgId;

    const brandProjectId = await queryScalar(
      db,
      brandOrgId
        ? 'select id from brand_projects where organization_id = $1 order by created_at asc limit 1'
        : 'select id from brand_projects order by created_at asc limit 1',
      brandOrgId ? [brandOrgId] : [],
    );
    if (brandProjectId) tokens.brandProjectId = brandProjectId;

    const brandReportId = await queryScalar(
      db,
      brandProjectId
        ? 'select id from brand_reports where project_id = $1 order by created_at desc limit 1'
        : 'select id from brand_reports order by created_at desc limit 1',
      brandProjectId ? [brandProjectId] : [],
    );
    if (brandReportId) tokens.brandReportId = brandReportId;

    const campaignSlug =
      (await queryScalar(
        db,
        "select slug from campaigns where audience = 'public' order by created_at desc limit 1",
      )) ??
      (await queryScalar(db, 'select slug from campaigns order by created_at asc limit 1'));
    if (campaignSlug) tokens.campaignSlug = campaignSlug;

    const campaignId =
      (await queryScalar(
        db,
        "select id from campaigns where audience = 'public' order by created_at desc limit 1",
      )) ??
      (await queryScalar(db, 'select id from campaigns order by created_at asc limit 1'));
    if (campaignId) tokens.campaignId = campaignId;

    const applicationId =
      (await queryScalar(
        db,
        "select id from campaign_applications where creator_id = $1 order by created_at desc limit 1",
        [FIXTURE_USERS.free.id],
      )) ??
      (await queryScalar(db, 'select id from campaign_applications order by created_at asc limit 1'));
    if (applicationId) tokens.applicationId = applicationId;

    const brandApplicationId = await queryScalar(
      db,
      "select id from campaign_applications where creator_id <> $1 and status in ('selected', 'posted', 'verified', 'paid') order by created_at desc limit 1",
      [FIXTURE_USERS.free.id],
    );
    if (brandApplicationId) tokens.brandApplicationId = brandApplicationId;

    const usageCaseId = await queryScalar(
      db,
      'select id from brand_usage_cases order by created_at asc limit 1',
    );
    if (usageCaseId) tokens.usageCaseId = usageCaseId;

    const renderId = await queryScalar(
      db,
      `select id from render_jobs r
       where not exists (select 1 from brand_production_reservations b where b.render_id = r.id)
       order by created_at desc limit 1`,
    );
    if (renderId) tokens.renderId = renderId;

    const studioJobId =
      (await queryScalar(
        db,
        'select render_id from brand_production_reservations order by created_at desc limit 1',
      )) ??
      (await queryScalar(db, 'select id from brand_studio_jobs order by created_at desc limit 1'));
    if (studioJobId) tokens.studioJobId = studioJobId;

    const reviewId = await queryScalar(
      db,
      'select id from brand_studio_reviews order by created_at desc limit 1',
    );
    if (reviewId) tokens.reviewId = reviewId;

    const storyboardId = await queryScalar(
      db,
      'select id from brand_storyboards order by created_at desc limit 1',
    );
    if (storyboardId) tokens.storyboardId = storyboardId;

    const passCode = await queryScalar(
      db,
      'select code from brand_template_passes order by created_at desc limit 1',
    );
    if (passCode) tokens.passCode = passCode;

    const shareToken = await queryScalar(
      db,
      `select share_token from render_jobs r
       where r.share_token is not null
         and not exists (select 1 from brand_production_reservations b where b.render_id = r.id)
       order by created_at desc limit 1`,
    );
    if (shareToken) tokens.shareToken = shareToken;

    const postSlug = await queryScalar(
      db,
      "select slug from creator_posts where user_id = $1 and status = 'published' order by created_at desc limit 1",
      [FIXTURE_USERS.pro.id],
    );
    if (postSlug) tokens.postSlug = postSlug;

    const postId = await queryScalar(
      db,
      'select id from creator_posts where user_id = $1 order by created_at desc limit 1',
      [FIXTURE_USERS.free.id],
    );
    if (postId) tokens.postId = postId;

    const formatId = await queryScalar(
      db,
      'select id from platform_formats where user_id = $1 order by created_at desc limit 1',
      [FIXTURE_USERS.free.id],
    );
    if (formatId) tokens.formatId = formatId;

    const subId = await queryScalar(
      db,
      'select id from creator_subscriptions order by created_at desc limit 1',
    );
    if (subId) tokens.subId = subId;

    const packOrderId = await queryScalar(
      db,
      'select id from user_credit_pack_orders order by created_at desc limit 1',
    );
    if (packOrderId) tokens.packOrderId = packOrderId;

    const tossOrderId = await queryScalar(
      db,
      "select id from billing_payments where payment_type = 'NORMAL' order by created_at desc limit 1",
    );
    if (tossOrderId) tokens.tossOrderId = tossOrderId;

    const fundingOrderId = await queryScalar(
      db,
      'select id from campaign_funding_payments order by created_at desc limit 1',
    );
    if (fundingOrderId) tokens.fundingOrderId = fundingOrderId;
  } finally {
    await db.close();
  }

  return tokens;
}

function substituteTokens(samplePath: string, tokens: Record<string, string>): string {
  return samplePath.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => tokens[key] ?? match);
}

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void }
  >();
  private listeners = new Map<string, Set<(params: Record<string, unknown>) => void>>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          id?: number;
          result?: unknown;
          error?: { message?: string };
          method?: string;
          params?: Record<string, unknown>;
        };
        if (typeof msg.id === 'number') {
          const entry = this.pending.get(msg.id);
          if (!entry) return;
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(msg.error.message ?? 'CDP error'));
          else entry.resolve(msg.result);
        } else if (msg.method) {
          const handlers = this.listeners.get(msg.method);
          if (handlers) {
            for (const fn of handlers) fn(msg.params ?? {});
          }
        }
      } catch {
        // Ignore malformed CDP message
      }
    });
  }

  static async connect(url: string): Promise<CdpClient> {
    const ws = new WebSocket(url);
    await new Promise<void>((resolveOpen, rejectOpen) => {
      const timer = setTimeout(() => rejectOpen(new Error(`CDP connect timeout: ${url}`)), 10000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolveOpen();
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        rejectOpen(new Error(`CDP connect error: ${url}`));
      });
    });
    return new CdpClient(ws);
  }

  send<T = Record<string, unknown>>(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs = 60000,
  ): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolveCall, rejectCall) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectCall(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolveCall(value as T);
        },
        reject: (err) => {
          clearTimeout(timer);
          rejectCall(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method: string, handler: (params: Record<string, unknown>) => void): () => void {
    let set = this.listeners.get(method);
    if (!set) {
      set = new Set();
      this.listeners.set(method, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  close() {
    for (const [, entry] of this.pending) {
      entry.reject(new Error('CDP closed'));
    }
    this.pending.clear();
    try {
      this.ws.close();
    } catch {
      // Ignore close errors
    }
  }
}

async function launchBrowser(executablePath: string): Promise<{
  proc: ChildProcess;
  cdpPort: number;
  userDataDir: string;
  browserCdp: CdpClient;
}> {
  const cdpPort = await getFreePort();
  const userDataDir = mkdtempSync(join(os.tmpdir(), 'twings-atlas-chrome-'));
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-renderer-backgrounding',
    '--mute-audio',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1440,900',
    ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    'about:blank',
  ];

  const proc = spawn(executablePath, args, { stdio: 'ignore' });
  const deadline = Date.now() + 15000;
  let wsUrl: string | null = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
      if (res.ok) {
        const json = (await res.json()) as { webSocketDebuggerUrl?: string };
        if (json.webSocketDebuggerUrl) {
          wsUrl = json.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      // Waiting for CDP port
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!wsUrl) {
    killProcessTree(proc);
    rmSync(userDataDir, { recursive: true, force: true });
    throw new Error(`Failed to connect to CDP on port ${cdpPort}`);
  }
  const browserCdp = await CdpClient.connect(wsUrl);
  return { proc, cdpPort, userDataDir, browserCdp };
}

function killProcessTree(proc: ChildProcess | null | undefined) {
  if (!proc || !proc.pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // Ignore kill errors
  }
}

async function startLocalDevServer(
  port: number,
  devIdentity: string | null,
  ephemeralDbPath: string | null,
): Promise<ChildProcess> {
  const nextBin = createRequire(import.meta.url).resolve('next/dist/bin/next');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    [RUNTIME_MODE_ENV]: 'local',
    NEXT_PUBLIC_APP_URL: `http://localhost:${port}`,
    ...(ephemeralDbPath ? { PLAYBOOK_LOCAL_DB: ephemeralDbPath } : {}),
    BRAND_STUDIO_V2: 'on',
    BRAND_STUDIO_PROJECTS: 'on',
    BRAND_STUDIO_VIDEO_MODES: 'on',
    BRAND_STUDIO_EDIT_TO_WALL: 'on',
    BRAND_PROJECT_SPINE: 'on',
    BRAND_PROJECT_SPINE_ORGS: '*',
    BRAND_ROOMS: 'on',
    BRAND_ROOM_INVITES: 'on',
    BRAND_ROOM_NOTIFY: 'on',
    BRAND_SEND: 'on',
    BRAND_SEND_INVITE: 'on',
    BRAND_CAMPAIGN_OPS: 'on',
    BRAND_SOUND_STUDIO: 'on',
    BRAND_STUDIO_EDITOR_V2: 'on',
    BRAND_STUDIO_EDITOR_V2_ORGS: '*',
    BRAND_STUDIO_EDITOR_V2_CHAT: 'on',
    BRAND_STUDIO_EDITOR_V2_TRACKS: 'on',
    BRAND_NEWS: 'on',
    BRAND_BILLING_AUTO_ISSUE: 'on',
    BRAND_USAGE_PAYMENTS: 'on',
    BRAND_WORKSPACE_APPROVAL: 'on',
    CAMPAIGN_COLLABORATION_PUBLIC: 'on',
    CONTESTS_ADMIN: 'on',
    RENDER_PIPELINE_PUBLIC: 'on',
    TWINGS_SINGLE_PURCHASE: 'off',
    TWINGS_COUPLE_TEMPLATES: 'on',
    TWINGS_PET_TEMPLATES: 'on',
    TWINGS_MAKER_BLOG: 'on',
    TWINGS_CREATOR_APPLICATIONS: 'on',
    TWINGS_FORMAT_CREATORS: 'on',
    TWINGS_COMMUNITY: 'on',
    TWINGS_INFLUENCERS: 'on',
    FREESTYLE_STUDIO: 'on',
    FREESTYLE_CREDIT_PACKS: 'on',
    CREATOR_SUBSCRIPTION_PUBLIC: 'on',
    CREATOR_SUBSCRIPTION_QA: 'on',
    // Strictly test-mode placeholders used solely by local capture dev server when cloud keys are unset.
    TOSS_CLIENT_KEY: process.env.TOSS_CLIENT_KEY?.trim() || 'test_gck_atlas_local_capture',
    TOSS_SECRET_KEY: process.env.TOSS_SECRET_KEY?.trim() || 'test_gsk_atlas_local_capture',
    TOSS_BILLING_CLIENT_KEY:
      process.env.TOSS_BILLING_CLIENT_KEY?.trim() || 'test_ck_atlas_local_capture',
    TOSS_BILLING_SECRET_KEY:
      process.env.TOSS_BILLING_SECRET_KEY?.trim() || 'test_sk_atlas_local_capture',
    TOSS_BILLING_ENCRYPTION_KEY:
      process.env.TOSS_BILLING_ENCRYPTION_KEY?.trim() ||
      Buffer.alloc(32, 7).toString('base64'),
  };
  if (devIdentity) {
    env.PLAYBOOK_DEV_IDENTITY = devIdentity;
  } else {
    delete env.PLAYBOOK_DEV_IDENTITY;
  }

  const proc = spawn(process.execPath, [nextBin, 'dev', '-p', String(port)], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logs: string[] = [];
  proc.stdout?.on('data', (d) => logs.push(String(d)));
  proc.stderr?.on('data', (d) => logs.push(String(d)));

  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`next dev exited early (${proc.exitCode}):\n${logs.slice(-10).join('')}`);
    }
    try {
      const res = await fetch(`http://localhost:${port}/ko`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(20000),
      });
      if (res.status > 0 && res.status < 500) return proc;
    } catch {
      // Server booting
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  killProcessTree(proc);
  throw new Error(`Timed out waiting for local server on port ${port}`);
}

async function stopServer(proc: ChildProcess) {
  killProcessTree(proc);
  await new Promise((r) => setTimeout(r, 500));
}

async function waitForNetworkIdle(
  inflight: Set<string>,
  quietMs = 600,
  maxWaitMs = 5500,
): Promise<void> {
  const start = Date.now();
  let lastBusy = Date.now();
  while (Date.now() - start < maxWaitMs) {
    if (inflight.size > 0) {
      lastBusy = Date.now();
    } else if (Date.now() - lastBusy >= quietMs) {
      return;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
}

async function captureScreenViewport(
  browserCdp: CdpClient,
  cdpPort: number,
  url: string,
  viewport: ViewportChoice,
  outPath: string,
): Promise<
  | { ok: true; width: number; height: number; warning?: string }
  | { ok: false; reason: string }
> {
  const { targetId } = await browserCdp.send<{ targetId: string }>('Target.createTarget', {
    url: 'about:blank',
  });
  const pageCdp = await CdpClient.connect(`ws://127.0.0.1:${cdpPort}/devtools/page/${targetId}`);

  try {
    const cssWidth = viewport === 'desktop' ? 1440 : 390;
    const cssBaseHeight = viewport === 'desktop' ? 900 : 844;
    const scaleFactor = viewport === 'desktop' ? 1 : 2;
    const maxCaptureCssHeight = viewport === 'desktop' ? 2800 : 1900;

    await pageCdp.send('Page.enable');
    await pageCdp.send('Network.enable');
    await pageCdp.send('Runtime.enable');
    await pageCdp.send('Emulation.setDeviceMetricsOverride', {
      width: cssWidth,
      height: cssBaseHeight,
      deviceScaleFactor: scaleFactor,
      mobile: viewport === 'mobile',
    });

    let docStatus = 200;
    let mainFrameId: string | null = null;
    const inflight = new Set<string>();
    const trackedTypes = new Set(['Document', 'Script', 'Stylesheet', 'Fetch', 'XHR', 'Image', 'Font']);

    const unsubSend = pageCdp.on('Network.requestWillBeSent', (params) => {
      const reqId = typeof params.requestId === 'string' ? params.requestId : null;
      const type = typeof params.type === 'string' ? params.type : '';
      const req = params.request as { url?: string } | undefined;
      if (reqId && trackedTypes.has(type) && !req?.url?.includes('webpack-hmr')) {
        inflight.add(reqId);
      }
    });
    const unsubFinish = pageCdp.on('Network.loadingFinished', (params) => {
      if (typeof params.requestId === 'string') inflight.delete(params.requestId);
    });
    const unsubFail = pageCdp.on('Network.loadingFailed', (params) => {
      if (typeof params.requestId === 'string') inflight.delete(params.requestId);
    });
    const unsubReq = pageCdp.on('Network.responseReceived', (params) => {
      if (params.type === 'Document') {
        const frameId = typeof params.frameId === 'string' ? params.frameId : null;
        if (!mainFrameId || frameId === mainFrameId) {
          const resp = params.response as { status?: number } | undefined;
          if (typeof resp?.status === 'number') docStatus = resp.status;
        }
      }
    });

    let loadResolve: (() => void) | null = null;
    const loadPromise = new Promise<void>((res) => {
      loadResolve = res;
    });
    const unsubLoad = pageCdp.on('Page.loadEventFired', () => {
      loadResolve?.();
    });

    const nav = await pageCdp.send<{ frameId?: string; errorText?: string }>(
      'Page.navigate',
      { url },
      90000,
    );
    mainFrameId = nav.frameId ?? null;
    if (nav.errorText) {
      unsubSend();
      unsubFinish();
      unsubFail();
      unsubReq();
      unsubLoad();
      return { ok: false, reason: nav.errorText };
    }

    await Promise.race([
      loadPromise,
      new Promise<void>((res) => setTimeout(res, 15000)),
    ]);

    await waitForNetworkIdle(inflight, 600, 5500);
    unsubSend();
    unsubFinish();
    unsubFail();
    unsubReq();
    unsubLoad();

    if (docStatus >= 400) {
      return { ok: false, reason: `http-${docStatus}` };
    }

    // Wait for fonts & skeleton shimmer clear, open #make dialog if requested, trigger lazy images, then measure full height.
    const settleEval = await pageCdp.send<{ result?: { value?: { scrollHeight: number; warning?: string } } }>(
      'Runtime.evaluate',
      {
        awaitPromise: true,
        returnByValue: true,
        expression: `(async () => {
          try { await document.fonts.ready; } catch {}
          const busySel = '[aria-busy="true"], [data-loading="true"], .animate-pulse';
          const deadline = Date.now() + 2500;
          while (Date.now() < deadline && document.querySelectorAll(busySel).length > 0) {
            await new Promise((r) => setTimeout(r, 150));
          }
          if (window.location.hash === '#make') {
            const isOpen = () => Boolean(document.querySelector('dialog[open], [role="dialog"]'));
            const modalDeadline = Date.now() + 3500;
            let clicked = false;
            while (Date.now() < modalDeadline && !isOpen()) {
              if (!clicked && Date.now() > modalDeadline - 2900) {
                clicked = true;
                const trigger = document.querySelector('a[href="#make"], [data-make-cta]');
                if (trigger instanceof HTMLElement) trigger.click();
              }
              await new Promise((r) => setTimeout(r, 150));
            }
          }
          const modalOpen = Boolean(document.querySelector('dialog[open], [role="dialog"]'));
          if (!modalOpen) {
            const fullH = Math.max(
              document.documentElement?.scrollHeight || 0,
              document.body?.scrollHeight || 0,
            );
            for (let y = 600; y <= fullH; y += 600) {
              window.scrollTo(0, y);
              await new Promise((r) => setTimeout(r, 90));
            }
            await new Promise((r) => setTimeout(r, 450));
            window.scrollTo(0, 0);
            await new Promise((r) => setTimeout(r, 300));
          } else {
            await new Promise((r) => setTimeout(r, 250));
          }
          const sh = modalOpen
            ? window.innerHeight
            : Math.max(
                document.documentElement?.scrollHeight || 0,
                document.body?.scrollHeight || 0,
              );
          const text = (document.body?.innerText || '').slice(0, 2000);
          let warning;
          if (text.includes('이 워크스페이스에 접근할 수 없습니다')) {
            warning = 'workspace-access-denied-or-closed-flag';
          } else if (text.includes('페이지를 찾을 수 없습니다')) {
            warning = 'not-found-page-rendered';
          }
          return { scrollHeight: sh, warning };
        })()`,
      },
      25000,
    );

    const measuredHeight = settleEval.result?.value?.scrollHeight ?? cssBaseHeight;
    const captureCssHeight = Math.max(cssBaseHeight, Math.min(maxCaptureCssHeight, measuredHeight));

    const shot = await pageCdp.send<{ data: string }>('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: {
        x: 0,
        y: 0,
        width: cssWidth,
        height: captureCssHeight,
        scale: 1,
      },
    });
    const pngBuffer = Buffer.from(shot.data, 'base64');
    const meta = await sharp(pngBuffer).metadata();
    await sharp(pngBuffer).webp({ lossless: true, effort: 4 }).toFile(outPath);

    return {
      ok: true,
      width: meta.width ?? cssWidth * scaleFactor,
      height: meta.height ?? captureCssHeight * scaleFactor,
      warning: settleEval.result?.value?.warning,
    };
  } finally {
    pageCdp.close();
    await browserCdp.send('Target.closeTarget', { targetId }).catch(() => {});
  }
}

async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>) {
  let index = 0;
  async function next() {
    while (index < items.length) {
      const current = items[index++];
      if (current !== undefined) await worker(current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const isFilteredRun = Boolean(opts.screenIds || opts.surface !== 'all' || opts.role !== 'all');
  mkdirSync(SHOTS_DIR, { recursive: true });
  await mkdir(SHOTS_DIR, { recursive: true });

  const ephemeralDbPath = opts.baseUrl ? null : await prepareCaptureDatabase();
  if (ephemeralDbPath) {
    rmSync(resolve('.next/cache/fetch-cache'), { recursive: true, force: true });
  }
  let activeServer: ChildProcess | null = null;
  let browser: Awaited<ReturnType<typeof launchBrowser>> | null = null;

  try {
    const tokens = await resolveSeededTokens(ephemeralDbPath);
    const resolvedSamplePaths: Record<string, string> = {};
    const skipped: Array<{ id: string; reason: string }> = [];
    const targets: Array<{ entry: ScreenAtlasEntry; path: string }> = [];
    const consideredIds: string[] = [];

    for (const entry of ALL_ATLAS_CAPTURE_SCREENS) {
      if (opts.surface !== 'all' && entry.surface !== opts.surface) continue;
      if (opts.role !== 'all' && entry.authRole !== opts.role) continue;
      if (opts.screenIds && !opts.screenIds.has(entry.id)) continue;

      consideredIds.push(entry.id);
      const entryTokens =
        entry.id === 'brand-project-participant-detail' && tokens.brandApplicationId
          ? { ...tokens, applicationId: tokens.brandApplicationId }
          : tokens;
      const resolved = substituteTokens(entry.samplePath, entryTokens);
      if (resolved.includes('{')) {
        skipped.push({ id: entry.id, reason: `unresolved-dynamic-id:${resolved}` });
        continue;
      }
      resolvedSamplePaths[entry.id] = resolved;
      targets.push({ entry, path: resolved });
    }

    const viewports: ViewportChoice[] =
      opts.viewport === 'both' ? ['desktop', 'mobile'] : [opts.viewport];

    const chromePath = findBrowserExecutable();
    browser = await launchBrowser(chromePath);
    const capturedShots = new Set<string>();
    const existingSamplePaths: Record<string, string> = {};
    const shotDimensions: Record<string, { width: number; height: number }> = {};
    const captureWarnings: Record<string, string> = {};
    const priorSkipped = new Map<string, string>();

    if (isFilteredRun) {
      try {
        const existingRaw = await readFile(MANIFEST_PATH, 'utf8');
        const existing = JSON.parse(existingRaw) as {
          shots?: string[];
          resolvedSamplePaths?: Record<string, string>;
          shotDimensions?: Record<string, { width: number; height: number }>;
          captureWarnings?: Record<string, string>;
          skipped?: Array<{ id: string; reason: string }>;
        };
        for (const s of existing.shots ?? []) {
          if (existsSync(join(SHOTS_DIR, s))) capturedShots.add(s);
        }
        if (existing.resolvedSamplePaths) Object.assign(existingSamplePaths, existing.resolvedSamplePaths);
        if (existing.shotDimensions) Object.assign(shotDimensions, existing.shotDimensions);
        if (existing.captureWarnings) Object.assign(captureWarnings, existing.captureWarnings);
        for (const item of existing.skipped ?? []) {
          priorSkipped.set(item.id, item.reason);
        }
      } catch {
        // Fresh manifest
      }
    }

    for (const id of consideredIds) {
      priorSkipped.delete(id);
      priorSkipped.delete(`${id}:desktop`);
      priorSkipped.delete(`${id}:mobile`);
    }

    const passes: Array<{
      label: string;
      devIdentity: string | null;
      items: Array<{ entry: ScreenAtlasEntry; path: string }>;
    }> = opts.baseUrl
      ? [{ label: 'external', devIdentity: null, items: targets }]
      : [
          {
            label: 'anon',
            devIdentity: null,
            items: targets.filter((t) => t.entry.authRole === 'anon'),
          },
          {
            label: 'member-brand',
            devIdentity: FIXTURE_USERS.free.id,
            items: targets.filter(
              (t) =>
                (t.entry.authRole === 'member' || t.entry.authRole === 'brand') &&
                t.entry.id !== 'app-billing-subscription-status',
            ),
          },
          {
            label: 'admin',
            devIdentity: FIXTURE_USERS.admin.id,
            items: targets.filter(
              (t) =>
                t.entry.authRole === 'admin' || t.entry.id === 'app-billing-subscription-status',
            ),
          },
        ].filter((p) => p.items.length > 0);

    for (const pass of passes) {
      let baseUrl = opts.baseUrl;
      if (!baseUrl) {
        const port = await getFreePort();
        console.log(
          `\n[atlas:capture] Starting ${pass.label} server on http://localhost:${port} (${pass.items.length} screens)...`,
        );
        activeServer = await startLocalDevServer(port, pass.devIdentity, ephemeralDbPath);
        baseUrl = `http://localhost:${port}`;
      }

      const jobs = pass.items.flatMap((item) =>
        viewports.map((vp) => ({ ...item, viewport: vp })),
      );

      await runPool(jobs, opts.concurrency, async (job) => {
        const filename = `${job.entry.id}-${job.viewport}.webp`;
        const outPath = join(SHOTS_DIR, filename);
        const result = await captureScreenViewport(
          browser!.browserCdp,
          browser!.cdpPort,
          `${baseUrl}${job.path}`,
          job.viewport,
          outPath,
        );
        if (result.ok) {
          capturedShots.add(filename);
          shotDimensions[filename] = { width: result.width, height: result.height };
          priorSkipped.delete(`${job.entry.id}:${job.viewport}`);
          if (result.warning) {
            captureWarnings[job.entry.id] = result.warning;
            console.log(
              `  WARN ${filename}  (${job.path}) ${result.width}x${result.height} — ${result.warning}`,
            );
          } else {
            delete captureWarnings[job.entry.id];
            console.log(`  OK   ${filename}  (${job.path}) ${result.width}x${result.height}`);
          }
        } else {
          capturedShots.delete(filename);
          delete shotDimensions[filename];
          priorSkipped.delete(`${job.entry.id}:${job.viewport}`);
          skipped.push({ id: `${job.entry.id}:${job.viewport}`, reason: result.reason });
          console.log(`  SKIP ${filename}  (${job.path}) — ${result.reason}`);
        }
      });

      if (activeServer) {
        await stopServer(activeServer);
        activeServer = null;
      }
    }

    const mergedSkippedMap = new Map<string, string>(priorSkipped);
    for (const item of skipped) {
      mergedSkippedMap.set(item.id, item.reason);
    }
    const mergedSkipped = [...mergedSkippedMap.entries()].map(([id, reason]) => ({ id, reason }));

    const manifest = {
      capturedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      shots: [...capturedShots].sort(),
      resolvedSamplePaths: { ...existingSamplePaths, ...resolvedSamplePaths },
      shotDimensions,
      captureWarnings,
      skipped: mergedSkipped,
    };
    await writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
    console.log(
      `\n[atlas:capture] Done: ${manifest.shots.length} lossless WebP shots saved, ${mergedSkipped.length} skipped. Manifest: ${MANIFEST_PATH}`,
    );
  } finally {
    if (activeServer) await stopServer(activeServer);
    if (browser) {
      browser.browserCdp.close();
      killProcessTree(browser.proc);
      await new Promise((r) => setTimeout(r, 300));
      try {
        rmSync(browser.userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
        // Windows Chrome Crashpad locks occasionally linger briefly in %TEMP%
      }
    }
    if (ephemeralDbPath) {
      try {
        rmSync(ephemeralDbPath, { force: true });
      } catch {
        // Ignore temp DB cleanup error
      }
    }
  }
}

main().catch((err) => {
  console.error('[atlas:capture] FAILED:', err);
  process.exitCode = 1;
});
