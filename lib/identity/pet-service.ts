import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { RenderObjectNotFound, type RenderStore } from '@/lib/renders/store';
import { cleanSlotPhoto, type SlotPhoto } from '@/lib/renders/cast-inputs';
import { checkPetPhoto, petRefusal, type PetPhotoVerdict } from '@/lib/renders/pet-photo-check';
import { hasUnsafeTextInput } from '@/lib/prompts/text-inputs';

/**
 * Permanent owner-bound pet profile vault (`identity_pets`, migration 0249).
 *
 * Symmetric with `lib/identity/selfie-service.ts`:
 *  - Every pet photo passes EXIF stripping (`cleanSlotPhoto`) + the fail-closed Gemini animal check
 *    (`checkPetPhoto`) ONCE at registration time. A human face or non-animal photo is refused before
 *    any storage object or database row is created.
 *  - Each pet carries required `name` (1..30 chars) and `gender` ('male' | 'female'), plus an
 *    owner-scoped default (`is_default`). Selecting a saved pet on any `cast='pet'` template
 *    automatically binds its photo, name, and gender without redundant Gemini checks or re-typing.
 *  - Deletion is soft (`deleted_at`): order & render lineage snapshots stay intact.
 */

export const PET_GENDERS = ['male', 'female'] as const;
export type PetGender = (typeof PET_GENDERS)[number];

export interface PetRow {
  id: string;
  user_id: string;
  input_key: string;
  sha256: string;
  width: number;
  height: number;
  name: string;
  gender: PetGender;
  photo_check: unknown;
  photo_checked_at: Date | string | null;
  is_default: boolean;
  last_used_at: Date | string | null;
  replaced_at: Date | string | null;
  deleted_at: Date | string | null;
  created_at: Date | string;
}

export interface PetView {
  id: string;
  name: string;
  gender: PetGender;
  width: number;
  height: number;
  createdAt: string;
  imageUrl: string;
  isDefault: boolean;
  lastUsedAt: string | null;
}

export interface PetLibrary {
  limit: number;
  defaultId: string | null;
  items: PetView[];
}

export interface PetDeps {
  sql: SqlRunner;
  store: RenderStore;
  now?: Date;
  limit?: number;
  petCheck?: (photo: SlotPhoto) => Promise<PetPhotoVerdict>;
}

export type SavePetFailure =
  | 'sign_in_required'
  | 'bad_photo'
  | 'bad_pet_name'
  | 'bad_pet_gender'
  | 'not_a_pet'
  | 'pet_check_unavailable'
  | 'rate_limited'
  | 'limit_reached'
  | 'not_found';

export type SavePetResult =
  | { ok: true; id: string; replaced: boolean; unchanged: boolean; pet: PetView }
  | { ok: false; code: SavePetFailure };

export type ChangePetResult =
  | { ok: true }
  | { ok: false; code: 'sign_in_required' | 'not_found' | 'invalid' | 'bad_pet_name' | 'bad_pet_gender' };

export type SavedPetRead =
  | { ok: true; photo: SlotPhoto; pet: { id: string; name: string; gender: PetGender } }
  | { ok: false; code: 'slot_missing' | 'pet_file_missing' };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIVE = 'deleted_at is null and replaced_at is null';
const ORDER = 'order by is_default desc, last_used_at desc nulls last, created_at desc, id';
const clock = (d: { now?: Date }) => d.now ?? new Date();

export const PET_DAILY_SAVES = 20;
export const PET_DEFAULT_LIMIT = 5;
export const PET_LIMIT_MAX = 10;
export const PET_NAME_MAX = 30;
export const PET_MAX_BYTES = 8 * 1024 * 1024;

export const petImageHref = (id: string) => `/api/identity/pet/${id}/image`;
export const petKey = (id: string) => `${id}/pet.png`;

