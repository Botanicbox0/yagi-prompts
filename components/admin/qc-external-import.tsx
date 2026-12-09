'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Locale } from '@/lib/i18n/config';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { interpolate } from '@/lib/i18n/format';
import { QC_VERDICTS, type QcTestableTemplate } from '@/lib/prompts/qc-types';
import type { RenderSlot } from '@/lib/renders/cast-inputs';

export interface QcExternalImportPanelProps {
  templates: readonly QcTestableTemplate[];
  locale: Locale;
  statusLabels: Record<string, string>;
  copy: Dictionary['adminConsole']['promptsQc'];
  embeddedInDialog?: boolean;
  externalOpen?: boolean;
}

interface PreparedTarget {
  key: string;
  mime: string;
  bytes: number;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
}

interface ImportSuccess {
  id: string;
  templateId: string;
  templateSlug: string;
  templateVersion: number;
  qcAnchorHref: string;
  templateHref: string;
  renderDetailHref: string;
}

function fileMimeOrFallback(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  return '';
}

async function putFile(target: PreparedTarget, file: File): Promise<void> {
  const isLocal = target.uploadUrl.startsWith('/');
  const res = await fetch(target.uploadUrl, {
    method: 'PUT',
    headers: target.headers,
    body: file,
    credentials: isLocal ? 'same-origin' : 'omit',
  });
  if (!res.ok) {
    throw new Error(`upload failed (${res.status})`);
  }
}

/**
 * Collapsible panel for importing external or chat-session QC test artifacts (input face image,
 * optional outfit/prop/scene references, and generated video/image) directly into R2 + `render_jobs`.
 */
