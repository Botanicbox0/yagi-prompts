import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T,>(fn: T) => fn,
}));

import { administerPlatform } from '@/lib/creator-platform/admin';
import { saveSelfie } from '@/lib/identity/selfie-service';
import { saveMakerProfile } from '@/lib/makers/profile';
import type { EmailMessage, Mailer } from '@/lib/notify/mailer';
import { upsertQcSubject } from '@/lib/prompts/auto-qc';
import {
  canonicalRecipeHash,
  notifyMakerOfQcAutoClose,
  recoverPendingAutoQcPrompts,
  schedulePostPublishAutoQc,
} from '@/lib/prompts/maker-auto-qc';
import { tryAutoClosePublishedPrompt } from '@/lib/prompts/qc-gate';
import { insertPrompt, loadPromptById, setPromptCast } from '@/lib/prompts/repo';
import { makerAction, uploadMakerFile } from '@/lib/recipes/maker';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { ADMIN_VIEWER, adminHarness, viewerOf, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

const CREATOR = viewerOf('free');

const SAMPLE_RECIPE = {
  version: 2,
  slots: { selfie: { kind: 'image', source: 'user', required: true } },
  steps: [
    {
      id: 'step1',
      kind: 'image',
      engine: 'gpt-image-2',
      inputs: ['selfie'],
      prompt: 'Portrait of {{selfie}} in daylight studio.',
      params: { aspect: '4:5' },
    },
  ],
  output: { from: 'step1' },
};

const UPDATED_RECIPE = {
  version: 2,
  slots: { selfie: { kind: 'image', source: 'user', required: true } },
  steps: [
    {
      id: 'step1',
      kind: 'image',
      engine: 'gpt-image-2',
      inputs: ['selfie'],
      prompt: 'Editorial close-up of {{selfie}} with soft rim lighting.',
      params: { aspect: '4:5' },
    },
  ],
  output: { from: 'step1' },
};

async function makePng(side = 320): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: side, height: side, channels: 3, background: { r: 190, g: 165, b: 150 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

describe('maker post-publish async 720p auto-QC enqueue, caps, recovery & sanitized mail', () => {
  let harness: AdminHarness;
  let store: RenderStore;
  const sql = () => runner(harness.db);

  beforeEach(async () => {
    vi.stubEnv('TEMPLATE_AUTO_QC_ENABLED', 'on');
    vi.stubEnv('TWINGS_TEMPLATE_LOOK', 'on');
    harness = await adminHarness();
    store = createLocalRenderStore(harness.root);

    for (const user of [
      { id: ADMIN_VIEWER.userId, email: ADMIN_VIEWER.email, locale: 'ko', isAdmin: true },
      { id: CREATOR.userId!, email: 'maker-qc@example.com', locale: 'ko', isAdmin: false },
    ]) {
      await sql().query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [user.id]);
      await sql().query(
        `insert into profiles (id, email, display_name, locale, is_admin)
         values ($1, $2, 'Test User', $3, $4)
         on conflict (id) do update set email = excluded.email, locale = excluded.locale`,
        [user.id, user.email, user.locale, user.isAdmin],
      );
    }

    await administerPlatform(sql(), ADMIN_VIEWER, {
      action: 'creator',
      id: CREATOR.userId!,
      active: true,
      contract: 'pilot-v1',
      reason: 'Maker auto-QC test setup',
    });
    await saveMakerProfile(sql(), CREATOR.userId!, { handle: 'maker_qc_demo', publicProfile: true });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await harness.close();
  });

  async function publishMakerTemplate(title = 'Soft Window Demo', recipe: unknown = SAMPLE_RECIPE) {
    const formatId = randomUUID();
    const deps = { sql: sql(), store, storage: harness.storage };
    const access = { creators: true };

    await makerAction(
      deps,
      CREATOR,
      {
        action: 'save',
        id: formatId,
        title,
        titleKo: '창가 조명',
        example: '',
        disclosure: { prompts: false, assets: false },
        presentation: 'make-first',
        royalty: 1000,
        recipe,
      },
      access,
    );
    await uploadMakerFile(deps, CREATOR, { formatId, role: 'example', bytes: await makePng(640) }, access);
    await saveSelfie({ sql: sql(), store }, CREATOR.userId!, {
      bytes: await makePng(320),
      mime: 'image/png',
      consent: true,
    });
    const testRun = await makerAction(deps, CREATOR, { action: 'test', id: formatId }, access);
    await sql().query(
      `update render_jobs
          set status = 'succeeded',
              result_key = $2,
              result_mime = 'image/jpeg',
              share_token = id::text,
              share_expires_at = now(),
              finished_at = now()
        where id = $1`,
      [testRun.renderId, `${testRun.renderId}/result.jpg`],
    );
    const published = await makerAction(deps, CREATOR, { action: 'publish', id: formatId, rights: true }, access);
    return { formatId, templateId: published.templateId!, slug: published.slug! };
  }

  async function seedFemaleSubject() {
    await upsertQcSubject(sql(), store, harness.storage, {
      slug: 'female-kr',
      label: 'Female KR',
      labelKo: '여성 기본',
      look: 'female',
      bytes: await makePng(256),
      isDefault: true,
      allowPublicExample: true,
    });
  }

  it('keeps selfPublishFormat live (published) with qc_status=pending and handles schedule skips cleanly', async () => {
    const { templateId } = await publishMakerTemplate();
    const row = await loadPromptById(sql(), templateId);
    expect(row?.status).toBe('published');
    expect(row?.qcStatus).toBe('pending');

    vi.stubEnv('TEMPLATE_AUTO_QC_ENABLED', 'off');
    const disabled = await schedulePostPublishAutoQc({ sql: sql(), store }, { promptId: templateId });
    expect(disabled).toEqual({ ok: false, skipped: true, reason: 'auto_qc_disabled' });

    vi.stubEnv('TEMPLATE_AUTO_QC_ENABLED', 'on');
    const missingSubject = await schedulePostPublishAutoQc({ sql: sql(), store }, { promptId: templateId });
    expect(missingSubject).toEqual({ ok: false, skipped: true, reason: 'missing_subject' });

    await setPromptCast(sql(), templateId, 'pet');
    const unsupportedCast = await schedulePostPublishAutoQc({ sql: sql(), store }, { promptId: templateId });
    expect(unsupportedCast).toEqual({ ok: false, skipped: true, reason: 'unsupported_cast' });
  });

  it('enqueues auto-QC, deduplicates active jobs, skips reviewed version/recipe, and enforces caps', async () => {
    await seedFemaleSubject();
    const { formatId, templateId } = await publishMakerTemplate('Portrait Auto QC');

    const first = await schedulePostPublishAutoQc(
      { sql: sql(), store },
      { promptId: templateId, authorId: CREATOR.userId },
    );
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error('Expected enqueue to succeed');
    expect(first.deduplicated).toBe(false);

    const dup = await schedulePostPublishAutoQc(
      { sql: sql(), store },
      { promptId: templateId, authorId: CREATOR.userId },
    );
    expect(dup.ok).toBe(true);
    if (dup.ok) {
      expect(dup.deduplicated).toBe(true);
      expect(dup.autoJobId).toBe(first.autoJobId);
    }

    // Mark v1 render + auto-QC job passed -> identical version skips cleanly and restores qc_status='passed'.
    await sql().query(
      `update render_jobs
          set status = 'succeeded',
              result_key = $2,
              result_mime = 'image/jpeg',
              share_token = id::text,
              share_expires_at = now(),
              finished_at = now()
        where id = $1`,
      [first.renderId, `${first.renderId}/result.jpg`],
    );
    await sql().query(
      `update template_qc_auto_jobs set status = 'passed', completed_at = now() where id = $1`,
      [first.autoJobId],
    );
    const sameVersion = await schedulePostPublishAutoQc(
      { sql: sql(), store },
      { promptId: templateId, authorId: CREATOR.userId },
    );
    expect(sameVersion).toEqual({ ok: false, skipped: true, reason: 'already_reviewed_version' });
    expect((await loadPromptById(sql(), templateId))?.qcStatus).toBe('passed');

    // Reverted recipe hash across versions hits already_reviewed_recipe when before_sha256 passed.
    await uploadMakerFile(
      { sql: sql(), store },
      CREATOR,
      { formatId, role: 'example', bytes: await makePng(640) },
      { creators: true },
    );
    const editMetaOnly = await makerAction(
      { sql: sql(), store, storage: harness.storage },
      CREATOR,
      {
        action: 'updatePublished',
        id: formatId,
        title: 'Portrait Auto QC Renamed',
        titleKo: '수정 제목',
        look: 'any',
        recipe: SAMPLE_RECIPE,
        disclosure: { prompts: false, assets: false },
        presentation: 'make-first',
        royalty: 1000,
      },
      { creators: true },
    );
    expect(editMetaOnly.recipeChanged).toBe(false);
    expect((await loadPromptById(sql(), templateId))?.versionNumber).toBe(1);

    const editRecipe = await makerAction(
      { sql: sql(), store, storage: harness.storage },
      CREATOR,
      {
        action: 'updatePublished',
        id: formatId,
        title: 'Portrait Auto QC v2',
        titleKo: '수정 레시피',
        look: 'any',
        recipe: UPDATED_RECIPE,
        disclosure: { prompts: false, assets: false },
        presentation: 'make-first',
        royalty: 1000,
      },
      { creators: true },
    );
    expect(editRecipe.recipeChanged).toBe(true);
    const afterRecipeEdit = await loadPromptById(sql(), templateId);
    expect(afterRecipeEdit?.versionNumber).toBe(2);
    expect(afterRecipeEdit?.qcStatus).toBe('pending');

    // Enforce maker daily cap = 1 (v1 job already counted in last 24h).
    vi.stubEnv('MAKER_AUTO_QC_DAILY_CAP', '1');
    const makerCapped = await schedulePostPublishAutoQc(
      { sql: sql(), store },
      { promptId: templateId, authorId: CREATOR.userId },
    );
    expect(makerCapped).toEqual({ ok: false, skipped: true, reason: 'maker_daily_cap' });

    // Enforce global daily cap = 1.
    vi.stubEnv('MAKER_AUTO_QC_DAILY_CAP', '10');
    vi.stubEnv('TEMPLATE_AUTO_QC_DAILY_CAP', '1');
    const globalCapped = await schedulePostPublishAutoQc(
      { sql: sql(), store },
      { promptId: templateId, authorId: CREATOR.userId },
    );
    expect(globalCapped).toEqual({ ok: false, skipped: true, reason: 'daily_cost_cap' });

    // Re-publish same recipe hash after passing v1 triggers identical-recipe skip even on higher version.
    vi.stubEnv('TEMPLATE_AUTO_QC_DAILY_CAP', '60');
    const revertRecipe = await makerAction(
      { sql: sql(), store, storage: harness.storage },
      CREATOR,
      {
        action: 'updatePublished',
        id: formatId,
        title: 'Portrait Auto QC Reverted',
        titleKo: '원복 레시피',
        look: 'any',
        recipe: SAMPLE_RECIPE,
        disclosure: { prompts: false, assets: false },
        presentation: 'make-first',
        royalty: 1000,
      },
      { creators: true },
    );
    expect(revertRecipe.recipeChanged).toBe(true);
    expect(canonicalRecipeHash(SAMPLE_RECIPE)).toBeTruthy();
    const sameRecipeSkip = await schedulePostPublishAutoQc(
      { sql: sql(), store },
      { promptId: templateId, authorId: CREATOR.userId },
    );
    expect(sameRecipeSkip).toEqual({ ok: false, skipped: true, reason: 'already_reviewed_recipe' });
    expect((await loadPromptById(sql(), templateId))?.qcStatus).toBe('passed');
  });

  it('recovers pending published prompts in tick pass and sends sanitized close mail without model/ai_summary leaks', async () => {
    await seedFemaleSubject();
    const { templateId, slug } = await publishMakerTemplate('Recoverable Template');

    const recovery = await recoverPendingAutoQcPrompts({ sql: sql(), store }, { limit: 5 });
    expect(recovery).toEqual({ scanned: 1, enqueued: 1, skipped: 0 });

    const { rows: jobs } = await sql().query<{ id: string }>(
      `select id from template_qc_auto_jobs where prompt_id = $1`,
      [templateId],
    );
    expect(jobs).toHaveLength(1);

    const leakedInternalSummary =
      'Gemini 4 Hydrogen / Seedance model rejected RECIPE V2 ai_summary: distorted wrist artifacts';
    const closeOutcome = await tryAutoClosePublishedPrompt(
      { sql: sql() },
      {
        promptId: templateId,
        versionNumber: 1,
        autoJobId: jobs[0]!.id,
        reason: leakedInternalSummary,
        reasonCode: 'ai_high_confidence_fail',
        confidence: 0.94,
        aiModel: 'gemini-4-hydrogen-high',
      },
    );
    expect(closeOutcome.closed).toBe(true);

    const sent: EmailMessage[] = [];
    const fakeMailer: Mailer = {
      kind: 'fake',
      from: 'TWINGS <noreply@twings.app>',
      async send(msg) {
        sent.push(msg);
        return { ok: true, id: 'msg_1' };
      },
    };

    const koMail = await notifyMakerOfQcAutoClose(
      { sql: sql(), mailer: fakeMailer, origin: 'https://twings.app' },
      {
        promptId: templateId,
        slug,
        reasonCode: 'ai_high_confidence_fail',
        autoJobId: jobs[0]!.id,
      },
    );
    expect(koMail).toEqual({ sent: true });
    expect(sent).toHaveLength(1);

    const msg = sent[0]!;
    expect(msg.to).toBe('maker-qc@example.com');
    expect(msg.html).toContain('/creators/workspace/formats/');
    expect(msg.text).toContain('/creators/workspace/formats/');
    for (const forbidden of ['Hydrogen', 'Gemini', 'Seedance', 'RECIPE V2', 'distorted wrist', 'ai_summary']) {
      expect(msg.subject).not.toContain(forbidden);
      expect(msg.html).not.toContain(forbidden);
      expect(msg.text).not.toContain(forbidden);
    }

    // Switch author profile to English + test repeated_template_error copy.
    await sql().query(`update profiles set locale = 'en' where id = $1`, [CREATOR.userId]);
    const enMail = await notifyMakerOfQcAutoClose(
      { sql: sql(), mailer: fakeMailer, origin: 'https://twings.app' },
      {
        promptId: templateId,
        slug,
        reasonCode: 'repeated_template_error',
        autoJobId: null,
      },
    );
    expect(enMail).toEqual({ sent: true });
    expect(sent[1]!.subject).toContain('temporarily paused');
    expect(sent[1]!.text).toContain('Repeated test run errors');
    for (const forbidden of ['Hydrogen', 'Gemini', 'Seedance', 'RECIPE V2']) {
      expect(sent[1]!.html).not.toContain(forbidden);
      expect(sent[1]!.text).not.toContain(forbidden);
    }

    // Also covers orphan non-format prompt fallback link to `/creators/workspace`.
    const adminPromptId = randomUUID();
    await insertPrompt(sql(), {
      id: adminPromptId,
      slug: 'admin-orphan-qc',
      source: 'yagi',
      authorId: ADMIN_VIEWER.userId,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['gpt-image-2'],
      title: 'Orphan Template',
      titleKo: '고아 템플릿',
      promptText: 'Portrait prompt',
      textVisibility: 'hidden',
      media: {},
      useCase: [],
      featured: false,
      medium: 'image',
      engine: 'gpt-image-2',
      aspectDefault: '4:5',
      runtimeSeconds: null,
      priceKrw: 3900,
      priceCents: 390,
      cast: 'solo',
    });
    const orphanMail = await notifyMakerOfQcAutoClose(
      { sql: sql(), mailer: fakeMailer, origin: 'https://twings.app' },
      { promptId: adminPromptId, slug: 'admin-orphan-qc', reasonCode: 'ai_high_confidence_fail', autoJobId: null },
    );
    expect(orphanMail).toEqual({ sent: true });
    expect(sent[2]!.html).toContain('href="https://twings.app/creators/workspace"');
  });

  it('prevents false recipe skip on unreviewed B->C->B reverts, avoids head-of-line starvation, and serializes concurrent enqueues', async () => {
    await seedFemaleSubject();

    const RECIPE_C = {
      version: 2,
      slots: { selfie: { kind: 'image', source: 'user', required: true } },
      steps: [
        {
          id: 'step1',
          kind: 'image',
          engine: 'gpt-image-2',
          inputs: ['selfie'],
          prompt: 'Film noir side portrait of {{selfie}} in dramatic rain.',
          params: { aspect: '4:5' },
        },
      ],
      output: { from: 'step1' },
    };

    const { formatId, templateId } = await publishMakerTemplate('Version Matrix');

    // Concurrent calls on v1 create exactly ONE auto-QC job and ONE render job.
    const [c1, c2] = await Promise.all([
      schedulePostPublishAutoQc({ sql: sql(), store }, { promptId: templateId, authorId: CREATOR.userId }),
      schedulePostPublishAutoQc({ sql: sql(), store }, { promptId: templateId, authorId: CREATOR.userId }),
    ]);
    expect([c1, c2].filter((r) => r.ok && !r.deduplicated)).toHaveLength(1);
    const { rows: v1Jobs } = await sql().query<{ id: string; render_id: string }>(
      `select id, render_id from template_qc_auto_jobs where prompt_id = $1 and version_number = 1`,
      [templateId],
    );
    expect(v1Jobs).toHaveLength(1);

    // Pass v1 (recipe A).
    await sql().query(
      `update render_jobs
          set status = 'succeeded', result_key = $2, result_mime = 'image/jpeg',
              share_token = id::text, share_expires_at = now(), finished_at = now()
        where id = $1`,
      [v1Jobs[0]!.render_id, `${v1Jobs[0]!.render_id}/result.jpg`],
    );
    await sql().query(
      `update template_qc_auto_jobs set status = 'passed', completed_at = now() where id = $1`,
      [v1Jobs[0]!.id],
    );

    const commonEdit = {
      action: 'updatePublished' as const,
      id: formatId,
      title: 'Version Matrix',
      titleKo: '버전 매트릭스',
      look: 'any' as const,
      disclosure: { prompts: false, assets: false },
      presentation: 'make-first' as const,
      royalty: 1000,
    };

    // v1 (A passed) -> v2 (B, never passed) -> v3 (C) -> v4 (B again): B must NOT be skipped!
    await makerAction({ sql: sql(), store, storage: harness.storage }, CREATOR, { ...commonEdit, recipe: UPDATED_RECIPE }, { creators: true });
    await makerAction({ sql: sql(), store, storage: harness.storage }, CREATOR, { ...commonEdit, recipe: RECIPE_C }, { creators: true });
    await makerAction({ sql: sql(), store, storage: harness.storage }, CREATOR, { ...commonEdit, recipe: UPDATED_RECIPE }, { creators: true });

    const bRun = await schedulePostPublishAutoQc({ sql: sql(), store }, { promptId: templateId, authorId: CREATOR.userId });
    expect(bRun.ok).toBe(true);
    if (bRun.ok) {
      await sql().query(
        `update render_jobs
            set status = 'succeeded', result_key = $2, result_mime = 'image/jpeg',
                share_token = id::text, share_expires_at = now(), finished_at = now()
          where id = $1`,
        [bRun.renderId, `${bRun.renderId}/result.jpg`],
      );
      await sql().query(`update template_qc_auto_jobs set status = 'failed' where id = $1`, [bRun.autoJobId]);
    }

    // Reverting to v5 (A, which passed on v1) DOES match prompt_item_versions + passed v1 job and skips!
    await makerAction({ sql: sql(), store, storage: harness.storage }, CREATOR, { ...commonEdit, recipe: SAMPLE_RECIPE }, { creators: true });
    const aReverted = await schedulePostPublishAutoQc({ sql: sql(), store }, { promptId: templateId, authorId: CREATOR.userId });
    expect(aReverted).toEqual({ ok: false, skipped: true, reason: 'already_reviewed_recipe' });

    // Head-of-line test: 3 pet pending rows + 1 capped maker solo row must not block second maker's solo row.
    const OTHER_MAKER = viewerOf('pro');
    await sql().query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [OTHER_MAKER.userId]);
    await sql().query(
      `insert into profiles (id, email, display_name, locale, is_admin)
       values ($1, 'other-maker@example.com', 'Other Maker', 'ko', false) on conflict (id) do nothing`,
      [OTHER_MAKER.userId],
    );

    for (let i = 0; i < 3; i += 1) {
      const petId = randomUUID();
      await insertPrompt(sql(), {
        id: petId,
        slug: `pet-blocker-${i}`,
        source: 'yagi',
        authorId: CREATOR.userId!,
        authorHandle: null,
        status: 'published',
        publishedAt: 'now',
        models: ['gpt-image-2'],
        title: `Pet ${i}`,
        titleKo: `반려동물 ${i}`,
        promptText: 'Cute dog studio photo',
        textVisibility: 'hidden',
        media: {},
        useCase: [],
        featured: false,
        medium: 'image',
        engine: 'gpt-image-2',
        aspectDefault: '4:5',
        runtimeSeconds: null,
        priceKrw: 3900,
        priceCents: 390,
        cast: 'pet',
      });
      await sql().query(`update prompt_items set qc_status = 'pending' where id = $1`, [petId]);
    }

    const cappedSoloId = randomUUID();
    await insertPrompt(sql(), {
      id: cappedSoloId,
      slug: 'capped-maker-solo',
      source: 'yagi',
      authorId: CREATOR.userId!,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['gpt-image-2'],
      title: 'Capped Maker Solo',
      titleKo: '캡 도달 메이커',
      promptText: 'Portrait in studio light',
      textVisibility: 'hidden',
      media: {},
      useCase: [],
      featured: false,
      medium: 'image',
      engine: 'gpt-image-2',
      aspectDefault: '4:5',
      runtimeSeconds: null,
      priceKrw: 3900,
      priceCents: 390,
      cast: 'solo',
    });
    await sql().query(`update prompt_items set qc_status = 'pending' where id = $1`, [cappedSoloId]);

    const otherSoloId = randomUUID();
    await insertPrompt(sql(), {
      id: otherSoloId,
      slug: 'unblocked-other-solo',
      source: 'yagi',
      authorId: OTHER_MAKER.userId!,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['gpt-image-2'],
      title: 'Other Maker Solo',
      titleKo: '후순위 통과 템플릿',
      promptText: 'Clean portrait behind blockers',
      textVisibility: 'hidden',
      media: {},
      useCase: [],
      featured: false,
      medium: 'image',
      engine: 'gpt-image-2',
      aspectDefault: '4:5',
      runtimeSeconds: null,
      priceKrw: 3900,
      priceCents: 390,
      cast: 'solo',
    });
    await sql().query(`update prompt_items set qc_status = 'pending' where id = $1`, [otherSoloId]);

    vi.stubEnv('MAKER_AUTO_QC_DAILY_CAP', '1');
    const recovery = await recoverPendingAutoQcPrompts({ sql: sql(), store }, { limit: 3 });
    expect(recovery.enqueued).toBe(1);
    const { rows: recoveredJobs } = await sql().query<{ prompt_id: string }>(
      `select prompt_id from template_qc_auto_jobs where prompt_id = $1`,
      [otherSoloId],
    );
    expect(recoveredJobs).toHaveLength(1);
  });
});
