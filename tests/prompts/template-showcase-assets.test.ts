import { randomBytes, randomUUID } from 'node:crypto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { TransformStrip } from '@/components/prompts/template-gallery';
import { insertPrompt } from '@/lib/prompts/repo';
import {
  classifyTemplateAssetCategory,
  loadPublicTemplateAssets,
  resolvePublicTemplateAsset,
  templateAssetPreviewHref,
} from '@/lib/prompts/template-assets';
import { bypassConsumerLocale } from '@/lib/routing/surfaces';
import { freshDb, runner } from '../helpers/pglite';
import { seedFormatTemplate } from '../helpers/format-fixture';
import type { Recipe } from '@/lib/recipes/schema';

const routeState = vi.hoisted(() => ({
  sql: null as ReturnType<typeof runner> | null,
  objects: new Map<string, Uint8Array>(),
}));

vi.mock('@/lib/db/connect', () => ({ getSqlRunner: async () => routeState.sql }));
vi.mock('@/lib/renders/store', async () => {
  const actual = await vi.importActual<typeof import('@/lib/renders/store')>('@/lib/renders/store');
  return {
    ...actual,
    getRenderStore: async () => ({
      read: async (key: string) => {
        const buf = routeState.objects.get(key);
        if (!buf) throw new actual.RenderObjectNotFound(key);
        return buf;
      },
    }),
  };
});

import { GET as templateMediaGET } from '@/app/template-media/[file]/route';

const hex32 = () => randomBytes(16).toString('hex');
const hex64 = () => randomBytes(32).toString('hex');

