import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { administerPlatform } from '@/lib/creator-platform/admin';
import { saveSelfie } from '@/lib/identity/selfie-service';
import { saveMakerProfile } from '@/lib/makers/profile';
import { loadMakerDraft, makerAction, uploadMakerFile } from '@/lib/recipes/maker';
import { price1080KrwFor, quoteRecipeBase } from '@/lib/recipes/pricing';
import { parseRecipe } from '@/lib/recipes/schema';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { ADMIN_VIEWER, viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const companyMaker = viewerOf('free');
const open = { creators: true };
const png = (side = 320) =>
  sharp({ create: { width: side, height: side, channels: 3, background: { r: 30, g: 90, b: 180 } } })
    .png()
    .toBuffer()
    .then((b) => new Uint8Array(b));
const mp4 = () =>
  new Uint8Array([
    0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0,
    0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x32,
  ]);

const IMAGE_RECIPE = {
  version: 2,
  slots: { selfie: { kind: 'image', source: 'user', required: true } },
  steps: [
    {
      id: 'step1',
      kind: 'image',
      engine: 'gpt-image-2',
      inputs: ['selfie'],
      prompt: 'Studio editorial portrait of {{selfie}} in crisp morning window light.',
      params: { aspect: '4:5' },
    },
  ],
  output: { from: 'step1' },
};

const VIDEO_RECIPE = {
  version: 2,
  slots: { selfie: { kind: 'image', source: 'user', required: true } },
  steps: [
    {
      id: 'film',
      kind: 'video',
      engine: 'seedance-2.0',
      inputs: ['selfie'],
      prompt: 'Slow cinematic dolly on {{selfie}} stepping out into twilight.',
      params: { aspect: '9:16', duration: 8, resolution: '720p' },
    },
  ],
  output: { from: 'film' },
};

describe('in-house (payout = company) template pricing 100% AUTO lock', () => {
  let h: PromptHarness;
  let root: string;
  let store: RenderStore;

  beforeEach(async () => {
    h = await promptHarness();
    root = await mkdtemp(join(tmpdir(), 'twings-company-auto-'));
    store = createLocalRenderStore(root);
    await administerPlatform(h.sql, ADMIN_VIEWER, {
      action: 'creator',
      id: companyMaker.userId,
      active: true,
      contract: 'inhouse-v1',
      payout: 'company',
      reason: 'In-house studio account',
    });
    await saveMakerProfile(h.sql, companyMaker.userId!, {
      handle: 'studio_inhouse',
      publicProfile: true,
    });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await h.close();
    await rm(root, { recursive: true, force: true });
  });

  const deps = () => ({ sql: h.sql, store, storage: h.storage });

  it('forces royalty = 0 on save, publish, and updatePublished for company accounts even when a raise is submitted', async () => {
    const id = randomUUID();
    // 1. Client submits a manual royalty of 2,500원 on save -> server must clamp to 0.
    await makerAction(
      deps(),
      companyMaker,
      {
        action: 'save',
        id,
        title: 'Inhouse Studio Portrait',
        titleKo: '인하우스 스튜디오 초상',
        example: '',
        disclosure: { prompts: false, assets: false },
        presentation: 'make-first',
        royalty: 2500,
        recipe: IMAGE_RECIPE,
      },
      open,
    );

    const savedRow = (
      await h.sql.query<{ royalty_krw: number }>('select royalty_krw from platform_formats where id=$1', [id])
    ).rows[0]!;
    expect(savedRow.royalty_krw).toBe(0);

    const loaded = await loadMakerDraft(h.sql, companyMaker, id, open);
    expect(loaded?.royaltyKrw).toBe(0);

    // 2. Even if an older row in DB had royalty_krw = 2500 before payout switched to 'company',
    //    selfPublishFormat must price at quoteRecipeBase(recipe, 0) and normalize royalty_krw to 0.
    await h.sql.query('update platform_formats set royalty_krw = 2500 where id = $1', [id]);
    await uploadMakerFile(deps(), companyMaker, { formatId: id, role: 'example', bytes: await png(640) }, open);
    await saveSelfie({ sql: h.sql, store }, companyMaker.userId!, {
      bytes: await png(),
      mime: 'image/png',
      consent: true,
    });
    const { renderId } = await makerAction(deps(), companyMaker, { action: 'test', id }, open);
    await h.sql.query(
      "update render_jobs set status='succeeded',result_key=$2,result_mime='image/jpeg',share_token=id::text,share_expires_at=now(),finished_at=now() where id=$1",
      [renderId, `${renderId}/result.jpg`],
    );

    const parsedImage = parseRecipe(IMAGE_RECIPE);
    if (!parsedImage.ok) throw new Error('fixture image recipe must pass');
    const expectedAutoKrw = quoteRecipeBase(parsedImage.recipe, 0).proposedKrw;

    const published = await makerAction(
      deps(),
      companyMaker,
      { action: 'publish', id, rights: true },
      open,
    );
    expect(published.priceKrw).toBe(expectedAutoKrw);

    const promptRow = (
      await h.sql.query<{ price_krw: number }>('select price_krw from prompt_items where id=$1', [
        published.templateId,
      ])
    ).rows[0]!;
    expect(promptRow.price_krw).toBe(expectedAutoKrw);

    const formatAfterPublish = (
      await h.sql.query<{ royalty_krw: number }>('select royalty_krw from platform_formats where id=$1', [id])
    ).rows[0]!;
    expect(formatAfterPublish.royalty_krw).toBe(0);

    // 3. updatePublished with a submitted royalty of 3,000원 -> still forced to 0 and priced at 8% AUTO base.
    const updated = await makerAction(
      deps(),
      companyMaker,
      {
        action: 'updatePublished',
        id,
        title: 'Inhouse Studio Portrait v2',
        titleKo: '인하우스 스튜디오 초상 v2',
        look: 'any',
        example: '',
        disclosure: { prompts: false, assets: false },
        presentation: 'make-first',
        royalty: 3000,
        recipe: IMAGE_RECIPE,
      },
      open,
    );
    expect(updated.priceKrw).toBe(expectedAutoKrw);

    const formatAfterUpdate = (
      await h.sql.query<{ royalty_krw: number }>('select royalty_krw from platform_formats where id=$1', [id])
    ).rows[0]!;
    expect(formatAfterUpdate.royalty_krw).toBe(0);

    const promptAfterUpdate = (
      await h.sql.query<{ price_krw: number }>('select price_krw from prompt_items where id=$1', [
        published.templateId,
      ])
    ).rows[0]!;
    expect(promptAfterUpdate.price_krw).toBe(expectedAutoKrw);
  });

  it('locks video 720p and 1080p prices to royalty = 0 AUTO pricing for company accounts', async () => {
    const id = randomUUID();
    await makerAction(
      deps(),
      companyMaker,
      {
        action: 'save',
        id,
        title: 'Inhouse Twilight Walk',
        titleKo: '인하우스 황혼 워킹',
        example: '',
        disclosure: { prompts: false, assets: false },
        presentation: 'make-first',
        royalty: 4000,
        recipe: VIDEO_RECIPE,
      },
      open,
    );
    await uploadMakerFile(deps(), companyMaker, { formatId: id, role: 'example', bytes: mp4() }, open);

    const parsedVideo = parseRecipe(VIDEO_RECIPE);
    if (!parsedVideo.ok) throw new Error('fixture video recipe must pass');
    const expected720 = quoteRecipeBase(parsedVideo.recipe, 0).proposedKrw;
    const expected1080 = price1080KrwFor(parsedVideo.recipe, expected720);

    const published = await makerAction(
      deps(),
      companyMaker,
      { action: 'publish', id, rights: true },
      open,
    );
    expect(published.priceKrw).toBe(expected720);

    const row = (
      await h.sql.query<{ price_krw: number; price_1080_krw: number }>(
        'select price_krw, price_1080_krw from prompt_items where id=$1',
        [published.templateId],
      )
    ).rows[0]!;
    expect(row.price_krw).toBe(expected720);
    expect(row.price_1080_krw).toBe(expected1080);
  });
});
