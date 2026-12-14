'use client';

import { useEffect, useState } from 'react';
import type { TemplateChatStudioCopy } from '@/messages/template-chat-studio';
import type { BlogImportSource, StudioImportSource } from '@/lib/makers/import-source';
import type { MakerAsset } from '@/lib/recipes/assets';
import type { Recipe } from '@/lib/recipes/schema';

export interface ImportedPersonalPayload {
  formatId: string;
  title: string;
  titleKo: string | null;
  medium: 'image' | 'video';
  engine: Recipe['steps'][number]['engine'];
  promptText: string;
  recipe: Recipe;
  files: MakerAsset[];
}

export interface ImportedAdminItem {
  kind: 'template' | 'staff_render';
  id: string;
  slug?: string;
  title: string;
  titleKo: string | null;
  medium: string;
  engine: string | null;
  aspect: string | null;
  runtimeSeconds?: number | null;
  promptText: string;
  videoUrl?: string | null;
  posterUrl?: string | null;
}

export interface ImportWorksModalProps {
  open: boolean;
  mode: 'personal' | 'admin';
  formatId?: string;
  copy: TemplateChatStudioCopy;
  onClose: () => void;
  onImportedPersonal?: (payload: ImportedPersonalPayload) => void;
  onImportedAdmin?: (item: ImportedAdminItem) => void;
}

