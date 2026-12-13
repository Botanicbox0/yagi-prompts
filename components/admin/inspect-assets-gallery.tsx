'use client';

import { useEffect, useRef, useState } from 'react';
import type { PromptInspectAssetsBundle } from '@/lib/prompts/inspect-assets';

export interface InspectAssetsGalleryLabels {
  creatorSlotsHeading: string;
  creatorSlotsEmpty: string;
  containsPersonBadge: string;
  showcaseFaceHeading: string;
  showcaseFaceUnlinked: string;
  showcaseFaceHint: string;
  fixedRefsHeading: string;
  fixedRefsEmpty: string;
  partFramesHeading: string;
  partFramesEmpty: string;
  partDuplicateCoverBadge: string;
  partMissingMarksBadge: string;
  editPartMarksCta: string;
  postProcessHeading: string;
  postProcessEmpty: string;
  zoomPreview: string;
  downloadFile: string;
  closePreview: string;
  missingFileNotice: string;
}

interface LightboxTarget {
  title: string;
  kind: 'image' | 'video';
  url: string;
  downloadUrl: string;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Client-side gallery + `<dialog>` lightbox for `/admin/prompts/[id]/inspect`.
 * Reads ONLY proxy routes (`/api/admin/format-assets/[id]/media`, `/api/admin/reference-assets/[id]/media`)
 * prepared on the server; never imports server-only modules or touches raw storage keys.
 */
export function InspectAssetsGallery({
  bundle,
  rawPostProcessJson,
  labels,
}: {
  bundle: PromptInspectAssetsBundle;
  rawPostProcessJson: string | null;
  labels: InspectAssetsGalleryLabels;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [lightbox, setLightbox] = useState<LightboxTarget | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (lightbox && !dialog.open) {
      try {
        dialog.showModal();
      } catch {
        // Headless test fallback when showModal is unavailable.
      }
    } else if (!lightbox && dialog.open) {
      dialog.close();
    }
  }, [lightbox]);

  const closeLightbox = () => setLightbox(null);

  return (
    <div className="flex flex-col gap-6">
      {/* (C) Showcase Source Face linkage notice — fail-closed never exposing arbitrary test inputs */}
      <div
        data-inspect-showcase-face="unlinked"
        className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] px-4 py-3"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-semibold text-[var(--admin-ink)]">
              {labels.showcaseFaceHeading}
            </span>
            <span className="admin-pill" data-tone="warn">
              {labels.showcaseFaceUnlinked}
            </span>
          </div>
          <p className="mt-0.5 text-[12px] text-[var(--admin-muted)]">{labels.showcaseFaceHint}</p>
        </div>
      </div>