export function petLimit(raw: string | undefined = process.env.IDENTITY_PET_LIMIT): number {
  const value = raw?.trim() ?? '';
  if (!/^\d+$/.test(value)) return PET_DEFAULT_LIMIT;
  const n = Number(value);
  return n < 1 ? 1 : Math.min(n, PET_LIMIT_MAX);
}

export function isPetGender(raw: unknown): raw is PetGender {
  return raw === 'male' || raw === 'female';
}

export function normalizePetName(raw: unknown): { ok: true; name: string } | { ok: false } {
  if (typeof raw !== 'string') return { ok: false };
  const cleaned = raw.replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim();
  const len = [...cleaned].length;
  if (len < 1 || len > PET_NAME_MAX) return { ok: false };
  if (hasUnsafeTextInput(cleaned)) return { ok: false };
  return { ok: true, name: cleaned };
}

export function petView(row: Pick<PetRow, 'id' | 'name' | 'gender' | 'width' | 'height' | 'created_at' | 'is_default' | 'last_used_at'>): PetView {
  return {
    id: row.id,
    name: row.name,
    gender: row.gender,
    width: row.width,
    height: row.height,
    createdAt: new Date(row.created_at).toISOString(),
    imageUrl: petImageHref(row.id),
    isDefault: row.is_default === true,
    lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
  };
}

export async function petSchemaReady(sql: SqlRunner): Promise<boolean> {
  try {
    const { rows } = await sql.query<{ ok: boolean }>("select to_regclass('public.identity_pets') is not null as ok");
    return rows[0]?.ok === true;
  } catch {
    return false;
  }
}

export async function listPets(sql: SqlRunner, userId: string): Promise<PetRow[]> {
  return (
    await sql.query<PetRow>(
      `select * from identity_pets where user_id = $1 and ${ACTIVE} ${ORDER} limit ${PET_LIMIT_MAX}`,
      [userId],
    )
  ).rows;
}

export async function petLibrary(sql: SqlRunner, userId: string, limit: number = petLimit()): Promise<PetLibrary> {
  const items = (await listPets(sql, userId)).map(petView);
  return {
    limit,
    defaultId: items.find((item) => item.isDefault)?.id ?? items[0]?.id ?? null,
    items,
  };
}

export async function currentPet(sql: SqlRunner, userId: string): Promise<PetRow | null> {
  return (
    await sql.query<PetRow>(
      `select * from identity_pets where user_id = $1 and ${ACTIVE} ${ORDER} limit 1`,
      [userId],
    )
  ).rows[0] ?? null;
}

export async function ownPet(sql: SqlRunner, userId: string, id: string): Promise<PetRow | null> {
  if (!UUID_RE.test(id)) return null;
  return (
    await sql.query<PetRow>(
      'select * from identity_pets where user_id = $1 and id = $2 and deleted_at is null',
      [userId, id],
    )
  ).rows[0] ?? null;
}

async function activePet(sql: SqlRunner, userId: string, id: string): Promise<PetRow | null> {
  if (!UUID_RE.test(id)) return null;
  return (
    await sql.query<PetRow>(
      `select * from identity_pets where user_id = $1 and id = $2 and ${ACTIVE}`,
      [userId, id],
    )
  ).rows[0] ?? null;
}

async function lockOwner(sql: SqlRunner, userId: string): Promise<boolean> {
  return (await sql.query('select id from profiles where id = $1 for update', [userId])).rows.length > 0;
}

async function restorePetFile(store: RenderStore, row: PetRow, bytes: Uint8Array): Promise<void> {
  try {
    await store.read(row.input_key);
  } catch (error) {
    if (!(error instanceof RenderObjectNotFound)) throw error;
    await store.put(row.input_key, bytes, 'image/png');
  }
}

async function normalizePetPng(photo: SlotPhoto): Promise<{ bytes: Uint8Array; width: number; height: number; mime: 'image/png' }> {
  const cleaned = await cleanSlotPhoto(photo);
  const { data, info } = await sharp(cleaned.bytes).rotate().png().toBuffer({ resolveWithObject: true });
  if (!info.width || !info.height) throw new Error('bad_pet_dimensions');
  return {
    bytes: new Uint8Array(data),
    width: info.width,
    height: info.height,
    mime: 'image/png',
  };
}

