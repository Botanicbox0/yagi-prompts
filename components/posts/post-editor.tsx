'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Dictionary } from '@/messages/en';
import type { Locale } from '@/lib/i18n/config';
import { interpolate } from '@/lib/i18n/format';
import type { MakerWork } from '@/lib/makers/works';
import { makerWorkSrc } from '@/lib/makers/links';
import type { PromptCard } from '@/lib/prompts/catalog';
import { templateHref } from '@/lib/prompts/links';
import { Button } from '@/components/ui/button';
import ds from '@/components/ui/tokens.module.css';
import type { PromptLabels } from '@/components/prompts/labels';
import { PostPromptCard } from './post-prompt-card';
import { PostAccessProvider } from './post-access-context';
import { CREATOR_WORKSPACE_PATH } from '@/lib/creator-platform/links';
import type { SanitizedMakerPostPatch } from '@/lib/makers/post-ai-contract';
import { BUTTON_OUTLINE, FIELD, HINT } from '@/components/creators/styles';
import { makerBlogPostHref, postEditorHref } from '@/lib/posts/links';
import { PostAiDock } from './post-ai-dock';
import {
  applyMakerPostPatchBlocks,
  buildImportedTemplateBlocks,
  createEmptyBlock,
  duplicateBlock,
  moveBlock,
  publishChecklistItems,
  removeBlock,
  sanitizeDraftBlocks,
  type PublishChecklistItemId,
} from '@/lib/posts/editor-helpers';
import {
  POST_BLOCK_TYPES,
  POST_HEADING_MAX,
  POST_LIST_MAX_ITEMS,
  POST_LIST_ITEM_MAX,
  POST_MAX_BLOCKS,
  POST_MEDIA_CAPTION_MAX,
  POST_PROMPT_MAX,
  POST_PROMPT_META_MAX,
  POST_PROMPT_NOTE_MAX,
  POST_PROMPT_TITLE_MAX,
  POST_SUMMARY_MAX,
  POST_TEXT_MAX,
  POST_TITLE_MAX,
  POST_TITLE_MIN,
  parseInstagramPost,
  type PostBlock,
  type PostBlockType,
  type PostStatus,
} from '@/lib/posts/schema';
import type { MakerImportableTemplate, MakerPost } from '@/lib/posts/service';
import { InstagramEmbed } from './instagram-embed';

type ErrorMap = Dictionary['makerBlog']['errors'];

export interface PublishableTemplateOption {
  slug: string;
  title: string;
  card: PromptCard;
}

function errorMessage(errors: ErrorMap, code: string | undefined): string {
  if (code && Object.prototype.hasOwnProperty.call(errors, code)) {
    return errors[code as keyof ErrorMap];
  }
  return errors.unavailable;
}

function blockPreviewSummary(
  block: PostBlock,
  worksById: ReadonlyMap<string, MakerWork>,
  templatesBySlug: ReadonlyMap<string, PublishableTemplateOption>,
): string {
  switch (block.type) {
    case 'heading':
    case 'text':
      return block.text.trim().slice(0, 48);
    case 'list':
      return block.items
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(', ')
        .slice(0, 48);
    case 'media': {
      const work = worksById.get(block.workId);
      return (work?.title || work?.caption || '').slice(0, 48);
    }
    case 'prompt':
      return block.title.trim().slice(0, 48);
    case 'template':
      return templatesBySlug.get(block.slug)?.title.slice(0, 48) ?? block.slug;
    case 'instagram':
      return block.url.trim().slice(0, 48);
  }
}

