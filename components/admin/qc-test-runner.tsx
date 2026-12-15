'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CastPhotoFields, castPhotosReady, EMPTY_CAST_PHOTOS, type CastPhotoState } from '@/components/twings/cast-photos';
import { QcVideoCompare } from '@/components/admin/qc-video-compare';
import { TemplateDirectorPanel } from '@/components/twings/template-director-panel';
import { TemplatePartsCard } from '@/components/twings/template-parts-card';
import type { Locale } from '@/lib/i18n/config';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { interpolate } from '@/lib/i18n/format';
import { shrinkPhoto } from '@/lib/images/client-photo';
import type { QcTestableTemplate } from '@/lib/prompts/qc-types';
import {
  effectiveMaxLength,
  sanitizeCustomTextInputs,
  validateCustomTextInputField,
} from '@/lib/prompts/text-inputs';
import { locksFromPublic } from '@/lib/template-director/locks';
import {
  orderSpecField,
  type StyleChoice,
  type StyleChoices,
  type TemplatePartsCopy,
} from '@/lib/template-director/parts-view';
import type { CustomDirectorRefSlot, PersonalDirectorSpec } from '@/lib/template-director/schema';
import { explicitStyleParts, type OwnStylePart } from '@/lib/template-director/styling';

export interface QcTestRunnerProps {
  templates: readonly QcTestableTemplate[];
  savedSelfies: ReadonlyArray<{ id: string; label: string | null }>;
  initialSlug?: string | null;
  locale: Locale;
  editSheet?: Dictionary['editSheet'] | null;
  lockCopy: Dictionary['editSheet'];
  castCopy: Dictionary['cast']['photo'];
  partsCopyBase: Omit<TemplatePartsCopy, 'templateNote'> & {
    templateNoteVideo: string;
    templateNoteImage: string;
  };
  statusLabels: Record<string, string>;
  copy: Dictionary['adminConsole']['promptsQc'];
  textInputsCopy?: {
    latinHint: string;
    shortHint: string;
    needRequired: string;
    invalidLatin: string;
    tooLong: string;
    unsafe: string;
  };
  embeddedInDialog?: boolean;
  externalOpen?: boolean;
  initialActiveJob?: ActiveQcJob | null;
}

function initialTextValuesFor(template: QcTestableTemplate | null): Record<string, string> {
  const values: Record<string, string> = {};
  for (const spec of template?.textInputs ?? []) {
    if (spec.defaultValue !== undefined) {
      values[spec.key] = spec.defaultValue;
    } else if (spec.options?.length && spec.required) {
      values[spec.key] = spec.options[0]!.value;
    }
  }
  return values;
}

