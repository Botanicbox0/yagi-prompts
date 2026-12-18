import { getViewer } from '@/lib/auth/viewer';
import { getTossGateway } from '@/lib/billing/toss-gateway';
import { getSqlRunner } from '@/lib/db/connect';
import { loadFreestyleBootstrap } from '@/lib/freestyle/bootstrap';
import {
  FREESTYLE_CREDIT_PACKS,
  FREESTYLE_CREDIT_PACK_MAX_UNITS,
  FREESTYLE_CREDIT_PACK_MIN_UNITS,
  FREESTYLE_CREDIT_PACK_UNIT_CREDITS,
  FREESTYLE_CREDIT_PACK_UNIT_KRW,
} from '@/lib/freestyle/credit-packs';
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

export const dynamic = 'force-dynamic';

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
  const packConfig = {
    unitCredits: FREESTYLE_CREDIT_PACK_UNIT_CREDITS,
    unitAmountKrw: FREESTYLE_CREDIT_PACK_UNIT_KRW,
    minUnits: FREESTYLE_CREDIT_PACK_MIN_UNITS,
    maxUnits: FREESTYLE_CREDIT_PACK_MAX_UNITS,
  };

  if (!viewer.userId || !sql) {
    const preset =
      requestedPreset && sql
        ? await loadPublicFreestylePreset(sql, requestedPreset, viewer.userId, createFreestyleMediaStore()).catch(
            () => null,
          )
        : null;
    return freestyleJson({
      ok: true,
      signedIn: false,
      open: true,
      creditPacksOpen,
      packs: FREESTYLE_CREDIT_PACKS,
      packConfig,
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

  const data = await loadFreestyleBootstrap(
    { sql, gatewayKind: getTossGateway()?.kind ?? null },
    viewer.userId,
    {
      presetSlug: requestedPreset,
      sessionId: searchParams.get('project') ?? searchParams.get('sessionId'),
      fromRenderId: searchParams.get('fromRender'),
    },
  );

  return freestyleJson({
    ok: true,
    signedIn: true,
    open: true,
    creditPacksOpen,
    packs: FREESTYLE_CREDIT_PACKS,
    packConfig,
    models,
    ...data,
  });
}
