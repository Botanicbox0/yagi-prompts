'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { uploadMime } from '@/lib/admin/direct-upload';
import {
  STUDIO_REF_ALLOWED_MIMES,
  STUDIO_REF_ROLES,
  computeTemplateReferenceSlots,
  studioRefKindForMime,
  totalReferenceVideoSeconds,
  validatePromptFixedReferences,
  type PromptFixedReference,
  type StudioRefKind,
  type StudioRefRole,
  type StudioReferenceAsset,
} from '@/lib/renders/studio-reference-contract';
import type { TemplateCast, TemplateMedium } from '@/lib/prompts/schemas';
import type { Dictionary } from '@/lib/i18n/dictionaries';

export type FixedReferencesLabels = Dictionary['admin']['fixedReferences'];

export interface AttachedReferenceItem {
  assetId: string;
  kind: StudioRefKind;
  role: StudioRefRole;
  label: string;
  mime: string;
  bytes: number;
  durationSeconds: number | null;
  reusable: boolean;
}

function toAttached(ref: PromptFixedReference): AttachedReferenceItem {
  return {
    assetId: ref.assetId,
    kind: ref.kind,
    role: ref.role,
    label: ref.label,
    mime: ref.mime,
    bytes: ref.bytes,
    durationSeconds: ref.durationSeconds,
    reusable: ref.reusable,
  };
}

function fromReusable(asset: StudioReferenceAsset): AttachedReferenceItem {
  return {
    assetId: asset.id,
    kind: asset.kind,
    role: asset.role,
    label: asset.label,
    mime: asset.mime,
    bytes: asset.bytes,
    durationSeconds: asset.durationSeconds,
    reusable: asset.reusable,
  };
}

function defaultRoleForKind(kind: StudioRefKind): StudioRefRole {
  if (kind === 'video') return 'motion';
  if (kind === 'audio') return 'audio';
  return 'product';
}

function probeBrowserDuration(file: File, kind: StudioRefKind): Promise<number | null> {
  if (kind === 'image' || typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const el = document.createElement(kind === 'video' ? 'video' : 'audio');
    const objectUrl = URL.createObjectURL(file);
    let settled = false;
    const done = (value: number | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 4000);
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      clearTimeout(timer);
      const sec = Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration * 100) / 100 : null;
      done(sec);
    };
    el.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    el.src = objectUrl;
  });
}

