import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { readBoundedBody } from '@/lib/creator-subscriptions/http';
import { PlatformError } from '@/lib/creator-platform/contract';
import { getSqlRunner } from '@/lib/db/connect';
import { creativeGate } from '@/lib/makers/access';
import { assistMakerBlogPost, enforceMakerAiRateLimit } from '@/lib/makers/format-ai';
import { MakerPostCopilotRequestSchema } from '@/lib/makers/post-ai-contract';
import { listMakerWorks } from '@/lib/makers/works';
import { makerBlogOpen } from '@/lib/posts/flag';
import { loadMakerPublishedCards } from '@/lib/prompts/catalog';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: HEADERS });

const STATUS: Record<string, number> = {
  sign_in_required: 401,
  forbidden: 403,
  not_open: 404,
  rate_limited: 429,
  too_large: 413,
  invalid: 400,
  unavailable: 503,
};

export async function POST(request: Request) {
  if (!makerBlogOpen()) return json({ ok: false, code: 'not_open' }, 404);
  if (!isSameOrigin(request)) return json({ ok: false, code: 'forbidden' }, 403);

  const viewer = await getViewer();
  if (!viewer.userId) return json({ ok: false, code: 'sign_in_required' }, 401);

  const bytes = await readBoundedBody(request, 64_000);
  if (!bytes) return json({ ok: false, code: 'too_large' }, 413);

  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return json({ ok: false, code: 'invalid' }, 400);
  }

  const parsed = MakerPostCopilotRequestSchema.safeParse(raw);
  if (!parsed.success) return json({ ok: false, code: 'invalid' }, 400);

  try {
    const sql = await getSqlRunner();
    if (!sql) return json({ ok: false, code: 'unavailable' }, 503);

    const gate = await creativeGate(sql, viewer.userId);
    if (!gate.ok) return json({ ok: false, code: gate.code }, STATUS[gate.code] ?? 403);

    const allowed = await enforceMakerAiRateLimit(sql, gate.userId);
    if (!allowed) return json({ ok: false, code: 'rate_limited' }, 429);

    const [works, ownCards, catalog] = await Promise.all([
      listMakerWorks(sql, gate.userId),
      loadMakerPublishedCards(sql, gate.userId).catch(() => []),
      getPromptCatalog(),
    ]);

    const allowedWorkIds = new Set(works.map((work) => work.id));
    const allowedTemplateSlugs = new Set<string>([
      ...ownCards.map((card) => card.slug),
      ...catalog.video.map((card) => card.slug),
      ...catalog.image.map((card) => card.slug),
    ]);

    const workMap = new Map(
      works.map((work) => [
        work.id,
        {
          id: work.id,
          kind: work.kind,
          label: (work.title?.trim() || work.caption?.trim() || `${work.kind} · ${work.id}`).slice(0, 120),
        },
      ]),
    );
    const serverWorks = [...workMap.values()].slice(0, 40);

    const templateEntries = [
      ...ownCards.map((card) => ({
        slug: card.slug,
        title: (parsed.data.locale === 'ko' ? card.titleKo ?? card.title : card.title).slice(0, 120),
      })),
      ...catalog.video.map((card) => ({
        slug: card.slug,
        title: (parsed.data.locale === 'ko' ? card.titleKo ?? card.title : card.title).slice(0, 120),
      })),
      ...catalog.image.map((card) => ({
        slug: card.slug,
        title: (parsed.data.locale === 'ko' ? card.titleKo ?? card.title : card.title).slice(0, 120),
      })),
    ];
    const dedupTemplates = [...new Map(templateEntries.map((item) => [item.slug, item])).values()].slice(0, 40);

    const result = await assistMakerBlogPost(
      {
        ...parsed.data,
        works: serverWorks,
        templates: dedupTemplates,
      },
      { allowedWorkIds, allowedTemplateSlugs },
    );

    if (!result.ok) {
      return json({ ok: false, code: result.code }, 200);
    }
    return json({ ok: true, reply: result.reply });
  } catch (error) {
    if (error instanceof PlatformError) return json({ ok: false, code: error.code }, STATUS[error.code] ?? 409);
    return json({ ok: false, code: 'unavailable' }, 503);
  }
}