export function QcExternalImportPanel({
  templates,
  locale,
  statusLabels,
  copy,
  embeddedInDialog = false,
  externalOpen,
}: QcExternalImportPanelProps) {
  const router = useRouter();
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const isOpen = embeddedInDialog ? (externalOpen ?? true) : open;
  const [selectedSlug, setSelectedSlug] = useState<string>(() => templates[0]?.slug ?? '');
  const selected = useMemo(
    () => templates.find((t) => t.slug === selectedSlug) ?? templates[0] ?? null,
    [templates, selectedSlug],
  );

  const [resolution, setResolution] = useState<string>(() => selected?.resolutions[0]?.id ?? '480p');
  const [aspect, setAspect] = useState<string>(() => selected?.defaultAspect ?? '9:16');
  const [inputFile, setInputFile] = useState<File | null>(null);
  const [outputFile, setOutputFile] = useState<File | null>(null);
  const [posterFile, setPosterFile] = useState<File | null>(null);
  const [lookFile, setLookFile] = useState<File | null>(null);
  const [propFile, setPropFile] = useState<File | null>(null);
  const [sceneFile, setSceneFile] = useState<File | null>(null);
  const [promptNote, setPromptNote] = useState('');
  const [verdict, setVerdict] = useState<string>('');
  const [note, setNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<ImportSuccess | null>(null);

  if (templates.length === 0) return null;

  const selectTemplate = (slug: string) => {
    setSelectedSlug(slug);
    const next = templates.find((t) => t.slug === slug) ?? null;
    if (next) {
      setResolution(next.resolutions[0]?.id ?? '');
      setAspect(next.defaultAspect);
    }
    setError(null);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected || submitting) return;
    if (!inputFile || !outputFile) {
      setError(copy.importNeedFiles);
      return;
    }

    const inputMime = fileMimeOrFallback(inputFile);
    const outputMime = fileMimeOrFallback(outputFile);
    const posterMime = posterFile ? fileMimeOrFallback(posterFile) : null;

    const slotCandidates: Array<{ slot: RenderSlot; file: File | null }> = [
      { slot: 'look_ref', file: lookFile },
      { slot: 'prop_ref', file: propFile },
      { slot: 'scene_ref', file: sceneFile },
    ];
    const slotEntries = slotCandidates
      .filter((entry): entry is { slot: RenderSlot; file: File } => entry.file !== null)
      .map((entry) => ({
        slot: entry.slot,
        file: entry.file,
        mime: fileMimeOrFallback(entry.file),
      }));

    setSubmitting(true);
    setError(null);
    setDone(null);
    try {
      const prepareRes = await fetch('/api/admin/prompts/qc/import', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'prepare',
          template: selected.slug,
          input: { mime: inputMime, bytes: inputFile.size },
          output: { mime: outputMime, bytes: outputFile.size },
          ...(posterFile && posterMime ? { poster: { mime: posterMime, bytes: posterFile.size } } : {}),
          slots: slotEntries.map((s) => ({
            slot: s.slot,
            mime: s.mime,
            bytes: s.file.size,
          })),
        }),
      });
      const prep = (await prepareRes.json().catch(() => null)) as {
        ok?: boolean;
        code?: string;
        jobId?: string;
        input?: PreparedTarget;
        output?: PreparedTarget;
        poster?: PreparedTarget | null;
        slots?: Array<PreparedTarget & { slot: RenderSlot }>;
      } | null;

      if (!prepareRes.ok || !prep?.ok || !prep.jobId || !prep.input || !prep.output) {
        setError(prep?.code ? `${copy.importError} (${prep.code})` : copy.importError);
        return;
      }

      const uploads: Array<Promise<void>> = [
        putFile(prep.input, inputFile),
        putFile(prep.output, outputFile),
      ];
      if (prep.poster && posterFile) {
        uploads.push(putFile(prep.poster, posterFile));
      }
      for (const sTarget of prep.slots ?? []) {
        const match = slotEntries.find((e) => e.slot === sTarget.slot);
        if (match) uploads.push(putFile(sTarget, match.file));
      }
      await Promise.all(uploads);

      const finRes = await fetch('/api/admin/prompts/qc/import', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'finalize',
          jobId: prep.jobId,
          template: selected.slug,
          inputKey: prep.input.key,
          inputMime: prep.input.mime,
          outputKey: prep.output.key,
          outputMime: prep.output.mime,
          ...(prep.poster ? { posterKey: prep.poster.key } : {}),
          slots: (prep.slots ?? []).map((s) => ({
            slot: s.slot,
            key: s.key,
            mime: s.mime,
          })),
          resolution: outputMime.startsWith('video/') ? (resolution || '480p') : null,
          aspect: aspect || selected.defaultAspect,
          locale,
          provider: 'sunra',
          ...(promptNote.trim() ? { promptNote: promptNote.trim() } : {}),
          ...(verdict ? { verdict, note: note.trim() } : {}),
        }),
      });
      const fin = (await finRes.json().catch(() => null)) as
        | ({ ok: true } & ImportSuccess)
        | { ok?: false; code?: string }
        | null;

      if (!finRes.ok || !fin || !('id' in fin)) {
        const code = fin && 'code' in fin ? fin.code : null;
        setError(code ? `${copy.importError} (${code})` : copy.importError);
        return;
      }

      setDone(fin);
      setInputFile(null);
      setOutputFile(null);
      setPosterFile(null);
      setLookFile(null);
      setPropFile(null);
      setSceneFile(null);
      setPromptNote('');
      setVerdict('');
      setNote('');
      router.refresh();
    } catch {
      setError(copy.importError);
    } finally {
      setSubmitting(false);
    }
  };

  const unlisted = templates.filter((t) => t.status !== 'published');
  const live = templates.filter((t) => t.status === 'published');

  return (
    <section
      id="qc-external-import"
      data-qc-external-import
      aria-labelledby={embeddedInDialog ? undefined : headingId}
      aria-label={embeddedInDialog ? copy.importTitle : undefined}
      className={
        embeddedInDialog ? '' : 'mt-4 rounded-[14px] bg-white p-4 shadow-[var(--admin-ring)]'
      }
    >
      {!embeddedInDialog ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id={headingId} className="text-[15px] font-semibold tracking-tight">
              {copy.importTitle}
            </h2>
            <p className="mt-0.5 text-[12.5px] opacity-70">{copy.importLede}</p>
          </div>
          <button
            type="button"
            data-qc-import-toggle
            aria-expanded={open}
            onClick={() => setOpen((cur) => !cur)}
            className="admin-btn"
          >
            {open ? copy.importToggleClose : copy.importToggleOpen}
          </button>
        </div>
      ) : null}

      {isOpen && selected ? (
        <form
          onSubmit={handleSubmit}
          className={
            embeddedInDialog
              ? 'grid gap-4 md:grid-cols-2'
              : 'mt-4 grid gap-4 border-t border-hairline pt-4 md:grid-cols-2'
          }
        >
          <div className="flex flex-col gap-3">
            <label className="block">
              <span className="block text-[11.5px] font-medium opacity-75">{copy.runnerTemplateSelect}</span>
              <select
                value={selected.slug}
                disabled={submitting}
                onChange={(e) => selectTemplate(e.target.value)}
                className="mt-1 w-full rounded-[8px] border border-hairline bg-white px-2.5 py-2 text-[13px]"
              >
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
              </select>
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              {selected.medium === 'video' ? (
                <label className="block">
                  <span className="block text-[11.5px] font-medium opacity-75">{copy.runnerResolution}</span>
                  <select
                    value={resolution}
                    disabled={submitting}
                    onChange={(e) => setResolution(e.target.value)}
                    className="mt-1 w-full rounded-[8px] border border-hairline bg-white px-2.5 py-2 text-[13px]"
                  >
                    <option value="480p">{copy.resolutions['480p']}</option>
                    <option value="720p">{copy.resolutions['720p']}</option>
                    <option value="1080p">{copy.resolutions['1080p']}</option>
                  </select>
                </label>
              ) : null}

              <label className="block">
                <span className="block text-[11.5px] font-medium opacity-75">{copy.runnerAspect}</span>
                <select
                  value={aspect}
                  disabled={submitting}
                  onChange={(e) => setAspect(e.target.value)}
                  className="mt-1 w-full rounded-[8px] border border-hairline bg-white px-2.5 py-2 text-[13px]"
                >
                  {selected.aspects.map((aOption) => (
                    <option key={aOption.id} value={aOption.id}>
                      {aOption.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block">
              <span className="block text-[11.5px] font-medium opacity-75">{copy.importInputFile}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={submitting}
                onChange={(e) => setInputFile(e.target.files?.[0] ?? null)}
                className="mt-1 block w-full text-[12px]"
              />
            </label>

            <label className="block">
              <span className="block text-[11.5px] font-medium opacity-75">{copy.importOutputFile}</span>
              <input
                type="file"
                accept="video/mp4,video/webm,image/jpeg,image/png,image/webp"
                disabled={submitting}
                onChange={(e) => setOutputFile(e.target.files?.[0] ?? null)}
                className="mt-1 block w-full text-[12px]"
              />
            </label>

            <label className="block">
              <span className="block text-[11.5px] font-medium opacity-75">{copy.importPosterFile}</span>
              <input
                type="file"
                accept="image/jpeg"
                disabled={submitting}
                onChange={(e) => setPosterFile(e.target.files?.[0] ?? null)}
                className="mt-1 block w-full text-[12px]"
              />
            </label>
          </div>

          <div className="flex flex-col gap-3">
            <div className="grid gap-2.5 sm:grid-cols-3">
              <label className="block">
                <span className="block text-[11px] font-medium opacity-75">{copy.importLookFile}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={submitting}
                  onChange={(e) => setLookFile(e.target.files?.[0] ?? null)}
                  className="mt-1 block w-full text-[11.5px]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium opacity-75">{copy.importPropFile}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={submitting}
                  onChange={(e) => setPropFile(e.target.files?.[0] ?? null)}
                  className="mt-1 block w-full text-[11.5px]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium opacity-75">{copy.importSceneFile}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={submitting}
                  onChange={(e) => setSceneFile(e.target.files?.[0] ?? null)}
                  className="mt-1 block w-full text-[11.5px]"
                />
              </label>
            </div>

            <label className="block">
              <span className="block text-[11.5px] font-medium opacity-75">{copy.importPromptNote}</span>
              <input
                type="text"
                value={promptNote}
                disabled={submitting}
                maxLength={1000}
                onChange={(e) => setPromptNote(e.target.value)}
                placeholder={copy.importPromptNotePlaceholder}
                className="mt-1 w-full rounded-[8px] border border-hairline bg-white px-2.5 py-2 text-[13px]"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)]">
              <label className="block">
                <span className="block text-[11.5px] font-medium opacity-75">{copy.importVerdictOptional}</span>
                <select
                  value={verdict}
                  disabled={submitting}
                  onChange={(e) => setVerdict(e.target.value)}
                  className="mt-1 w-full rounded-[8px] border border-hairline bg-white px-2.5 py-2 text-[13px]"
                >
                  <option value="">{copy.importVerdictNone}</option>
                  {QC_VERDICTS.map((v) => (
                    <option key={v} value={v}>
                      {copy.verdicts[v]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block text-[11.5px] font-medium opacity-75">{copy.noteLabel}</span>
                <input
                  type="text"
                  value={note}
                  disabled={submitting || !verdict}
                  maxLength={1000}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={copy.notePlaceholder}
                  className="mt-1 w-full rounded-[8px] border border-hairline bg-white px-2.5 py-2 text-[13px] disabled:opacity-50"
                />
              </label>
            </div>

            {error ? (
              <p role="alert" className="admin-notice" data-tone="fail">
                {error}
              </p>
            ) : null}

            {done ? (
              <div
                role="status"
                data-qc-import-done={done.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-hairline bg-[var(--admin-wash)] px-3 py-2 text-[12.5px]"
              >
                <span>{interpolate(copy.importDone, { version: done.templateVersion })}</span>
                <div className="flex flex-wrap items-center gap-3 font-mono text-[12px]">
                  <a href={done.qcAnchorHref} className="underline underline-offset-2">
                    {copy.runnerViewOnBoard}
                  </a>
                  <a href={done.templateHref} className="underline underline-offset-2">
                    {copy.runnerViewOnTemplate}
                  </a>
                </div>
              </div>
            ) : null}

            <div className="mt-auto flex justify-end">
              <button type="submit" disabled={submitting} className="admin-btn admin-btn-primary">
                {submitting ? copy.importSubmitting : copy.importSubmit}
              </button>
            </div>
          </div>
        </form>
      ) : null}
    </section>
  );
}
