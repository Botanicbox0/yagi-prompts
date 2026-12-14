import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({
  revalidatePath: () => undefined,
  revalidateTag: () => undefined,
  unstable_cache: <T>(fn: T) => fn,
}));

import { createFakeTossGateway } from '@/lib/billing/toss-fake';
import { createMemoryMediaStore } from '@/lib/brand-studio/media-store';
import { DEFAULT_VIDEO_MODEL } from '@/lib/brand-studio/models';
import { createFakeStudioProvider } from '@/lib/brand-studio/provider/fake';
import { StudioProviderError } from '@/lib/brand-studio/provider/types';
import {
  buildStudioA2UiSurface,
  validateOwnedAssetIds,
} from '@/lib/a2ui/studio-catalog';
import {
  FREESTYLE_CREDIT_NET_KRW,
  FREESTYLE_KRW_PER_USD,
  quoteFreestyleHappyWanCredits,
} from '@/lib/freestyle/credit-packs';
import { createCreditPackOrder, confirmCreditPackOrder, recordCreditPackConsent } from '@/lib/freestyle/pack-payments';
import { buildRecreateFeed } from '@/lib/freestyle/recreate-feed';
import { promoteSessionToTemplateDraft } from '@/lib/freestyle/promote';
import {
  confirmFreestyleFashionMask,
  createFreestyleSession,
  pollFreestyleRun,
  postFreestyleChatTurn,
  resolveFreestyleFromRender,
  startFreestyleGeneration,
  updateFreestyleAsset,
  uploadFreestyleAsset,
  verifyFreestyleMediaOwnership,
} from '@/lib/freestyle/runner';
import { handleMcp } from '@/lib/mcp/server';
import { activateOpenMaker } from '@/lib/makers/self-activate';
import { createLocalRenderStore } from '@/lib/renders/store';
import { estimateHappyWanUsd } from '@/lib/sunra/happywan';
import type { PromptCard, PromptCatalog } from '@/lib/prompts/catalog';
import { viewerOf } from '@/tests/helpers/admin';
import { emptyPromptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const USER = viewerOf('free');
const OTHER_USER = viewerOf('pro');

async function makePngBytes(width = 320, height = 400): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width, height, channels: 3, background: { r: 140, g: 120, b: 110 } },
    })
      .png()
      .toBuffer(),
  );
}

async function grantTopupPack(h: PromptHarness, now: Date) {
  const gateway = createFakeTossGateway();
  const order = await createCreditPackOrder(
    { sql: h.sql, gateway, now: () => now },
    USER,
    { units: 15, locale: 'ko' },
  );
  if (!order.ok) throw new Error('order failed');
  await recordCreditPackConsent(h.sql, USER, order.order.id, now);
  gateway.authorize(order.order.id, order.order.amountKrw);
  await confirmCreditPackOrder(
    { sql: h.sql, gateway, now: () => now },
    USER,
    {
      orderId: order.order.id,
      paymentKey: gateway.keyFor(order.order.id),
      amount: order.order.amountKrw,
    },
  );
}

