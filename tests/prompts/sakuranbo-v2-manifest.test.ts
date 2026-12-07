import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { administerPlatform } from '@/lib/creator-platform/admin';
import { saveMakerProfile } from '@/lib/makers/profile';
import { loadPromptCatalog } from '@/lib/prompts/catalog';
import { buildMakerRecipeFilm, registerMakerRecipeFilm, type FilmMedia } from '@/lib/prompts/maker-film';
import { loadPromptBySlug, loadPromptLook } from '@/lib/prompts/repo';
import { loadPublicRecipe } from '@/lib/recipes/public';
import { loadTemplateRecipe } from '@/lib/recipes/repo';
import { engineStepPrompt } from '@/lib/recipes/schema';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { SEEDANCE_25_PROMPT_CHARS } from '@/lib/engines/prompt-limits';
import { FIXTURE_USERS } from '@/scripts/fixtures';
import { ADMIN_VIEWER } from '../helpers/admin';
import { emptyPromptHarness, type PromptHarness } from '../helpers/prompts';

const MANIFEST_PATH = join(process.cwd(), 'content/templates/yunseolfromseoul-sakuranbo-pixel-cherry-cube.json');

const FORBIDDEN_IDENTITY_LEAKS = [
  /\bfull\s+straight\s+bangs\b/i,
  /\bfull\s+bangs\b/i,
  /\bstraight\s+bangs\b/i,
  /\bwavy\s+jet-black\s+hair\b/i,
  /\bwavy\s+black\s+hair\b/i,
  /\bjet-black\s+hair\b/i,
  /\btiny\s+beauty\s+mole\b/i,
  /\bunder-eye\s+mole\b/i,
  /\bbeauty\s+mole\b/i,
  /\bfair\s+complexion\b/i,
  /\bfair\s+skin\b/i,
  /\bfair\s+natural\s+skin\b/i,
];