/**
 * Registers a pet permanently in `identity_pets`.
 * Runs EXIF stripping + fail-closed `checkPetPhoto` ONCE before persisting bytes or rows.
 */
export async function savePet(
  deps: PetDeps,
  userId: string | null,
  input: { bytes: Uint8Array; mime: string; name: unknown; gender: unknown; replaceId?: string },
): Promise<SavePetResult> {
  if (!userId) return { ok: false, code: 'sign_in_required' };
  const nameChecked = normalizePetName(input.name);
  if (!nameChecked.ok) return { ok: false, code: 'bad_pet_name' };
  if (!isPetGender(input.gender)) return { ok: false, code: 'bad_pet_gender' };
  if (input.replaceId !== undefined && !UUID_RE.test(input.replaceId)) return { ok: false, code: 'not_found' };

  let clean: Awaited<ReturnType<typeof normalizePetPng>>;
  try {
    clean = await normalizePetPng({ bytes: input.bytes, mime: input.mime });
  } catch {
    return { ok: false, code: 'bad_photo' };
  }

  const verdict = await (deps.petCheck ?? checkPetPhoto)({ bytes: clean.bytes, mime: clean.mime });
  const refused = petRefusal(verdict);
  if (refused) return { ok: false, code: refused };

  const sha256 = createHash('sha256').update(clean.bytes).digest('hex');
  const now = clock(deps);
  const limit = deps.limit ?? petLimit();
  const id = randomUUID();
  let written = false;

  return deps.sql.transaction(async (sql) => {
    if (!(await lockOwner(sql, userId))) return { ok: false, code: 'sign_in_required' };
    const active = await listPets(sql, userId);
    const same = active.find((row) => row.sha256 === sha256);
    if (same) {
      await restorePetFile(deps.store, same, clean.bytes);
      let updatedRow = same;
      if (same.name !== nameChecked.name || same.gender !== input.gender) {
        const res = await sql.query<PetRow>(
          'update identity_pets set name = $2, gender = $3 where id = $1 returning *',
          [same.id, nameChecked.name, input.gender],
        );
        if (res.rows[0]) updatedRow = res.rows[0];
      }
      return { ok: true, id: updatedRow.id, replaced: false, unchanged: true, pet: petView(updatedRow) };
    }

    const target = input.replaceId === undefined ? null : active.find((row) => row.id === input.replaceId) ?? null;
    if (input.replaceId !== undefined && !target) return { ok: false, code: 'not_found' };

    const recent =
      (
        await sql.query<{ n: number }>(
          'select count(*)::int n from identity_pets where user_id = $1 and created_at > $2',
          [userId, new Date(now.getTime() - 86_400_000)],
        )
      ).rows[0]?.n ?? 0;
    if (recent >= PET_DAILY_SAVES) return { ok: false, code: 'rate_limited' };
    if (!target && active.length >= limit) return { ok: false, code: 'limit_reached' };

    if (!written) {
      await deps.store.put(petKey(id), clean.bytes, 'image/png');
      written = true;
    }

    if (target) {
      await sql.query('update identity_pets set replaced_at = $2, is_default = false where id = $1', [target.id, now]);
    }
    const isDefault = target ? target.is_default : !active.some((row) => row.is_default);
    const inserted = await sql.query<PetRow>(
      `insert into identity_pets (
         id, user_id, input_key, sha256, width, height, name, gender, photo_check, photo_checked_at, is_default, created_at
       ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $10)
       returning *`,
      [
        id,
        userId,
        petKey(id),
        sha256,
        clean.width,
        clean.height,
        nameChecked.name,
        input.gender,
        JSON.stringify({ ok: true, verdict: 'pet' }),
        now,
        isDefault,
      ],
    );
    const created = inserted.rows[0]!;
    return { ok: true, id, replaced: target !== null, unchanged: false, pet: petView(created) };
  });
}

