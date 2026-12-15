'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { interpolate } from '@/lib/i18n/format';
import { birthYearChoices } from '@/lib/account/adult-age';
import type { PetGender, PetView } from '@/lib/identity/pet-service';

/**
 * docs/CAST-CATEGORIES.md §3 — the make card's other photos: the pet, or the person the buyer makes a
 * couple template with. Nothing is uploaded here: the files stay in the browser until the make
 * request, which shrinks and sends them with the order. The buyer's own selfie keeps its own panel and
 * rules (SelfieSheet); this never touches it.
 *
 * The partner photo carries one plain confirmation (the other person agreed); the pay button waits for it.
 *
 * docs/PERSONAL-STUDIO.md §6.1 — `adult`: the access call says the Sunra face switch is on and this account
 * has no passing 19+ answer yet. Only then, and only beside a partner photo, the card also asks for a birth
 * year and one "19 or older" box, and the pay button waits for both. The server decides on its own.
 */

export interface CastPhotoState {
  pet: File | null;
  /** Saved `identity_pets.id` selected from the user's permanent pet vault (auto-fills name & gender). */
  petId?: string | null;
  petName?: string;
  petGender?: PetGender | '';
  partner: File | null;
  partnerConsent: boolean;
  /** '' until a year is picked. Sent as `birthYear` only when asked. */
  birthYear: string;
  adultAttested: boolean;
}
export const EMPTY_CAST_PHOTOS: CastPhotoState = {
  pet: null,
  petId: null,
  petName: '',
  petGender: '',
  partner: null,
  partnerConsent: false,
  birthYear: '',
  adultAttested: false,
};

export function castPhotosReady(need: { pet: boolean; partner: boolean }, value: CastPhotoState, adult = false): boolean {
  return (!need.pet || Boolean(value.petId) || value.pet !== null)
    && (!need.partner || (value.partner !== null && value.partnerConsent))
    && (!need.partner || !adult || (value.birthYear !== '' && value.adultAttested));
}

type Copy = Dictionary['cast']['photo'];

