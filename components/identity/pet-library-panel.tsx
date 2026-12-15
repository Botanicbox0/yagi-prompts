'use client';

import { useId, useRef, useState } from 'react';
import type { PetGender, PetLibrary, PetView } from '@/lib/identity/pet-service';

export interface PetLibraryPanelProps {
  initial: PetLibrary;
  locale: 'ko' | 'en';
  theme?: 'light' | 'dark';
}

const GENDER_LABEL: Record<'ko' | 'en', Record<PetGender, string>> = {
  ko: { female: '여아', male: '남아' },
  en: { female: 'Female', male: 'Male' },
};

function errorCopy(code: string | undefined, locale: 'ko' | 'en'): string {
  const ko = locale === 'ko';
  switch (code) {
    case 'bad_pet_name':
      return ko ? '반려동물 이름을 1~30자로 입력해 주세요.' : 'Enter a pet name between 1 and 30 characters.';
    case 'bad_pet_gender':
      return ko ? '성별(남아/여아)을 선택해 주세요.' : 'Choose male or female.';
    case 'not_a_pet':
      return ko
        ? '반려동물만 단독으로 나온 사진만 등록할 수 있어요. 사람이 함께 나오지 않은 사진을 올려 주세요.'
        : 'Only photos featuring a pet alone can be saved. Please choose a photo without people.';
    case 'pet_check_unavailable':
      return ko
        ? '사진 확인 서비스가 잠시 바빠요. 잠시 후 다시 시도해 주세요.'
        : 'Photo check is temporarily busy. Please try again in a moment.';
    case 'limit_reached':
      return ko ? '저장 가능한 반려동물 수에 도달했어요. 기존 프로필을 정리한 뒤 등록해 주세요.' : 'Pet profile limit reached. Remove an existing profile first.';
    default:
      return ko ? '저장하지 못했어요. 사진과 정보를 확인한 뒤 다시 시도해 주세요.' : 'Could not save right now. Check the photo and details and try again.';
  }
}

