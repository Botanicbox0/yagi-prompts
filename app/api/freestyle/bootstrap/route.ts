import { getViewer } from '@/lib/auth/viewer';
import { getTossGateway } from '@/lib/billing/toss-gateway';
import { getSqlRunner } from '@/lib/db/connect';
import { currentSelfie } from '@/lib/identity/selfie-service';
import { petLibrary, petSchemaReady } from '@/lib/identity/pet-service';
import {
  FREESTYLE_CREDIT_PACKS,
  FREESTYLE_CREDIT_PACK_MAX_UNITS,
  FREESTYLE_CREDIT_PACK_MIN_UNITS,
  FREESTYLE_CREDIT_PACK_UNIT_CREDITS,
  FREESTYLE_CREDIT_PACK_UNIT_KRW,
} from '@/lib/freestyle/credit-packs';
import {
  freestyleBillingEnvironment,
  getFreestyleCreditBalance,
} from '@/lib/freestyle/credits';
import { freestyleCreditPacksOpen, freestyleStudioOpen } from '@/lib/freestyle/flags';
import { freestyleJson } from '@/lib/freestyle/http';
import { createFreestyleMediaStore } from '@/lib/freestyle/media';
import { loadPublicFreestylePreset } from '@/lib/freestyle/presets';
import {
  FREESTYLE_MODEL_EXPLANATIONS,
  FREESTYLE_VIDEO_MODEL_ID,
  freestyleImageModels,
  freestyleVideoModel,
  freestyleVideoModels,
  happyWanPersonRefEnabled,
} from '@/lib/freestyle/models';
import {
  listFreestyleSessions,
  loadFreestyleSession,
  resolveFreestyleFromRender,
} from '@/lib/freestyle/runner';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  if (!freestyleStudioOpen()) {
    return freestyleJson({ ok: false, code: 'not_found' }, 404);
  }

  const imageModels = freestyleImageModels().map((m) => ({
    id: m.id,
    label: m.label,
    aspects: m.aspects,
    resolutions: m.resolutions,
    maxReferences: m.maxReferences,
    explanation: FREESTYLE_MODEL_EXPLANATIONS[m.id] ?? null,
  }));
  const videoSpec = freestyleVideoModel();
  const personRefAllowed = happyWanPersonRefEnabled();
  const videoModels = freestyleVideoModels().map((m) => ({
    ...m,
    personRefAllowed: m.requiresPersonRefFlag ? personRefAllowed : true,
    explanation: FREESTYLE_MODEL_EXPLANATIONS[m.id] ?? null,
  }));
  const models = {
    image: imageModels,
    video: {
      id: FREESTYLE_VIDEO_MODEL_ID,
      label: videoSpec.label,
      aspects: videoSpec.aspects,
      resolutions: videoSpec.resolutions,
      minSeconds: videoSpec.minSeconds,
      maxSeconds: videoSpec.maxSeconds,
      defaultSeconds: videoSpec.defaultSeconds,
      explanation: FREESTYLE_MODEL_EXPLANATIONS[FREESTYLE_VIDEO_MODEL_ID] ?? null,
    },
    videoModels,
  };
  const creditPacksOpen = freestyleCreditPacksOpen();

  const { searchParams } = new URL(request.url);
  const requestedPreset = searchParams.get('preset')?.trim() || null;

  const [viewer, sql] = await Promise.all([getViewer(), getSqlRunner()]);
  const preset =
    requestedPreset && sql
      ? await loadPublicFreestylePreset(sql, requestedPreset, viewer.userId, createFreestyleMediaStore()).catch(
          () => null,
        )
      : null;

  if (!viewer.userId || !sql) {
    return freestyleJson({
      ok: true,
      signedIn: false,
      open: true,
      creditPacksOpen,
      packs: FREESTYLE_CREDIT_PACKS,
      packConfig: {
        unitCredits: FREESTYLE_CREDIT_PACK_UNIT_CREDITS,
        unitAmountKrw: FREESTYLE_CREDIT_PACK_UNIT_KRW,
        minUnits: FREESTYLE_CREDIT_PACK_MIN_UNITS,
        maxUnits: FREESTYLE_CREDIT_PACK_MAX_UNITS,
      },
      models,
      balance: null,
      hasSavedSelfie: false,
      savedPets: [],
      publishedTemplates: [],
      sessions: [],
      activeSession: null,
      fromRender: null,
      preset,
    });
  }

  const userId = viewer.userId;
  const gateway = getTossGateway();
  const env = freestyleBillingEnvironment(gateway?.kind ?? null);
  const requestedSessionId = searchParams.get('project') ?? searchParams.get('sessionId');
  const requestedFromRenderId = searchParams.get('fromRender');

  const fromRenderResolved =
    requestedFromRenderId && UUID_RE.test(requestedFromRenderId)
      ? await resolveFreestyleFromRender(
          { sql, gatewayKind: gateway?.kind ?? null },
          userId,
          requestedFromRenderId,
        )
      : { status: 'not_found' as const, sessionId: null, run: null };

  const [balance, selfie, savedPets, sessions, templateRows] = await Promise.all([
    getFreestyleCreditBalance(sql, userId, env),
    currentSelfie(sql, userId),
    petSchemaReady(sql)
      .then((ready) => (ready ? petLibrary(sql, userId).then((lib) => lib.items) : []))
      .catch(() => []),
    listFreestyleSessions(sql, userId),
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
        [viewer.userId],
      )
      .then((res) => res.rows)
      .catch(() => []),
  ]);

  const targetSessionId =
    requestedSessionId && UUID_RE.test(requestedSessionId)
      ? requestedSessionId
      : preset
        ? null
        : fromRenderResolved.sessionId ?? sessions[0]?.id ?? null;

  const activeSession = targetSessionId
    ? await loadFreestyleSession({ sql, gatewayKind: gateway?.kind ?? null }, viewer.userId, targetSessionId)
    : null;

  return freestyleJson({
    ok: true,
    signedIn: true,
    open: true,
    creditPacksOpen,
    packs: FREESTYLE_CREDIT_PACKS,
    packConfig: {
      unitCredits: FREESTYLE_CREDIT_PACK_UNIT_CREDITS,
      unitAmountKrw: FREESTYLE_CREDIT_PACK_UNIT_KRW,
      minUnits: FREESTYLE_CREDIT_PACK_MIN_UNITS,
      maxUnits: FREESTYLE_CREDIT_PACK_MAX_UNITS,
    },
    models,
    balance,
    hasSavedSelfie: Boolean(selfie),
    savedPets,
    publishedTemplates: templateRows,
    sessions,
    activeSession,
    preset,
    fromRender:
      requestedFromRenderId && fromRenderResolved.run
        ? {
            status: fromRenderResolved.status,
            run: fromRenderResolved.run,
          }
        : requestedFromRenderId
          ? { status: 'not_found', run: null }
          : null,
  });
}