function PhotoPicker({ slot, title, hint, tips, file, onFile, copy, disabled }: {
  slot: 'pet' | 'partner';
  title: string;
  hint: string;
  tips?: string[];
  file: File | null;
  onFile(file: File | null): void;
  copy: Copy;
  disabled?: boolean;
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <div data-cast-photo={slot} data-cast-photo-set={file ? 'true' : 'false'}>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-black/65">{hint}</p>
      {tips && tips.length > 0 && (
        <ul data-cast-photo-tips className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-black/75">
          {tips.map((tip) => (
            <li key={tip} className="inline-flex items-center gap-1"><span aria-hidden="true" className="text-accent">✓</span>{tip}</li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex items-center gap-3">
        <div className="aspect-[4/5] w-20 shrink-0 overflow-hidden rounded-xl border border-dashed border-black/20 bg-white">
          {preview && (
            // eslint-disable-next-line @next/next/no-img-element -- a local object URL, never leaves the browser
            <img src={preview} alt="" className="h-full w-full object-cover" />
          )}
        </div>
        <input
          ref={input}
          id={inputId}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          disabled={disabled}
          data-cast-photo-input={slot}
          onChange={(event) => onFile(event.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          data-cast-photo-choose={slot}
          disabled={disabled}
          onClick={() => input.current?.click()}
          className="inline-flex min-h-11 items-center rounded-full border border-black/15 bg-white px-4 text-sm font-medium transition-colors hover:border-black/40 disabled:opacity-60"
        >
          {file ? copy.change : copy.choose}
        </button>
      </div>
    </div>
  );
}

function AdultFields({ value, onChange, copy, disabled }: { value: CastPhotoState; onChange(next: CastPhotoState): void; copy: Copy; disabled?: boolean }) {
  const yearId = useId();
  const hintId = useId();
  const years = useMemo(() => birthYearChoices(new Date()), []);
  return (
    <div data-adult-check className="mt-5 flex flex-col gap-2">
      <label htmlFor={yearId} className="text-sm font-semibold">{copy.birthYearLabel}</label>
      <select
        id={yearId}
        data-adult-birth-year
        value={value.birthYear}
        disabled={disabled}
        aria-describedby={hintId}
        onChange={(event) => onChange({ ...value, birthYear: event.target.value })}
        className="min-h-11 w-full max-w-60 rounded-xl border border-black/15 bg-white px-4 text-sm transition-colors hover:border-black/40 disabled:opacity-60"
      >
        <option value="">{copy.birthYearPlaceholder}</option>
        {years.map((year) => <option key={year} value={String(year)}>{year}</option>)}
      </select>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm leading-relaxed"><input
        data-adult-attest
        type="checkbox"
        checked={value.adultAttested}
        disabled={disabled}
        onChange={(event) => onChange({ ...value, adultAttested: event.target.checked })}
        className="size-4 shrink-0 accent-black"
      /><span>{copy.adultAttest}</span></label>
      <p id={hintId} className="text-xs leading-relaxed text-black/65">{copy.adultHint}</p>
    </div>
  );
}

function SavedPetVaultPicker({
  savedPets,
  value,
  onChange,
  onPetsUpdated,
  copy,
  disabled,
}: {
  savedPets: PetView[];
  value: CastPhotoState;
  onChange(next: CastPhotoState): void;
  onPetsUpdated?: (pets: PetView[]) => void;
  copy: Copy;
  disabled?: boolean;
}) {
  const [registering, setRegistering] = useState(savedPets.length === 0);
  const [photo, setPhoto] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [gender, setGender] = useState<PetGender | ''>('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const nameId = useId();

  const selected = savedPets.find((p) => p.id === value.petId) ?? savedPets[0] ?? null;

  async function saveNewPet() {
    if (!photo || !name.trim() || !gender) return;
    setSaving(true);
    setErr(null);
    try {
      const form = new FormData();
      form.set('photo', photo);
      form.set('name', name.trim());
      form.set('gender', gender);
      const res = await fetch('/api/identity/pet', { method: 'POST', body: form, credentials: 'same-origin' });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        pet?: PetView;
        library?: { items?: PetView[] };
      };
      if (!res.ok || !body.ok || !body.pet) {
        setErr(body.code === 'not_a_pet' ? copy.petHint : copy.needPet);
        return;
      }
      if (Array.isArray(body.library?.items)) {
        onPetsUpdated?.(body.library.items);
      }
      onChange({
        ...value,
        pet: null,
        petId: body.pet.id,
        petName: body.pet.name,
        petGender: body.pet.gender,
      });
      setPhoto(null);
      setName('');
      setGender('');
      setRegistering(false);
    } catch {
      setErr(copy.needPet);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div data-cast-photo="pet" data-cast-photo-set={value.petId || value.pet ? 'true' : 'false'} className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{copy.petTitle}</h3>
        {savedPets.length > 0 ? (
          <button
            type="button"
            disabled={disabled || saving}
            onClick={() => setRegistering((prev) => !prev)}
            className="text-xs font-medium text-black/65 underline underline-offset-4 hover:text-black"
          >
            {registering ? copy.petCancelAdd : copy.petAddAnother}
          </button>
        ) : null}
      </div>

      {!registering && selected ? (
        <div data-saved-pet-card className="space-y-3 rounded-2xl border border-black/10 bg-white p-3.5">
          <div className="flex items-center gap-3">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-black/5">
              {/* eslint-disable-next-line @next/next/no-img-element -- owner-only private route */}
              <img src={selected.imageUrl} alt={selected.name} className="h-full w-full object-cover" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#09090B]">
                {interpolate(copy.petVaultPrompt, {
                  name: selected.name,
                  gender: selected.gender === 'female' ? copy.petFemale : copy.petMale,
                })}
              </p>
              <p className="mt-0.5 text-xs text-black/55">
                {selected.name} · {selected.gender === 'female' ? copy.petFemale : copy.petMale}
              </p>
            </div>
          </div>
          {savedPets.length > 1 ? (
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={copy.petVaultTitle}>
              {savedPets.map((item) => {
                const active = item.id === (value.petId ?? selected.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-saved-pet-pick={item.id}
                    disabled={disabled}
                    onClick={() =>
                      onChange({
                        ...value,
                        pet: null,
                        petId: item.id,
                        petName: item.name,
                        petGender: item.gender,
                      })
                    }
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[#09090B] bg-[#09090B] text-white'
                        : 'border-black/15 bg-white text-[#09090B] hover:border-black/40'
                    }`}
                  >
                    <span>{item.name}</span>
                    <span className="opacity-75">({item.gender === 'female' ? copy.petFemale : copy.petMale})</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : (
        <div data-pet-inline-register className="space-y-3 rounded-2xl border border-black/10 bg-white p-3.5">
          <p className="text-xs leading-relaxed text-black/65">{copy.petHint}</p>
          <ul data-cast-photo-tips className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-black/75">
            {[copy.petTips.face, copy.petTips.body, copy.petTips.alone].map((tip) => (
              <li key={tip} className="inline-flex items-center gap-1"><span aria-hidden="true" className="text-accent">✓</span>{tip}</li>
            ))}
          </ul>
          <div className="flex items-center gap-3">
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={disabled || saving}
              data-cast-photo-input="pet"
              onChange={(event) => {
                const nextFile = event.target.files?.[0] ?? null;
                setPhoto(nextFile);
                onChange({ ...value, pet: nextFile, petId: null });
              }}
            />
            <button
              type="button"
              data-cast-photo-choose="pet"
              disabled={disabled || saving}
              onClick={() => inputRef.current?.click()}
              className="inline-flex min-h-10 items-center rounded-full border border-black/15 bg-white px-4 text-xs font-medium hover:border-black/40"
            >
              {photo ? copy.change : copy.choose}
            </button>
            {photo ? <span className="truncate text-xs text-black/60">{photo.name}</span> : null}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label htmlFor={nameId} className="block text-xs font-medium text-black/75">
                {copy.petNameLabel}
              </label>
              <input
                id={nameId}
                data-cast-pet-name
                type="text"
                maxLength={30}
                value={name}
                disabled={disabled || saving}
                placeholder={copy.petNamePlaceholder}
                onChange={(ev) => {
                  setName(ev.target.value);
                  onChange({ ...value, petName: ev.target.value });
                }}
                className="mt-1 min-h-10 w-full rounded-xl border border-black/15 bg-white px-3 text-sm"
              />
            </div>
            <div>
              <span className="block text-xs font-medium text-black/75">{copy.petGenderLabel}</span>
              <div className="mt-1 flex gap-1.5">
                {(['female', 'male'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    data-cast-pet-gender={g}
                    aria-pressed={gender === g}
                    disabled={disabled || saving}
                    onClick={() => {
                      setGender(g);
                      onChange({ ...value, petGender: g });
                    }}
                    className={`min-h-10 flex-1 rounded-xl border text-xs font-semibold ${
                      gender === g
                        ? 'border-[#09090B] bg-[#09090B] text-white'
                        : 'border-black/15 bg-white text-black/75'
                    }`}
                  >
                    {g === 'female' ? copy.petFemale : copy.petMale}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {err ? <p role="alert" className="text-xs text-red-600">{err}</p> : null}
          <button
            type="button"
            data-cast-pet-save
            disabled={disabled || saving || !photo || !name.trim() || !gender}
            onClick={() => void saveNewPet()}
            className="inline-flex min-h-10 items-center rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white disabled:opacity-40"
          >
            {saving ? copy.petSaving : copy.petSaveCta}
          </button>
        </div>
      )}
    </div>
  );
}

export function CastPhotoFields({
  need,
  value,
  onChange,
  copy,
  disabled,
  adult = false,
  savedPets,
  enablePetVault = false,
  onPetsUpdated,
}: {
  need: { pet: boolean; partner: boolean };
  value: CastPhotoState;
  onChange(next: CastPhotoState): void;
  copy: Copy;
  disabled?: boolean;
  /** Ask the 19+ question beside the partner photo (see the file comment). */
  adult?: boolean;
  savedPets?: PetView[];
  enablePetVault?: boolean;
  onPetsUpdated?: (pets: PetView[]) => void;
}) {
  if (!need.pet && !need.partner) return null;
  const usePetVault = enablePetVault || Boolean(savedPets && savedPets.length > 0);
  return (
    <div data-cast-photos className="flex flex-col gap-5">
      {need.pet &&
        (usePetVault ? (
          <SavedPetVaultPicker
            savedPets={savedPets ?? []}
            value={value}
            onChange={onChange}
            onPetsUpdated={onPetsUpdated}
            copy={copy}
            disabled={disabled}
          />
        ) : (
          <PhotoPicker
            slot="pet"
            title={copy.petTitle}
            hint={copy.petHint}
            tips={[copy.petTips.face, copy.petTips.body, copy.petTips.alone]}
            file={value.pet}
            onFile={(pet) => onChange({ ...value, pet })}
            copy={copy}
            disabled={disabled}
          />
        ))}
      {need.partner && (
        <div>
          <PhotoPicker
            slot="partner"
            title={copy.partnerTitle}
            hint={copy.partnerHint}
            file={value.partner}
            onFile={(partner) => onChange({ ...value, partner, partnerConsent: partner === value.partner ? value.partnerConsent : false })}
            copy={copy}
            disabled={disabled}
          />
          <label className="mt-3 flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
            <input
              data-partner-consent
              type="checkbox"
              checked={value.partnerConsent}
              disabled={disabled || value.partner === null}
              onChange={(event) => onChange({ ...value, partnerConsent: event.target.checked })}
              className="mt-1 size-4 shrink-0 accent-black"
            />
            <span>{copy.partnerConsent}</span>
          </label>
          {adult && <AdultFields value={value} onChange={onChange} copy={copy} disabled={disabled} />}
        </div>
      )}
    </div>
  );
}

/** The one line under the pay button that says what is still missing, or null when nothing is. */
export function castPhotoHint(need: { pet: boolean; partner: boolean }, value: CastPhotoState, copy: Copy, adult = false): string | null {
  if (need.pet && !value.petId && !value.pet) return copy.needPet;
  if (need.partner && !value.partner) return copy.needPartner;
  if (need.partner && !value.partnerConsent) return copy.needConsent;
  if (need.partner && adult && (value.birthYear === '' || !value.adultAttested)) return copy.needAdult;
  return null;
}