describe('Sakuranbo V2 manifest & privacy/revenue contract', () => {
  const raw = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Record<string, unknown>;

  it('passes buildMakerRecipeFilm with Sakuranbo V2 prompts, hybrid Part 1 guide, #F7F6F4 wall guard, and §19.2 floors', () => {
    const built = buildMakerRecipeFilm(raw);
    expect(built.ok, built.ok ? '' : built.errors.join('\n')).toBe(true);
    if (!built.ok) return;

    const { film } = built;
    expect(film.slug).toBe('sakuranbo-pixel-cherry-cube');
    expect(film.handle).toBe('yunseolfromseoul');
    expect(film.look).toBe('female');
    expect(film.price_krw).toBe(11400);
    expect(film.price_1080_krw).toBe(27900);
    expect(film.royalty_krw).toBe(0);
    expect(film.disclosure).toEqual({ prompts: false, assets: false });
    expect(film.assets.guide1?.source_path).toContain('motion_guide_10s_hybrid_detail_fusion.mp4');
    expect(film.assets.guide2?.source_path).toContain('motion_guide_part2_14s_dsine_clay.mp4');
    expect(film.assets.master_audio?.source_path).toContain('source_full_22s_audio.mp3');

    const [part1, part2] = film.resolvedRecipe.steps;
    expect(part1?.id).toBe('part1');
    expect(part2?.id).toBe('part2');
    expect(part2?.prompt).toContain('#F7F6F4 pixel-cherry room');
    expect(part2?.prompt).toContain('No black background, no pitch-black backdrop');

    for (const step of film.resolvedRecipe.steps) {
      expect(step.prompt).not.toMatch(/@(?:image|video|audio)/i);
      expect(step.prompt).toContain('Template styling:');
      for (const leak of FORBIDDEN_IDENTITY_LEAKS) {
        expect(step.prompt).not.toMatch(leak);
      }
      const compiled = engineStepPrompt(film.resolvedRecipe, step);
      expect(compiled.length).toBeLessThanOrEqual(SEEDANCE_25_PROMPT_CHARS);
    }
  });

  describe('registerMakerRecipeFilm PGlite integration', () => {
    let harness: PromptHarness;
    let root: string;
    let store: RenderStore;
    const companyCreator = FIXTURE_USERS.pro.id;

    beforeAll(async () => {
      harness = await emptyPromptHarness();
      root = await mkdtemp(join(tmpdir(), 'twings-sakuranbo-reg-'));
      store = createLocalRenderStore(root);
      await administerPlatform(harness.sql, ADMIN_VIEWER, {
        action: 'creator',
        id: companyCreator,
        active: true,
        contract: 'company-v1',
        payout: 'company',
        reason: 'Official company creative account',
      });
      await saveMakerProfile(harness.sql, companyCreator, { handle: 'yunseolfromseoul', publicProfile: true });
    });

    afterAll(async () => {
      await harness.close();
      await rm(root, { recursive: true, force: true });
    });

    it('registers template under @yunseolfromseoul with 6 private maker assets, hidden prompts/assets, and 100% company revenue', async () => {
      const built = buildMakerRecipeFilm(raw);
      if (!built.ok) throw new Error(built.errors.join(', '));

      const makeImg = async (r: number) =>
        new Uint8Array(
          await sharp({ create: { width: 64, height: 64, channels: 3, background: { r, g: 240, b: 240 } } })
            .jpeg({ quality: 85 })
            .toBuffer(),
        );
      const mp4Guide1 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0, 0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x31]);
      const mp4Guide2 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0, 0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x32]);
      const mp3 = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0, 0, 0, 0, 0, 0, 0x11, 0x22, 0x33, 0x44]);

      const media: FilmMedia = {
        video: { bytes: mp4Guide1, mime: 'video/mp4', w: 1280, h: 720, seconds: 22.44 },
        poster: { bytes: await makeImg(220), mime: 'image/jpeg', w: 1280, h: 720 },
      };
      const assetBytes = {
        outfit: await makeImg(200),
        rabbit: await makeImg(210),
        room: await makeImg(245),
        guide1: mp4Guide1,
        guide2: mp4Guide2,
        master_audio: mp3,
      };

      const outcome = await registerMakerRecipeFilm(
        { sql: harness.sql, storage: harness.storage, renderStore: store },
        built.film,
        media,
        assetBytes,
      );
      expect(outcome).toMatchObject({ slug: 'sakuranbo-pixel-cherry-cube', status: 'created' });
      if (outcome.status !== 'created') return;

      // Idempotent on re-run
      expect(
        await registerMakerRecipeFilm(
          { sql: harness.sql, storage: harness.storage, renderStore: store },
          built.film,
          media,
          assetBytes,
        ),
      ).toEqual({ slug: 'sakuranbo-pixel-cherry-cube', status: 'exists' });

      const row = (await loadPromptBySlug(harness.sql, 'sakuranbo-pixel-cherry-cube'))!;
      expect(row.authorId).toBe(companyCreator);
      expect(row.authorHandle).toBe('yunseolfromseoul');
      expect(row.textVisibility).toBe('hidden');
      expect(row.priceKrw).toBe(11400);
      expect(row.price1080Krw).toBe(27900);
      expect(row.runtimeSeconds).toBe(22);
      expect(await loadPromptLook(harness.sql, row.id)).toBe('female');

      const storedRecipe = await loadTemplateRecipe(harness.sql, row.id);
      expect(storedRecipe?.steps).toHaveLength(2);
      expect(storedRecipe?.output).toMatchObject({
        segments: [
          { from: 'part1', startSeconds: 0, endSeconds: 8.96 },
          { from: 'part2', startSeconds: 0, endSeconds: 13.48 },
        ],
        audio: 'master_audio',
      });

      // 6 assets stored cleanly in platform_format_assets
      const formatRow = (
        await harness.sql.query<{ id: string; status: string; royalty_krw: number; look: string }>(
          'select id, status, royalty_krw, look from platform_formats where template_id = $1',
          [row.id],
        )
      ).rows[0]!;
      expect(formatRow).toMatchObject({ status: 'accepted', royalty_krw: 0, look: 'female' });
      const assetCount = (
        await harness.sql.query<{ n: number }>('select count(*)::int as n from platform_format_assets where format_id = $1', [formatRow.id])
      ).rows[0]!.n;
      expect(assetCount).toBe(6);

      // Privacy gate: both prompts and assets stay completely hidden on public/member read
      const pub = await loadPublicRecipe(harness.sql, row.id, {
        selfie: '내 사진',
        reference: '참조 {n}',
        step: '{n}단계 결과',
      });
      expect(pub).toEqual({
        presentation: 'make-first',
        intro: null,
        outro: null,
        steps: null,
        files: null,
      });

      const catalog = await loadPromptCatalog(harness.sql, { publicUrl: (key) => `/public/${key}` });
      const item = catalog.video.find((c) => c.slug === 'sakuranbo-pixel-cherry-cube');
      expect(item?.authorHandle).toBe('yunseolfromseoul');
      expect(item?.makerProfile).toBe(true);
      expect(item?.recipeOpen).toBe(false);
    });
  });
});