export interface ActiveQcJob {
  id: string;
  status: string;
  renderDetailHref: string;
  templateId: string;
  templateSlug: string;
  templateTitle: string;
  templateVideoUrl: string | null;
  templatePosterUrl: string | null;
  templateGalleryUrls?: string[];
  medium: 'video' | 'image';
  outputs?: Array<{ position: number; stepId: string; mime: string }>;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export interface QcPollPayload {
  status?: string;
  outputs?: Array<{ position: number; stepId: string; mime: string }>;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export function applyQcPollUpdate(
  prev: ActiveQcJob | null,
  jobId: string,
  data: QcPollPayload,
): ActiveQcJob | null {
  if (!prev || prev.id !== jobId || typeof data.status !== 'string') return prev;
  const trimmedErrorMessage =
    typeof data.errorMessage === 'string' && data.errorMessage.trim().length > 0
      ? data.errorMessage.trim()
      : null;
  return {
    ...prev,
    status: data.status,
    outputs: Array.isArray(data.outputs) ? data.outputs : prev.outputs,
    errorCode: data.errorCode ?? null,
    errorMessage: trimmedErrorMessage,
  };
}

/**
 * Consumer-parity inline QC test launcher mounted on `/admin/prompts/qc`.
 *
 * Shares `TemplateDirectorPanel`, `TemplatePartsCard`, `CastPhotoFields`, and `shrinkPhoto` directly
 * with `TwingsStudio` so internal staff tests exercise the exact same face photo, prompt edit, and
 * outfit/prop/scene reference pipeline that end users experience.
 */
export function QcTestRunner({
  templates,
  savedSelfies,
  initialSlug = null,
  locale,
  editSheet = null,
  lockCopy,
  castCopy,
  partsCopyBase,
  statusLabels,
  copy,
  textInputsCopy,
  embeddedInDialog = false,
  externalOpen,
  initialActiveJob = null,
}: QcTestRunnerProps) {
  const router = useRouter();
  const sectionId = useId();
  const faceInputRef = useRef<HTMLInputElement | null>(null);

  const hasInitialMatch = Boolean(initialSlug && templates.some((t) => t.slug === initialSlug));
  const [open, setOpen] = useState(hasInitialMatch);
  const [mediumFilter, setMediumFilter] = useState<'all' | 'video' | 'image'>('all');
  const [templateFilter, setTemplateFilter] = useState('');
  const [selectedSlug, setSelectedSlug] = useState<string>(
    () => (hasInitialMatch && initialSlug ? initialSlug : templates[0]?.slug ?? ''),
  );

  const filteredTemplates = useMemo(() => {
    const q = templateFilter.trim().toLowerCase();
    return templates.filter((item) => {
      if (mediumFilter !== 'all' && item.medium !== mediumFilter) return false;
      if (!q) return true;
      return (
        item.slug.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        (item.titleKo ?? '').toLowerCase().includes(q)
      );
    });
  }, [templates, mediumFilter, templateFilter]);

  const isOpen = embeddedInDialog ? (externalOpen ?? true) : open;

  const selected = useMemo(
    () => templates.find((t) => t.slug === selectedSlug) ?? templates[0] ?? null,
    [templates, selectedSlug],
  );

  const [resolution, setResolution] = useState<string>(() => selected?.resolutions[0]?.id ?? '');
  const [aspect, setAspect] = useState<string>(() => selected?.defaultAspect ?? '9:16');
  const [faceFile, setFaceFile] = useState<File | null>(null);
  const [facePreviewUrl, setFacePreviewUrl] = useState<string | null>(null);
  const [selectedSelfieId, setSelectedSelfieId] = useState<string>(
    () => savedSelfies[0]?.id ?? '',
  );
  const [castPhotos, setCastPhotos] = useState<CastPhotoState>(EMPTY_CAST_PHOTOS);
  const [customTextValues, setCustomTextValues] = useState<Record<string, string>>(() =>
    initialTextValuesFor(selected),
  );
  const [touchedTextKeys, setTouchedTextKeys] = useState<Record<string, boolean>>({});
  const [styleChoices, setStyleChoices] = useState<StyleChoices>({});
  const [outfitPhotoRequest, setOutfitPhotoRequest] = useState(0);
  const [directorDraft, setDirectorDraft] = useState<{
    directorSpec: PersonalDirectorSpec | null;
    slotFiles: Partial<Record<CustomDirectorRefSlot, File>>;
  }>({ directorSpec: null, slotFiles: {} });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<ActiveQcJob | null>(initialActiveJob ?? null);

  useEffect(() => {
    if (initialSlug) {
      const next = templates.find((t) => t.slug === initialSlug);
      if (next) {
        setOpen(true);
        setSelectedSlug(next.slug);
        setResolution(next.resolutions[0]?.id ?? '');
        setAspect(next.defaultAspect);
        setCustomTextValues(initialTextValuesFor(next));
        setTouchedTextKeys({});
      }
    }
  }, [initialSlug, templates]);

  useEffect(() => {
    if (!faceFile) {
      setFacePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(faceFile);
    setFacePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [faceFile]);

  const selectTemplate = (slug: string) => {
    setSelectedSlug(slug);
    const next = templates.find((t) => t.slug === slug) ?? null;
    if (next) {
      setResolution(next.resolutions[0]?.id ?? '');
      setAspect(next.defaultAspect);
    }
    setCastPhotos(EMPTY_CAST_PHOTOS);
    setCustomTextValues(initialTextValuesFor(next));
    setTouchedTextKeys({});
    setStyleChoices({});
    setOutfitPhotoRequest(0);
    setDirectorDraft({ directorSpec: null, slotFiles: {} });
    setError(null);
  };

  useEffect(() => {
    if (!activeJob || (activeJob.status !== 'queued' && activeJob.status !== 'running')) {
      return;
    }
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/admin/prompts/qc/run?id=${encodeURIComponent(activeJob.id)}`, {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json().catch(() => null)) as
          | ({ ok?: boolean } & QcPollPayload)
          | null;
        if (cancelled || !data?.ok || typeof data.status !== 'string') return;
        setActiveJob((prev) => applyQcPollUpdate(prev, activeJob.id, data));
        if (data.status === 'succeeded' || data.status === 'failed') {
          router.refresh();
        }
      } catch {
        // Keep polling on transient network blips.
      }
    };
    const timer = setInterval(() => {
      void poll();
    }, 6000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeJob, router]);

  if (templates.length === 0) return null;

  const editRoom = selected?.editRoom ?? null;
  const mineBlocked: OwnStylePart[] = editRoom
    ? (['hair', 'makeup'] as const).filter((part) => {
        const cost = editRoom.own[part];
        if (cost === undefined) return false;
        const others = (['hair', 'makeup'] as const).filter(
          (other) => other !== part && styleChoices[other] === 'mine',
        );
        return cost + others.reduce((sum, other) => sum + (editRoom.own[other] ?? 0), 0) > editRoom.headroom;
      })
    : [];

  const overriddenParts = selected && selected.partRows.length > 0
    ? explicitStyleParts(directorDraft.directorSpec, {
        sheet: editSheet ? directorDraft.directorSpec?.sheet ?? null : null,
      })
    : [];

  const textInputSpecs = selected?.textInputs ?? [];
  const textInputCheck = sanitizeCustomTextInputs(textInputSpecs, customTextValues);

  const submitTestRun = async () => {
    if (!selected || submitting) return;
    if (selected.castInputs.selfie && !faceFile && !selectedSelfieId) {
      setError(copy.runnerNeedPhoto);
      return;
    }
    const needsCast = selected.castInputs.pet || selected.castInputs.partner;
    if (needsCast && !castPhotosReady(selected.castInputs, castPhotos, false)) {
      setError(copy.runnerNeedCast);
      return;
    }
    if (textInputSpecs.length > 0 && !textInputCheck.ok) {
      const allTouched: Record<string, boolean> = {};
      for (const spec of textInputSpecs) allTouched[spec.key] = true;
      setTouchedTextKeys(allTouched);
      setError(
        textInputCheck.code === 'text_input_required'
          ? (textInputsCopy?.needRequired ?? copy.runnerErrorGeneric)
          : textInputCheck.reason === 'pattern'
            ? (textInputsCopy?.invalidLatin ?? copy.runnerErrorGeneric)
            : textInputCheck.reason === 'too_long'
              ? (textInputsCopy?.tooLong
                  ? interpolate(textInputsCopy.tooLong, { max: String(effectiveMaxLength(textInputSpecs.find((s) => s.key === textInputCheck.key) ?? textInputSpecs[0]!)) })
                  : copy.runnerErrorGeneric)
              : (textInputsCopy?.unsafe ?? copy.runnerErrorGeneric),
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('template', selected.slug);
      form.set('aspect', aspect || selected.defaultAspect);
      if (resolution) form.set('resolution', resolution);
      form.set('locale', locale);

      if (selected.castInputs.selfie) {
        if (faceFile) {
          form.set('photo', await shrinkPhoto(faceFile, 1_400_000));
        } else if (selectedSelfieId) {
          form.set('selfieId', selectedSelfieId);
        }
      }

      const orderSpec = orderSpecField(
        directorDraft.directorSpec,
        selected.partRows,
        styleChoices,
        overriddenParts,
      );
      if (orderSpec !== null) {
        form.set('directorSpec', orderSpec);
      }
      for (const slot of ['look_ref', 'prop_ref', 'scene_ref'] as const) {
        const customFile = directorDraft.slotFiles[slot];
        if (customFile) {
          form.set(`slot_${slot}`, await shrinkPhoto(customFile, 1_400_000));
        }
      }
      if (selected.castInputs.pet && castPhotos.pet) {
        form.set('slot_pet', await shrinkPhoto(castPhotos.pet, 1_400_000));
      }
      if (selected.castInputs.partner && castPhotos.partner) {
        form.set('slot_partner', await shrinkPhoto(castPhotos.partner, 1_400_000));
        if (castPhotos.partnerConsent) form.set('partnerConsent', 'yes');
      }
      if (textInputCheck.ok && textInputCheck.values && Object.keys(textInputCheck.values).length > 0) {
        form.set('customTextInputs', JSON.stringify(textInputCheck.values));
      }

      const res = await fetch('/api/admin/prompts/qc/run', {
        method: 'POST',
        body: form,
        credentials: 'same-origin',
      });
      const payload = (await res.json().catch(() => null)) as {
        ok?: boolean;
        id?: string;
        renderDetailHref?: string;
        code?: string;
      } | null;
      if (!res.ok || !payload?.ok || !payload.id) {
        if (payload?.code === 'text_input_required' && textInputsCopy?.needRequired) {
          setError(textInputsCopy.needRequired);
        } else if (payload?.code === 'text_input_invalid' && textInputsCopy?.invalidLatin) {
          setError(textInputsCopy.invalidLatin);
        } else {
          setError(payload?.code ? `${copy.runnerErrorGeneric} (${payload.code})` : copy.runnerErrorGeneric);
        }
        return;
      }

      setActiveJob({
        id: payload.id,
        status: 'queued',
        renderDetailHref: payload.renderDetailHref ?? `/admin/renders/${payload.id}`,
        templateId: selected.id,
        templateSlug: selected.slug,
        templateTitle: selected.titleKo || selected.title,
        templateVideoUrl: selected.templateVideoUrl,
        templatePosterUrl: selected.templatePosterUrl,
        templateGalleryUrls: selected.templateGalleryUrls,
        medium: selected.medium,
      });
      router.refresh();
    } catch {
      setError(copy.runnerErrorGeneric);
    } finally {
      setSubmitting(false);
    }
  };

  const partsCopy: TemplatePartsCopy | null = selected
    ? {
        ...partsCopyBase,
        templateNote:
          selected.medium === 'image'
            ? partsCopyBase.templateNoteImage
            : partsCopyBase.templateNoteVideo,
      }
    : null;

  return (
    <section
      id="qc-test-runner"
      data-qc-test-runner
      data-runner-open={isOpen ? 'true' : 'false'}
      aria-labelledby={embeddedInDialog ? undefined : `${sectionId}-heading`}
      aria-label={embeddedInDialog ? copy.runnerTitle : undefined}
      className={
        embeddedInDialog ? '' : 'mt-5 rounded-[14px] bg-white p-4 shadow-[var(--admin-ring)]'
      }
    >
      {!embeddedInDialog ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id={`${sectionId}-heading`} className="text-[15px] font-semibold tracking-tight">
              {copy.runnerTitle}
            </h2>
            <p className="mt-0.5 text-[12.5px] opacity-70">{copy.runnerLede}</p>
          </div>
          <button
            type="button"
            data-qc-runner-toggle
            aria-expanded={open}
            onClick={() => setOpen((cur) => !cur)}
            className={open ? 'admin-btn' : 'admin-btn admin-btn-primary'}
          >
            {open ? copy.runnerToggleClose : copy.runnerToggleOpen}
          </button>
        </div>
      ) : null}

      {isOpen && selected ? (
        <div
          className={
            embeddedInDialog
              ? 'grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]'
              : 'mt-4 grid gap-5 border-t border-hairline pt-4 lg:grid-cols-[320px_minmax(0,1fr)]'
          }
        >
          <div className="flex flex-col gap-4">
            <div className="rounded-[12px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-3">
              <div className="mb-2.5 flex flex-wrap items-center gap-1">
                {(['all', 'video', 'image'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMediumFilter(m)}
                    aria-pressed={mediumFilter === m}
                    className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition ${
                      mediumFilter === m
                        ? 'bg-[var(--admin-ink)] text-white'
                        : 'border border-[var(--admin-line-strong)] bg-white text-[var(--admin-body)] hover:text-[var(--admin-ink)]'
                    }`}
                  >
                    {m === 'all'
                      ? copy.runnerAllMediaTypes
                      : m === 'video'
                        ? copy.runnerVideoOnly
                        : copy.runnerImageOnly}
                  </button>
                ))}
              </div>
              <label className="block">
                <span className="block text-[11.5px] font-medium opacity-75">
                  {copy.runnerTemplateFilter}
                </span>
                <input
                  type="search"
                  value={templateFilter}
                  onChange={(event) => setTemplateFilter(event.target.value)}
                  placeholder={copy.searchPlaceholder}
                  className="mt-1 w-full rounded-[8px] border border-hairline bg-white px-2.5 py-1.5 text-[12.5px]"
                />
              </label>

              <label className="mt-3 block">
                <div className="flex items-center justify-between gap-2">
                  <span className="block text-[11.5px] font-medium opacity-75">
                    {copy.runnerTemplateSelect}
                  </span>
                  <span
                    className="admin-pill"
                    data-tone={selected.status === 'published' ? 'done' : 'action'}
                  >
                    {selected.status === 'published'
                      ? copy.liveStatusPill
                      : interpolate(copy.unlistedStatusPill, {
                          status: statusLabels[selected.status] ?? selected.status,
                        })}
                    {` · v${selected.currentVersion}`}
                  </span>
                </div>
                <select
                  data-qc-runner-template
                  value={selected.slug}
                  disabled={submitting}
                  onChange={(event) => selectTemplate(event.target.value)}
                  className="mt-1 w-full rounded-[8px] border border-hairline bg-white px-2.5 py-2 text-[13px]"
                >
                  {(() => {
                    const unlisted = filteredTemplates.filter((item) => item.status !== 'published');
                    const live = filteredTemplates.filter((item) => item.status === 'published');
                    return (
                      <>
                        {unlisted.length > 0 ? (
                          <optgroup label={copy.runnerGroupUnlisted}>
                            {unlisted.map((item) => (
                              <option key={item.id} value={item.slug}>
                                {(item.titleKo || item.title)} ({item.slug} · {statusLabels[item.status] ?? item.status} · v{item.currentVersion})
                              </option>
                            ))}
                          </optgroup>
                        ) : null}
                        {live.length > 0 ? (
                          <optgroup label={copy.runnerGroupLive}>
                            {live.map((item) => (
                              <option key={item.id} value={item.slug}>
                                {(item.titleKo || item.title)} ({item.slug} · v{item.currentVersion})
                              </option>
                            ))}
                          </optgroup>
                        ) : null}
                      </>
                    );
                  })()}
                </select>
              </label>

              {selected.templatePosterUrl ? (
                <div className="mt-3 overflow-hidden rounded-[8px] border border-hairline bg-black">
                  <img
                    src={selected.templatePosterUrl}
                    alt={selected.titleKo || selected.title}
                    className="max-h-40 w-full object-contain"
                  />
                </div>
              ) : null}

              {selected.resolutions.length > 0 ? (
                <div className="mt-3">
                  <span className="block text-[11.5px] font-medium opacity-75">
                    {copy.runnerResolution}
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {selected.resolutions.map((option) => {
                      const active = resolution === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          disabled={submitting}
                          aria-pressed={active}
                          data-qc-runner-resolution={option.id}
                          onClick={() => setResolution(option.id)}
                          className={
                            active
                              ? 'admin-btn admin-btn-primary text-[12px]'
                              : 'admin-btn text-[12px]'
                          }
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {selected.aspects.length > 1 ? (
                <div className="mt-3">
                  <span className="block text-[11.5px] font-medium opacity-75">
                    {copy.runnerAspect}
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {selected.aspects.map((option) => {
                      const active = aspect === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          disabled={submitting}
                          aria-pressed={active}
                          onClick={() => setAspect(option.id)}
                          className={
                            active
                              ? 'admin-btn admin-btn-primary text-[12px]'
                              : 'admin-btn text-[12px]'
                          }
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            {selected.castInputs.selfie ? (
              <div className="rounded-[12px] border border-hairline bg-[var(--admin-wash)] p-3">
                <p className="text-[12px] font-semibold">{copy.runnerFaceTitle}</p>
                <input
                  ref={faceInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={submitting}
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    setFaceFile(file);
                  }}
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    data-qc-runner-upload-face
                    onClick={() => faceInputRef.current?.click()}
                    className="admin-btn text-[12px]"
                  >
                    {copy.runnerUploadFace}
                  </button>
                  {faceFile ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setFaceFile(null);
                        if (faceInputRef.current) faceInputRef.current.value = '';
                      }}
                      className="text-[12px] underline underline-offset-2 opacity-75"
                    >
                      {copy.runnerClearFile}
                    </button>
                  ) : null}
                </div>

                {facePreviewUrl && faceFile ? (
                  <div className="mt-2.5 flex items-center gap-2.5 rounded-[8px] border border-hairline bg-white p-2">
                    <img
                      src={facePreviewUrl}
                      alt={faceFile.name}
                      className="h-14 w-14 rounded-[6px] object-cover"
                    />
                    <span className="truncate font-mono text-[11px] opacity-75">
                      {interpolate(copy.runnerSelectedFile, { name: faceFile.name })}
                    </span>
                  </div>
                ) : null}

                {savedSelfies.length > 0 ? (
                  <div className="mt-3">
                    <p className="text-[11px] opacity-70">{copy.runnerUseSavedSelfie}</p>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      {savedSelfies.map((item, idx) => {
                        const active = !faceFile && selectedSelfieId === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={submitting}
                            aria-pressed={active}
                            data-qc-runner-selfie={item.id}
                            onClick={() => {
                              setFaceFile(null);
                              if (faceInputRef.current) faceInputRef.current.value = '';
                              setSelectedSelfieId(item.id);
                            }}
                            className={`flex items-center gap-2 rounded-[8px] border p-1.5 text-left transition-colors ${
                              active
                                ? 'border-[#09090B] bg-white font-semibold'
                                : 'border-hairline bg-white/70 opacity-75 hover:opacity-100'
                            }`}
                          >
                            <img
                              src={`/api/admin/prompts/qc/selfie?id=${encodeURIComponent(item.id)}`}
                              alt={item.label ?? interpolate(copy.runnerSavedSelfieLabel, { index: idx + 1 })}
                              className="h-10 w-10 rounded-[6px] object-cover"
                            />
                            <span className="max-w-[96px] truncate text-[11.5px]">
                              {item.label ?? interpolate(copy.runnerSavedSelfieLabel, { index: idx + 1 })}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {selected.castInputs.pet || selected.castInputs.partner ? (
              <div className="rounded-[12px] border border-hairline bg-[var(--admin-wash)] p-3">
                <CastPhotoFields
                  need={selected.castInputs}
                  value={castPhotos}
                  onChange={setCastPhotos}
                  copy={castCopy}
                  disabled={submitting}
                  adult={false}
                />
              </div>
            ) : null}

            {textInputSpecs.length > 0 ? (
              <div
                data-qc-runner-text-inputs
                className="rounded-[12px] border border-hairline bg-[var(--admin-wash)] p-3"
              >
                <p className="text-[12px] font-semibold text-[var(--admin-ink)]">
                  {copy.runnerTextInputsTitle}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--admin-muted)]">
                  {copy.runnerTextInputsLede}
                </p>
                <div className="mt-2.5 flex flex-col gap-2.5">
                  {textInputSpecs.map((spec) => {
                    const maxLen = effectiveMaxLength(spec);
                    const value = customTextValues[spec.key] ?? '';
                    const validation = validateCustomTextInputField(spec, value);
                    const showErr =
                      !validation.ok && (Boolean(touchedTextKeys[spec.key]) || value.length > 0);
                    const errText = showErr
                      ? validation.reason === 'required'
                        ? (textInputsCopy?.needRequired ?? copy.runnerErrorGeneric)
                        : validation.reason === 'too_long'
                          ? (textInputsCopy?.tooLong
                              ? interpolate(textInputsCopy.tooLong, { max: String(maxLen) })
                              : copy.runnerErrorGeneric)
                          : validation.reason === 'pattern'
                            ? (textInputsCopy?.invalidLatin ?? copy.runnerErrorGeneric)
                            : (textInputsCopy?.unsafe ?? copy.runnerErrorGeneric)
                      : undefined;
                    const hintText =
                      spec.pattern === 'latin_name'
                        ? textInputsCopy?.latinHint
                          ? interpolate(textInputsCopy.latinHint, { max: String(maxLen) })
                          : undefined
                        : textInputsCopy?.shortHint
                          ? interpolate(textInputsCopy.shortHint, { max: String(maxLen) })
                          : undefined;
                    if (spec.options && spec.options.length > 0) {
                      const activeVal = value || spec.defaultValue || spec.options[0]!.value;
                      return (
                        <div key={spec.key} className="block">
                          <span className="block text-[11.5px] font-medium text-[var(--admin-body)]">
                            {locale === 'en' ? spec.labelEn : spec.labelKo}
                            {spec.required ? ' *' : ''}
                          </span>
                          <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup">
                            {spec.options.map((opt) => {
                              const active = activeVal === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  role="radio"
                                  aria-checked={active}
                                  disabled={submitting}
                                  data-qc-runner-text-choice={`${spec.key}:${opt.value}`}
                                  onClick={() => {
                                    setError(null);
                                    setTouchedTextKeys((prev) => ({ ...prev, [spec.key]: true }));
                                    setCustomTextValues((prev) => ({ ...prev, [spec.key]: opt.value }));
                                  }}
                                  className={
                                    active
                                      ? 'admin-btn admin-btn-primary text-[12px]'
                                      : 'admin-btn text-[12px]'
                                  }
                                >
                                  {locale === 'en' ? opt.labelEn : opt.labelKo}
                                </button>
                              );
                            })}
                          </div>
                          {errText ? (
                            <span className="admin-text-danger mt-1 block text-[11px]">
                              {errText}
                            </span>
                          ) : null}
                        </div>
                      );
                    }
                    return (
                      <label key={spec.key} className="block">
                        <span className="block text-[11.5px] font-medium text-[var(--admin-body)]">
                          {locale === 'en' ? spec.labelEn : spec.labelKo}
                          {spec.required ? ' *' : ''}
                        </span>
                        <input
                          type="text"
                          data-qc-runner-text-input={spec.key}
                          value={value}
                          maxLength={maxLen}
                          required={spec.required}
                          disabled={submitting}
                          autoComplete="off"
                          spellCheck={false}
                          placeholder={locale === 'en' ? spec.placeholderEn : spec.placeholderKo}
                          onBlur={() =>
                            setTouchedTextKeys((prev) => ({ ...prev, [spec.key]: true }))
                          }
                          onChange={(event) => {
                            const nextVal = event.target.value;
                            setError(null);
                            setCustomTextValues((prev) => ({ ...prev, [spec.key]: nextVal }));
                          }}
                          className="admin-input mt-1 w-full bg-white px-2.5 py-1.5 text-[12.5px]"
                        />
                        {hintText ? (
                          <span className="mt-1 block text-[10.5px] text-[var(--admin-muted)]">
                            {hintText}
                          </span>
                        ) : null}
                        {errText ? (
                          <span className="admin-text-danger mt-1 block text-[11px]">
                            {errText}
                          </span>
                        ) : null}
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-3">
            <div className="rounded-[12px] border border-hairline bg-white p-4">
              <p className="text-[13px] font-semibold">{copy.runnerCustomizeTitle}</p>
              {selected.editsClosed ? (
                <p className="mt-2 rounded-[8px] border border-hairline bg-[var(--admin-wash)] p-3 text-[12.5px] opacity-80">
                  {copy.runnerEditsClosedNote}
                </p>
              ) : (
                <TemplateDirectorPanel
                  key={selected.slug}
                  locale={locale}
                  templateId={selected.slug}
                  medium={selected.medium}
                  directorEndpoint="/api/admin/prompts/qc/director"
                  initialExpanded={false}
                  editSheet={editSheet}
                  locks={selected.locks}
                  lockCopy={lockCopy}
                  {...(selected.styling ? { styling: selected.styling } : {})}
                  onDraftChange={setDirectorDraft}
                  outfitPhotoRequest={outfitPhotoRequest}
                  disabled={submitting}
                />
              )}

              {partsCopy && (selected.partRows.length > 0 || selected.partsAllLocked) ? (
                <TemplatePartsCard
                  rows={selected.partRows}
                  all={selected.partsAllLocked}
                  copy={partsCopy}
                  choices={styleChoices}
                  {...(selected.editsClosed
                    ? {}
                    : {
                        onChoose: (part: OwnStylePart, choice: StyleChoice) =>
                          setStyleChoices((cur) => ({ ...cur, [part]: choice })),
                      })}
                  overridden={overriddenParts}
                  mineBlocked={mineBlocked}
                  outfitPhoto={{
                    open: !selected.editsClosed && !locksFromPublic(selected.locks).refs.includes('look_ref'),
                    attached: Boolean(directorDraft.slotFiles.look_ref),
                    onAdd: () => setOutfitPhotoRequest((n) => n + 1),
                  }}
                  disabled={submitting}
                />
              ) : null}
            </div>

            {selected.unattachedRefs && selected.unattachedRefs.length > 0 ? (
              <div
                role="note"
                data-qc-runner-missing-refs
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--admin-line-strong)] bg-[var(--admin-canvas)] px-3.5 py-2.5 text-[12px] text-[var(--admin-ink)]"
              >
                <span>
                  {interpolate(copy.runnerMissingRefsWarning, {
                    tokens: selected.unattachedRefs.join(', '),
                  })}
                </span>
                <a
                  href={`/admin/prompts/${selected.id}`}
                  className="shrink-0 font-medium underline underline-offset-2"
                >
                  {copy.runnerEditTemplateLink}
                </a>
              </div>
            ) : null}

            {error ? (
              <p role="alert" className="admin-notice" data-tone="fail">
                {error}
              </p>
            ) : null}

            {activeJob ? (
              <div
                role="status"
                data-qc-runner-job={activeJob.id}
                className="flex flex-col gap-3 rounded-[10px] border border-hairline bg-[var(--admin-wash)] px-3.5 py-3 text-[12.5px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {activeJob.status === 'succeeded'
                      ? interpolate(copy.runnerDoneStatus, { status: activeJob.status })
                      : activeJob.status === 'failed'
                        ? interpolate(copy.runnerFailedStatus, {
                            code: activeJob.errorCode ?? 'error',
                          })
                        : interpolate(copy.runnerQueuedStatus, {
                            status: activeJob.status,
                            id: activeJob.id.slice(0, 8),
                          })}
                  </span>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[12px]">
                    <a
                      href={`/admin/prompts/qc?q=${encodeURIComponent(activeJob.templateSlug)}#qc-run-${activeJob.id}`}
                      className="underline underline-offset-2"
                    >
                      {copy.runnerViewOnBoard}
                    </a>
                    <a
                      href={`/admin/prompts/${activeJob.templateId}#template-qc-history`}
                      className="underline underline-offset-2"
                    >
                      {copy.runnerViewOnTemplate}
                    </a>
                    <a href={activeJob.renderDetailHref} className="underline underline-offset-2">
                      {copy.openRender}
                    </a>
                  </div>
                </div>

                {activeJob.status === 'failed' && activeJob.errorMessage ? (
                  <p
                    data-qc-runner-error-detail
                    className="break-words rounded-[8px] border border-[var(--admin-line-strong)] bg-white px-2.5 py-1.5 font-mono text-[11.5px] text-[var(--admin-ink)]"
                  >
                    {activeJob.errorMessage}
                  </p>
                ) : null}

                {activeJob.status === 'succeeded' ? (
                  <div data-qc-runner-result className="rounded-[10px] border border-hairline bg-white p-3">
                    <p className="mb-2 text-[12px] font-semibold">{copy.runnerResultTitle}</p>
                    <div className="grid gap-3 xl:grid-cols-[200px_minmax(0,1fr)]">
                      <div className="rounded-[10px] border border-hairline bg-[var(--admin-wash)] p-2">
                        <p className="mb-1 text-[11px] font-medium opacity-75">{copy.inputTitle}</p>
                        <img
                          src={`/api/admin/renders/${encodeURIComponent(activeJob.id)}/media?kind=input`}
                          alt={copy.inputTitle}
                          className="max-h-48 w-full rounded-[6px] bg-black object-contain"
                        />
                      </div>
                      <QcVideoCompare
                        templateTitle={activeJob.templateTitle}
                        templateVideoUrl={activeJob.templateVideoUrl}
                        templatePosterUrl={activeJob.templatePosterUrl}
                        templateGalleryUrls={activeJob.templateGalleryUrls}
                        inputUrl={`/api/admin/renders/${encodeURIComponent(activeJob.id)}/media?kind=input`}
                        resultUrl={`/api/admin/renders/${encodeURIComponent(activeJob.id)}/media?kind=result`}
                        resultPosterUrl={null}
                        resultFrames={
                          activeJob.outputs && activeJob.outputs.length > 0
                            ? activeJob.outputs.map((out, idx) => ({
                                position: out.position,
                                stepId: out.stepId,
                                url:
                                  idx === 0
                                    ? `/api/admin/renders/${encodeURIComponent(activeJob.id)}/media?kind=result`
                                    : `/api/admin/renders/${encodeURIComponent(activeJob.id)}/media?kind=result&frame=${out.position + 1}`,
                                downloadUrl: `/api/admin/renders/${encodeURIComponent(activeJob.id)}/media?kind=result&frame=${out.position + 1}&download=1`,
                                mime: out.mime,
                              }))
                            : undefined
                        }
                        resultMime={activeJob.medium === 'video' ? 'video/mp4' : 'image/png'}
                        medium={activeJob.medium}
                        labels={{
                          templateOriginalTitle: copy.templateOriginalTitle,
                          outputTitle: copy.outputTitle,
                          inputTitle: copy.inputTitle,
                          syncPlay: copy.syncPlay,
                          syncPause: copy.syncPause,
                          syncRestart: copy.syncRestart,
                          noTemplatePreview: copy.noTemplatePreview,
                          noInput: copy.noInput,
                          noOutput: copy.noOutput,
                          openOriginal: copy.openOriginal,
                          openFullscreenSlides: copy.openFullscreenSlides,
                          openFullscreenCompare: copy.openFullscreenCompare,
                          framesCount: copy.framesCount,
                          previousSlide: copy.previousSlide,
                          nextSlide: copy.nextSlide,
                          closeLightbox: copy.closeLightbox,
                          lightboxModeCompare: copy.lightboxModeCompare,
                          lightboxModeSingle: copy.lightboxModeSingle,
                          lightboxDownload: copy.lightboxDownload,
                          lightboxShotLabel: copy.lightboxShotLabel,
                          lightboxKeyboardHint: copy.lightboxKeyboardHint,
                        }}
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                data-qc-runner-submit
                disabled={submitting}
                onClick={() => void submitTestRun()}
                className="admin-btn admin-btn-primary"
              >
                {submitting ? copy.runnerSubmitting : copy.runnerSubmit}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