      {/* (A) Recipe v2 creator embedded slots (platform_format_assets & studio_reference_assets) */}
      <section data-inspect-creator-slots-section>
        <h3 className="text-[13.5px] font-semibold text-[var(--admin-ink)]">
          {labels.creatorSlotsHeading}
        </h3>
        {bundle.creatorSlots.length === 0 ? (
          <p className="mt-1.5 text-[13px] text-[var(--admin-muted)]">{labels.creatorSlotsEmpty}</p>
        ) : (
          <div
            data-inspect-creator-slots
            className="mt-2.5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          >
            {bundle.creatorSlots.map((slot) => (
              <div
                key={`${slot.slotKey}-${slot.handle}`}
                data-inspect-creator-slot={slot.handle}
                className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--admin-line)] bg-[var(--admin-wash)] p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="admin-pill" data-tone="action">
                    @{slot.slotKey} · {slot.kind} · {slot.role}
                  </span>
                  {slot.containsPerson ? (
                    <span className="admin-pill" data-tone="warn">
                      {labels.containsPersonBadge}
                    </span>
                  ) : null}
                </div>

                {slot.label ? (
                  <p className="text-[13px] font-semibold text-[var(--admin-ink)] break-words">
                    {slot.label}
                  </p>
                ) : null}

                <p className="font-mono text-[11px] text-[var(--admin-muted)] break-all tabular-nums">
                  {slot.handle} · {slot.mime ?? 'unknown'} · {formatBytes(slot.bytes)}
                  {slot.width && slot.height ? ` · ${slot.width}×${slot.height}` : ''}
                  {slot.durationSeconds !== null ? ` · ${slot.durationSeconds}s` : ''}
                </p>

                {slot.sourceTable === 'missing' ? (
                  <p className="rounded-[8px] border border-[var(--admin-line-strong)] bg-white p-3 text-[12px] text-[var(--op-danger-ink)]">
                    {labels.missingFileNotice}
                  </p>
                ) : (
                  <div className="mt-auto overflow-hidden rounded-[8px] border border-[var(--admin-line)] bg-black p-1">
                    {slot.kind === 'image' ? (
                      <button
                        type="button"
                        onClick={() =>
                          setLightbox({
                            title: `@${slot.slotKey} (${slot.handle})`,
                            kind: 'image',
                            url: slot.mediaUrl,
                            downloadUrl: slot.downloadUrl,
                          })
                        }
                        className="block w-full cursor-zoom-in text-left"
                      >
                        <img
                          src={slot.mediaUrl}
                          alt={slot.label ?? slot.slotKey}
                          className="max-h-52 w-full object-contain"
                        />
                      </button>
                    ) : slot.kind === 'video' ? (
                      <video
                        src={slot.mediaUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="max-h-52 w-full"
                      />
                    ) : (
                      <div className="bg-white p-2">
                        <audio src={slot.mediaUrl} controls preload="metadata" className="w-full" />
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11.5px]">
                  <span className="font-mono text-[10.5px] text-[var(--admin-muted)]">
                    {slot.sourceTable}
                  </span>
                  <div className="flex items-center gap-2">
                    {slot.sourceTable !== 'missing' &&
                    (slot.kind === 'image' || slot.kind === 'video') ? (
                      <button
                        type="button"
                        data-inspect-zoom={slot.handle}
                        onClick={() =>
                          setLightbox({
                            title: `@${slot.slotKey} (${slot.handle})`,
                            kind: slot.kind === 'video' ? 'video' : 'image',
                            url: slot.mediaUrl,
                            downloadUrl: slot.downloadUrl,
                          })
                        }
                        className="admin-btn"
                        data-size="sm"
                      >
                        {labels.zoomPreview}
                      </button>
                    ) : null}
                    <a
                      href={slot.downloadUrl}
                      className="text-[11.5px] font-medium text-[var(--admin-ink)] underline underline-offset-2"
                    >
                      {labels.downloadFile}
                    </a>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* (B) Prompt fixed references (prompt_item_references) */}
      <section data-inspect-fixed-refs-section className="border-t border-hairline pt-5">
        <h3 className="text-[13.5px] font-semibold text-[var(--admin-ink)]">
          {labels.fixedRefsHeading}
        </h3>
        {bundle.fixedReferences.length === 0 ? (
          <p className="mt-1.5 text-[13px] text-[var(--admin-muted)]">{labels.fixedRefsEmpty}</p>
        ) : (
          <div
            data-inspect-fixed-refs
            className="mt-2.5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          >
            {bundle.fixedReferences.map((ref) => (
              <div
                key={`${ref.position}-${ref.assetId}`}
                data-inspect-ref={ref.assetId}
                className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--admin-line)] bg-[var(--admin-wash)] p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="admin-pill" data-tone="action">
                    #{ref.position} · {ref.kind} · {ref.role}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--admin-muted)]">
                    {ref.mode}
                  </span>
                </div>
                <p className="text-[13px] font-semibold text-[var(--admin-ink)] break-words">
                  {ref.label}
                </p>
                <p className="font-mono text-[11px] text-[var(--admin-muted)] break-all tabular-nums">
                  {ref.assetId} · {ref.mime}
                  {ref.durationSeconds !== null ? ` · ${ref.durationSeconds}s` : ''}
                </p>
                {ref.usageNote ? (
                  <p className="text-[12px] text-[var(--admin-body)]">{ref.usageNote}</p>
                ) : null}
                <div className="mt-auto overflow-hidden rounded-[8px] border border-[var(--admin-line)] bg-black p-1">
                  {ref.kind === 'image' ? (
                    <a href={ref.mediaUrl} target="_blank" rel="noreferrer">
                      <img src={ref.mediaUrl} alt={ref.label} className="max-h-52 w-full object-contain" />
                    </a>
                  ) : ref.kind === 'video' ? (
                    <video
                      src={ref.mediaUrl}
                      controls
                      playsInline
                      preload="metadata"
                      className="max-h-52 w-full"
                    />
                  ) : (
                    <div className="bg-white p-2">
                      <audio src={ref.mediaUrl} controls preload="metadata" className="w-full" />
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-end gap-2 text-[11.5px]">
                  {ref.kind === 'image' || ref.kind === 'video' ? (
                    <button
                      type="button"
                      onClick={() =>
                        setLightbox({
                          title: `${ref.label} (${ref.assetId})`,
                          kind: ref.kind === 'video' ? 'video' : 'image',
                          url: ref.mediaUrl,
                          downloadUrl: ref.downloadUrl,
                        })
                      }
                      className="admin-btn"
                      data-size="sm"
                    >
                      {labels.zoomPreview}
                    </button>
                  ) : null}
                  <a
                    href={ref.downloadUrl}
                    className="text-[11.5px] font-medium text-[var(--admin-ink)] underline underline-offset-2"
                  >
                    {labels.downloadFile}
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* (D) Part styling frames (hair · makeup · outfit) + cover duplicate diagnostic */}
      <section data-inspect-part-frames className="border-t border-hairline pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[13.5px] font-semibold text-[var(--admin-ink)]">
            {labels.partFramesHeading}
          </h3>
          <a href={bundle.editMarksHref} data-size="sm" className="admin-btn">
            {labels.editPartMarksCta}
          </a>
        </div>
        {bundle.partFrames.length === 0 ? (
          <p className="mt-1.5 text-[13px] text-[var(--admin-muted)]">{labels.partFramesEmpty}</p>
        ) : (
          <ul className="mt-2.5 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {bundle.partFrames.map((pf) => (
              <li
                key={pf.partKey}
                data-inspect-part={pf.partKey}
                className="flex flex-col gap-2 rounded-[10px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-3 text-[12px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-mono font-semibold text-[var(--admin-ink)]">
                    {pf.partKey}
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {pf.duplicatesCover ? (
                      <span
                        data-inspect-part-dup={pf.partKey}
                        className="admin-pill"
                        data-tone="warn"
                      >
                        {labels.partDuplicateCoverBadge}
                      </span>
                    ) : null}
                    {pf.missingMarks ? (
                      <span className="admin-pill" data-tone="action">
                        {labels.partMissingMarksBadge}
                      </span>
                    ) : null}
                  </div>
                </div>
                {pf.marks.length > 0 ? (
                  <ul className="space-y-1 text-[11.5px] text-[var(--admin-body)] tabular-nums">
                    {pf.marks.map((m) => (
                      <li key={`${pf.partKey}-${m.index}`}>
                        {m.timeSeconds.toFixed(1)}s – {(m.endSeconds ?? m.timeSeconds).toFixed(1)}s
                        {m.labelKo || m.labelEn ? ` · ${m.labelKo || m.labelEn}` : ''}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* (E) Post-process & Audio / LUT assets */}
      <section data-inspect-post-process className="border-t border-hairline pt-5">
        <h3 className="text-[13.5px] font-semibold text-[var(--admin-ink)]">
          {labels.postProcessHeading}
        </h3>
        {!bundle.postProcess.enabled ? (
          <p className="mt-1.5 text-[13px] text-[var(--admin-muted)]">{labels.postProcessEmpty}</p>
        ) : (
          <div className="mt-2.5 grid gap-4 sm:grid-cols-2">
            <pre className="overflow-auto rounded-[8px] border border-[var(--admin-line)] bg-[var(--admin-wash)] p-3 font-mono text-[11.5px]">
              {rawPostProcessJson ?? '{}'}
            </pre>
            <div className="flex flex-col gap-3">
              {bundle.postProcess.logo ? (
                <div
                  data-inspect-post-logo={bundle.postProcess.logo.assetId}
                  className="rounded-[8px] border border-[var(--admin-line)] bg-[var(--admin-wash)] p-2.5"
                >
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                    <span className="font-mono font-semibold text-[var(--admin-ink)]">
                      Logo · {bundle.postProcess.logo.label ?? bundle.postProcess.logo.assetId}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-size="sm"
                        className="admin-btn"
                        onClick={() =>
                          setLightbox({
                            title: `Logo (${bundle.postProcess.logo!.assetId})`,
                            kind: 'image',
                            url: bundle.postProcess.logo!.mediaUrl,
                            downloadUrl: bundle.postProcess.logo!.downloadUrl,
                          })
                        }
                      >
                        {labels.zoomPreview}
                      </button>
                      <a
                        href={bundle.postProcess.logo.downloadUrl}
                        className="font-medium text-[var(--admin-ink)] underline underline-offset-2"
                      >
                        {labels.downloadFile}
                      </a>
                    </div>
                  </div>
                  <div className="overflow-hidden rounded-[6px] bg-black p-1">
                    <img
                      src={bundle.postProcess.logo.mediaUrl}
                      alt={bundle.postProcess.logo.label ?? 'Logo overlay'}
                      className="max-h-28 w-full object-contain"
                    />
                  </div>
                </div>
              ) : null}

              {bundle.postProcess.audio ? (
                <div
                  data-inspect-post-audio={bundle.postProcess.audio.assetId}
                  className="rounded-[8px] border border-[var(--admin-line)] bg-[var(--admin-wash)] p-2.5"
                >
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                    <span className="font-mono font-semibold text-[var(--admin-ink)]">
                      BGM/Audio · {bundle.postProcess.audio.label ?? bundle.postProcess.audio.assetId}
                    </span>
                    <a
                      href={bundle.postProcess.audio.downloadUrl}
                      className="font-medium text-[var(--admin-ink)] underline underline-offset-2"
                    >
                      {labels.downloadFile}
                    </a>
                  </div>
                  <audio
                    src={bundle.postProcess.audio.mediaUrl}
                    controls
                    preload="metadata"
                    className="w-full"
                  />
                </div>
              ) : null}

              {bundle.postProcess.lutAsset ? (
                <div
                  data-inspect-post-lut={bundle.postProcess.lutAsset.assetId}
                  className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--admin-line)] bg-[var(--admin-wash)] px-3 py-2 text-[12px]"
                >
                  <span className="font-mono text-[var(--admin-ink)]">
                    LUT · {bundle.postProcess.lutAsset.label ?? bundle.postProcess.lutAsset.assetId}
                  </span>
                  <a
                    href={bundle.postProcess.lutAsset.downloadUrl}
                    className="font-medium text-[var(--admin-ink)] underline underline-offset-2"
                  >
                    {labels.downloadFile}
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        )}
      </section>

      <dialog
        ref={dialogRef}
        data-inspect-lightbox
        onCancel={(event) => {
          event.preventDefault();
          closeLightbox();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            closeLightbox();
          }
        }}
        className="m-auto max-h-[90dvh] w-[min(920px,94vw)] overflow-hidden rounded-[16px] border border-[var(--admin-line-strong)] bg-white p-0 text-[var(--admin-ink)] shadow-2xl backdrop:bg-black/75"
      >
        {lightbox ? (
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--admin-line)] px-4 py-3">
              <p className="truncate font-mono text-[12.5px] font-semibold text-[var(--admin-ink)]">
                {lightbox.title}
              </p>
              <div className="flex items-center gap-2">
                <a href={lightbox.downloadUrl} data-size="sm" className="admin-btn">
                  {labels.downloadFile}
                </a>
                <button
                  type="button"
                  data-inspect-lightbox-close
                  onClick={closeLightbox}
                  data-size="sm"
                  className="admin-btn admin-btn-primary"
                >
                  {labels.closePreview}
                </button>
              </div>
            </div>
            <div className="flex max-h-[78dvh] items-center justify-center bg-black p-3">
              {lightbox.kind === 'video' ? (
                <video
                  src={lightbox.url}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[72dvh] w-full rounded-[8px]"
                />
              ) : (
                <img
                  src={lightbox.url}
                  alt={lightbox.title}
                  className="max-h-[72dvh] w-full object-contain"
                />
              )}
            </div>
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
