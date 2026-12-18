import 'server-only';
import type { StudioMediaStore } from '@/lib/brand-studio/media-store';
import { currentSelfie } from '@/lib/identity/selfie-service';
import { petLibrary, petSchemaReady } from '@/lib/identity/pet-service';
import { freestyleBillingEnvironment, getFreestyleCreditBalance } from './credits';
import { createFreestyleMediaStore } from './media';
import { loadPublicFreestylePreset } from './presets';
import {
  listFreestyleSessions,
  loadFreestyleSession,
  resolveFreestyleFromRender,
  type FreestyleDeps,
} from './runner';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FreestyleBootstrapParams {
  /** `?preset=` - a published preset (or the viewer's own draft) to open the studio on. */
  presetSlug: string | null;
  /** `?project=` / `?sessionId=` - the project to open; anything that is not a uuid is ignored. */
  sessionId: string | null;
  /** `?fromRender=` - a run to continue from; anything that is not a uuid reads as not found. */
  fromRenderId: string | null;
}

/**
 * Everything the signed-in studio needs for its first paint, read together.
 *
 * These used to run as four phases, each waiting for the last: the preset, then the run to continue
 * from, then a batch of five, then the project. Only one of them depends on another - with no project
 * named, the project to open is the first of the list (or the one the `fromRender` run belongs to) -
 * so that pair stays in sequence and everything else, including the preset, runs beside it.
 * `tests/freestyle/query-budget.test.ts` holds the statement count.
 */
export async function loadFreestyleBootstrap(
  deps: FreestyleDeps,
  userId: string,
  params: FreestyleBootstrapParams,
) {
  const { sql } = deps;
  const media: StudioMediaStore = deps.media ?? createFreestyleMediaStore();
  const environment = freestyleBillingEnvironment(deps.gatewayKind ?? null, deps.env);
  const explicitSessionId = params.sessionId && UUID_RE.test(params.sessionId) ? params.sessionId : null;

  const presetLoad = params.presetSlug
    ? loadPublicFreestylePreset(sql, params.presetSlug, userId, media).catch(() => null)
    : Promise.resolve(null);
  const fromRenderLoad =
    params.fromRenderId && UUID_RE.test(params.fromRenderId)
      ? resolveFreestyleFromRender(deps, userId, params.fromRenderId)
      : Promise.resolve({ status: 'not_found' as const, sessionId: null, run: null });
  const sessionsLoad = listFreestyleSessions(sql, userId, media);

  // A named project needs nothing else. Otherwise a preset opens on a blank project, and failing
  // that the studio opens the project of the run being continued, or the most recent one.
  const activeSessionLoad = explicitSessionId
    ? loadFreestyleSession(deps, userId, explicitSessionId)
    : Promise.all([presetLoad, fromRenderLoad, sessionsLoad]).then(([preset, fromRender, sessions]) => {
        const target = preset ? null : (fromRender.sessionId ?? sessions[0]?.id ?? null);
        return target ? loadFreestyleSession(deps, userId, target) : null;
      });

  const [balance, selfie, savedPets, publishedTemplates, sessions, preset, fromRender, activeSession] =
    await Promise.all([
      getFreestyleCreditBalance(sql, userId, environment),
      currentSelfie(sql, userId),
      petSchemaReady(sql)
        .then((ready) => (ready ? petLibrary(sql, userId).then((library) => library.items) : []))
        .catch(() => []),
      sql
        .query<{ slug: string; title: string; titleKo: string | null }>(
          `select p.slug, p.title, p.title_ko as "titleKo"
             from prompt_items p
            where p.status = 'published'
              and p.audience = 'public'
              and (
                p.author_id = $1::uuid
                or exists (
                  select 1 from platform_formats f
                   where f.template_id = p.id and f.user_id = $1::uuid and f.status = 'accepted'
                )
              )
            order by p.published_at desc nulls last
            limit 40`,
          [userId],
        )
        .then((res) => res.rows)
        .catch(() => []),
      sessionsLoad,
      presetLoad,
      fromRenderLoad,
      activeSessionLoad,
    ]);

  return {
    balance,
    hasSavedSelfie: Boolean(selfie),
    savedPets,
    publishedTemplates,
    sessions,
    activeSession,
    preset,
    fromRender: params.fromRenderId
      ? fromRender.run
        ? { status: fromRender.status, run: fromRender.run }
        : { status: 'not_found' as const, run: null }
      : null,
  };
}