export function PostEditor({
  locale,
  handle,
  publicProfile = true,
  worksAvailable = false,
  selfPublishEnabled = true,
  initialPost,
  works,
  importableTemplates,
  publishedTemplates,
  promptLabels,
  blogCopy,
  recipeCopy,
  backHref,
}: {
  locale: Locale;
  handle: string | null;
  publicProfile?: boolean;
  worksAvailable?: boolean;
  selfPublishEnabled?: boolean;
  initialPost: MakerPost | null;
  works: readonly MakerWork[];
  importableTemplates: readonly MakerImportableTemplate[];
  publishedTemplates: readonly PublishableTemplateOption[];
  promptLabels: PromptLabels;
  blogCopy: Dictionary['makerBlog'];
  recipeCopy: Dictionary['makerRecipe'];
  backHref: string;
}) {
  const router = useRouter();

  const [postId, setPostId] = useState<string | null>(initialPost?.id ?? null);
  const [slug, setSlug] = useState<string | null>(initialPost?.slug ?? null);
  const [status, setStatus] = useState<PostStatus>(initialPost?.status ?? 'draft');
  const [hiddenReason] = useState<string | null>(initialPost?.hiddenReason ?? null);
  const [title, setTitle] = useState<string>(initialPost?.title ?? '');
  const [summary, setSummary] = useState<string>(initialPost?.summary ?? '');
  const [coverWorkId, setCoverWorkId] = useState<string>(initialPost?.coverWorkId ?? '');
  const [blocks, setBlocks] = useState<PostBlock[]>(() => initialPost?.blocks ?? []);
  const [selectedIndex, setSelectedIndex] = useState<number>(() => (initialPost?.blocks.length ? 0 : -1));
  const [importSlug, setImportSlug] = useState<string>(importableTemplates[0]?.slug ?? '');
  const [rightsConfirmed, setRightsConfirmed] = useState<boolean>(initialPost?.status === 'published');
  const [previewMode, setPreviewMode] = useState<boolean>(false);
  const [busy, setBusy] = useState<'save' | 'publish' | 'unpublish' | 'delete' | null>(null);
  const [uploadingTarget, setUploadingTarget] = useState<'cover' | 'block' | null>(null);
  const [makeBuilderWorkId, setMakeBuilderWorkId] = useState<string>(
    () => works.find((work) => work.kind === 'video')?.id ?? '',
  );
  const [makeBuilderAspect, setMakeBuilderAspect] = useState<string>('16:9');
  const [makeBuilderDuration, setMakeBuilderDuration] = useState<number>(10);
  const [makeBuilderRoyalty, setMakeBuilderRoyalty] = useState<number>(0);
  const [creatingMakeCard, setCreatingMakeCard] = useState<boolean>(false);
  const [localWorks, setLocalWorks] = useState<MakerWork[]>(() => [...works]);
  const [localTemplates, setLocalTemplates] = useState<PublishableTemplateOption[]>(() => [...publishedTemplates]);
  const [coverDragOver, setCoverDragOver] = useState<boolean>(false);
  const [slashOpen, setSlashOpen] = useState<boolean>(false);
  const [slashFilter, setSlashFilter] = useState<string>('');
  const [aiUndoSnapshot, setAiUndoSnapshot] = useState<{
    title: string;
    summary: string;
    coverWorkId: string;
    blocks: PostBlock[];
    selectedIndex: number;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; message: string } | null>(null);

  function workLabel(work: MakerWork) {
    return (
      work.title?.trim() ||
      work.caption?.trim() ||
      interpolate(blogCopy.editorMediaLabel, { n: String(localWorks.indexOf(work) + 1) })
    );
  }
  const worksById = useMemo(() => new Map(localWorks.map((work) => [work.id, work])), [localWorks]);
  const videoWorks = useMemo(() => localWorks.filter((work) => work.kind === 'video'), [localWorks]);
  const templatesBySlug = useMemo(() => new Map(localTemplates.map((item) => [item.slug, item])), [localTemplates]);

  const locked = status === 'hidden';
  const selectedBlock = selectedIndex >= 0 && selectedIndex < blocks.length ? blocks[selectedIndex]! : null;
  const statusLabel =
    status === 'published'
      ? blogCopy.statusPublished
      : status === 'hidden'
        ? blogCopy.statusHidden
        : blogCopy.statusDraft;

  const clipLabels = {
    tipHeading: recipeCopy.how.tipHeading,
    expand: recipeCopy.how.expand,
    collapse: recipeCopy.how.collapse,
    copy: recipeCopy.how.copy,
    copied: recipeCopy.how.copied,
  };

  const instagramLabels = {
    placeholderLabel: blogCopy.instagramPlaceholderLabel,
    showEmbed: blogCopy.instagramShowEmbed,
    openExternal: blogCopy.instagramOpenExternal,
    fallback: blogCopy.instagramFallback,
  };

  function updateBlock(index: number, nextBlock: PostBlock) {
    setBlocks((prev) => prev.map((item, idx) => (idx === index ? nextBlock : item)));
  }

  function handleApplyAiPatch(patch: SanitizedMakerPostPatch) {
    if (locked) return;
    setAiUndoSnapshot({
      title,
      summary,
      coverWorkId,
      blocks: structuredClone(blocks),
      selectedIndex,
    });
    if (typeof patch.title === 'string') setTitle(patch.title);
    if (typeof patch.summary === 'string') setSummary(patch.summary);
    if (patch.coverWorkId !== undefined) setCoverWorkId(patch.coverWorkId ?? '');
    if (patch.blocks && patch.blocks.length > 0) {
      const merged = applyMakerPostPatchBlocks(blocks, patch.blocks, patch.mode);
      setBlocks(merged.blocks);
      setSelectedIndex(merged.nextIndex);
    }
    setFeedback({ tone: 'ok', message: blogCopy.aiDockApplied });
  }

  function handleUndoAiPatch() {
    if (locked || !aiUndoSnapshot) return;
    setTitle(aiUndoSnapshot.title);
    setSummary(aiUndoSnapshot.summary);
    setCoverWorkId(aiUndoSnapshot.coverWorkId);
    setBlocks(aiUndoSnapshot.blocks);
    setSelectedIndex(aiUndoSnapshot.selectedIndex);
    setAiUndoSnapshot(null);
    setFeedback(null);
  }

  async function uploadWorkFile(file: File, target: 'cover' | 'block', blockIdx?: number) {
    if (disabled) return;
    setUploadingTarget(target);
    setFeedback(null);
    try {
      const mime =
        file.type ||
        (file.name.toLowerCase().endsWith('.mov')
          ? 'video/quicktime'
          : file.name.toLowerCase().endsWith('.mp4')
            ? 'video/mp4'
            : 'image/jpeg');
      const titleFromFile = file.name.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 80);
      const presignRes = await fetch('/api/makers/works/presign', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mime, bytes: file.size }),
      });
      const presignData = (await presignRes.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        mode?: 'presigned' | 'direct';
        uploadId?: string;
        uploadUrl?: string;
      };
      if (!presignRes.ok || !presignData.ok) {
        setFeedback({ tone: 'error', message: errorMessage(blogCopy.errors, presignData.code ?? 'upload_failed') });
        return;
      }

      let uploadedWork: MakerWork | null = null;
      if (presignData.mode === 'presigned' && presignData.uploadUrl && presignData.uploadId) {
        const putRes = await fetch(presignData.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': mime },
          body: file,
        });
        if (!putRes.ok) {
          setFeedback({ tone: 'error', message: blogCopy.errors.upload_failed });
          return;
        }
        const completeRes = await fetch('/api/makers/works/complete', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uploadId: presignData.uploadId, mime, title: titleFromFile }),
        });
        const completeData = (await completeRes.json().catch(() => ({}))) as {
          ok?: boolean;
          code?: string;
          work?: MakerWork;
        };
        if (!completeRes.ok || !completeData.ok || !completeData.work) {
          setFeedback({ tone: 'error', message: errorMessage(blogCopy.errors, completeData.code ?? 'upload_failed') });
          return;
        }
        uploadedWork = completeData.work;
      } else {
        const directRes = await fetch(`/api/makers/works?kind=work&title=${encodeURIComponent(titleFromFile)}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': mime },
          body: file,
        });
        const directData = (await directRes.json().catch(() => ({}))) as {
          ok?: boolean;
          code?: string;
          work?: MakerWork;
        };
        if (!directRes.ok || !directData.ok || !directData.work) {
          setFeedback({ tone: 'error', message: errorMessage(blogCopy.errors, directData.code ?? 'upload_failed') });
          return;
        }
        uploadedWork = directData.work;
      }

      setLocalWorks((prev) => (prev.some((w) => w.id === uploadedWork!.id) ? prev : [...prev, uploadedWork!]));
      if (uploadedWork.kind === 'video' && !makeBuilderWorkId) setMakeBuilderWorkId(uploadedWork.id);
      const nextCoverWorkId = target === 'cover' ? uploadedWork.id : coverWorkId;
      let nextBlocks = blocks;
      if (target === 'cover') {
        setCoverWorkId(uploadedWork.id);
      } else if (typeof blockIdx === 'number') {
        const current = blocks[blockIdx];
        if (current?.type === 'media') {
          nextBlocks = blocks.map((b, idx) => (idx === blockIdx ? { ...current, workId: uploadedWork!.id } : b));
          setBlocks(nextBlocks);
        }
      }
      if (postId && status === 'draft' && title.trim().length >= POST_TITLE_MIN) {
        const result = await postJson<{ ok: true; post: MakerPost }>({
          ...buildSavePayload(postId),
          coverWorkId: nextCoverWorkId || null,
          blocks: sanitizeDraftBlocks(nextBlocks),
        });
        if (result.ok) syncSavedPost(result.body.post);
        else setFeedback({ tone: 'error', message: errorMessage(blogCopy.errors, result.code) });
      }
      router.refresh();
    } catch {
      setFeedback({ tone: 'error', message: blogCopy.errors.upload_failed });
    } finally {
      setUploadingTarget(null);
    }
  }

  async function handleCreateMakeCardFromPrompt(promptBlockIndex: number) {
    const block = blocks[promptBlockIndex];
    if (!block || block.type !== 'prompt' || block.kind !== 'video' || locked || creatingMakeCard) return;
    if (blocks.length >= POST_MAX_BLOCKS) {
      setFeedback({ tone: 'error', message: blogCopy.errors.too_large ?? blogCopy.errors.unavailable });
      return;
    }
    if (!rightsConfirmed) {
      setFeedback({ tone: 'error', message: blogCopy.errors.rights_required });
      return;
    }
    const chosenWorkId = makeBuilderWorkId || videoWorks[0]?.id || '';
    if (!chosenWorkId) {
      setFeedback({ tone: 'error', message: blogCopy.errors.invalid_work });
      return;
    }
    setCreatingMakeCard(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/makers/posts/make-card', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: block.title.trim() || title.trim() || blogCopy.blockTypes.prompt,
          titleKo: block.title.trim() || title.trim() || null,
          workId: chosenWorkId,
          kind: block.kind,
          prompt: block.prompt,
          aspect: makeBuilderAspect,
          ...(block.kind === 'video' ? { duration: makeBuilderDuration } : {}),
          royaltyKrw: makeBuilderRoyalty,
          rightsConfirmed: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        slug?: string;
        title?: string;
        card?: PromptCard | null;
      };
      if (!res.ok || !data.ok || !data.slug) {
        setFeedback({ tone: 'error', message: errorMessage(blogCopy.errors, data.code) });
        return;
      }
      if (data.card) {
        const option: PublishableTemplateOption = {
          slug: data.slug,
          title: locale === 'ko' ? (data.card.titleKo ?? data.card.title) : data.card.title,
          card: data.card,
        };
        setLocalTemplates((prev) => [option, ...prev.filter((item) => item.slug !== data.slug)]);
      }
      if (blocks.length < POST_MAX_BLOCKS) {
        const nextBlocks = [...blocks];
        nextBlocks.push({ type: 'template', slug: data.slug });
        setBlocks(nextBlocks);
        setSelectedIndex(nextBlocks.length - 1);
      }
      setFeedback({ tone: 'ok', message: blogCopy.makeBuilderCreatedNotice });
      router.refresh();
    } catch {
      setFeedback({ tone: 'error', message: blogCopy.errors.unavailable });
    } finally {
      setCreatingMakeCard(false);
    }
  }

  function handleMove(selectedIndex: number, delta: -1 | 1) {
    if (locked || selectedIndex < 0) return;
    const result = moveBlock(blocks, selectedIndex, delta);
    setBlocks(result.blocks);
    setSelectedIndex(result.nextIndex);
  }

  function handleDuplicate(selectedIndex: number) {
    if (locked || selectedIndex < 0 || blocks.length >= POST_MAX_BLOCKS) return;
    const result = duplicateBlock(blocks, selectedIndex);
    setBlocks(result.blocks);
    setSelectedIndex(result.nextIndex);
  }

  function handleRemove(selectedIndex: number) {
    if (locked || selectedIndex < 0) return;
    const result = removeBlock(blocks, selectedIndex);
    setBlocks(result.blocks);
    setSelectedIndex(result.nextIndex);
  }

  function handleImportFromTemplate() {
    if (locked || blocks.length >= POST_MAX_BLOCKS) return;
    const selected = importableTemplates.find((item) => item.slug === importSlug);
    if (!selected) return;
    const remaining = POST_MAX_BLOCKS - blocks.length;
    const imported = buildImportedTemplateBlocks(selected, remaining);
    if (imported.length === 0) return;
    setBlocks((prev) => [...prev.slice(0, insertAt), ...imported, ...prev.slice(insertAt)]);
    setSelectedIndex(insertAt);
    setFeedback(null);
  }

  async function postJson<T extends { ok?: boolean; code?: string; post?: MakerPost }>(
    payload: Record<string, unknown>,
  ): Promise<{ ok: true; body: T } | { ok: false; code: string }> {
    try {
      const response = await fetch('/api/makers/posts', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => ({}))) as T;
      if (!response.ok || !data.ok) {
        return { ok: false, code: data.code ?? 'unavailable' };
      }
      return { ok: true, body: data };
    } catch {
      return { ok: false, code: 'unavailable' };
    }
  }

  function syncSavedPost(saved: MakerPost) {
    const wasNew = !postId;
    setSavedDraft({
      title: saved.title,
      summary: saved.summary ?? '',
      coverWorkId: saved.coverWorkId ?? '',
      blocks: saved.blocks,
    });
    setPostId(saved.id);
    setSlug(saved.slug);
    setStatus(saved.status);
    setTitle(saved.title);
    setSummary(saved.summary ?? '');
    setCoverWorkId(saved.coverWorkId ?? '');
    setBlocks(saved.blocks);
    setSelectedIndex((prev) => {
      if (saved.blocks.length === 0) return -1;
      return prev >= 0 && prev < saved.blocks.length ? prev : 0;
    });
    if (wasNew && typeof window !== 'undefined') {
      window.history.replaceState(null, '', postEditorHref(saved.id));
    }
  }

  function buildSavePayload(targetId: string | null) {
    return {
      action: 'save',
      ...(targetId ? { id: targetId } : {}),
      title: title.trim(),
      summary: summary.trim() || null,
      coverWorkId: coverWorkId || null,
      blocks: sanitizeDraftBlocks(blocks),
    };
  }

  async function handleSave() {
    if (locked || busy) return;
    setBusy('save');
    setFeedback(null);
    const res = await postJson<{ ok: true; post: MakerPost; created: boolean }>(buildSavePayload(postId));
    setBusy(null);
    if (!res.ok) {
      setFeedback({ tone: 'error', message: errorMessage(blogCopy.errors, res.code) });
      return;
    }
    syncSavedPost(res.body.post);
    setFeedback({ tone: 'ok', message: blogCopy.savedNotice });
    router.refresh();
  }

  async function handlePublish() {
    if (locked || busy) return;
    if (!rightsConfirmed) {
      setFeedback({ tone: 'error', message: blogCopy.errors.rights_required });
      return;
    }
    setBusy('publish');
    setFeedback(null);

    const savedRes = await postJson<{ ok: true; post: MakerPost; created: boolean }>(buildSavePayload(postId));
    if (!savedRes.ok) {
      setBusy(null);
      setFeedback({ tone: 'error', message: errorMessage(blogCopy.errors, savedRes.code) });
      return;
    }
    const saved = savedRes.body.post;
    syncSavedPost(saved);

    const pubRes = await postJson<{ ok: true; post: MakerPost }>({
      action: 'publish',
      id: saved.id,
      rightsConfirmed: true,
    });
    setBusy(null);
    if (!pubRes.ok) {
      setFeedback({ tone: 'error', message: errorMessage(blogCopy.errors, pubRes.code) });
      return;
    }
    setShowRights(false);
    syncSavedPost(pubRes.body.post);
    setFeedback({ tone: 'ok', message: blogCopy.publishedNotice });
    router.refresh();
  }

  async function handleUnpublish() {
    if (locked || busy || !postId) return;
    setBusy('unpublish');
    setFeedback(null);
    const res = await postJson<{ ok: true; post: MakerPost }>({
      action: 'unpublish',
      id: postId,
    });
    setBusy(null);
    if (!res.ok) {
      setFeedback({ tone: 'error', message: errorMessage(blogCopy.errors, res.code) });
      return;
    }
    setStatus(res.body.post.status);
    setFeedback({ tone: 'ok', message: blogCopy.unpublishedNotice });
    router.refresh();
  }

  async function handleDelete() {
    if (locked || busy || !postId || status !== 'draft') return;
    setBusy('delete');
    setFeedback(null);
    const res = await postJson<{ ok: true }>({
      action: 'delete',
      id: postId,
    });
    setBusy(null);
    if (!res.ok) {
      setFeedback({ tone: 'error', message: errorMessage(blogCopy.errors, res.code) });
      return;
    }
    setSavedDraft({ title, summary, coverWorkId, blocks });
    router.push(backHref);
    router.refresh();
  }

  const publicUrl =
    status === 'published' && publicProfile && handle && slug ? makerBlogPostHref(locale, handle, slug) : null;
  const checklist = publishChecklistItems({
    publicProfile,
    handle,
    coverWorkId,
    hasWorks: localWorks.length > 0,
    profileHref: `${CREATOR_WORKSPACE_PATH}#profile`,
    worksHref:
      localWorks.length > 0
        ? '#post-cover'
        : worksAvailable
          ? `${CREATOR_WORKSPACE_PATH}#works`
          : `${CREATOR_WORKSPACE_PATH}#profile`,
  });
  const checklistLabels: Record<PublishChecklistItemId, string> = {
    publicProfile: blogCopy.checklistEnableProfile,
    handle: blogCopy.checklistSetHandle,
    cover: blogCopy.checklistPickCover,
  };
  const coverWork = coverWorkId ? (worksById.get(coverWorkId) ?? null) : null;
  let previewHeadingN = 0;
  let previewPromptN = 0;
  function rightsControl() {
    return (
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
        <input
          type="checkbox"
          data-post-rights-confirm
          checked={rightsConfirmed}
          disabled={disabled}
          className="size-4 accent-zinc-950"
          onChange={(event) => setRightsConfirmed(event.target.checked)}
        />
        {blogCopy.rightsConfirm}
      </label>
    );
  }
  function templatePicker(index?: number) {
    return (
      <div className="flex max-w-full items-center gap-2">
        <select
          data-block-input
          data-post-template-select
          aria-label={blogCopy.fieldTemplateSelect}
          defaultValue=""
          disabled={index === undefined && full}
          className="min-h-11 w-56 max-w-full min-w-0 rounded-[10px] border border-black/15 px-3 text-sm"
          onChange={(event) => {
            const slug = event.target.value;
            if (!slug) return;
            if (index !== undefined) updateBlock(index, { type: 'template', slug });
            else setBlocks([...blocks, { type: 'template', slug }]);
          }}
        >
          <option value="" disabled>
            {blogCopy.editorLinkPick}
          </option>
          {localTemplates.map((item) => (
            <option key={item.slug} value={item.slug}>
              {item.title}
            </option>
          ))}
        </select>
        {index !== undefined && (
          <button type="button" className={quiet} onClick={() => handleRemove(index)}>
            {blogCopy.editorDeleteBlock}
          </button>
        )}
      </div>
    );
  }
  const [savedDraft, setSavedDraft] = useState(() => ({ title, summary, coverWorkId, blocks }));
  const [showRights, setShowRights] = useState(false);
  const changed =
    title !== savedDraft.title ||
    summary !== savedDraft.summary ||
    coverWorkId !== savedDraft.coverWorkId ||
    blocks !== savedDraft.blocks;
  const waiting = !!busy || !!uploadingTarget || creatingMakeCard;
  const disabled = locked || waiting;
  const coverFile = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const lastBlock = blocks.at(-1);
  const attached = lastBlock?.type === 'template' && lastBlock.slug ? lastBlock : null;
  const insertAt = blocks.length - (attached ? 1 : 0);
  const full = blocks.length >= POST_MAX_BLOCKS;
  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);

  function focusBlock(index: number) {
    requestAnimationFrame(() => {
      canvas.current?.querySelector<HTMLElement>(`[data-post-block-item="${index}"] [data-block-input]`)?.focus();
    });
  }
  function addBlock(type: PostBlockType, index = insertAt, replaceSlash = false) {
    if (disabled || (full && !replaceSlash)) return;
    const next = [...blocks];
    next.splice(index, replaceSlash ? 1 : 0, createEmptyBlock(type));
    setBlocks(next);
    setSelectedIndex(index);
    setSlashOpen(false);
    setSlashFilter('');
    setFeedback(null);
    focusBlock(index);
  }
  function blockTools(index: number) {
    return (
      <div className="flex items-center gap-1 text-xs text-[var(--ds-text-muted)] [&_button]:min-h-10 [&_button]:min-w-10 [&_button]:rounded-lg [&_button]:px-2 hover:[&_button]:text-zinc-950 [&_button:hover]:bg-zinc-100 [&_button:disabled]:opacity-35">
        <button
          type="button"
          data-block-move-up
          aria-label={blogCopy.editorMoveUp}
          disabled={!index}
          onClick={() => handleMove(index, -1)}
        >
          ↑
        </button>
        <button
          type="button"
          data-block-move-down
          aria-label={blogCopy.editorMoveDown}
          disabled={index >= insertAt - 1}
          onClick={() => handleMove(index, 1)}
        >
          ↓
        </button>
        <button type="button" data-block-duplicate disabled={full} onClick={() => handleDuplicate(index)}>
          {blogCopy.editorDuplicate}
        </button>
        <button type="button" data-block-delete onClick={() => handleRemove(index)}>
          {blogCopy.editorDeleteBlock}
        </button>
      </div>
    );
  }
  function media(work: MakerWork, thumb = false) {
    const src = makerWorkSrc(work.id, work.mime);
    const classes = thumb
      ? 'size-full object-cover object-[50%_15%]'
      : 'mx-auto max-h-[64dvh] w-full rounded-[20px] object-contain';
    return work.kind === 'video' ? (
      <video
        src={`${src}#t=0.1`}
        aria-label={workLabel(work)}
        controls={!thumb}
        muted={thumb}
        playsInline
        preload="metadata"
        className={classes}
      />
    ) : (
      // eslint-disable-next-line @next/next/no-img-element -- private media gateway
      <img src={src} alt={thumb ? '' : (work.title ?? '')} className={classes} />
    );
  }
  function templateCard(slug: string, index: number, preview = false) {
    const item = templatesBySlug.get(slug);
    return (
      <div data-post-linked-template={slug} className="flex items-center gap-4 border-y border-hairline py-4">
        {item ? (
          <a
            href={`${templateHref(locale, slug)}#make`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 flex-1 items-center gap-4"
          >
            {item.card.poster?.src ? (
              // eslint-disable-next-line @next/next/no-img-element -- public template poster
              <img
                src={item.card.poster.src}
                alt=""
                className="h-24 w-20 shrink-0 rounded-[14px] object-cover object-[50%_15%]"
              />
            ) : null}
            <span className="min-w-0">
              <strong className="block text-lg tracking-tight [overflow-wrap:anywhere]">{item.title}</strong>
              <span className="mt-1 block text-sm text-[var(--ds-text-muted)]">{blogCopy.editorOpenTemplate} ↗</span>
            </span>
          </a>
        ) : (
          <p className="flex-1 text-sm">{blogCopy.templateUnavailableNotice}</p>
        )}
        {!preview && (
          <button
            type="button"
            className="min-h-11 shrink-0 text-sm underline underline-offset-4"
            onClick={() => handleRemove(index)}
          >
            {blogCopy.editorRemoveLink}
          </button>
        )}
      </div>
    );
  }
  const textStyle =
    'block w-full resize-none bg-transparent [field-sizing:content] placeholder:text-[var(--ds-text-muted)] focus-visible:outline-none focus-visible:shadow-[-2px_0_var(--ds-accent-focus)]';
  const quiet =
    'inline-flex min-h-11 items-center gap-1.5 rounded-md px-1.5 text-[13px] font-medium text-[var(--ds-text-secondary)] transition-colors hover:text-zinc-950 hover:bg-zinc-100 disabled:opacity-40 sm:px-3 sm:text-sm';
  const accepts = 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime';
  const commandTypes = POST_BLOCK_TYPES.filter((type) =>
    `${type} ${blogCopy.blockTypes[type]}`.toLowerCase().includes(slashFilter.toLowerCase()),
  );
  const slashIndex =
    slashOpen && selectedBlock?.type === 'text' && /^\s*\/[^\n\r]{0,32}$/.test(selectedBlock.text) ? selectedIndex : -1;
  const chooseCommand = (type: PostBlockType) =>
    addBlock(type, slashIndex < 0 ? insertAt : slashIndex, slashIndex >= 0);
  const commands = (
    <div data-post-slash-menu className="flex flex-wrap items-center gap-1 border-y border-hairline py-2">
      {commandTypes.length ? (
        commandTypes.map((type) => (
          <button key={type} type="button" className={quiet} onClick={() => chooseCommand(type)}>
            {blogCopy.blockTypes[type]}
          </button>
        ))
      ) : (
        <span className="text-sm">{blogCopy.slashEmpty}</span>
      )}
    </div>
  );
  return (
    <div data-post-editor data-hide-tabs className={`${ds.dsRoot} flex h-dvh flex-col bg-white`}>
      <header className="sticky top-0 z-20 shrink-0 border-b border-hairline bg-white">
        <div className="mx-auto flex min-h-16 max-w-[1280px] items-center justify-between gap-1 px-3 sm:px-8">
          <div className="flex min-w-0 items-center gap-1 sm:gap-4">
            <a
              href={backHref}
              aria-label={blogCopy.editorBack}
              onClick={(event) => {
                if ((changed || waiting) && !window.confirm(blogCopy.editorLeaveConfirm)) event.preventDefault();
              }}
              className="inline-flex min-h-11 min-w-10 items-center gap-2 text-sm font-semibold"
            >
              <span aria-hidden="true" className="text-xl">
                ←
              </span>
              <span className="hidden sm:inline">{blogCopy.editorBack}</span>
            </a>
            <h1 className="sr-only">{postId ? blogCopy.editorEditTitle : blogCopy.editorNewTitle}</h1>
            <span data-post-status={status} role="status" className="truncate text-xs text-[var(--ds-text-muted)]">
              {locked
                ? statusLabel
                : changed
                  ? blogCopy.editorModified
                  : postId && status === 'draft'
                    ? blogCopy.editorSaved
                    : statusLabel}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <button
              type="button"
              data-post-preview-toggle
              aria-pressed={previewMode}
              className={quiet}
              onClick={() => {
                setPreviewMode(!previewMode);
                canvas.current?.scrollTo(0, 0);
              }}
            >
              {previewMode ? blogCopy.editorBackToEdit : blogCopy.editorViewAll}
            </button>
            {!locked && status === 'draft' && (
              <button type="button" data-post-save disabled={waiting} className={quiet} onClick={handleSave}>
                {blogCopy.saveDraftCta}
              </button>
            )}
            {!locked &&
              (status === 'published' ? (
                <Button
                  variant="primary"
                  data-post-save
                  loading={busy === 'save'}
                  disabled={waiting}
                  onClick={handleSave}
                >
                  {blogCopy.editorUpdate}
                </Button>
              ) : (
                <Button
                  variant="magic"
                  data-post-publish
                  loading={busy === 'publish'}
                  disabled={waiting}
                  onClick={() => {
                    if (!rightsConfirmed) {
                      setShowRights(true);
                      return;
                    }
                    void handlePublish();
                  }}
                >
                  {blogCopy.publishCta}
                </Button>
              ))}
          </div>
        </div>
        {showRights && !locked && status !== 'published' && (
          <div className="mx-auto flex max-w-[780px] items-center justify-between gap-3 px-5 pb-3 text-sm">
            {rightsControl()}
            <button
              type="button"
              className="size-10 shrink-0"
              aria-label={blogCopy.editorBackToEdit}
              onClick={() => setShowRights(false)}
            >
              ×
            </button>
          </div>
        )}
        {feedback && (feedback.tone === 'error' || !changed || feedback.message !== blogCopy.savedNotice) && (
          <p
            role={feedback.tone === 'error' ? 'alert' : 'status'}
            data-post-feedback={feedback.tone}
            className={`mx-auto max-w-[780px] px-5 pb-2 text-sm ${feedback.tone === 'error' ? 'text-[var(--ds-status-danger)]' : 'text-[var(--ds-text-muted)]'}`}
          >
            {feedback.message}
          </p>
        )}
      </header>
      <div ref={canvas} className="min-h-0 flex-1 overflow-y-auto px-5 [scroll-padding-block:32px]">
        <div className="mx-auto max-w-[740px] pt-8 pb-20 sm:pt-14">
          {status === 'published' && (!publicProfile || !handle) ? (
            <div
              role="status"
              data-post-private-profile-notice
              className="flex flex-wrap items-center justify-between gap-3 mb-6 border-b border-hairline pb-4 text-sm text-[#09090B]"
            >
              <p className="break-keep text-[#52525B]">{blogCopy.privateProfilePublishedNotice}</p>
              <a
                href={`${CREATOR_WORKSPACE_PATH}#profile`}
                target="_blank"
                rel="noopener"
                className="shrink-0 text-sm font-medium text-[#CC1573] transition-colors hover:underline"
              >
                {blogCopy.privateProfileSettingsLink}
              </a>
            </div>
          ) : null}

          {locked ? (
            <div
              role="alert"
              data-post-hidden-notice
              className="mb-6 border-b border-hairline pb-4 text-sm text-[#09090B]"
            >
              <p className="font-semibold break-keep">{blogCopy.hiddenNotice}</p>
              {hiddenReason ? <p className="mt-1.5 break-keep text-[#52525B]">{hiddenReason}</p> : null}
            </div>
          ) : null}

          {previewMode ? (
            <article data-post-preview className="space-y-6 [overflow-wrap:anywhere]">
              <header className="space-y-3">
                <h2 className="font-display text-2xl font-bold leading-[1.2] tracking-[-0.025em] break-keep text-[#09090B] sm:text-3xl">
                  {title.trim() || blogCopy.editorNewTitle}
                </h2>
                {summary.trim() ? (
                  <p className="break-keep text-base leading-[1.6] text-[#52525B]">{summary.trim()}</p>
                ) : null}
              </header>

              {coverWork ? (
                <figure className="overflow-hidden rounded-[16px] bg-white">
                  {coverWork.kind === 'image' ? (
                    // eslint-disable-next-line @next/next/no-img-element -- creative work gateway preview
                    <img
                      src={makerWorkSrc(coverWork.id, coverWork.mime)}
                      alt={title.trim()}
                      className="max-h-[34rem] w-full object-contain"
                    />
                  ) : (
                    <video
                      src={`${makerWorkSrc(coverWork.id, coverWork.mime)}#t=0.1`}
                      controls
                      preload="metadata"
                      playsInline
                      className="max-h-[34rem] w-full bg-[#09090B]"
                    />
                  )}
                </figure>
              ) : null}

              <div className="space-y-5">
                {blocks.map((block, index) => {
                  switch (block.type) {
                    case 'heading': {
                      previewHeadingN += 1;
                      return (
                        <h3
                          key={index}
                          className="pt-3 font-display text-xl font-semibold leading-[1.25] tracking-[-0.02em] break-keep text-[#09090B]"
                        >
                          {block.text || `${previewHeadingN}. ${blogCopy.blockTypes.heading}`}
                        </h3>
                      );
                    }
                    case 'text':
                      return (
                        <p
                          key={index}
                          className="whitespace-pre-line break-keep text-[15px] leading-[1.65] text-[#52525B]"
                        >
                          {block.text}
                        </p>
                      );
                    case 'list':
                      return (
                        <ul key={index} className="list-disc space-y-1.5 pl-5 text-[15px] leading-[1.6] text-[#52525B]">
                          {block.items
                            .map((item) => item.trim())
                            .filter(Boolean)
                            .map((item, itemIdx) => (
                              <li key={itemIdx} className="break-keep">
                                {item}
                              </li>
                            ))}
                        </ul>
                      );
                    case 'media': {
                      const media = worksById.get(block.workId);
                      if (!media) return null;
                      const src = makerWorkSrc(media.id, media.mime);
                      return (
                        <figure key={index} className="overflow-hidden rounded-[16px] bg-white">
                          {media.kind === 'image' ? (
                            // eslint-disable-next-line @next/next/no-img-element -- creative work gateway preview
                            <img src={src} alt={block.caption ?? ''} className="max-h-[34rem] w-full object-contain" />
                          ) : (
                            <video
                              src={`${src}#t=0.1`}
                              controls
                              preload="metadata"
                              playsInline
                              className="max-h-[34rem] w-full bg-[#09090B]"
                            />
                          )}
                          {block.caption?.trim() ? (
                            <figcaption className="border-t border-[#09090B]/[0.08] bg-white px-4 py-2.5 text-xs text-[#52525B]">
                              {block.caption}
                            </figcaption>
                          ) : null}
                        </figure>
                      );
                    }
                    case 'prompt': {
                      previewPromptN += 1;
                      return (
                        <PostAccessProvider key={index} accessEndpoint={null}>
                          <PostPromptCard
                            promptIndex={previewPromptN - 1}
                            promptNumber={previewPromptN}
                            title={block.title || blogCopy.blockTypes.prompt}
                            signinHref={`/auth/choose?locale=${locale}`}
                            labels={{
                              gateTitle: blogCopy.promptGateTitle,
                              gateCta: blogCopy.promptGateCta,
                              card: clipLabels,
                            }}
                            publicBlock={
                              block.public === true
                                ? {
                                    title: block.title,
                                    meta: block.meta ?? null,
                                    note: block.note ?? null,
                                    prompt: block.prompt,
                                  }
                                : null
                            }
                          />
                        </PostAccessProvider>
                      );
                    }
                    case 'template':
                      return <div key={index}>{templateCard(block.slug, index, true)}</div>;
                    case 'instagram':
                      return parseInstagramPost(block.url) ? (
                        <InstagramEmbed key={index} url={block.url} labels={instagramLabels} />
                      ) : null;
                  }
                })}
              </div>
            </article>
          ) : (
            <fieldset disabled={disabled} className="min-w-0" data-post-block-editor>
              <legend className="sr-only">{blogCopy.editorBlocksHeading}</legend>
              <textarea
                id="post-title"
                data-post-title-input
                rows={1}
                value={title}
                minLength={POST_TITLE_MIN}
                maxLength={POST_TITLE_MAX}
                aria-label={blogCopy.editorTitleLabel}
                placeholder={blogCopy.editorTitlePlaceholder}
                onChange={(event) => setTitle(event.target.value.replace(/[\n\r]/g, ' '))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    document.getElementById('post-summary')?.focus();
                  }
                }}
                className={`${textStyle} text-[34px] leading-[1.15] font-bold tracking-[-0.035em] sm:text-[48px]`}
              />
              <input
                id="post-summary"
                data-post-summary-input
                type="text"
                aria-label={blogCopy.editorSummaryLabel}
                value={summary}
                maxLength={POST_SUMMARY_MAX}
                placeholder={blogCopy.editorSummaryPlaceholder}
                onChange={(event) => setSummary(event.target.value)}
                className={`${textStyle} mt-3 text-lg leading-relaxed text-[var(--ds-text-secondary)] sm:text-xl`}
              />

              <div id="post-cover" className="mt-7">
                <input
                  ref={coverFile}
                  hidden
                  type="file"
                  accept={accepts}
                  aria-label={blogCopy.coverDropTitle}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void uploadWorkFile(file, 'cover');
                  }}
                />
                <div
                  data-post-cover-dropzone
                  data-dragging={coverDragOver}
                  onDragOver={(event) => {
                    event.preventDefault();
                    if (!disabled) setCoverDragOver(true);
                  }}
                  onDragLeave={() => setCoverDragOver(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setCoverDragOver(false);
                    const file = event.dataTransfer.files[0];
                    if (file && !disabled) void uploadWorkFile(file, 'cover');
                  }}
                  className="rounded-[20px] data-[dragging=true]:outline-2 data-[dragging=true]:outline-[var(--ds-accent-focus)]"
                >
                  {coverWork ? (
                    media(coverWork)
                  ) : (
                    <button
                      type="button"
                      onClick={() => coverFile.current?.click()}
                      className="flex min-h-36 w-full flex-col items-center justify-center gap-1.5 rounded-[20px] border border-dashed border-black/25 px-4 text-center transition-colors hover:border-black/50 hover:bg-zinc-50 sm:min-h-44"
                    >
                      <svg
                        width="28"
                        height="28"
                        viewBox="0 0 28 28"
                        aria-hidden="true"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M15 5H6a3 3 0 0 0-3 3v13a3 3 0 0 0 3 3h15a3 3 0 0 0 3-3v-9M3 20l6-6 4 4 4-4 7 7M22 2v8m-4-4h8" />
                        <circle cx="10" cy="10" r="1.5" />
                      </svg>
                      <span className="text-base font-semibold">
                        {uploadingTarget === 'cover' ? blogCopy.uploadingMedia : blogCopy.coverDropTitle}
                      </span>
                      <span className="text-[13px] text-[var(--ds-text-muted)]">{blogCopy.coverDropHint}</span>
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-baseline justify-end gap-1">
                  {localWorks.length > 0 && (
                    <details className="mr-auto min-w-0 flex-1">
                      <summary className="w-fit cursor-pointer py-3 text-[13px] text-[var(--ds-text-muted)] hover:text-zinc-950">
                        {blogCopy.editorChooseWork}
                      </summary>
                      <div className="flex gap-2 overflow-x-auto py-1">
                        {localWorks.map((work) => (
                          <button
                            key={work.id}
                            type="button"
                            aria-label={workLabel(work)}
                            aria-pressed={work.id === coverWorkId}
                            className="size-16 shrink-0 overflow-hidden rounded-[10px] aria-pressed:ring-2 aria-pressed:ring-inset"
                            onClick={(event) => {
                              setCoverWorkId(work.id);
                              event.currentTarget.closest('details')!.open = false;
                            }}
                          >
                            {media(work, true)}
                          </button>
                        ))}
                      </div>
                    </details>
                  )}
                  {coverWork && (
                    <>
                      <button type="button" className={quiet} onClick={() => coverFile.current?.click()}>
                        {uploadingTarget ? blogCopy.uploadingMedia : blogCopy.coverReplace}
                      </button>
                      <button type="button" data-post-cover-remove className={quiet} onClick={() => setCoverWorkId('')}>
                        {blogCopy.coverRemove}
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div data-post-block-list className="mt-7 space-y-5">
                {(insertAt ? blocks.slice(0, insertAt) : [createEmptyBlock('text')]).map((block, index) => {
                  const work = block.type === 'media' ? worksById.get(block.workId) : null;
                  const update = (value: PostBlock) => {
                    if (insertAt) updateBlock(index, value);
                    else setBlocks([value, ...blocks]);
                  };
                  return (
                    <section
                      key={`${index}-${block.type}`}
                      data-post-block-item={index}
                      onFocusCapture={() => {
                        if (selectedIndex !== index) {
                          setSlashOpen(false);
                          setSelectedIndex(index);
                        }
                      }}
                      className="group/block relative min-w-0"
                    >
                      {block.type === 'heading' && (
                        <textarea
                          data-block-input
                          rows={1}
                          value={block.text}
                          aria-label={blogCopy.fieldHeadingText}
                          placeholder={blogCopy.fieldHeadingText}
                          maxLength={POST_HEADING_MAX}
                          className={`${textStyle} pt-3 text-2xl leading-snug font-semibold tracking-tight`}
                          onChange={(event) => update({ ...block, text: event.target.value.replace(/[\n\r]/g, ' ') })}
                        />
                      )}
                      {block.type === 'text' && (
                        <>
                          <textarea
                            data-block-input
                            rows={2}
                            aria-label={blogCopy.fieldTextBody}
                            value={block.text}
                            maxLength={POST_TEXT_MAX}
                            placeholder={blogCopy.editorWriting}
                            className={`${textStyle} min-h-16 text-[17px] leading-[1.85] tracking-[-0.012em]`}
                            onChange={(event) => {
                              const text = event.target.value;
                              update({ ...block, text });
                              const match = /^\/([^\n\r]{0,32})$/.exec(text);
                              setSlashOpen(!!match);
                              setSlashFilter(match?.[1] ?? '');
                              setSelectedIndex(index);
                            }}
                            onKeyDown={(event) => {
                              if (event.nativeEvent.isComposing) return;
                              if (event.key === 'Escape') setSlashOpen(false);
                              if (slashIndex === index && event.key === 'Enter' && commandTypes[0]) {
                                event.preventDefault();
                                chooseCommand(commandTypes[0]);
                              }
                            }}
                          />
                          {slashIndex === index && commands}
                        </>
                      )}
                      {block.type === 'list' && (
                        <ul className="list-disc space-y-1 pl-5">
                          {block.items.map((entry, line) => (
                            <li key={line}>
                              <input
                                data-block-input
                                type="text"
                                maxLength={POST_LIST_ITEM_MAX}
                                value={entry}
                                aria-label={`${blogCopy.blockTypes.list} ${line + 1}`}
                                placeholder={blogCopy.blockTypes.list}
                                className={`${textStyle} text-[17px] leading-8`}
                                onChange={(event) =>
                                  update({
                                    ...block,
                                    items: block.items.map((old, i) => (i === line ? event.target.value : old)),
                                  })
                                }
                                onKeyDown={(event) => {
                                  if (event.nativeEvent.isComposing) return;
                                  const remove = event.key === 'Backspace' && !entry && line > 0;
                                  if (!remove && (event.key !== 'Enter' || block.items.length >= POST_LIST_MAX_ITEMS))
                                    return;
                                  event.preventDefault();
                                  const list = event.currentTarget.closest('ul');
                                  const items = [...block.items];
                                  if (remove) items.splice(line, 1);
                                  else items.splice(line + 1, 0, '');
                                  update({ ...block, items });
                                  requestAnimationFrame(() =>
                                    list?.querySelectorAll('input')[line + (remove ? -1 : 1)]?.focus(),
                                  );
                                }}
                              />
                            </li>
                          ))}
                        </ul>
                      )}
                      {block.type === 'media' && (
                        <div className="space-y-2">
                          {work && <div className="-mx-5 sm:mx-0">{media(work)}</div>}
                          <div className="flex flex-wrap items-center gap-3">
                            <label className={`${BUTTON_OUTLINE} cursor-pointer focus-within:outline-2`}>
                              {uploadingTarget === 'block' && selectedIndex === index
                                ? blogCopy.uploadingMedia
                                : blogCopy.uploadMediaCta}
                              <input
                                type="file"
                                data-block-input
                                className="sr-only"
                                accept={accepts}
                                onChange={(event) => {
                                  const file = event.target.files?.[0];
                                  event.target.value = '';
                                  if (file) void uploadWorkFile(file, 'block', index);
                                }}
                              />
                            </label>
                            {localWorks.length > 0 && (
                              <select
                                className="min-h-11 min-w-0 max-w-full flex-1 text-sm"
                                aria-label={blogCopy.fieldWorkSelect}
                                value={block.workId}
                                onChange={(event) => update({ ...block, workId: event.target.value })}
                              >
                                <option value="">{blogCopy.fieldWorkSelect}</option>
                                {localWorks.map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {workLabel(item)}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                          <input
                            aria-label={blogCopy.fieldMediaCaption}
                            placeholder={blogCopy.fieldMediaCaption}
                            maxLength={POST_MEDIA_CAPTION_MAX}
                            className={`${textStyle} py-2 text-center text-sm`}
                            value={block.caption ?? ''}
                            onChange={(event) => update({ ...block, caption: event.target.value })}
                          />
                        </div>
                      )}
                      {block.type === 'instagram' && (
                        <input
                          data-block-input
                          type="url"
                          value={block.url}
                          className={FIELD}
                          aria-label={blogCopy.fieldInstagramUrl}
                          placeholder={blogCopy.fieldInstagramUrl}
                          onChange={(event) => update({ ...block, url: event.target.value })}
                        />
                      )}
                      {block.type === 'template' &&
                        (block.slug ? templateCard(block.slug, index) : templatePicker(index))}
                      {block.type === 'prompt' && (
                        <details className="border-y border-hairline py-1" open>
                          <summary data-block-input className="cursor-pointer py-3 text-[15px] font-semibold">
                            {block.title || blogCopy.blockTypes.prompt}
                          </summary>
                          <div className="space-y-4 pb-4">
                            <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                              <div>
                                <label htmlFor={`block-prompt-title-${index}`} className="block text-sm font-medium">
                                  {blogCopy.fieldPromptTitle}
                                </label>
                                <input
                                  data-block-input
                                  id={`block-prompt-title-${index}`}
                                  type="text"
                                  disabled={locked}
                                  value={block.title}
                                  maxLength={POST_PROMPT_TITLE_MAX}
                                  onChange={(event) =>
                                    updateBlock(index, {
                                      ...block,
                                      title: event.target.value,
                                    })
                                  }
                                  className={FIELD}
                                />
                              </div>
                              <div>
                                <label htmlFor={`block-prompt-kind-${index}`} className="block text-sm font-medium">
                                  {blogCopy.fieldPromptKind}
                                </label>
                                <select
                                  id={`block-prompt-kind-${index}`}
                                  disabled={locked}
                                  value={block.kind}
                                  onChange={(event) =>
                                    updateBlock(index, {
                                      ...block,
                                      kind: event.target.value === 'video' ? 'video' : 'image',
                                    })
                                  }
                                  className={FIELD}
                                >
                                  <option value="image">{blogCopy.promptLockedKindImage}</option>
                                  <option value="video">{blogCopy.promptLockedKindVideo}</option>
                                </select>
                              </div>
                            </div>

                            <div>
                              <label htmlFor={`block-prompt-meta-${index}`} className="block text-sm font-medium">
                                {blogCopy.fieldPromptMeta}
                              </label>
                              <input
                                id={`block-prompt-meta-${index}`}
                                type="text"
                                disabled={locked}
                                value={block.meta ?? ''}
                                placeholder={blogCopy.fieldPromptMetaPlaceholder}
                                maxLength={POST_PROMPT_META_MAX}
                                onChange={(event) =>
                                  updateBlock(index, {
                                    ...block,
                                    meta: event.target.value,
                                  })
                                }
                                className={FIELD}
                              />
                            </div>

                            <div>
                              <label htmlFor={`block-prompt-tip-${index}`} className="block text-sm font-medium">
                                {blogCopy.fieldPromptTip}
                              </label>
                              <textarea
                                id={`block-prompt-tip-${index}`}
                                rows={2}
                                disabled={locked}
                                value={block.note ?? ''}
                                maxLength={POST_PROMPT_NOTE_MAX}
                                onChange={(event) =>
                                  updateBlock(index, {
                                    ...block,
                                    note: event.target.value,
                                  })
                                }
                                className={FIELD}
                              />
                            </div>

                            <div>
                              <label htmlFor={`block-prompt-body-${index}`} className="block text-sm font-medium">
                                {blogCopy.fieldPromptBody}
                              </label>
                              <textarea
                                id={`block-prompt-body-${index}`}
                                rows={6}
                                disabled={locked}
                                value={block.prompt}
                                maxLength={POST_PROMPT_MAX}
                                onChange={(event) =>
                                  updateBlock(index, {
                                    ...block,
                                    prompt: event.target.value,
                                  })
                                }
                                className={FIELD}
                              />
                            </div>

                            <label className="flex cursor-pointer items-start gap-2.5 py-3">
                              <input
                                id={`block-prompt-public-${index}`}
                                data-prompt-public-toggle
                                type="checkbox"
                                disabled={locked}
                                checked={block.public === true}
                                onChange={(event) =>
                                  updateBlock(index, {
                                    ...block,
                                    public: event.target.checked ? true : undefined,
                                  })
                                }
                                className="mt-0.5 h-4 w-4 rounded border-hairline"
                              />
                              <span className="space-y-0.5 text-sm">
                                <span className="block font-medium text-[#09090B]">
                                  {blogCopy.fieldPromptPublicLabel}
                                </span>
                                <span className="block text-xs leading-relaxed break-keep text-[#52525B]">
                                  {blogCopy.fieldPromptPublicHint}
                                </span>
                              </span>
                            </label>

                            {selfPublishEnabled ? (
                              block.kind === 'video' ? (
                                <div data-post-make-builder className="space-y-3 border-t border-hairline py-4">
                                  <div className="space-y-1">
                                    <h3 className="text-sm font-semibold text-[#09090B]">
                                      {blogCopy.makeBuilderHeading}
                                    </h3>
                                    <p className="text-xs leading-relaxed break-keep text-[#52525B]">
                                      {blogCopy.makeBuilderHint}
                                    </p>
                                  </div>
                                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                    <div>
                                      <label
                                        htmlFor={`make-builder-work-${index}`}
                                        className="block text-xs font-medium text-[#09090B]"
                                      >
                                        {blogCopy.makeBuilderWorkLabel}
                                      </label>
                                      <select
                                        id={`make-builder-work-${index}`}
                                        disabled={locked || videoWorks.length === 0}
                                        value={makeBuilderWorkId}
                                        onChange={(event) => setMakeBuilderWorkId(event.target.value)}
                                        className={FIELD}
                                      >
                                        {videoWorks.map((work) => (
                                          <option key={work.id} value={work.id}>
                                            {workLabel(work)}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div>
                                      <label
                                        htmlFor={`make-builder-aspect-${index}`}
                                        className="block text-xs font-medium text-[#09090B]"
                                      >
                                        {blogCopy.makeBuilderAspectLabel}
                                      </label>
                                      <select
                                        id={`make-builder-aspect-${index}`}
                                        disabled={locked}
                                        value={makeBuilderAspect}
                                        onChange={(event) => setMakeBuilderAspect(event.target.value)}
                                        className={FIELD}
                                      >
                                        {['16:9', '9:16', '4:3', '3:4', '1:1'].map((ratio) => (
                                          <option key={ratio} value={ratio}>
                                            {ratio}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div>
                                      <label
                                        htmlFor={`make-builder-duration-${index}`}
                                        className="block text-xs font-medium text-[#09090B]"
                                      >
                                        {blogCopy.makeBuilderDurationLabel}
                                      </label>
                                      <select
                                        id={`make-builder-duration-${index}`}
                                        disabled={locked}
                                        value={makeBuilderDuration}
                                        onChange={(event) => setMakeBuilderDuration(Number(event.target.value))}
                                        className={FIELD}
                                      >
                                        {[5, 8, 10, 12, 15].map((sec) => (
                                          <option key={sec} value={sec}>
                                            {sec}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div>
                                      <label
                                        htmlFor={`make-builder-royalty-${index}`}
                                        className="block text-xs font-medium text-[#09090B]"
                                      >
                                        {blogCopy.makeBuilderRoyaltyLabel}
                                      </label>
                                      <select
                                        id={`make-builder-royalty-${index}`}
                                        disabled={locked}
                                        value={makeBuilderRoyalty}
                                        onChange={(event) => setMakeBuilderRoyalty(Number(event.target.value))}
                                        className={FIELD}
                                      >
                                        {[0, 500, 1000, 1500, 2000, 3000, 5000].map((krw) => (
                                          <option key={krw} value={krw}>
                                            {krw.toLocaleString()}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>
                                  <div>
                                    <button
                                      type="button"
                                      data-post-make-builder-cta
                                      disabled={
                                        locked ||
                                        creatingMakeCard ||
                                        videoWorks.length === 0 ||
                                        blocks.length >= POST_MAX_BLOCKS
                                      }
                                      onClick={() => void handleCreateMakeCardFromPrompt(index)}
                                      className={BUTTON_OUTLINE}
                                    >
                                      {creatingMakeCard ? blogCopy.makeBuilderCreating : blogCopy.makeBuilderCreateCta}
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <p className="py-3 text-xs leading-relaxed break-keep text-[#52525B]">
                                  {blogCopy.makeBuilderImageHint}
                                </p>
                              )
                            ) : null}
                          </div>
                        </details>
                      )}
                      {insertAt > 0 && block.type !== 'template' && (
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-1 sm:opacity-0 sm:transition-opacity sm:group-focus-within/block:opacity-100 sm:group-hover/block:opacity-100 [@media(pointer:coarse)]:opacity-100">
                          <button
                            type="button"
                            className={quiet}
                            disabled={full}
                            onClick={() => addBlock('text', index + 1)}
                          >
                            + {blogCopy.editorAddText}
                          </button>
                          {blockTools(index)}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-x-1 border-t border-hairline pt-2 sm:gap-x-2">
                {(['text', 'media', 'prompt'] as const).map((type) => (
                  <button
                    type="button"
                    key={type}
                    data-post-add-block={type}
                    className={quiet}
                    disabled={full}
                    onClick={() => addBlock(type)}
                  >
                    +{' '}
                    {type === 'text'
                      ? blogCopy.editorAddText
                      : type === 'media'
                        ? blogCopy.editorAddMedia
                        : blogCopy.editorAddPrompt}
                  </button>
                ))}
                <button
                  type="button"
                  data-post-slash-trigger
                  aria-expanded={slashOpen}
                  aria-label={blogCopy.editorMore}
                  className={quiet}
                  disabled={full}
                  onClick={() => {
                    setSlashOpen(!slashOpen);
                    setSlashFilter('');
                    setSelectedIndex(-1);
                  }}
                >
                  •••
                </button>
              </div>
              {slashOpen && slashIndex === -1 && commands}
              {importableTemplates.length > 0 && (
                <details data-post-import-panel className="my-3 text-sm">
                  <summary className="cursor-pointer py-3 font-medium">{blogCopy.editorImportHeading}</summary>
                  <p className={HINT}>{blogCopy.editorImportHint}</p>
                  <div className="flex flex-wrap items-end gap-2">
                    <select
                      aria-label={blogCopy.editorImportHeading}
                      data-post-import-select
                      className={`${FIELD} min-w-0 flex-1`}
                      value={importSlug}
                      onChange={(event) => setImportSlug(event.target.value)}
                    >
                      {importableTemplates.map((item) => (
                        <option key={item.slug} value={item.slug}>
                          {item.title}
                        </option>
                      ))}
                    </select>
                    <Button data-post-import-btn disabled={full} onClick={handleImportFromTemplate}>
                      {blogCopy.editorImportCta}
                    </Button>
                  </div>
                </details>
              )}
              {attached ? (
                <section data-post-attachment data-post-block-item={insertAt} className="mt-9">
                  {templateCard(attached.slug, insertAt)}
                </section>
              ) : (
                <section
                  data-post-attachment
                  className="mt-9 flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-6"
                >
                  <div>
                    <h2 className="text-lg font-semibold tracking-tight">{blogCopy.editorLinked}</h2>
                    <p className={HINT}>
                      {localTemplates.length ? blogCopy.editorLinkHint : blogCopy.fieldTemplateEmpty}
                    </p>
                  </div>
                  {localTemplates.length > 0 && templatePicker()}
                </section>
              )}
              <div className="mt-8 space-y-3 border-t border-hairline pt-4">
                {!showRights && status === 'draft' && rightsControl()}
                {!locked && checklist.length > 0 && (
                  <div
                    data-post-publish-checklist
                    className="flex flex-wrap items-center gap-x-4 text-[13px] text-[var(--ds-text-muted)]"
                  >
                    <span>{blogCopy.checklistHeading}</span>
                    {checklist.map((item) => (
                      <a
                        key={item.id}
                        href={item.href}
                        {...(!item.href.startsWith('#') ? { target: '_blank', rel: 'noopener' } : {})}
                        className="inline-flex min-h-10 items-center font-medium text-zinc-950 underline underline-offset-4"
                      >
                        {checklistLabels[item.id]}
                      </a>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--ds-text-muted)]">
                  <span>{interpolate(blogCopy.editorBlocksCount, { n: blocks.length, max: POST_MAX_BLOCKS })}</span>
                  {publicUrl && (
                    <a href={publicUrl} target="_blank" rel="noopener noreferrer" data-post-view-live className={quiet}>
                      {blogCopy.workspaceViewLive} ↗
                    </a>
                  )}
                  {status === 'published' && (
                    <button type="button" data-post-unpublish className={quiet} onClick={handleUnpublish}>
                      {blogCopy.unpublishCta}
                    </button>
                  )}
                  {postId && status === 'draft' && (
                    <button
                      type="button"
                      data-post-delete
                      className={quiet}
                      onClick={() => {
                        if (window.confirm(blogCopy.editorDeleteConfirm)) void handleDelete();
                      }}
                    >
                      {blogCopy.deletePostCta}
                    </button>
                  )}
                </div>
              </div>
            </fieldset>
          )}
        </div>
      </div>
      {!locked ? (
        <div hidden={previewMode} className="shrink-0">
          <PostAiDock
            locale={locale}
            blogCopy={blogCopy}
            draft={{
              title,
              summary,
              coverWorkId: coverWorkId || null,
              blocksCount: blocks.length,
              blocks: blocks.map((block) => ({
                type: block.type,
                summary: blockPreviewSummary(block, worksById, templatesBySlug),
              })),
            }}
            works={localWorks}
            templates={localTemplates.map((item) => ({ slug: item.slug, title: item.title }))}
            canManage={worksAvailable}
            disabled={disabled}
            canUndo={aiUndoSnapshot !== null}
            onApplyPatch={handleApplyAiPatch}
            onUndoPatch={handleUndoAiPatch}
          />
        </div>
      ) : null}
    </div>
  );
}
