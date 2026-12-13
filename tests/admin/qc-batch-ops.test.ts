import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => ({
  revalidateTag: vi.fn(),
  unstable_cache: <T,>(fn: T) => fn,
}));

import { dispatchAdmin } from '@/lib/admin/dispatch';
import {
  listActiveQcSubjects,
  upsertQcSubject,
} from '@/lib/prompts/auto-qc';
import {
  QC_BATCH_CONCURRENCY,
  QC_BATCH_MAX_ITEMS,
  estimateTemplateQcCost,
} from '@/lib/prompts/qc-batch-cost';
import { insertPrompt } from '@/lib/prompts/repo';
import { COST_ASSUMPTIONS, costFloor } from '@/lib/twings/cost-model';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { MAKER_ENGINE_IDS, type Recipe } from '@/lib/recipes/schema';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { ADMIN_VIEWER, adminHarness, formOf, viewerOf, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

async function pngBytes(r = 190, g = 160, b = 150): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: 128, height: 128, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

describe('QC batch cost estimates, prompt.qcSubjectUpsert, and prompt.autoQcBatchRun', () => {
  let harness: AdminHarness;
  let store: RenderStore;

  const sql = () => runner(harness.db);

  beforeEach(async () => {
    vi.stubEnv('TWINGS_TEMPLATE_LOOK', 'on');
    harness = await adminHarness();
    store = createLocalRenderStore(harness.root);
    await sql().query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [ADMIN_VIEWER.userId]);
    await sql().query(
      `insert into profiles (id, email, display_name, locale, is_admin)
       values ($1, $2, 'Admin', 'ko', true) on conflict (id) do nothing`,
      [ADMIN_VIEWER.userId, ADMIN_VIEWER.email],
    );
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await harness.close();
  });

  it('computes single-source QC cost estimates for 720p video, 1080p-only video, image sets, and recipes', () => {
    const expected720 = costFloor({
      model: 'seedance-2.5',
      resolution: '720p',
      seconds: 5,
      aspect: '9:16',
    })!;
    const v720 = estimateTemplateQcCost({
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: 5,
      aspectDefault: '9:16',
      recipe: null,
    });
    expect(v720.resolutionLabel).toBe('720p');
    expect(v720.estimatedUsd).toBeCloseTo(expected720.providerUsd, 4);
    expect(v720.estimatedKrw).toBe(Math.ceil((v720.estimatedUsd ?? 0) * COST_ASSUMPTIONS.krwPerUsd));

    const v1080 = estimateTemplateQcCost({
      medium: 'video',
      engine: 'magi-2',
      runtimeSeconds: 10,
      aspectDefault: '9:16',
      recipe: null,
    });
    expect(v1080.resolutionLabel).toBe('1080p');
    expect((v1080.estimatedUsd ?? 0) > 0).toBe(true);

    const imgSet = estimateTemplateQcCost({
      medium: 'image',
      engine: 'nano-banana-2.1',
      runtimeSeconds: null,
      aspectDefault: '3:4',
      recipe: null,
      imageFrames: 4,
    });
    expect(imgSet.resolutionLabel).toBe('image');
    expect((imgSet.estimatedUsd ?? 0) > 0).toBe(true);

    const recipe: Recipe = {
      version: 2,
      slots: {
        selfie: {
          kind: 'image',
          source: 'user',
          required: true,
          role: 'person',
        },
      },
      steps: [
        {
          id: 'main',
          kind: 'video',
          engine: MAKER_ENGINE_IDS[5],
          inputs: ['selfie'],
          prompt: 'Portrait prompt test text',
          params: { aspect: '9:16', duration: 5, resolution: '720p' },
        },
      ],
      output: { from: 'main' },
    };
    const rCost = estimateTemplateQcCost({
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: 5,
      aspectDefault: '9:16',
      recipe,
    });
    expect(rCost.estimatedUsd).not.toBeNull();
  });

  it('validates auth, file limits, and persistence for prompt.qcSubjectUpsert', async () => {
    const bytes = await pngBytes();
    const photo = new File([new Uint8Array(bytes)], 'subject.png', { type: 'image/png' });

    const forbidden = await harness.run(
      'prompt.qcSubjectUpsert',
      {
        slug: 'female-kr',
        label: 'Female A',
        labelKo: '여성 기준 A',
        look: 'female',
        photo,
        isDefault: 'true',
        allowPublicExample: 'true',
      },
      viewerOf('free'),
    );
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.code).toBe('forbidden');

    const badSlug = await harness.run('prompt.qcSubjectUpsert', {
      slug: 'BAD SLUG!',
      label: 'Bad',
      labelKo: '오류',
      look: 'female',
      photo,
    });
    expect(badSlug.ok).toBe(false);

    const tooLarge = new File([new Uint8Array(8 * 1024 * 1024 + 10)], 'huge.png', {
      type: 'image/png',
    });
    const refusedBig = await harness.run('prompt.qcSubjectUpsert', {
      slug: 'female-kr',
      label: 'Female A',
      labelKo: '여성 기준 A',
      look: 'female',
      photo: tooLarge,
    });
    expect(refusedBig.ok).toBe(false);

    const saved = await dispatchAdmin(
      'prompt.qcSubjectUpsert',
      formOf('prompt.qcSubjectUpsert', {
        slug: 'female-kr',
        label: 'Female A',
        labelKo: '여성 기준 A',
        look: 'female',
        photo,
        isDefault: 'true',
        allowPublicExample: 'true',
      }),
      { ...harness.ctx(ADMIN_VIEWER), qc: { store } },
    );
    expect(saved.ok).toBe(true);
    const active = await listActiveQcSubjects(sql());
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({
      slug: 'female-kr',
      look: 'female',
      isDefault: true,
      allowPublicExample: true,
      hasPublicThumb: true,
    });
  });

  it('enforces max 10 cap, duplicate confirmation gate, and concurrency-2 dispatch in prompt.autoQcBatchRun', async () => {
    const bytes = await pngBytes();
    await upsertQcSubject(sql(), store, harness.storage, {
      slug: 'female-kr',
      label: 'Female KR',
      labelKo: '한국 여성 A',
      look: 'female',
      bytes,
      isDefault: true,
      allowPublicExample: true,
    });

    const promptIds: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const id = randomUUID();
      promptIds.push(id);
      await insertPrompt(sql(), {
        id,
        slug: `batch-tpl-${i}`,
        source: 'yagi',
        authorId: null,
        authorHandle: null,
        status: 'pending',
        publishedAt: null,
        models: ['seedance-2.5'],
        title: `Batch ${i}`,
        titleKo: `일괄 ${i}`,
        promptText: `Shot ${i}.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        featured: false,
        textVisibility: 'pro',
        media: {},
        useCase: ['brand-ad'],
        medium: 'video',
        engine: 'seedance-2.5',
        aspectDefault: '9:16',
        runtimeSeconds: 5,
        priceCents: 690,
        priceKrw: 9900,
      });
    }

    const forbidden = await harness.run(
      'prompt.autoQcBatchRun',
      { promptIds: promptIds.join(',') },
      viewerOf('pro'),
    );
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.code).toBe('forbidden');

    const overCapIds = Array.from({ length: QC_BATCH_MAX_ITEMS + 1 }, () => randomUUID());
    const overCap = await harness.run('prompt.autoQcBatchRun', {
      promptIds: overCapIds.join(','),
    });
    expect(overCap.ok).toBe(false);
    if (!overCap.ok) expect(overCap.detail).toContain(`max ${QC_BATCH_MAX_ITEMS}`);

    let activeCount = 0;
    let maxObservedActive = 0;
    const dispatchedIds: string[] = [];
    const deferred: Array<Promise<void>> = [];

    const firstBatch = await dispatchAdmin(
      'prompt.autoQcBatchRun',
      formOf('prompt.autoQcBatchRun', {
        promptIds: promptIds.join(','),
      }),
      {
        ...harness.ctx(ADMIN_VIEWER),
        defer: (task) => {
          deferred.push(task());
        },
        qc: {
          store,
          runPass: async (renderId) => {
            activeCount += 1;
            maxObservedActive = Math.max(maxObservedActive, activeCount);
            dispatchedIds.push(renderId);
            await new Promise((resolve) => setTimeout(resolve, 15));
            activeCount -= 1;
          },
        },
      },
    );
    await Promise.all(deferred);

    expect(firstBatch.ok).toBe(true);
    if (firstBatch.ok) expect(firstBatch.detail).toContain('queued 3/3');
    expect(dispatchedIds).toHaveLength(3);
    expect(maxObservedActive).toBeLessThanOrEqual(QC_BATCH_CONCURRENCY);

    // Second run with exact same (promptId, version, subject) is refused unless confirmDuplicates=true
    const dupBlocked = await dispatchAdmin(
      'prompt.autoQcBatchRun',
      formOf('prompt.autoQcBatchRun', {
        promptIds: promptIds.join(','),
      }),
      { ...harness.ctx(ADMIN_VIEWER), qc: { store } },
    );
    expect(dupBlocked.ok).toBe(false);
    if (!dupBlocked.ok) expect(dupBlocked.detail).toContain('duplicate_auto_qc:3');

    const dupConfirmed = await dispatchAdmin(
      'prompt.autoQcBatchRun',
      formOf('prompt.autoQcBatchRun', {
        promptIds: promptIds.join(','),
        confirmDuplicates: 'true',
      }),
      {
        ...harness.ctx(ADMIN_VIEWER),
        qc: { store, runPass: async () => {} },
      },
    );
    await harness.flush();
    expect(dupConfirmed.ok).toBe(true);
  });
});