describe('Phase 4 Twing Studio Guardrails (HappyWan, Fashion Mask, A2UI, v1->v2, MCP)', () => {
  let h: PromptHarness;
  const now = new Date('2026-12-13T12:00:00.000Z');

  beforeEach(async () => {
    h = await emptyPromptHarness();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await h.close();
  });

  it('keeps brand-studio DEFAULT_VIDEO_MODEL untouched and enforces HappyWan quote >= provider*1.05 + person gate', async () => {
    expect(DEFAULT_VIDEO_MODEL).toBe('seedance-2.5');

    for (const res of ['480p', '720p', '1080p'] as const) {
      for (const sec of [4, 5, 10, 15] as const) {
        const credits = quoteFreestyleHappyWanCredits({ resolution: res, seconds: sec });
        const usdWithTopup = estimateHappyWanUsd({
          model: 'happywan',
          resolution: res,
          seconds: sec,
          includeTopupFee: true,
        });
        expect(credits * FREESTYLE_CREDIT_NET_KRW).toBeGreaterThanOrEqual(
          Math.floor(usdWithTopup * FREESTYLE_KRW_PER_USD),
        );
      }
    }

    await grantTopupPack(h, now);
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const submitSpy = vi.spyOn(provider, 'submit');
    const deps = {
      sql: h.sql,
      media,
      provider,
      env: { PLAYBOOK_MODE: 'local', TWINGS_HAPPYWAN_PERSON_REF: 'off', NEXT_PUBLIC_APP_URL: 'https://twings.app' },
      now: () => now,
    };

    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const sessionId = session!.id;

    // Upload person photo -> HappyWan person ref MUST fail closed while flag is off
    const personUp = await uploadFreestyleAsset(deps, USER.userId!, sessionId, {
      bytes: await makePngBytes(),
      filename: 'portrait.png',
      role: 'person',
      locale: 'ko',
    });
    expect(personUp.ok).toBe(true);

    const gated = await startFreestyleGeneration(deps, USER.userId!, sessionId, {
      medium: 'video',
      mode: 'video',
      videoModelId: 'happywan',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Portrait standing in rainy alley',
      costConfirmed: true,
    });
    expect(gated).toEqual({ ok: false, code: 'happywan_person_ref_gated' });
    expect(submitSpy).not.toHaveBeenCalled();

    // Passing explicit assetIds: [] deselects person ref -> pure scene dispatches cleanly on HappyWan
    if (personUp.ok) {
      const okHappy = await startFreestyleGeneration(deps, USER.userId!, sessionId, {
        medium: 'video',
        mode: 'video',
        videoModelId: 'happywan',
        videoResolution: '480p',
        durationSeconds: 5,
        assetIds: [],
        prompt: 'Sunlight drifting through sheer white curtains in an editorial loft',
        costConfirmed: true,
      });
      expect(okHappy.ok).toBe(true);
      expect(submitSpy).toHaveBeenCalledTimes(1);
      expect(submitSpy.mock.calls[0]![0].endpoint).toBe('alibaba/happywan/generate');
    }

    // Uploading role: 'reference' is NOT blocked even when TWINGS_HAPPYWAN_PERSON_REF is 'off'
    const sceneRef = await uploadFreestyleAsset(deps, USER.userId!, sessionId, {
      bytes: await makePngBytes(),
      filename: 'scene-ref.png',
      role: 'reference',
      locale: 'ko',
    });
    expect(sceneRef.ok).toBe(true);
    if (sceneRef.ok) {
      const okRef = await startFreestyleGeneration(deps, USER.userId!, sessionId, {
        medium: 'video',
        mode: 'video',
        videoModelId: 'happywan',
        videoResolution: '480p',
        durationSeconds: 5,
        assetIds: [sceneRef.asset.id],
        prompt: 'Walk through neon alley',
        costConfirmed: true,
      });
      expect(okRef.ok).toBe(true);
      expect(submitSpy).toHaveBeenCalledTimes(2);
    }

    // Default env (without TWINGS_HAPPYWAN_PERSON_REF='off') allows person refs & 2-45s native HappyWan durations
    const openDeps = {
      sql: h.sql,
      media,
      provider,
      env: { PLAYBOOK_MODE: 'local', NEXT_PUBLIC_APP_URL: 'https://twings.app' },
      now: () => now,
    };
    const openSession = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const openPerson = await uploadFreestyleAsset(openDeps, USER.userId!, openSession!.id, {
      bytes: await makePngBytes(),
      filename: 'open-portrait.png',
      role: 'person',
      locale: 'ko',
    });
    expect(openPerson.ok).toBe(true);
    if (openPerson.ok) {
      const okOpen = await startFreestyleGeneration(openDeps, USER.userId!, openSession!.id, {
        medium: 'video',
        mode: 'video',
        videoModelId: 'happywan',
        videoResolution: '720p',
        durationSeconds: 45,
        assetIds: [openPerson.asset.id],
        prompt: 'Walk cleanly through architectural sunlight @Image1',
        costConfirmed: true,
      });
      expect(okOpen.ok).toBe(true);
      if (okOpen.ok) {
        expect(okOpen.runs[0]!.durationSeconds).toBe(45);
      }

      // Seedance still clamps requested duration above 15s back down to 15s
      const okSeedance = await startFreestyleGeneration(openDeps, USER.userId!, openSession!.id, {
        medium: 'video',
        mode: 'video',
        videoModelId: 'seedance-2.5',
        videoResolution: '480p',
        durationSeconds: 45,
        assetIds: [openPerson.asset.id],
        prompt: 'Slow gimbal orbit @Image1',
        costConfirmed: true,
      });
      expect(okSeedance.ok).toBe(true);
      if (okSeedance.ok) {
        expect(okSeedance.runs[0]!.durationSeconds).toBe(15);
      }
    }
  });

  it('dispatches HappyWan for non-person scene and refuses Seedance finalize on HappyWan runs', async () => {
    await grantTopupPack(h, now);
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const submitSpy = vi.spyOn(provider, 'submit');
    const deps = {
      sql: h.sql,
      media,
      provider,
      env: { PLAYBOOK_MODE: 'local', TWINGS_HAPPYWAN_PERSON_REF: 'off', NEXT_PUBLIC_APP_URL: 'https://twings.app' },
      now: () => now,
    };

    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const res = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'video',
      mode: 'video',
      videoModelId: 'happywan',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Glass sculpture spinning slowly in clean obsidian light',
      costConfirmed: true,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.runs[0]!.modelId).toBe('happywan');
    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(submitSpy.mock.calls[0]![0].endpoint).toBe('alibaba/happywan/generate');

    const polled = await pollFreestyleRun(deps, USER.userId!, res.runs[0]!.id);
    expect(polled?.status).toBe('succeeded');
    expect(polled?.canFinalize1080).toBe(false);

    const noFinalize = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'video',
      mode: 'finalize',
      sourceRunId: polled!.id,
      costConfirmed: true,
    });
    expect(noFinalize).toEqual({ ok: false, code: 'invalid' });
  });

  it('blocks unmasked outfit upload and forwards ONLY sharp head-cropped image to provider after mask', async () => {
    await grantTopupPack(h, now);
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const submitSpy = vi.spyOn(provider, 'submit');
    const deps = {
      sql: h.sql,
      media,
      provider,
      env: { PLAYBOOK_MODE: 'local', NEXT_PUBLIC_APP_URL: 'https://twings.app' },
      now: () => now,
    };

    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const outfitUp = await uploadFreestyleAsset(deps, USER.userId!, session!.id, {
      bytes: await makePngBytes(300, 400),
      filename: 'street-outfit.png',
      role: 'outfit',
      locale: 'ko',
    });
    expect(outfitUp.ok).toBe(true);
    if (!outfitUp.ok) return;
    expect(outfitUp.asset.fashionMask?.status).toBe('uncertain');

    // Unconfirmed/unmasked outfit MUST block generation, block role-patch bypass, AND block director thumbnails
    const blockedRolePatch = await updateFreestyleAsset(
      deps,
      USER.userId!,
      session!.id,
      outfitUp.asset.id,
      { role: 'reference' },
    );
    expect(blockedRolePatch).toBeNull();

    const directorFetchSpy = vi.fn(async () => new Response('fake', { status: 500 }));
    await postFreestyleChatTurn(
      {
        ...deps,
        fetch: directorFetchSpy as unknown as typeof fetch,
        env: { ...deps.env, GEMINI_API_KEY: 'test-key-for-spy' },
      },
      USER.userId!,
      session!.id,
      { message: 'Style this outfit cleanly' },
    );
    for (const call of directorFetchSpy.mock.calls) {
      const init = (call as unknown as [string, RequestInit | undefined])[1];
      expect(String(init?.body ?? '')).not.toContain('inlineData');
    }

    const blocked = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'image',
      mode: 'single',
      prompt: 'Put outfit on studio mannequin',
      costConfirmed: true,
    });
    expect(blocked).toEqual({ ok: false, code: 'fashion_face_mask_required' });
    expect(submitSpy).not.toHaveBeenCalled();

    // Unmasked outfit MUST NOT promote into public template assets even with lockOutfit=true
    const cleanOnlyPrompt = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'image',
      mode: 'single',
      assetIds: [],
      prompt: 'Clean daylight studio look',
      costConfirmed: true,
    });
    expect(cleanOnlyPrompt.ok).toBe(true);
    if (cleanOnlyPrompt.ok) {
      const cleanRun = await pollFreestyleRun(deps, USER.userId!, cleanOnlyPrompt.runs[0]!.id);
      const promoBlocked = await promoteSessionToTemplateDraft(
        { ...deps, renderStore: createLocalRenderStore(join(tmpdir(), `promo-${randomUUID()}`)) },
        USER,
        session!.id,
        {
          runId: cleanRun!.id,
          title: 'Unmasked Outfit Guard',
          royaltyKrw: 500,
          catalogListed: true,
          lockOutfit: true,
          lockBackdrop: true,
          includeReferenceVideo: true,
          rightsAgreed: true,
        },
      );
      expect(promoBlocked).toEqual({ ok: false, code: 'fashion_face_mask_required' });
    }
    submitSpy.mockClear();

    // Apply server sharp head crop mask
    const masked = await confirmFreestyleFashionMask(
      deps,
      USER.userId!,
      session!.id,
      outfitUp.asset.id,
      { action: 'mask', cropTopPercent: 30 },
    );
    expect(masked.ok).toBe(true);
    if (!masked.ok) return;
    expect(masked.asset.fashionMask?.status).toBe('masked');
    expect(masked.asset.fashionMask?.maskedUrl).toBeTruthy();

    const rawKey = outfitUp.asset.url.replace('/api/brand-studio/media/', '').replace('/api/freestyle/media/', '');
    const maskedKey = masked.asset.fashionMask!.maskedUrl!
      .replace('/api/brand-studio/media/', '')
      .replace('/api/freestyle/media/', '');
    expect(maskedKey).not.toBe(rawKey);
    expect(await verifyFreestyleMediaOwnership(h.sql, USER.userId!, maskedKey)).not.toBeNull();
    expect(await verifyFreestyleMediaOwnership(h.sql, OTHER_USER.userId!, maskedKey)).toBeNull();

    // Verify sharp physically removed the top 30% head band (400 -> 280px height)
    const maskedMeta = await sharp(await media.read(maskedKey)).metadata();
    expect(maskedMeta.height).toBe(280);

    // Generation now succeeds and sends ONLY maskedKey (never rawKey!)
    const genOk = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'image',
      mode: 'single',
      prompt: 'Wear the masked garment in daylight studio',
      costConfirmed: true,
    });
    expect(genOk.ok).toBe(true);
    expect(submitSpy).toHaveBeenCalledTimes(1);
    const sentUrls = JSON.stringify(submitSpy.mock.calls[0]![0].body);
    expect(sentUrls).toContain(maskedKey);
    expect(sentUrls).not.toContain(rawKey);
  });

  it('enforces mandatory cost confirmation for paid video even with askBeforeGenerating=false, validates owned UUIDs, and guards v1->v2 + Recreate feed', async () => {
    await grantTopupPack(h, now);
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    let clockNow = now;
    const deps = {
      sql: h.sql,
      media,
      provider,
      env: { PLAYBOOK_MODE: 'local' },
      now: () => clockNow,
    };

    const session = await createFreestyleSession(
      h.sql,
      USER.userId!,
      { locale: 'ko', settings: { askBeforeGenerating: false, medium: 'video' } },
      media,
    );

    const a2ui = buildStudioA2UiSurface({
      savedSelfieAvailable: false,
      assets: [],
      settings: session!.settings,
      balance: null,
      mode: 'video',
      videoModelId: 'seedance-2.5',
    });
    expect(a2ui.costCard.requiresExplicitConfirm).toBe(true);
    expect(a2ui.costCard.credits).toBeGreaterThan(0);

    // Raw URL or foreign UUID rejected by owned asset validator
    const badIds = validateOwnedAssetIds(['https://evil.example/face.png'], []);
    expect(badIds.ok).toBe(false);

    // Paid video without costConfirmed OR with stale lower quotedCredits MUST fail
    const unconfirmedVideo = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'video',
      mode: 'video',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Clean daylight walk',
    });
    expect(unconfirmedVideo).toEqual({ ok: false, code: 'cost_confirmation_required' });

    const staleQuoteVideo = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'video',
      mode: 'video',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Clean daylight walk',
      costConfirmed: true,
      quotedCredits: 1,
    });
    expect(staleQuoteVideo.ok).toBe(false);
    if (!staleQuoteVideo.ok) {
      expect(staleQuoteVideo.code).toBe('cost_confirmation_required');
    }

    const confirmedVideo = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'video',
      mode: 'video',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Clean daylight walk',
      costConfirmed: true,
    });
    expect(confirmedVideo.ok).toBe(true);
    if (!confirmedVideo.ok) return;
    const runId = confirmedVideo.runs[0]!.id;
    await pollFreestyleRun(deps, USER.userId!, runId);

    // Ownership isolation & 7d expired draft detection
    const foreignCheck = await resolveFreestyleFromRender(deps, OTHER_USER.userId!, runId);
    expect(foreignCheck.status).toBe('not_found');

    const ownFresh = await resolveFreestyleFromRender(deps, USER.userId!, runId);
    expect(ownFresh.status).toBe('ok');

    clockNow = new Date(now.getTime() + 8 * 86_400_000);
    const ownExpired = await resolveFreestyleFromRender(deps, USER.userId!, runId);
    expect(ownExpired.status).toBe('expired_draft');

    // Recreate feed projects safe cues only and never leaks hidden prompt text
    const card: PromptCard = {
      id: randomUUID(),
      slug: 'hidden-secret-look',
      title: 'Secret Silk Look',
      titleKo: '실크 무드 화보',
      authorHandle: 'yunseol',
      origin: 'maker',
      makerProfile: true,
      source: 'yagi',
      models: ['seedance-2.5'],
      modelLabels: ['Seedance 2.5'],
      useCase: ['editorial'],
      medium: 'video',
      priceCents: 400,
      priceKrw: 4900,
      price1080Cents: 600,
      price1080Krw: 6900,
      runtimeSeconds: 10,
      engine: null,
      aspectDefault: '9:16',
      poster: { source: 'route', src: '/api/prompts/media/test%3Aposter', mime: 'image/png' },
      video: null,
      lock: null,
      featured: false,
      publishedAt: now.toISOString(),
    };
    const catalog: PromptCatalog = {
      yagi: [],
      community: [card],
      video: [card],
      image: [],
      makers: [],
      totals: { yagi: 0, community: 1, published: 1, useCases: [], modelLabel: 'Seedance 2.5' },
    };
    const feed = buildRecreateFeed({ posts: [], catalog, locale: 'ko' });
    expect(feed).toHaveLength(1);
    expect(feed[0]!.safeDirectionHint).not.toContain('{{');
  });

  it('supports MCP create_studio_project, list_studio_projects, run_studio_turn (no silent billing), and fork_studio_version ownership', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'twings-mcp-studio-'));
    try {
      const store = createLocalRenderStore(tmp);
      vi.stubEnv('TWINGS_FORMAT_CREATORS', 'on');
      vi.stubEnv('TWINGS_FREESTYLE_STUDIO', 'on');
      await activateOpenMaker(h.sql, USER, { rightsAgreed: true });
      await activateOpenMaker(h.sql, OTHER_USER, { rightsAgreed: true });

      const mcpCall = (userId: string, name: string, args: Record<string, unknown>) =>
        handleMcp(
          { sql: h.sql, store, userId, origin: 'https://twings.app' },
          { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
        );

      const parse = (r: unknown) =>
        JSON.parse((r as { result: { content: Array<{ text: string }> } }).result.content[0]!.text);

      const created = parse(
        await mcpCall(USER.userId!, 'create_studio_project', {
          title: 'MCP Film Test',
          locale: 'ko',
        }),
      );
      expect(created.projectId).toBeTruthy();
      expect(created.webUrl).toContain(`/ko/direct?project=${created.projectId}`);

      const listed = parse(await mcpCall(USER.userId!, 'list_studio_projects', { limit: 10 }));
      expect(listed.projects.some((p: { id: string }) => p.id === created.projectId)).toBe(true);

      const turned = parse(
        await mcpCall(USER.userId!, 'run_studio_turn', {
          project_id: created.projectId,
          message: '서울 밤거리 영화 오프닝 장면 연출해줘',
          locale: 'ko',
          medium: 'video',
          video_model: 'happywan',
        }),
      );
      expect(turned.requiresWebConfirmation).toBe(true);
      expect(turned.selfieConsentRequiredInWeb).toBe(true);
      expect(turned.costConfirmCard.modelId).toBe('happywan');
      expect(turned.costConfirmCard.credits).toBeGreaterThan(0);

      // Foreign user MUST NOT fork USER's project
      const foreignFork = parse(
        await mcpCall(OTHER_USER.userId!, 'fork_studio_version', {
          project_id: created.projectId,
        }),
      );
      expect(foreignFork.code).toBe('not_found');

      const ownFork = parse(
        await mcpCall(USER.userId!, 'fork_studio_version', {
          project_id: created.projectId,
          title: 'Forked v2',
        }),
      );
      expect(ownFork.projectId).not.toBe(created.projectId);
      expect(ownFork.forkedFromProjectId).toBe(created.projectId);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('surfaces copyright and safety filter refusals cleanly across submit and poll instead of swallowing as provider_unavailable', async () => {
    await grantTopupPack(h, now);
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const deps = {
      sql: h.sql,
      media,
      provider,
      env: { PLAYBOOK_MODE: 'local', NEXT_PUBLIC_APP_URL: 'https://twings.app' },
      now: () => now,
    };
    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);

    const submitSpy = vi.spyOn(provider, 'submit').mockRejectedValueOnce(
      new StudioProviderError('provider_copyright', 'copyright infringement: protected character blocked', false),
    );
    const submitBlocked = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'video',
      mode: 'video',
      videoModelId: 'happywan',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Protected character walking',
      costConfirmed: true,
    });
    expect(submitBlocked).toEqual({ ok: false, code: 'provider_copyright' });
    submitSpy.mockRestore();

    const okSubmit = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'video',
      mode: 'video',
      videoModelId: 'happywan',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Scene test',
      costConfirmed: true,
    });
    expect(okSubmit.ok).toBe(true);
    if (!okSubmit.ok) return;

    const statusSpy = vi.spyOn(provider, 'status').mockResolvedValueOnce({
      state: 'failed',
      code: 'failed',
      detail: 'Generation was declined by the provider safety filter.',
    });
    const polled = await pollFreestyleRun(deps, USER.userId!, okSubmit.runs[0]!.id);
    expect(polled?.status).toBe('failed');
    expect(polled?.errorCode).toBe('provider_rejected');
    statusSpy.mockRestore();
  });
});