describe('template showcase assets & /template-media/[file]', () => {
  let db: PGlite;
  const sql = () => runner(db);

  beforeEach(async () => {
    db = await freshDb();
    routeState.sql = sql();
    routeState.objects.clear();
  });

  afterEach(async () => {
    routeState.sql = null;
    await db.close();
  });

  it('exposes non-person image slots on company-payout formats even when disclosure.assets is false, while hiding video/audio/person slots', async () => {
    const outfitId = `ast_${hex32()}`;
    const rabbitId = `ast_${hex32()}`;
    const roomId = `ast_${hex32()}`;
    const faceId = `ast_${hex32()}`;
    const motionId = `ast_${hex32()}`;

    const recipe: Recipe = {
      version: 2,
      slots: {
        selfie: { kind: 'image', source: 'user', required: true },
        room: { kind: 'image', source: 'creator', asset: roomId, role: 'scene' },
        outfit: { kind: 'image', source: 'creator', asset: outfitId, role: 'look' },
        rabbit: { kind: 'image', source: 'creator', asset: rabbitId, role: 'product' },
        person_ref: { kind: 'image', source: 'creator', asset: faceId, role: 'person' },
        guide1: { kind: 'video', source: 'creator', asset: motionId, durationSeconds: 8 },
      },
      steps: [
        {
          id: 'dance',
          kind: 'video',
          engine: 'seedance-2.5',
          inputs: ['selfie', 'outfit', 'rabbit', 'room', 'person_ref', 'guide1'],
          prompt: '{{selfie}} wearing {{outfit}} beside {{rabbit}} in {{room}} following {{guide1}} and {{person_ref}}.',
          params: { aspect: '9:16', duration: 8, resolution: '720p' },
        },
      ],
      output: { from: 'dance' },
    };

    const fx = await seedFormatTemplate(sql(), {
      payout: 'company',
      disclosure: { prompts: false, assets: false },
      recipe,
      slug: 'sakuranbo-test',
    });

    for (const [id, kind, mime, person] of [
      [roomId, 'image', 'image/jpeg', false],
      [outfitId, 'image', 'image/png', false],
      [rabbitId, 'image', 'image/jpeg', false],
      [faceId, 'image', 'image/jpeg', true],
      [motionId, 'video', 'video/mp4', false],
    ] as const) {
      await sql().query(
        `insert into platform_format_assets (id, format_id, user_id, role, kind, storage_key, mime, bytes, sha256, contains_person)
         values ($1, $2, $3, 'reference', $4, $5, $6, 1234, $7, $8)`,
        [id, fx.formatId, fx.ownerId, kind, `${fx.formatId}/${id}.bin`, mime, hex64(), person],
      );
    }

    const assets = await loadPublicTemplateAssets(sql(), fx.templateId);
    expect(assets).toEqual([
      { id: outfitId, key: 'outfit', category: 'outfit', src: templateAssetPreviewHref(outfitId) },
      { id: rabbitId, key: 'rabbit', category: 'character', src: templateAssetPreviewHref(rabbitId) },
      { id: roomId, key: 'room', category: 'scene', src: templateAssetPreviewHref(roomId) },
    ]);

    expect(await resolvePublicTemplateAsset(sql(), outfitId)).toEqual({
      key: `${fx.formatId}/${outfitId}.bin`,
      mime: 'image/png',
    });
    expect(await resolvePublicTemplateAsset(sql(), faceId)).toBeNull();
    expect(await resolvePublicTemplateAsset(sql(), motionId)).toBeNull();
  });

  it('blocks undisclosed external-payout creator assets, and opens them once disclosure.assets is true', async () => {
    const assetA = `ast_${hex32()}`;
    const assetB = `ast_${hex32()}`;

    const mk = async (payout: 'external', disclose: boolean, assetId: string, slug: string) => {
      const fx = await seedFormatTemplate(sql(), {
        payout,
        disclosure: { prompts: true, assets: disclose },
        slug,
        recipe: {
          version: 2,
          slots: {
            selfie: { kind: 'image', source: 'user', required: true },
            outfit: { kind: 'image', source: 'creator', asset: assetId, role: 'look' },
          },
          steps: [
            {
              id: 'film',
              kind: 'video',
              engine: 'seedance-2.5',
              inputs: ['selfie', 'outfit'],
              prompt: '{{selfie}} wearing {{outfit}}.',
              params: { aspect: '9:16', duration: 8, resolution: '720p' },
            },
          ],
          output: { from: 'film' },
        },
      });
      await sql().query(
        `insert into platform_format_assets (id, format_id, user_id, role, kind, storage_key, mime, bytes, sha256, contains_person)
         values ($1, $2, $3, 'reference', 'image', $4, 'image/jpeg', 1000, $5, false)`,
        [assetId, fx.formatId, fx.ownerId, `${fx.formatId}/${assetId}.jpg`, hex64()],
      );
      return fx;
    };

    const hiddenFx = await mk('external', false, assetA, 'ext-hidden');
    const openFx = await mk('external', true, assetB, 'ext-open');

    expect(await loadPublicTemplateAssets(sql(), hiddenFx.templateId)).toEqual([]);
    expect(await resolvePublicTemplateAsset(sql(), assetA)).toBeNull();

    expect(await loadPublicTemplateAssets(sql(), openFx.templateId)).toEqual([
      { id: assetB, key: 'outfit', category: 'outfit', src: templateAssetPreviewHref(assetB) },
    ]);
    expect(await resolvePublicTemplateAsset(sql(), assetB)).toEqual({
      key: `${openFx.formatId}/${assetB}.jpg`,
      mime: 'image/jpeg',
    });
  });

  it('resolves non-person studio_reference_assets attached to a published studio template while excluding logos and unpublished templates', async () => {
    const promptId = randomUUID();
    const draftId = randomUUID();
    const ownerId = randomUUID();
    await sql().query('insert into auth.users (id) values ($1)', [ownerId]);
    await sql().query('insert into profiles (id, email) values ($1, $2)', [ownerId, 'admin@example.test']);

    await insertPrompt(sql(), {
      id: promptId,
      slug: 'studio-showcase-ref',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      models: ['seedance-2.5'],
      title: 'Studio showcase',
      titleKo: '스튜디오 쇼케이스',
      promptText: 'Portrait wearing @image1 and standing in @image2.',
      textVisibility: 'pro',
      media: null,
      useCase: [],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: 5,
      aspectDefault: '9:16',
      priceCents: 200,
      priceKrw: 2000,
      publishedAt: 'now',
    });
    await insertPrompt(sql(), {
      id: draftId,
      slug: 'studio-draft-ref',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'pending',
      models: ['seedance-2.5'],
      title: 'Draft',
      titleKo: '초안',
      promptText: 'Draft prompt wearing @image1.',
      textVisibility: 'hidden',
      media: null,
      useCase: [],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: 5,
      aspectDefault: '9:16',
      priceCents: 200,
      priceKrw: 2000,
      publishedAt: 'now',
    });

    const dressAsset = `ast_${hex32()}`;
    const logoAsset = `ast_${hex32()}`;
    const draftAsset = `ast_${hex32()}`;
    for (const [id, role] of [
      [dressAsset, 'look'],
      [logoAsset, 'logo'],
      [draftAsset, 'prop'],
    ] as const) {
      await sql().query(
        `insert into studio_reference_assets (id, kind, role, label, storage_key, mime, bytes, sha256, contains_person, reusable, created_by)
         values ($1, 'image', $2, $2, $3, 'image/png', 1000, $4, false, true, $5)`,
        [id, role, `${promptId}/${id}.png`, hex64(), ownerId],
      );
    }

    await sql().query(
      `insert into prompt_item_references (prompt_id, asset_id, position, slot_key) values ($1, $2, 1, 'dress'), ($1, $3, 2, 'logo')`,
      [promptId, dressAsset, logoAsset],
    );
    await sql().query(
      `insert into prompt_item_references (prompt_id, asset_id, position, slot_key) values ($1, $2, 1, 'prop')`,
      [draftId, draftAsset],
    );

    expect(await loadPublicTemplateAssets(sql(), promptId)).toEqual([
      { id: dressAsset, key: 'dress', category: 'dress', src: templateAssetPreviewHref(dressAsset) },
    ]);
    expect(await resolvePublicTemplateAsset(sql(), logoAsset)).toBeNull();
    expect(await resolvePublicTemplateAsset(sql(), draftAsset)).toBeNull();
    expect(await loadPublicTemplateAssets(sql(), draftId)).toEqual([]);
  });

  it('serves a resized <=320px WebP preview from /template-media/[file] with public cache headers and returns 404 on invalid handles', async () => {
    const assetId = `ast_${hex32()}`;
    const fx = await seedFormatTemplate(sql(), {
      payout: 'company',
      disclosure: { prompts: false, assets: false },
      slug: 'sakuranbo-route-test',
      recipe: {
        version: 2,
        slots: {
          selfie: { kind: 'image', source: 'user', required: true },
          outfit: { kind: 'image', source: 'creator', asset: assetId, role: 'look' },
        },
        steps: [
          {
            id: 'dance',
            kind: 'video',
            engine: 'seedance-2.5',
            inputs: ['selfie', 'outfit'],
            prompt: '{{selfie}} wearing {{outfit}}.',
            params: { aspect: '9:16', duration: 8, resolution: '720p' },
          },
        ],
        output: { from: 'dance' },
      },
    });
    const key = `${fx.formatId}/${assetId}.png`;
    await sql().query(
      `insert into platform_format_assets (id, format_id, user_id, role, kind, storage_key, mime, bytes, sha256, contains_person)
       values ($1, $2, $3, 'reference', 'image', $4, 'image/png', 4000, $5, false)`,
      [assetId, fx.formatId, fx.ownerId, key, hex64()],
    );

    const bigPng = await sharp({
      create: { width: 800, height: 1000, channels: 3, background: { r: 220, g: 40, b: 80 } },
    })
      .png()
      .toBuffer();
    routeState.objects.set(key, new Uint8Array(bigPng));

    expect(bypassConsumerLocale(`/template-media/${assetId}.webp`)).toBe(true);

    const okRes = await templateMediaGET(new Request(`https://twings.app/template-media/${assetId}.webp`), {
      params: Promise.resolve({ file: `${assetId}.webp` }),
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('content-type')).toBe('image/webp');
    expect(okRes.headers.get('cache-control')).toContain('public');

    const body = Buffer.from(await okRes.arrayBuffer());
    const meta = await sharp(body).metadata();
    expect(meta.format).toBe('webp');
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(320);

    for (const bad of ['not-an-asset.webp', `${assetId}.png`, `ast_${'0'.repeat(32)}.webp`, '../secret.webp']) {
      const res = await templateMediaGET(new Request(`https://twings.app/template-media/${bad}`), {
        params: Promise.resolve({ file: bad }),
      });
      expect(res.status, bad).toBe(404);
    }
  });

  it('classifies common slot names cleanly and renders TransformStrip with inserted template assets + clean selfie slot', () => {
    expect(classifyTemplateAssetCategory('dress')).toBe('dress');
    expect(classifyTemplateAssetCategory('outfit', 'look')).toBe('outfit');
    expect(classifyTemplateAssetCategory('rabbit', 'product')).toBe('character');
    expect(classifyTemplateAssetCategory('room', 'scene')).toBe('scene');
    expect(classifyTemplateAssetCategory('mic_prop')).toBe('prop');

    const html = renderToStaticMarkup(
      createElement(TransformStrip, {
        lead: '이 에셋에 내 셀카 한 장을 더해 완성돼요',
        selfieLabel: '내 셀카',
        makeHref: '#make',
        poster: { src: '/poster.jpg', w: 1920, h: 1080 },
        aspect: '16:9',
        assets: [
          { id: 'ast_1', key: 'outfit', src: '/template-media/ast_1.webp', label: '의상' },
          { id: 'ast_2', key: 'rabbit', src: '/template-media/ast_2.webp', label: '캐릭터' },
          { id: 'ast_3', key: 'room', src: '/template-media/ast_3.webp', label: '배경' },
        ],
      }),
    );
    expect(html).toContain('data-template-assets');
    expect(html).toContain('data-template-asset="outfit"');
    expect(html).toContain('data-template-asset="rabbit"');
    expect(html).toContain('data-template-asset="room"');
    expect(html).toContain('/template-media/ast_1.webp');
    expect(html).toContain('data-selfie-tile="empty"');
    expect(html).toContain('href="#make"');
  });
});
