import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: () => {} }),
}));

import { QcTestRunner, applyQcPollUpdate, type ActiveQcJob } from '@/components/admin/qc-test-runner';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { insertPrompt } from '@/lib/prompts/repo';
import type { QcTestableTemplate } from '@/lib/prompts/qc-types';
import { findUnattachedTemplateRefs, loadQcTestableTemplates } from '@/lib/prompts/qc-versions';
import { createLocalRenderStore } from '@/lib/renders/store';
import { replacePromptReferences, storeStudioReferenceBytes } from '@/lib/renders/studio-references';
import { BEAUTY_AD_TEMPLATE_ID } from '@/lib/renders/template-references';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { ADMIN_VIEWER, adminHarness, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

function buildPartsCopyBase(dict: ReturnType<typeof getDictionary>) {
  const e = dict.editSheet;
  return {
    heading: dict.templates.fixed.heading,
    styledHeading: dict.templates.fixed.styledHeading,
    lockedAll: e.lockedAll,
    locked: dict.templates.fixed.locked,
    styled: dict.templates.fixed.styled,
    photo: dict.templates.fixed.photo,
    choiceLabel: e.styleChoiceLabel,
    template: e.styleTemplate,
    mine: e.styleMine,
    templateNoteVideo: e.styleTemplateNote,
    templateNoteImage: e.styleTemplateNoteImage,
    mineHair: e.styleMineHair,
    mineMakeup: e.styleMineMakeup,
    overridden: e.styleOverridden,
    outfitPhoto: e.styleOutfitPhoto,
    outfitPhotoCta: e.styleOutfitPhotoCta,
    outfitAttached: e.styleOutfitAttached,
    tooLong: e.tooLong,
  };
}

function makeTestableTemplate(overrides: Partial<QcTestableTemplate> = {}): QcTestableTemplate {
  return {
    id: '4f2ebcdc-48fe-46db-84a7-db2b92cb2511',
    slug: 'christmas-home-party',
    title: 'Christmas Home Party',
    titleKo: '크리스마스 홈파티',
    source: 'yagi',
    authorHandle: null,
    status: 'pending',
    medium: 'video',
    engine: 'seedance-2.5',
    currentVersion: 1,
    runtimeSeconds: 22,
    cast: 'solo',
    defaultAspect: '16:9',
    aspects: [{ id: '16:9', label: '16:9 · 가로' }],
    resolutions: [{ id: '480p', label: '480p 드래프트' }],
    castInputs: { selfie: true, pet: false, partner: false },
    locks: null,
    styling: null,
    partRows: [],
    partsAllLocked: false,
    editsClosed: true,
    editRoom: null,
    templateVideoUrl: null,
    templatePosterUrl: null,
    templateGalleryUrls: [],
    unattachedRefs: [],
    ...overrides,
  };
}

describe('findUnattachedTemplateRefs', () => {
  it('flags unattached @image2 tokens once even when mentioned repeatedly, and clears once attached', () => {
    const promptText =
      '@image1 wears @image2 in scene 1.\nLater @image2 and Image 2 appear again.\nShe says "Image 3" in quotes.';

    expect(
      findUnattachedTemplateRefs({
        templateId: randomUUID(),
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText,
        hasRecipe: false,
        fixedRefs: [],
        media: null,
        postProcessSpec: null,
      }),
    ).toEqual(['Image 2']);

    expect(
      findUnattachedTemplateRefs({
        templateId: randomUUID(),
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText,
        hasRecipe: false,
        fixedRefs: [
          {
            assetId: `ast_${'a'.repeat(32)}`,
            kind: 'image',
            role: 'look',
            label: 'Indoor dress',
            durationSeconds: null,
            reusable: true,
          },
        ],
        media: null,
        postProcessSpec: null,
      }),
    ).toEqual([]);
  });

  it('recognizes media.audio public-content fallback unless engine is kling or post-process replaces audio', () => {
    const promptText = '@image1 dances to @audio1.';
    const mediaWithAudio = {
      audio: {
        bucket: 'public-content',
        staging_key: 'demo/bgm.mp3',
        published_key: 'bgm.mp3',
        sha256: 'a'.repeat(64),
        mime: 'audio/mpeg',
      },
    };

    expect(
      findUnattachedTemplateRefs({
        templateId: randomUUID(),
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText,
        hasRecipe: false,
        fixedRefs: [],
        media: mediaWithAudio,
        postProcessSpec: null,
      }),
    ).toEqual([]);

    expect(
      findUnattachedTemplateRefs({
        templateId: randomUUID(),
        medium: 'video',
        cast: 'solo',
        engine: 'kling-omni',
        promptText,
        hasRecipe: false,
        fixedRefs: [],
        media: mediaWithAudio,
        postProcessSpec: null,
      }),
    ).toEqual(['Audio 1']);

    expect(
      findUnattachedTemplateRefs({
        templateId: randomUUID(),
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText,
        hasRecipe: false,
        fixedRefs: [],
        media: mediaWithAudio,
        postProcessSpec: {
          version: 1,
          enabled: true,
          audio: { assetId: `ast_${'b'.repeat(32)}`, mode: 'replace' },
        },
      }),
    ).toEqual(['Audio 1']);
  });

  it('respects BEAUTY_AD_TEMPLATE_ID legacy fallback, recipe templates, and image templates', () => {
    expect(
      findUnattachedTemplateRefs({
        templateId: BEAUTY_AD_TEMPLATE_ID,
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText: '@image1 holds @image2 gloss.',
        hasRecipe: false,
        fixedRefs: [],
        media: null,
        postProcessSpec: null,
      }),
    ).toEqual([]);

    expect(
      findUnattachedTemplateRefs({
        templateId: randomUUID(),
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText: '@image1 holds @image2.',
        hasRecipe: true,
        fixedRefs: [],
        media: null,
        postProcessSpec: null,
      }),
    ).toEqual([]);

    expect(
      findUnattachedTemplateRefs({
        templateId: randomUUID(),
        medium: 'image',
        cast: 'solo',
        engine: 'seedream-5.5',
        promptText: '@image1 wears @image2.',
        hasRecipe: false,
        fixedRefs: [],
        media: null,
        postProcessSpec: null,
      }),
    ).toEqual([]);
  });
});

describe('loadQcTestableTemplates & QcTestRunner diagnostics', () => {
  let harness: AdminHarness;

  beforeEach(async () => {
    harness = await adminHarness();
    const sql = runner(harness.db);
    await sql.query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [ADMIN_VIEWER.userId]);
    await sql.query(
      `insert into profiles (id, email, locale, is_admin) values ($1, $2, 'ko', true) on conflict (id) do nothing`,
      [ADMIN_VIEWER.userId, ADMIN_VIEWER.email],
    );
  });

  afterEach(async () => {
    await harness.close();
  });

  it('projects unattachedRefs in loadQcTestableTemplates and clears after attaching fixed reference', async () => {
    const sql = runner(harness.db);
    const store = createLocalRenderStore(harness.root);
    const promptId = randomUUID();

    await insertPrompt(sql, {
      id: promptId,
      slug: 'qc-missing-ref-demo',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      publishedAt: null,
      models: ['seedance-2.5'],
      title: 'QC Missing Ref Demo',
      titleKo: '미첨부 참조 데모',
      promptText: `@image1 wears @image2 inside a warm holiday room.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: null,
      useCase: ['brand-ad'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '16:9',
      runtimeSeconds: 10,
      priceCents: 690,
      priceKrw: 9900,
    });

    const dict = getDictionary('ko');
    const before = await loadQcTestableTemplates(sql, 'ko', dict);
    const foundBefore = before.find((item) => item.id === promptId);
    expect(foundBefore?.unattachedRefs).toEqual(['Image 2']);

    const assetRes = await storeStudioReferenceBytes(sql, store, {
      bytes: new Uint8Array(PNG_1X1),
      role: 'look',
      label: 'Holiday dress',
      containsPerson: false,
      reusable: true,
      createdBy: ADMIN_VIEWER.userId,
    });
    if (!assetRes.ok) throw new Error('failed to create studio reference');

    await replacePromptReferences(sql, promptId, [
      { assetId: assetRes.asset.id, role: 'look', mode: 'reference', usageNote: 'Dress' },
    ]);

    const after = await loadQcTestableTemplates(sql, 'ko', dict);
    const foundAfter = after.find((item) => item.id === promptId);
    expect(foundAfter?.unattachedRefs).toEqual([]);
  });

  it('preserves trimmed errorMessage in applyQcPollUpdate and renders preflight warning + error detail in QcTestRunner', () => {
    const initialJob: ActiveQcJob = {
      id: '1d2c4090-d49d-415b-8424-a9833acdad46',
      status: 'queued',
      renderDetailHref: '/admin/renders/1d2c4090-d49d-415b-8424-a9833acdad46',
      templateId: '4f2ebcdc-48fe-46db-84a7-db2b92cb2511',
      templateSlug: 'christmas-home-party',
      templateTitle: '크리스마스 홈파티',
      templateVideoUrl: null,
      templatePosterUrl: null,
      medium: 'video',
    };

    const failedUpdate = applyQcPollUpdate(initialJob, initialJob.id, {
      status: 'failed',
      errorCode: 'engine_error',
      errorMessage: '  the prompt names Image 2, Image 2, Image 2, Image 2 that this request does not carry  ',
    });
    expect(failedUpdate?.status).toBe('failed');
    expect(failedUpdate?.errorCode).toBe('engine_error');
    expect(failedUpdate?.errorMessage).toBe(
      'the prompt names Image 2, Image 2, Image 2, Image 2 that this request does not carry',
    );

    const blankUpdate = applyQcPollUpdate(initialJob, initialJob.id, {
      status: 'failed',
      errorCode: 'engine_error',
      errorMessage: '   ',
    });
    expect(blankUpdate?.errorMessage).toBeNull();

    const dict = getDictionary('ko');
    const tpl = makeTestableTemplate({ unattachedRefs: ['Image 2'] });
    const html = renderToStaticMarkup(
      <QcTestRunner
        templates={[tpl]}
        savedSelfies={[{ id: 'selfie-1', label: '기본 인물' }]}
        initialSlug={tpl.slug}
        locale="ko"
        lockCopy={dict.editSheet}
        castCopy={dict.cast.photo}
        partsCopyBase={buildPartsCopyBase(dict)}
        statusLabels={dict.admin.statusLabels}
        copy={dict.adminConsole.promptsQc}
        embeddedInDialog
        externalOpen
        initialActiveJob={failedUpdate}
      />,
    );

    expect(html).toContain('data-qc-runner-missing-refs');
    expect(html).toContain('Image 2');
    expect(html).toContain(`/admin/prompts/${tpl.id}`);
    expect(html).toContain('data-qc-runner-error-detail');
    expect(html).toContain(
      'the prompt names Image 2, Image 2, Image 2, Image 2 that this request does not carry',
    );
  });
});