function putSignedFile(url: string, file: File, mime: string, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.setRequestHeader('Content-Type', mime);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`PUT ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('network_error'));
    xhr.send(file);
  });
}

function insertTokenIntoPrompt(root: HTMLElement | null, token: string) {
  const form = root?.closest('form');
  const textarea = form?.querySelector<HTMLTextAreaElement>('textarea[name="promptText"]');
  if (!textarea) return;
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? start;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  const needsLeadSpace = before.length > 0 && !/[\s\n]$/.test(before);
  const needsTrailSpace = after.length > 0 && !/^[\s\n.,!?]/.test(after);
  const snippet = `${needsLeadSpace ? ' ' : ''}${token}${needsTrailSpace ? ' ' : ''}`;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  if (setter) setter.call(textarea, `${before}${snippet}${after}`);
  else textarea.value = `${before}${snippet}${after}`;
  const cursor = before.length + snippet.length;
  textarea.focus();
  textarea.setSelectionRange(cursor, cursor);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

export function TemplateReferenceAssets({
  initialItems,
  initialReusable,
  schemaReady,
  initialMedium,
  initialCast,
  initialEngine,
  initialPrompt,
  labels,
}: {
  initialItems: readonly PromptFixedReference[];
  initialReusable: readonly StudioReferenceAsset[];
  schemaReady: boolean;
  initialMedium: TemplateMedium;
  initialCast: TemplateCast;
  initialEngine: string | null;
  initialPrompt: string;
  labels: FixedReferencesLabels;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [items, setItems] = useState<AttachedReferenceItem[]>(() => initialItems.map(toAttached));
  const [library, setLibrary] = useState<StudioReferenceAsset[]>(() => [...initialReusable]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState<'all' | StudioRefKind>('all');
  const [uploadingPct, setUploadingPct] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveMedium, setLiveMedium] = useState<TemplateMedium>(initialMedium);
  const [liveCast, setLiveCast] = useState<TemplateCast>(initialCast);
  const [liveEngine, setLiveEngine] = useState<string | null>(initialEngine);
  const [livePrompt, setLivePrompt] = useState<string>(initialPrompt);

  useEffect(() => {
    const form = rootRef.current?.closest('form');
    if (!form) return;
    const syncFromForm = () => {
      const m = form.querySelector<HTMLSelectElement>('select[name="medium"]')?.value;
      if (m === 'image' || m === 'video') setLiveMedium(m);
      const c = form.querySelector<HTMLSelectElement>('select[name="cast"]')?.value;
      if (c === 'solo' || c === 'couple' || c === 'pet') setLiveCast(c);
      const e = form.querySelector<HTMLSelectElement>('select[name="engine"]')?.value;
      if (e !== undefined) setLiveEngine(e || null);
      const p = form.querySelector<HTMLTextAreaElement>('textarea[name="promptText"]')?.value;
      if (p !== undefined) setLivePrompt(p);
    };
    form.addEventListener('input', syncFromForm);
    form.addEventListener('change', syncFromForm);
    return () => {
      form.removeEventListener('input', syncFromForm);
      form.removeEventListener('change', syncFromForm);
    };
  }, []);

  useEffect(() => {
    const onApplyFixedRefs = (ev: Event) => {
      const custom = ev as CustomEvent<{ assetIds?: string[]; assets?: StudioReferenceAsset[] }>;
      const assetIds = Array.isArray(custom.detail?.assetIds) ? custom.detail.assetIds : [];
      const suppliedAssets = Array.isArray(custom.detail?.assets) ? custom.detail.assets : [];
      if (assetIds.length === 0 && suppliedAssets.length === 0) return;

      const byId = new Map<string, StudioReferenceAsset>();
      for (const a of library) byId.set(a.id, a);
      for (const a of suppliedAssets) byId.set(a.id, a);

      const resolved: StudioReferenceAsset[] = [];
      for (const id of assetIds) {
        const hit = byId.get(id);
        if (hit) resolved.push(hit);
      }
      for (const a of suppliedAssets) {
        if (!assetIds.includes(a.id)) resolved.push(a);
      }
      if (resolved.length > 0) {
        setItems(resolved.map(fromReusable));
      }
    };
    window.addEventListener('twings:apply-fixed-refs', onApplyFixedRefs);
    return () => window.removeEventListener('twings:apply-fixed-refs', onApplyFixedRefs);
  }, [library]);

  const slotPlan = useMemo(
    () => computeTemplateReferenceSlots({ cast: liveCast, items }),
    [liveCast, items],
  );
  const validation = useMemo(
    () =>
      validatePromptFixedReferences({
        medium: liveMedium,
        cast: liveCast,
        engine: liveEngine,
        promptText: livePrompt,
        items,
      }),
    [liveMedium, liveCast, liveEngine, livePrompt, items],
  );
  const videoSeconds = useMemo(() => totalReferenceVideoSeconds(items), [items]);

  const serializedBindings = useMemo(
    () =>
      schemaReady
        ? JSON.stringify(items.map((item) => ({ assetId: item.assetId, role: item.role })))
        : '',
    [schemaReady, items],
  );

  const attachedIds = useMemo(() => new Set(items.map((i) => i.assetId)), [items]);
  const filteredLibrary = useMemo(
    () => library.filter((asset) => libraryFilter === 'all' || asset.kind === libraryFilter),
    [library, libraryFilter],
  );

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0 || !schemaReady) return;
    setErrorMsg(null);
    for (const file of Array.from(fileList)) {
      const mime = uploadMime(file.name, file.type).split(';')[0]!.trim().toLowerCase();
      const kind = studioRefKindForMime(mime);
      if (!kind) {
        setErrorMsg(labels.uploadFailed);
        continue;
      }

      try {
        setUploadingPct(5);
        const durationSeconds = await probeBrowserDuration(file, kind);
        let asset: StudioReferenceAsset;

        if (kind === 'image' && file.size <= 4 * 1024 * 1024) {
          const fd = new FormData();
          fd.set('file', file);
          fd.set('label', file.name.replace(/\.[^.]+$/, ''));
          fd.set('role', defaultRoleForKind(kind));
          fd.set('reusable', 'false');
          const res = await fetch('/api/admin/reference-assets', { method: 'POST', body: fd });
          const json = (await res.json().catch(() => ({}))) as { ok?: boolean; asset?: StudioReferenceAsset; error?: string };
          if (!res.ok || !json.ok || !json.asset) {
            throw new Error(json.error ?? 'upload_failed');
          }
          asset = json.asset;
        } else {
          const presignRes = await fetch('/api/admin/reference-assets', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'presign', mime, bytes: file.size }),
          });
          const presignJson = (await presignRes.json().catch(() => ({}))) as {
            ok?: boolean;
            direct?: boolean;
            assetId?: string;
            storageKey?: string;
            uploadUrl?: string | null;
            error?: string;
          };
          if (!presignRes.ok || !presignJson.ok || !presignJson.assetId || !presignJson.storageKey) {
            throw new Error(presignJson.error ?? 'presign_failed');
          }

          if (presignJson.direct && presignJson.uploadUrl) {
            await putSignedFile(presignJson.uploadUrl, file, mime, (pct) => setUploadingPct(pct));
            const doneRes = await fetch('/api/admin/reference-assets', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'complete',
                assetId: presignJson.assetId,
                storageKey: presignJson.storageKey,
                label: file.name.replace(/\.[^.]+$/, ''),
                role: defaultRoleForKind(kind),
                reusable: false,
                durationSeconds,
              }),
            });
            const doneJson = (await doneRes.json().catch(() => ({}))) as { ok?: boolean; asset?: StudioReferenceAsset; error?: string };
            if (!doneRes.ok || !doneJson.ok || !doneJson.asset) {
              throw new Error(doneJson.error ?? 'complete_failed');
            }
            asset = doneJson.asset;
          } else {
            const fd = new FormData();
            fd.set('file', file);
            fd.set('label', file.name.replace(/\.[^.]+$/, ''));
            fd.set('role', defaultRoleForKind(kind));
            fd.set('reusable', 'false');
            if (durationSeconds !== null) fd.set('durationSeconds', String(durationSeconds));
            const res = await fetch('/api/admin/reference-assets', { method: 'POST', body: fd });
            const json = (await res.json().catch(() => ({}))) as { ok?: boolean; asset?: StudioReferenceAsset; error?: string };
            if (!res.ok || !json.ok || !json.asset) {
              throw new Error(json.error ?? 'upload_failed');
            }
            asset = json.asset;
          }
        }

        setItems((prev) =>
          prev.some((p) => p.assetId === asset.id) ? prev : [...prev, fromReusable(asset)],
        );
        if (asset.reusable) {
          setLibrary((prev) => (prev.some((a) => a.id === asset.id) ? prev : [asset, ...prev]));
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'upload_failed';
        setErrorMsg(msg === 'person_not_allowed' ? labels.uploadPersonBlocked : labels.uploadFailed);
      } finally {
        setUploadingPct(null);
      }
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function toggleReusable(item: AttachedReferenceItem) {
    const next = !item.reusable;
    setItems((prev) => prev.map((x) => (x.assetId === item.assetId ? { ...x, reusable: next } : x)));
    try {
      const res = await fetch(`/api/admin/reference-assets/${item.assetId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reusable: next }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; asset?: StudioReferenceAsset };
      if (!res.ok || !json.ok || !json.asset) {
        throw new Error('patch_failed');
      }
      const updated = json.asset;
      setLibrary((prev) => {
        const without = prev.filter((a) => a.id !== updated.id);
        return updated.reusable ? [updated, ...without] : without;
      });
    } catch {
      setItems((prev) => prev.map((x) => (x.assetId === item.assetId ? { ...x, reusable: !next } : x)));
    }
  }

  function updateRole(assetId: string, role: StudioRefRole) {
    setItems((prev) => prev.map((x) => (x.assetId === assetId ? { ...x, role } : x)));
  }

  function moveItem(index: number, delta: -1 | 1) {
    const target = index + delta;
    setItems((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [picked] = copy.splice(index, 1);
      copy.splice(target, 0, picked!);
      return copy;
    });
  }

  function removeItem(assetId: string) {
    setItems((prev) => prev.filter((x) => x.assetId !== assetId));
  }

  function attachFromLibrary(asset: StudioReferenceAsset) {
    setItems((prev) => (prev.some((x) => x.assetId === asset.id) ? prev : [...prev, fromReusable(asset)]));
  }

  return (
    <div ref={rootRef} data-fixed-references className="flex flex-col gap-3 rounded-[10px] border border-hairline bg-[var(--admin-wash)] p-3.5">
      {schemaReady && <input type="hidden" name="fixedReferencesJson" value={serializedBindings} />}

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className="font-label text-eyebrow uppercase">{labels.heading}</span>
          <p className="mt-0.5 text-[12px] opacity-70">{labels.hint}</p>
        </div>
        <button
          type="button"
          className="admin-btn text-[12px]"
          onClick={() => setLibraryOpen((open) => !open)}
          data-library-toggle
        >
          {labels.libraryToggle.replace('{count}', String(library.length))}
        </button>
      </div>

      {!schemaReady && (
        <p data-fixed-refs-schema-pending className="font-mono text-[0.72rem] text-accent">
          {labels.schemaPending}
        </p>
      )}

      {/* Deterministic token chips bar */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] opacity-65">{labels.tokensLabel}</span>
        <div className="flex flex-wrap gap-1.5">
          {slotPlan.customerTokens.map((tok, i) => (
            <button
              key={tok}
              type="button"
              onClick={() => insertTokenIntoPrompt(rootRef.current, tok)}
              className="rounded-full border border-hairline bg-white px-2.5 py-0.5 font-mono text-[11px] hover:border-accent"
            >
              {tok} · {i === 0 ? labels.customerSelfie : labels.customerPartner}
            </button>
          ))}
          {slotPlan.chips.map((chip) => (
            <button
              key={chip.assetId}
              type="button"
              onClick={() => insertTokenIntoPrompt(rootRef.current, chip.token)}
              data-ref-token-chip={chip.token}
              className="rounded-full border border-accent bg-white px-2.5 py-0.5 font-mono text-[11px] text-accent"
            >
              {chip.token} · {chip.label}
              {chip.durationSeconds ? ` (${chip.durationSeconds}s)` : ''}
            </button>
          ))}
        </div>
      </div>

      {/* Drop zone + file picker */}
      {schemaReady && (
        <div
          onDragOver={(ev) => ev.preventDefault()}
          onDrop={(ev) => {
            ev.preventDefault();
            void handleFiles(ev.dataTransfer.files);
          }}
          className="flex items-center justify-between gap-3 rounded-[8px] border border-dashed border-hairline bg-white px-3.5 py-2.5"
        >
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="text-left text-[12px] opacity-80 hover:opacity-100"
          >
            {uploadingPct !== null
              ? labels.uploading.replace('{percent}', String(uploadingPct))
              : labels.dropZone}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={STUDIO_REF_ALLOWED_MIMES.join(',')}
            onChange={(ev) => void handleFiles(ev.target.files)}
            className="hidden"
          />
        </div>
      )}

      {errorMsg && <p className="admin-text-danger font-mono text-[0.72rem]">{errorMsg}</p>}

      {/* Attached fixed references list */}
      {items.length > 0 && (
        <ul className="flex flex-col gap-2">
          {items.map((item, idx) => {
            const chip = slotPlan.chips[idx];
            const mediaSrc = `/api/admin/reference-assets/${item.assetId}/media`;
            return (
              <li
                key={item.assetId}
                data-fixed-ref-item={item.assetId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-hairline bg-white p-2.5"
              >
                <div className="flex items-center gap-3">
                  {item.kind === 'image' && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={mediaSrc} alt={item.label} className="h-12 w-12 rounded object-cover border border-hairline" />
                  )}
                  {item.kind === 'video' && (
                    <video src={mediaSrc} muted playsInline preload="metadata" className="h-12 w-12 rounded object-cover border border-hairline bg-black" />
                  )}
                  {item.kind === 'audio' && (
                    <audio src={mediaSrc} controls preload="none" className="h-9 max-w-[180px]" />
                  )}
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-accent">{chip?.token}</span>
                      <span className="text-[12.5px] font-medium">{item.label}</span>
                      {item.durationSeconds && <span className="font-mono text-[11px] opacity-65">{item.durationSeconds}s</span>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <select
                        value={item.role}
                        onChange={(ev) => updateRole(item.assetId, ev.target.value as StudioRefRole)}
                        className="rounded border border-hairline bg-transparent px-1.5 py-0.5 text-[11px]"
                      >
                        {STUDIO_REF_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {labels.roles[r]}
                          </option>
                        ))}
                      </select>
                      <label className="flex items-center gap-1 opacity-85">
                        <input
                          type="checkbox"
                          checked={item.reusable}
                          onChange={() => void toggleReusable(item)}
                          className="h-3 w-3"
                          style={{ accentColor: 'var(--accent)' }}
                        />
                        {labels.reusableToggle}
                      </label>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button type="button" onClick={() => moveItem(idx, -1)} disabled={idx === 0} className="admin-btn px-2 py-1 disabled:opacity-40">
                    {labels.moveUp}
                  </button>
                  <button type="button" onClick={() => moveItem(idx, 1)} disabled={idx === items.length - 1} className="admin-btn px-2 py-1 disabled:opacity-40">
                    {labels.moveDown}
                  </button>
                  <button type="button" onClick={() => removeItem(item.assetId)} className="admin-btn px-2 py-1">
                    {labels.remove}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Collapsible reusable shared library picker */}
      {libraryOpen && (
        <div data-shared-library className="flex flex-col gap-2 rounded-[8px] border border-hairline bg-white p-3">
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(
              [
                ['all', labels.libraryAll],
                ['image', labels.libraryImage],
                ['video', labels.libraryVideo],
                ['audio', labels.libraryAudio],
              ] as const
            ).map(([filterKey, label]) => (
              <button
                key={filterKey}
                type="button"
                onClick={() => setLibraryFilter(filterKey)}
                className={`rounded-full border px-2.5 py-0.5 ${libraryFilter === filterKey ? 'border-accent text-accent font-semibold' : 'border-hairline opacity-75'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {filteredLibrary.length === 0 ? (
            <p className="text-[12px] opacity-65">{labels.libraryEmpty}</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {filteredLibrary.map((asset) => {
                const already = attachedIds.has(asset.id);
                return (
                  <li key={asset.id} className="flex items-center justify-between gap-2 rounded border border-hairline p-2 text-[12px]">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{asset.label}</p>
                      <p className="font-mono text-[10.5px] opacity-65">
                        {asset.kind} · {labels.roles[asset.role]}
                        {asset.durationSeconds ? ` · ${asset.durationSeconds}s` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={already}
                      onClick={() => attachFromLibrary(asset)}
                      className="admin-btn shrink-0 px-2 py-1 text-[11px] disabled:opacity-50"
                    >
                      {already ? labels.libraryAttached : labels.libraryAttach}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {videoSeconds > 0 && (
        <p className="font-mono text-[0.72rem] opacity-80">
          {labels.videoCostNote.replace('{seconds}', String(videoSeconds))}
        </p>
      )}
      {!validation.ok && (
        <p data-fixed-refs-error className="admin-text-danger font-mono text-[0.72rem]">
          {validation.errors.join(' · ')}
        </p>
      )}
      {validation.ok && validation.warnings.length > 0 && (
        <p className="font-mono text-[0.72rem] opacity-70">
          {labels.unusedWarning.replace('{tokens}', validation.warnings.join(', '))}
        </p>
      )}
      <p className="text-[11px] opacity-60">{labels.hygieneNote}</p>
    </div>
  );
}