export function PetLibraryPanel({ initial, locale, theme = 'dark' }: PetLibraryPanelProps) {
  const isKo = locale === 'ko';
  const dark = theme === 'dark';
  const [library, setLibrary] = useState<PetLibrary>(initial);
  const [adding, setAdding] = useState(initial.items.length === 0);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [genderDraft, setGenderDraft] = useState<PetGender | ''>('');
  const [saving, setSaving] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editGender, setEditGender] = useState<PetGender>('female');
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const nameInputId = useId();

  const full = library.items.length >= library.limit;

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!photoFile || !nameDraft.trim() || !genderDraft) {
      setError(isKo ? '사진, 이름, 성별(남아/여아)을 모두 입력해 주세요.' : 'Please add a photo, name, and gender.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('photo', photoFile);
      form.set('name', nameDraft.trim());
      form.set('gender', genderDraft);
      const res = await fetch('/api/identity/pet', { method: 'POST', body: form, credentials: 'same-origin' });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string; library?: PetLibrary };
      if (!res.ok || !data.ok || !data.library) {
        setError(errorCopy(data.code, locale));
        return;
      }
      setLibrary(data.library);
      setPhotoFile(null);
      setNameDraft('');
      setGenderDraft('');
      setAdding(false);
      if (fileRef.current) fileRef.current.value = '';
    } catch {
      setError(errorCopy(undefined, locale));
    } finally {
      setSaving(false);
    }
  }

  async function handlePatch(id: string, body: { name?: string; gender?: PetGender; isDefault?: true }) {
    setPendingId(id);
    setError(null);
    try {
      const res = await fetch('/api/identity/pet', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...body }),
        credentials: 'same-origin',
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        limit?: number;
        defaultId?: string | null;
        items?: PetView[];
      };
      if (!res.ok || !data.ok || !Array.isArray(data.items)) {
        setError(errorCopy(data.code, locale));
        return;
      }
      setLibrary({ limit: data.limit ?? library.limit, defaultId: data.defaultId ?? null, items: data.items });
      setEditingId(null);
    } catch {
      setError(errorCopy(undefined, locale));
    } finally {
      setPendingId(null);
    }
  }

  async function handleDelete(id: string) {
    setPendingId(id);
    setError(null);
    try {
      const res = await fetch('/api/identity/pet', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
        credentials: 'same-origin',
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        limit?: number;
        defaultId?: string | null;
        items?: PetView[];
      };
      if (!res.ok || !data.ok || !Array.isArray(data.items)) {
        setError(errorCopy(data.code, locale));
        return;
      }
      setLibrary({ limit: data.limit ?? library.limit, defaultId: data.defaultId ?? null, items: data.items });
      if (data.items.length === 0) setAdding(true);
    } catch {
      setError(errorCopy(undefined, locale));
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div data-account-pets data-pet-count={library.items.length} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`text-xs ${dark ? 'text-[#A1A1AA]' : 'text-[#63636B]'}`}>
          {isKo
            ? `저장된 반려동물 ${library.items.length}/${library.limit}마리 · 템플릿에서 선택하면 이름과 성별이 자동 연결됩니다.`
            : `${library.items.length}/${library.limit} saved pets · Name and gender bind automatically on pet templates.`}
        </p>
        {!full && !adding ? (
          <button
            type="button"
            data-pet-add-open
            onClick={() => setAdding(true)}
            className={`inline-flex min-h-9 items-center rounded-full px-3.5 text-xs font-semibold transition-colors ${
              dark ? 'bg-[#EFEFF1] text-[#08080A] hover:bg-[#D4D4D8]' : 'bg-[#09090B] text-white hover:bg-[#27272A]'
            }`}
          >
            {isKo ? '+ 새 반려동물 등록' : '+ Add pet'}
          </button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error}
        </p>
      ) : null}

      {library.items.length > 0 ? (
        <ul role="list" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {library.items.map((item) => {
            const busy = pendingId === item.id;
            const isEditing = editingId === item.id;
            return (
              <li
                key={item.id}
                data-pet-item={item.id}
                data-pet-default={item.isDefault ? 'true' : undefined}
                className={`flex gap-3 rounded-[18px] border p-3 ${
                  dark ? 'border-[#27272A] bg-[#18181C]' : 'border-[#E4E4E7] bg-white'
                }`}
              >
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-black">
                  {/* eslint-disable-next-line @next/next/no-img-element -- owner-only private route */}
                  <img src={item.imageUrl} alt={item.name} className="h-full w-full object-cover" loading="lazy" />
                  {item.isDefault ? (
                    <span className="absolute top-1 left-1 rounded-full bg-black/80 px-2 py-0.5 text-[10px] font-semibold text-white">
                      {isKo ? '기본' : 'Default'}
                    </span>
                  ) : null}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  {isEditing ? (
                    <form
                      className="space-y-2"
                      onSubmit={(ev) => {
                        ev.preventDefault();
                        void handlePatch(item.id, { name: editName, gender: editGender });
                      }}
                    >
                      <input
                        value={editName}
                        maxLength={30}
                        onChange={(ev) => setEditName(ev.target.value)}
                        className={`w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                          dark ? 'border-[#27272A] bg-[#101013] text-[#EFEFF1]' : 'border-[#E4E4E7] bg-white text-[#09090B]'
                        }`}
                      />
                      <div className="flex gap-1.5">
                        {(['female', 'male'] as const).map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => setEditGender(g)}
                            className={`flex-1 rounded-full border py-1 text-[11px] font-medium ${
                              editGender === g
                                ? dark
                                  ? 'border-[#EFEFF1] bg-[#EFEFF1] text-[#08080A]'
                                  : 'border-[#09090B] bg-[#09090B] text-white'
                                : dark
                                  ? 'border-[#27272A] text-[#A1A1AA]'
                                  : 'border-[#E4E4E7] text-[#63636B]'
                            }`}
                          >
                            {GENDER_LABEL[locale][g]}
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="submit"
                          disabled={busy}
                          className={`flex-1 rounded-full py-1 text-[11px] font-semibold ${
                            dark ? 'bg-[#EFEFF1] text-[#08080A]' : 'bg-[#09090B] text-white'
                          }`}
                        >
                          {isKo ? '저장' : 'Save'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="flex-1 rounded-full border border-[#27272A] py-1 text-[11px]"
                        >
                          {isKo ? '취소' : 'Cancel'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5">
                        <p className={`truncate text-sm font-semibold ${dark ? 'text-[#EFEFF1]' : 'text-[#09090B]'}`}>
                          {item.name}
                        </p>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            dark ? 'bg-[#27272A] text-[#D4D4D8]' : 'bg-[#F4F4F5] text-[#52525B]'
                          }`}
                        >
                          {GENDER_LABEL[locale][item.gender]}
                        </span>
                      </div>
                      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                        {!item.isDefault ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePatch(item.id, { isDefault: true })}
                            className="underline underline-offset-4 opacity-80 hover:opacity-100"
                          >
                            {isKo ? '기본으로' : 'Set default'}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setEditingId(item.id);
                            setEditName(item.name);
                            setEditGender(item.gender);
                          }}
                          className="underline underline-offset-4 opacity-80 hover:opacity-100"
                        >
                          {isKo ? '수정' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDelete(item.id)}
                          className="underline underline-offset-4 opacity-70 hover:opacity-100"
                        >
                          {isKo ? '삭제' : 'Remove'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {adding && !full ? (
        <form
          data-pet-register-form
          onSubmit={handleAdd}
          className={`space-y-3 rounded-[18px] border p-4 ${
            dark ? 'border-[#27272A] bg-[#141418]' : 'border-[#E4E4E7] bg-[#F8F8FA]'
          }`}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className={`block text-xs font-medium ${dark ? 'text-[#D4D4D8]' : 'text-[#3F3F46]'}`}>
                {isKo ? '반려동물 사진 (단독 컷)' : 'Pet photo (pet alone)'}
              </label>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(ev) => setPhotoFile(ev.target.files?.[0] ?? null)}
                className="mt-1.5 block w-full text-xs"
              />
            </div>
            <div>
              <label htmlFor={nameInputId} className={`block text-xs font-medium ${dark ? 'text-[#D4D4D8]' : 'text-[#3F3F46]'}`}>
                {isKo ? '이름 (필수)' : 'Name (required)'}
              </label>
              <input
                id={nameInputId}
                data-pet-name-input
                type="text"
                maxLength={30}
                value={nameDraft}
                placeholder={isKo ? '예: 보리, 몽실' : 'e.g. Coco, Leo'}
                onChange={(ev) => setNameDraft(ev.target.value)}
                className={`mt-1.5 min-h-10 w-full rounded-xl border px-3 text-sm ${
                  dark ? 'border-[#27272A] bg-[#101013] text-[#EFEFF1]' : 'border-[#E4E4E7] bg-white text-[#09090B]'
                }`}
              />
            </div>
            <div>
              <span className={`block text-xs font-medium ${dark ? 'text-[#D4D4D8]' : 'text-[#3F3F46]'}`}>
                {isKo ? '성별 (필수)' : 'Gender (required)'}
              </span>
              <div className="mt-1.5 flex gap-2">
                {(['female', 'male'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    data-pet-gender-option={g}
                    aria-pressed={genderDraft === g}
                    onClick={() => setGenderDraft(g)}
                    className={`min-h-10 flex-1 rounded-xl border text-xs font-semibold transition-colors ${
                      genderDraft === g
                        ? dark
                          ? 'border-[#EFEFF1] bg-[#EFEFF1] text-[#08080A]'
                          : 'border-[#09090B] bg-[#09090B] text-white'
                        : dark
                          ? 'border-[#27272A] bg-[#101013] text-[#A1A1AA]'
                          : 'border-[#E4E4E7] bg-white text-[#52525B]'
                    }`}
                  >
                    {GENDER_LABEL[locale][g]}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            {library.items.length > 0 ? (
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="min-h-9 rounded-full border border-[#27272A] px-4 text-xs font-medium"
              >
                {isKo ? '닫기' : 'Close'}
              </button>
            ) : null}
            <button
              type="submit"
              data-pet-register-submit
              disabled={saving || !photoFile || !nameDraft.trim() || !genderDraft}
              className={`min-h-9 rounded-full px-4 text-xs font-semibold disabled:opacity-40 ${
                dark ? 'bg-[#EFEFF1] text-[#08080A]' : 'bg-[#09090B] text-white'
              }`}
            >
              {saving ? (isKo ? '확인·저장 중…' : 'Checking & saving…') : isKo ? '반려동물 저장' : 'Save pet'}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
