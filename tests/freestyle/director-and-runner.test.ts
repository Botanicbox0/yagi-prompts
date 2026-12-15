import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { createMemoryMediaStore } from '@/lib/brand-studio/media-store';
import { createFakeStudioProvider } from '@/lib/brand-studio/provider/fake';
import { FAKE_CLIP_MP4_BASE64 } from '@/lib/brand-studio/provider/fake-clip';
import { createFakeTossGateway } from '@/lib/billing/toss-fake';
import {
  confirmCreditPackOrder,
  createCreditPackOrder,
  recordCreditPackConsent,
} from '@/lib/freestyle/pack-payments';
import {
  attachRunOutputAsset,
  attachSavedSelfieAsset,
  createFreestyleSession,
  deleteFreestyleAsset,
  pollFreestyleRun,
  postFreestyleChatTurn,
  selectFreestyleRun,
  startFreestyleGeneration,
  uploadFreestyleAsset,
  verifyFreestyleMediaOwnership,
} from '@/lib/freestyle/runner';
import { saveSelfie } from '@/lib/identity/selfie-service';
import { createLocalRenderStore } from '@/lib/renders/store';
import { viewerOf } from '@/tests/helpers/admin';
import { emptyPromptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const USER = viewerOf('free');
const OTHER_USER = viewerOf('pro');

async function makePngBytes(): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width: 320, height: 400, channels: 3, background: { r: 120, g: 110, b: 100 } },
    })
      .png()
      .toBuffer(),
  );
}

function makePdfBytes(): Uint8Array {
  return new TextEncoder().encode('%PDF-1.7\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF');
}