export async function updatePet(
  deps: Pick<PetDeps, 'sql' | 'now'>,
  userId: string | null,
  input: { id: string; name?: unknown; gender?: unknown; isDefault?: true },
): Promise<ChangePetResult> {
  if (!userId) return { ok: false, code: 'sign_in_required' };
  if (input.isDefault !== undefined && input.isDefault !== true) return { ok: false, code: 'invalid' };
  const nameChecked = input.name === undefined ? null : normalizePetName(input.name);
  if (nameChecked && !nameChecked.ok) return { ok: false, code: 'bad_pet_name' };
  if (input.gender !== undefined && !isPetGender(input.gender)) return { ok: false, code: 'bad_pet_gender' };
  if (input.isDefault === undefined && nameChecked === null && input.gender === undefined) {
    return { ok: false, code: 'invalid' };
  }

  return deps.sql.transaction(async (sql) => {
    if (!(await lockOwner(sql, userId))) return { ok: false, code: 'sign_in_required' };
    const target = await activePet(sql, userId, input.id);
    if (!target) return { ok: false, code: 'not_found' };
    if (input.isDefault && !target.is_default) {
      await sql.query(`update identity_pets set is_default = false where user_id = $1 and is_default and ${ACTIVE}`, [userId]);
      await sql.query('update identity_pets set is_default = true where id = $1', [target.id]);
    }
    if (nameChecked?.ok || input.gender !== undefined) {
      await sql.query('update identity_pets set name = $2, gender = $3 where id = $1', [
        target.id,
        nameChecked?.ok ? nameChecked.name : target.name,
        input.gender !== undefined ? input.gender : target.gender,
      ]);
    }
    return { ok: true };
  });
}

export async function deletePet(
  deps: Pick<PetDeps, 'sql' | 'now'>,
  userId: string | null,
  id: string,
): Promise<ChangePetResult> {
  if (!userId) return { ok: false, code: 'sign_in_required' };
  if (!UUID_RE.test(id)) return { ok: false, code: 'not_found' };

  return deps.sql.transaction(async (sql) => {
    if (!(await lockOwner(sql, userId))) return { ok: false, code: 'sign_in_required' };
    const target = await activePet(sql, userId, id);
    if (!target) return { ok: false, code: 'not_found' };
    await sql.query('update identity_pets set deleted_at = $2, is_default = false where id = $1', [target.id, clock(deps)]);
    if (target.is_default) {
      await sql.query(
        `update identity_pets set is_default = true where id = (
           select id from identity_pets where user_id = $1 and ${ACTIVE} order by created_at desc, id limit 1
         )`,
        [userId],
      );
    }
    return { ok: true };
  });
}

/**
 * Reads bytes + immutable snapshot metadata (`id`, `name`, `gender`) of an owner's active saved pet.
 * Stamps `last_used_at` and skips redundant Gemini `checkPetPhoto` since registration already passed it.
 */
export async function readSavedPet(
  sql: SqlRunner,
  store: RenderStore,
  userId: string,
  id: string,
  now: Date = new Date(),
): Promise<SavedPetRead> {
  if (!UUID_RE.test(id)) return { ok: false, code: 'slot_missing' };
  if (!(await petSchemaReady(sql))) return { ok: false, code: 'slot_missing' };
  const row = await activePet(sql, userId, id);
  if (!row) return { ok: false, code: 'slot_missing' };
  let bytes: Uint8Array;
  try {
    bytes = await store.read(row.input_key);
  } catch (error) {
    if (error instanceof RenderObjectNotFound) return { ok: false, code: 'pet_file_missing' };
    throw error;
  }
  await sql.query('update identity_pets set last_used_at = $2 where id = $1', [row.id, now]).catch(() => undefined);
  return {
    ok: true,
    photo: { bytes, mime: 'image/png' },
    pet: { id: row.id, name: row.name, gender: row.gender },
  };
}
