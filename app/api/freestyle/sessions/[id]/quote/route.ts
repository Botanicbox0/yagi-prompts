import { getTossGateway } from '@/lib/billing/toss-gateway';
import { currentSelfie } from '@/lib/identity/selfie-service';
import {
  StudioQuoteRequestSchema,
  buildStudioA2UiSurface,
  validateOwnedAssetIds,
} from '@/lib/a2ui/studio-catalog';
import {
  freestyleBillingEnvironment,
  getFreestyleCreditBalance,
} from '@/lib/freestyle/credits';
import { freestyleErrorStatus, freestyleJson, requireFreestyleRoute } from '@/lib/freestyle/http';
import { happyWanPersonRefEnabled } from '@/lib/freestyle/models';
import { loadFreestyleSession } from '@/lib/freestyle/runner';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  const auth = await requireFreestyleRoute(request, { requireSameOrigin: true });
  if (!auth.ok) return auth.response;

  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  const parsed = StudioQuoteRequestSchema.safeParse(body);
  if (!parsed.success) {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  const session = await loadFreestyleSession(auth.deps, auth.viewer.userId, id);
  if (!session) {
    return freestyleJson({ ok: false, code: 'not_found' }, freestyleErrorStatus('not_found'));
  }

  const ownedCheck = validateOwnedAssetIds(parsed.data.assetIds, session.assets);
  if (!ownedCheck.ok) {
    return freestyleJson({ ok: false, code: 'invalid' }, 400);
  }

  let explicitVideoCredits: number | undefined;
  let effectiveDurationSeconds = parsed.data.durationSeconds;
  let effectiveVideoResolution = parsed.data.videoResolution;
  if (parsed.data.mode === 'finalize') {
    const sourceRun = parsed.data.sourceRunId
      ? session.runs.find((r) => r.id === parsed.data.sourceRunId) ?? null
      : null;
    if (!sourceRun || sourceRun.status !== 'succeeded' || sourceRun.medium !== 'video') {
      return freestyleJson({ ok: false, code: 'not_found' }, freestyleErrorStatus('not_found'));
    }
    if (sourceRun.modelId === 'happywan' || !sourceRun.canFinalize1080 || !sourceRun.finalizeCredits) {
      return freestyleJson({ ok: false, code: 'invalid' }, 400);
    }
    explicitVideoCredits = sourceRun.finalizeCredits;
    effectiveDurationSeconds = sourceRun.durationSeconds ?? 5;
    effectiveVideoResolution = '1080p';
  }

  const latestDirectorPlan =
    [...session.messages]
      .reverse()
      .find((m) => m.role === 'assistant' && m.directorPlan)?.directorPlan ?? null;

  const gateway = getTossGateway();
  const envKind = freestyleBillingEnvironment(gateway?.kind ?? null);
  const [balance, selfie] = await Promise.all([
    getFreestyleCreditBalance(auth.sql, auth.viewer.userId, envKind),
    currentSelfie(auth.sql, auth.viewer.userId),
  ]);

  const surface = buildStudioA2UiSurface({
    savedSelfieAvailable: Boolean(selfie),
    assets: ownedCheck.assets,
    settings: session.settings,
    balance,
    medium: parsed.data.medium,
    note: parsed.data.note,
    prompt: parsed.data.prompt,
    fashionMode: parsed.data.fashionMode,
    mode: parsed.data.mode,
    modelId: parsed.data.modelId,
    preferredAutoImageModel: latestDirectorPlan?.recommendedImageModel,
    videoModelId: parsed.data.videoModelId,
    explicitVideoCredits,
    aspect: parsed.data.aspect,
    imageResolution: parsed.data.imageResolution,
    videoResolution: effectiveVideoResolution,
    durationSeconds: effectiveDurationSeconds,
    videoMode: parsed.data.videoMode,
  });

  const blockers: string[] = [];
  const hasUncertainOutfit = ownedCheck.assets.some(
    (a) => a.role === 'outfit' && a.fashionMask?.status !== 'masked' && a.fashionMask?.status !== 'clean_garment',
  );
  if (hasUncertainOutfit) {
    blockers.push('fashion_face_mask_required');
  }
  const hasHappyWanGatedRef = ownedCheck.assets.some(
    (a) =>
      a.role === 'person' ||
      a.kind === 'video' ||
      (a.kind === 'image' && a.role === 'reference'),
  );
  if (
    surface.costCard.medium === 'video' &&
    surface.costCard.modelId === 'happywan' &&
    hasHappyWanGatedRef &&
    !happyWanPersonRefEnabled()
  ) {
    blockers.push('happywan_person_ref_gated');
  }
  if (!surface.costCard.affordable) {
    blockers.push('insufficient_credits');
  }

  return freestyleJson({
    ok: true,
    surface,
    blockers,
  });
}
