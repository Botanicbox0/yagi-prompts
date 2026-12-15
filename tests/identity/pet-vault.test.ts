import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { billingDb, seedProfile, USER, type BillingHarness } from '@/tests/helpers/billing';
import { RenderObjectNotFound, type RenderStore } from '@/lib/renders/store';
import {
  deletePet,
  listPets,
  normalizePetName,
  petLibrary,
  petLimit,
  readSavedPet,
  savePet,
  updatePet,
  type PetDeps,
} from '@/lib/identity/pet-service';
import { orderPhotos } from '@/lib/renders/cast-form';
import { saveSelfie } from '@/lib/identity/selfie-service';

describe('permanent pet profile vault (identity_pets)', () => {
  let h: BillingHarness;
  let objects: Map<string, Uint8Array>;
  const picture = async (color: string, width = 320, height = 320) =>
    new Uint8Array(await sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer());
  const store = (): RenderStore => ({
    name: 'local',
    put: async (k, b) => {
      objects.set(k, b);
    },
    read: async (k) => {
      const b = objects.get(k);
      if (!b) throw new RenderObjectNotFound(k);
      return b;
    },
    url: async () => null,
  });

  beforeEach(async () => {
    h = await billingDb();
    await seedProfile(h.sql, { id: USER.buyer });
    await seedProfile(h.sql, { id: USER.other });
    objects = new Map();
  });

  afterEach(async () => h.close());

  it('validates pet names across Korean/English/Japanese/French and rejects prompt-injection delimiters', () => {
    expect(normalizePetName(' 보리 ')).toEqual({ ok: true, name: '보리' });
    expect(normalizePetName('몽실')).toEqual({ ok: true, name: '몽실' });
    expect(normalizePetName('Coco')).toEqual({ ok: true, name: 'Coco' });
    expect(normalizePetName('モモ')).toEqual({ ok: true, name: 'モモ' });
    expect(normalizePetName('Léo')).toEqual({ ok: true, name: 'Léo' });
    expect(normalizePetName('   ')).toEqual({ ok: false });
    expect(normalizePetName('a'.repeat(31))).toEqual({ ok: false });
    expect(normalizePetName('{{pet_name}}')).toEqual({ ok: false });
    expect(normalizePetName('@image1')).toEqual({ ok: false });
    expect(petLimit(undefined)).toBe(5);
    expect(petLimit('12')).toBe(10);
  });

  it('runs fail-closed petCheck ONCE at registration, rejects humans/errors, and persists name+gender+default', async () => {
    const bytes = await picture('#eaba80');
    const petCheck = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, reason: 'person' as const })
      .mockResolvedValueOnce({ ok: false, reason: 'unchecked' as const })
      .mockResolvedValueOnce({ ok: true as const });
    const deps: PetDeps = { sql: h.sql, store: store(), now: new Date('2026-12-16T01:00:00Z'), petCheck };

    expect(await savePet(deps, USER.buyer, { bytes, mime: 'image/png', name: '', gender: 'female' })).toEqual({
      ok: false,
      code: 'bad_pet_name',
    });
    expect(await savePet(deps, USER.buyer, { bytes, mime: 'image/png', name: '보리', gender: 'unknown' })).toEqual({
      ok: false,
      code: 'bad_pet_gender',
    });
    expect(await savePet(deps, USER.buyer, { bytes, mime: 'image/png', name: '보리', gender: 'female' })).toEqual({
      ok: false,
      code: 'not_a_pet',
    });
    expect(await savePet(deps, USER.buyer, { bytes, mime: 'image/png', name: '보리', gender: 'female' })).toEqual({
      ok: false,
      code: 'pet_check_unavailable',
    });
    expect(objects.size).toBe(0);

    const saved = await savePet(deps, USER.buyer, { bytes, mime: 'image/png', name: '보리', gender: 'female' });
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected saved');
    expect(saved.pet).toMatchObject({ name: '보리', gender: 'female', isDefault: true });
    expect(petCheck).toHaveBeenCalledTimes(3);

    // Owner isolation: other user cannot read or update buyer's pet.
    expect(await readSavedPet(h.sql, store(), USER.other, saved.id)).toEqual({ ok: false, code: 'slot_missing' });
    expect(await updatePet({ sql: h.sql }, USER.other, { id: saved.id, name: '탈취' })).toEqual({
      ok: false,
      code: 'not_found',
    });

    // Reading for order returns snapshot metadata without invoking petCheck again.
    const read = await readSavedPet(h.sql, store(), USER.buyer, saved.id, new Date('2026-12-16T02:00:00Z'));
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.pet).toEqual({ id: saved.id, name: '보리', gender: 'female' });
      expect(read.photo.bytes.byteLength).toBeGreaterThan(0);
    }
    expect(petCheck).toHaveBeenCalledTimes(3);
  });

  it('supports updating name/gender/default and hands off default on soft delete', async () => {
    const petCheck = vi.fn().mockResolvedValue({ ok: true as const });
    const deps: PetDeps = { sql: h.sql, store: store(), now: new Date('2026-12-16T01:00:00Z'), petCheck };

    const first = await savePet(deps, USER.buyer, { bytes: await picture('#eaba80'), mime: 'image/png', name: '보리', gender: 'female' });
    const second = await savePet(
      { ...deps, now: new Date('2026-12-16T01:05:00Z') },
      USER.buyer,
      { bytes: await picture('#90a0b0'), mime: 'image/png', name: '몽실', gender: 'male' },
    );
    if (!first.ok || !second.ok) throw new Error('expected both pets saved');

    expect(await updatePet({ sql: h.sql }, USER.buyer, { id: second.id, name: '코코', gender: 'female', isDefault: true })).toEqual({ ok: true });
    const lib = await petLibrary(h.sql, USER.buyer, 5);
    expect(lib.defaultId).toBe(second.id);
    expect(lib.items[0]).toMatchObject({ id: second.id, name: '코코', gender: 'female', isDefault: true });

    expect(await deletePet({ sql: h.sql }, USER.buyer, second.id)).toEqual({ ok: true });
    const remaining = await listPets(h.sql, USER.buyer);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]).toMatchObject({ id: first.id, is_default: true });
  });

  it('orderPhotos resolves saved petId without re-calling Gemini petCheck and captures immutable petSnapshot', async () => {
    const prevCastPet = process.env.TWINGS_PET_TEMPLATES;
    process.env.TWINGS_PET_TEMPLATES = 'on';
    try {
      const memStore = store();
      const selfieRes = await saveSelfie(
        { sql: h.sql, store: memStore, now: new Date('2026-12-16T01:00:00Z'), limit: 2 },
        USER.buyer,
        { bytes: await picture('#c8b8a8', 400, 500), mime: 'image/png', consent: true },
      );
      if (!selfieRes.ok) throw new Error(selfieRes.code);

      const regCheck = vi.fn().mockResolvedValue({ ok: true as const });
      const petRes = await savePet(
        { sql: h.sql, store: memStore, now: new Date('2026-12-16T01:00:00Z'), petCheck: regCheck },
        USER.buyer,
        { bytes: await picture('#eaba80', 320, 320), mime: 'image/png', name: '보리', gender: 'female' },
      );
      if (!petRes.ok) throw new Error(petRes.code);

      const templateId = '40000000-0000-4000-8000-000000000249';
      const recipe = {
        version: 2,
        slots: {
          selfie: { kind: 'image', source: 'user', required: true },
          pet: { kind: 'image', source: 'user', required: true, role: 'pet' },
        },
        steps: [
          {
            id: 'scene',
            kind: 'image',
            engine: 'gpt-image-2',
            inputs: ['selfie', 'pet'],
            prompt: 'A cozy retro apartment portrait of {{selfie}} and {{pet}} together.',
            params: { aspect: '4:5' },
          },
        ],
        output: { from: 'scene' },
      };
      await h.sql.query(
        `insert into prompt_items (id, slug, source, status, published_at, title, prompt_text, text_visibility, medium, cast_kind, models, recipe, price_krw)
         values ($1, 'pet-vault-test', 'yagi', 'published', now(), 'Pet Vault Test', 'fallback prompt text', 'pro', 'image', 'pet', ARRAY['gpt-image-2'], $2::jsonb, 1500)`,
        [templateId, JSON.stringify(recipe)],
      );

      const orderCheck = vi.fn().mockRejectedValue(new Error('must not re-run petCheck on saved pet'));
      const form = new FormData();
      form.set('template', 'pet-vault-test');
      form.set('selfieId', selfieRes.id);
      form.set('petId', petRes.id);

      const res = await orderPhotos(h.sql, memStore, USER.buyer, form, { petCheck: orderCheck });
      expect(res.ok).toBe(true);
      if (!res.ok) throw new Error(res.code);
      expect(orderCheck).not.toHaveBeenCalled();
      expect(res.petSnapshot).toEqual({ petId: petRes.id, petName: '보리', petGender: 'female' });
      expect(res.extras.pet?.bytes.byteLength).toBeGreaterThan(0);
    } finally {
      if (prevCastPet === undefined) delete process.env.TWINGS_PET_TEMPLATES;
      else process.env.TWINGS_PET_TEMPLATES = prevCastPet;
    }
  });
});