function makeMp4Bytes(): Uint8Array {
  return new Uint8Array(Buffer.from(FAKE_CLIP_MP4_BASE64, 'base64'));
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

describe('Freestyle Studio director, multimodal upload, generation & draft finalization', () => {
  let h: PromptHarness;
  const now = new Date('2026-12-08T11:00:00.000Z');

  beforeEach(async () => {
    h = await emptyPromptHarness();
  });

  afterEach(async () => {
    await h.close();
  });

  it('supports multimodal assets, saved selfie, chat director turn, Compare-2, and run selection', async () => {
    await grantTopupPack(h, now);
    const media = createMemoryMediaStore();
    const renderStore = createLocalRenderStore(h.root);
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const env = { PLAYBOOK_MODE: 'local' };

    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    expect(session).not.toBeNull();
    const sessionId = session!.id;

    // Save selfie first and attach in 1 click
    const selfiePng = await makePngBytes();
    const saved = await saveSelfie({ sql: h.sql, store: renderStore, now }, USER.userId, {
      bytes: selfiePng,
      mime: 'image/png',
      consent: true,
    });
    expect(saved.ok).toBe(true);

    const deps = { sql: h.sql, media, renderStore, provider, env, now: () => now };
    const attachedSelfie = await attachSavedSelfieAsset(deps, USER.userId!, sessionId);
    expect(attachedSelfie.ok).toBe(true);
    if (attachedSelfie.ok) expect(attachedSelfie.asset.role).toBe('person');

    // Upload PDF brief & outfit reference
    const uploadedPdf = await uploadFreestyleAsset(deps, USER.userId!, sessionId, {
      bytes: makePdfBytes(),
      filename: 'campaign-brief.pdf',
      locale: 'ko',
    });
    expect(uploadedPdf.ok).toBe(true);
    if (uploadedPdf.ok) {
      expect(uploadedPdf.asset.kind).toBe('pdf');
      expect(uploadedPdf.asset.analyzed).toBe(true);
    }

    const uploadedOutfit = await uploadFreestyleAsset(deps, USER.userId!, sessionId, {
      bytes: selfiePng,
      filename: 'coat.png',
      role: 'outfit',
      autoMaskFashion: true,
      locale: 'ko',
    });
    expect(uploadedOutfit.ok).toBe(true);

    // Media ownership check rejects other users
    if (uploadedOutfit.ok) {
      const storageKey = uploadedOutfit.asset.url.replace('/api/brand-studio/media/', '').replace('/api/freestyle/media/', '');
      expect(await verifyFreestyleMediaOwnership(h.sql, USER.userId!, storageKey)).not.toBeNull();
      expect(await verifyFreestyleMediaOwnership(h.sql, OTHER_USER.userId!, storageKey)).toBeNull();
    }

    // Chat turn returns AI Director plan with explicit model names and quotes
    const chat = await postFreestyleChatTurn(deps, USER.userId!, sessionId, {
      message: '내 얼굴 화보를 두 모델로 비교 생성하고 싶어.',
      locale: 'ko',
    });
    expect(chat.ok).toBe(true);
    if (!chat.ok) return;
    expect(chat.plan.recommendedImageModel).toBe('seedream-5.5');
    expect(chat.plan.suggestCompareTwo).toBe(true);
    expect(chat.plan.quotes?.imageCompareCredits).toBeGreaterThan(0);

    // Compare-2 parallel generation
    const compare = await startFreestyleGeneration(deps, USER.userId!, sessionId, {
      medium: 'image',
      mode: 'compare_two',
      prompt: 'Editorial portrait in warm daylight',
      costConfirmed: true,
    });
    expect(compare.ok).toBe(true);
    if (!compare.ok) return;
    expect(compare.batchId).not.toBeNull();
    expect(compare.runs).toHaveLength(2);
    expect(new Set(compare.runs.map((r) => r.modelId)).size).toBe(2);

    // Poll both runs to completion and select winner
    const polledA = await pollFreestyleRun(deps, USER.userId!, compare.runs[0]!.id);
    const polledB = await pollFreestyleRun(deps, USER.userId!, compare.runs[1]!.id);
    expect(polledA?.status).toBe('succeeded');
    expect(polledB?.status).toBe('succeeded');

    const picked = await selectFreestyleRun(deps, USER.userId!, compare.runs[1]!.id);
    expect(picked?.selected).toBe(true);

    // Turn winning image into a session reference asset for video creation
    const reused = await attachRunOutputAsset(deps, USER.userId!, sessionId, compare.runs[1]!.id);
    expect(reused.ok).toBe(true);
    if (reused.ok) {
      expect(await deleteFreestyleAsset(deps, USER.userId!, sessionId, reused.asset.id)).toBe(true);
    }
  });

  it('atomically releases runA reservation if runB fails insufficient credits during Compare-2', async () => {
    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const deps = {
      sql: h.sql,
      media,
      provider,
      env: { PLAYBOOK_MODE: 'local' },
      now: () => now,
    };

    // Give user an active subscription with enough credits for 1 image (10 >= 7 cr), NOT 2 images (7 + 8 = 15 cr)
    const subId = randomUUID();
    const periodId = randomUUID();
    const endsAt = new Date(now.getTime() + 86_400_000);
    await h.sql.query(
      `insert into creator_subscriptions(
         id, user_id, environment, plan_id, plan_version, amount_krw, monthly_units,
         consent_version, consent_at, locale, customer_key, status, current_period_index,
         expires_at, created_at, updated_at
       ) values($1, $2, 'test', 'creator', 'v1', 29000, 10, 'v1', $3, 'ko', $4, 'active', 0, $5, $3, $3)`,
      [subId, USER.userId, now, `cust-rb-${subId}`, endsAt],
    );
    await h.sql.query(
      `insert into creator_subscription_periods(
         id, subscription_id, period_index, environment, starts_at, ends_at,
         amount_krw, monthly_units, reserved_units, consumed_units, status, paid_at
       ) values($1, $2, 0, 'test', $3, $4, 29000, 10, 0, 0, 'paid', $3)`,
      [periodId, subId, new Date(now.getTime() - 1000), endsAt],
    );

    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const compareFail = await startFreestyleGeneration(deps, USER.userId!, session!.id, {
      medium: 'image',
      mode: 'compare_two',
      modelId: 'seedream-5.5',
      secondaryModelId: 'nano-banana-2.1',
      prompt: 'Clean daylight portrait',
      costConfirmed: true,
    });
    expect(compareFail.ok).toBe(false);
    if (!compareFail.ok) expect(compareFail.code).toBe('insufficient_credits');

    // Run A's partial reservation MUST be released back to 0 reserved_units!
    const periodAfter = (
      await h.sql.query<{ reserved_units: number; consumed_units: number }>(
        'select reserved_units, consumed_units from creator_subscription_periods where id = $1',
        [periodId],
      )
    ).rows[0]!;
    expect(periodAfter.reserved_units).toBe(0);
    expect(periodAfter.consumed_units).toBe(0);
  });

  it('handles Seedance 2.5 direct_reference rights gate, blueprint text-only isolation, and 480p -> 1080p finalize + 7d expiry', async () => {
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

    const session = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const sessionId = session!.id;

    const videoUpload = await uploadFreestyleAsset(deps, USER.userId!, sessionId, {
      bytes: makeMp4Bytes(),
      filename: 'reference-clip.mp4',
      rightsConfirmed: false,
      locale: 'ko',
    });
    expect(videoUpload.ok).toBe(true);
    if (!videoUpload.ok) return;
    expect(videoUpload.asset.kind).toBe('video');

    // Direct reference requires rights confirmation
    const refused = await startFreestyleGeneration(deps, USER.userId!, sessionId, {
      medium: 'video',
      mode: 'video',
      videoMode: 'direct_reference',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Mirror @Video1 camera track in rain',
      rightsConfirmed: false,
      costConfirmed: true,
    });
    expect(refused).toEqual({ ok: false, code: 'rights_required' });

    // Blueprint works WITHOUT rights confirmation and sends NO reference videos to provider
    const submitSpy = vi.spyOn(provider, 'submit');
    const bp = await startFreestyleGeneration(deps, USER.userId!, sessionId, {
      medium: 'video',
      mode: 'video',
      videoModelId: 'seedance-2.5',
      videoMode: 'blueprint',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Recreate the editorial pacing cleanly',
      costConfirmed: true,
    });
    expect(bp.ok).toBe(true);
    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(submitSpy.mock.calls[0]![0].body.reference_videos).toBeUndefined();

    // Poll blueprint 480p draft -> produces draftTaskId + canFinalize1080
    if (!bp.ok) return;
    const polledDraft = await pollFreestyleRun(deps, USER.userId!, bp.runs[0]!.id);
    expect(polledDraft?.status).toBe('succeeded');
    expect(polledDraft?.canFinalize1080).toBe(true);
    expect(polledDraft?.finalizeCredits).toBeGreaterThan(0);

    // Direct reference WITH rights confirmation sends reference_videos to provider
    submitSpy.mockClear();
    const direct = await startFreestyleGeneration(deps, USER.userId!, sessionId, {
      medium: 'video',
      mode: 'video',
      videoModelId: 'seedance-2.5',
      videoMode: 'direct_reference',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Mirror @Video1 dolly motion',
      rightsConfirmed: true,
      costConfirmed: true,
    });
    expect(direct.ok).toBe(true);
    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(Array.isArray(submitSpy.mock.calls[0]![0].body.reference_videos)).toBe(true);

    // Finalize 480p -> 1080p within 7 days succeeds
    const finalized = await startFreestyleGeneration(deps, USER.userId!, sessionId, {
      medium: 'video',
      mode: 'finalize',
      sourceRunId: polledDraft!.id,
      costConfirmed: true,
    });
    expect(finalized.ok).toBe(true);
    if (finalized.ok) {
      expect(finalized.runs[0]!.resolution).toBe('1080p');
      expect(finalized.runs[0]!.kind).toBe('video_final');
    }

    // Past 7 days -> finalize returns draft_expired
    clockNow = new Date(now.getTime() + 8 * 86_400_000);
    const expired = await startFreestyleGeneration(deps, USER.userId!, sessionId, {
      medium: 'video',
      mode: 'finalize',
      sourceRunId: polledDraft!.id,
      costConfirmed: true,
    });
    expect(expired).toEqual({ ok: false, code: 'draft_expired' });
  });
});