export function ImportWorksModal({
  open,
  mode,
  formatId,
  copy,
  onClose,
  onImportedPersonal,
  onImportedAdmin,
}: ImportWorksModalProps) {
  const [tab, setTab] = useState<'primary' | 'secondary'>('primary');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [studioRuns, setStudioRuns] = useState<StudioImportSource[]>([]);
  const [blogPosts, setBlogPosts] = useState<BlogImportSource[]>([]);
  const [adminTemplates, setAdminTemplates] = useState<ImportedAdminItem[]>([]);
  const [adminRenders, setAdminRenders] = useState<ImportedAdminItem[]>([]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);
    const url = mode === 'personal' ? '/api/makers/formats/sources' : '/api/admin/prompt-sources';
    fetch(url)
      .then((res) => res.json().catch(() => ({})))
      .then((data: Record<string, unknown>) => {
        if (!active) return;
        if (mode === 'personal') {
          setStudioRuns(Array.isArray(data.studioRuns) ? (data.studioRuns as StudioImportSource[]) : []);
          setBlogPosts(Array.isArray(data.blogPosts) ? (data.blogPosts as BlogImportSource[]) : []);
        } else {
          setAdminTemplates(Array.isArray(data.templates) ? (data.templates as ImportedAdminItem[]) : []);
          setAdminRenders(Array.isArray(data.renders) ? (data.renders as ImportedAdminItem[]) : []);
        }
      })
      .catch(() => {
        if (active) setError('load_failed');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, mode]);

  if (!open) return null;

  async function importPersonal(sourceKind: 'studio_run' | 'blog_post', sourceId: string, workId?: string | null) {
    if (!formatId || busyId) return;
    setBusyId(sourceId);
    setError(null);
    try {
      const res = await fetch('/api/makers/formats/import-source', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formatId,
          sourceKind,
          sourceId,
          ...(workId ? { workId } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        if (data.code === 'fashion_face_mask_required') {
          setError(copy.importUnmaskedOutfitWarning);
        } else {
          setError(String(data.code ?? 'import_failed'));
        }
        return;
      }
      onImportedPersonal?.(data as unknown as ImportedPersonalPayload);
      onClose();
    } catch {
      setError('import_failed');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      data-import-works-modal
      role="dialog"
      aria-modal="true"
      aria-label={copy.importModalTitle}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E4E4E7] bg-white text-[#09090B] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#E4E4E7] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">{copy.importModalTitle}</h2>
            <p className="mt-0.5 text-xs text-[#71717A]">{copy.importModalSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-8 rounded-full border border-[#E4E4E7] px-3 text-xs font-medium text-[#52525B] hover:text-[#09090B]"
          >
            {copy.importClose}
          </button>
        </div>

        <div className="flex gap-2 border-b border-[#E4E4E7] bg-[#F6F6F7] px-5 py-2.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab('primary')}
            className={`min-h-8 rounded-full px-3.5 transition-colors ${
              tab === 'primary' ? 'bg-[#09090B] text-white' : 'bg-white text-[#52525B]'
            }`}
          >
            {mode === 'personal' ? copy.importTabStudio : copy.importTabTemplates}
          </button>
          <button
            type="button"
            onClick={() => setTab('secondary')}
            className={`min-h-8 rounded-full px-3.5 transition-colors ${
              tab === 'secondary' ? 'bg-[#09090B] text-white' : 'bg-white text-[#52525B]'
            }`}
          >
            {mode === 'personal' ? copy.importTabBlog : copy.importTabRenders}
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {error ? (
            <p role="alert" className="rounded-xl border border-[#09090B] bg-[#FAFAFA] px-3.5 py-2.5 text-xs font-medium">
              {error}
            </p>
          ) : null}

          {loading ? (
            <p className="py-10 text-center text-xs text-[#71717A]">{copy.importLoading}</p>
          ) : mode === 'personal' && tab === 'primary' ? (
            studioRuns.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#71717A]">{copy.importEmptyStudio}</p>
            ) : (
              <ul className="space-y-2.5">
                {studioRuns.map((run) => (
                  <li
                    key={run.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] p-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <span className="rounded bg-[#F4F4F5] px-2 py-0.5 uppercase text-[10px]">
                          {run.medium}
                        </span>
                        <span className="truncate">{run.sessionTitle || run.modelId}</span>
                      </div>
                      <p className="line-clamp-2 text-xs text-[#71717A]">{run.prompt}</p>
                      {run.hasUnmaskedOutfit ? (
                        <p className="text-[11px] font-medium text-[#B45309]">
                          {copy.importUnmaskedOutfitWarning}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(busyId) || run.hasUnmaskedOutfit}
                      onClick={() => void importPersonal('studio_run', run.id)}
                      className="min-h-9 shrink-0 rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      {busyId === run.id ? copy.importBusy : copy.importAction}
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : mode === 'personal' && tab === 'secondary' ? (
            blogPosts.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#71717A]">{copy.importEmptyBlog}</p>
            ) : (
              <ul className="space-y-2.5">
                {blogPosts.map((post) => (
                  <li
                    key={post.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] p-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="truncate text-xs font-semibold">{post.title}</p>
                      <p className="line-clamp-2 text-xs text-[#71717A]">{post.promptExcerpt}</p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void importPersonal('blog_post', post.id, post.workId)}
                      className="min-h-9 shrink-0 rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      {busyId === post.id ? copy.importBusy : copy.importAction}
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : tab === 'primary' ? (
            adminTemplates.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#71717A]">{copy.importEmptyAdmin}</p>
            ) : (
              <ul className="space-y-2.5">
                {adminTemplates.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] p-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="truncate text-xs font-semibold">
                        {item.titleKo || item.title}
                        {item.title && item.titleKo ? ` (${item.title})` : ''}
                      </p>
                      <p className="line-clamp-2 text-xs text-[#71717A]">{item.promptText}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onImportedAdmin?.(item);
                        onClose();
                      }}
                      className="min-h-9 shrink-0 rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white"
                    >
                      {copy.importAction}
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : adminRenders.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#71717A]">{copy.importEmptyAdmin}</p>
          ) : (
            <ul className="space-y-2.5">
              {adminRenders.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] p-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="truncate text-xs font-semibold">
                      {item.titleKo || item.title} · {item.medium}
                    </p>
                    <p className="line-clamp-2 text-xs text-[#71717A]">{item.promptText}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onImportedAdmin?.(item);
                      onClose();
                    }}
                    className="min-h-9 shrink-0 rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white"
                  >
                    {copy.importAction}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
