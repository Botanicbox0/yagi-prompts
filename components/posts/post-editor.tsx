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
import { FIELD, HINT } from '@/components/creators/styles';
import { McpQuickConnectPanel, type ConnectCopy, type StudioToken } from '@/components/creators/creative-studio';
import { makerBlogPostHref, postEditorHref } from '@/lib/posts/links';
import {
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
import type { SanitizedMakerPostPatch } from '@/lib/makers/post-ai-contract';
import { InstagramEmbed } from './instagram-embed';

type ErrorMap = Dictionary['makerBlog']['errors'];

export interface PublishableTemplateOption {
  slug: string;
  title: string;
  card: PromptCard;
}

interface MakeBuilderCardState {
  workId: string;
  aspect: string;
  duration: number;
  royalty: number;
}

interface PostAiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  patch?: SanitizedMakerPostPatch | null;
  applied?: boolean;
}

function summarizeBlockForAi(block: PostBlock): string {
  switch (block.type) {
    case 'heading':
    case 'text':
      return block.text.slice(0, 380);
    case 'list':
      return block.items.join(' / ').slice(0, 380);
    case 'media':
      return `${block.workId}${block.caption ? ` (${block.caption})` : ''}`.slice(0, 380);
    case 'prompt':
      return `${block.title}: ${block.prompt}`.slice(0, 380);
    case 'template':
      return block.slug.slice(0, 380);
    case 'studio_preset':
      return `${block.title || block.slug} (${block.slug})`.slice(0, 380);
    case 'instagram':
      return block.url.slice(0, 380);
  }
}

function errorMessage(errors: ErrorMap, code: string | undefined): string {
  if (code && Object.prototype.hasOwnProperty.call(errors, code)) {
    return errors[code as keyof ErrorMap];
  }
  return errors.unavailable;
}

function inferWorkMime(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function isSupportedMediaFile(file: File): boolean {
  const mime = inferWorkMime(file);
  return (
    mime === 'image/jpeg' ||
    mime === 'image/png' ||
    mime === 'image/webp' ||
    mime === 'video/mp4' ||
    mime === 'video/quicktime'
  );
}

/** Picks the video most relevant to a prompt card: nearest preceding media video block, then cover video, then newest video work. */
export function resolveDefaultVideoWorkForPrompt(
  blocks: readonly PostBlock[],
  promptIndex: number,
  coverWorkId: string,
  worksById: ReadonlyMap<string, MakerWork>,
  videoWorks: readonly MakerWork[],
): string {
  for (let i = promptIndex - 1; i >= 0; i -= 1) {
    const b = blocks[i];
    if (b?.type === 'media' && b.workId) {
      const work = worksById.get(b.workId);
      if (work?.kind === 'video') return work.id;
    }
  }
  for (let i = promptIndex + 1; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (b?.type === 'media' && b.workId) {
      const work = worksById.get(b.workId);
      if (work?.kind === 'video') return work.id;
    }
  }
  if (coverWorkId && worksById.get(coverWorkId)?.kind === 'video') {
    return coverWorkId;
  }
  return videoWorks.at(-1)?.id ?? videoWorks[0]?.id ?? '';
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
  connectCopy,
  initialTokens = [],
  mcpEndpoint,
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
  connectCopy?: ConnectCopy;
  initialTokens?: StudioToken[];
  mcpEndpoint?: string;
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
  const [makeBuilderOpenIndex, setMakeBuilderOpenIndex] = useState<number | null>(null);
  const [makeBuilderByIndex, setMakeBuilderByIndex] = useState<Record<number, MakeBuilderCardState>>({});
  const [creatingMakeCardIndex, setCreatingMakeCardIndex] = useState<number | null>(null);
  const [promptExtrasOpen, setPromptExtrasOpen] = useState<Record<number, boolean>>({});
  const [localWorks, setLocalWorks] = useState<MakerWork[]>(() => [...works]);
  const [localTemplates, setLocalTemplates] = useState<PublishableTemplateOption[]>(() => [...publishedTemplates]);
  const [coverDragOver, setCoverDragOver] = useState<boolean>(false);
  const [canvasDragOver, setCanvasDragOver] = useState<boolean>(false);
  const [coverLibraryOpen, setCoverLibraryOpen] = useState<boolean>(false);
  const [mcpOpen, setMcpOpen] = useState<boolean>(false);
  const [copiedDraftPrompt, setCopiedDraftPrompt] = useState<boolean>(false);
  const [slashOpen, setSlashOpen] = useState<boolean>(false);
  const [slashFilter, setSlashFilter] = useState<string>('');
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; message: string } | null>(null);
  const [chatDockOpen, setChatDockOpen] = useState<boolean>(true);
  const [aiInput, setAiInput] = useState<string>('');
  const [aiSending, setAiSending] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiHistory, setAiHistory] = useState<PostAiMessage[]>([]);
  const [aiUndoSnapshot, setAiUndoSnapshot] = useState<{
    title: string;
    summary: string;
    coverWorkId: string;
    blocks: PostBlock[];
  } | null>(null);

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

  const resolvedMcpEndpoint =
    mcpEndpoint ??
    (typeof window !== 'undefined' && window.location.origin
      ? `${window.location.origin}/api/mcp`
      : 'https://twings.app/api/mcp');

  const draftAgentPrompt =
    locale === 'ko'
      ? postId
        ? `TWINGS MCP로 내 블로그 글(id: ${postId})을 이어서 작성해 줘. 이 폴더의 완성 영상과 참고 스틸을 add_work(portfolio_visible: false)로 올리고, 장면별 프롬프트 박스와 제작 과정을 정리해서 save_post로 저장해 줘.`
        : `TWINGS MCP로 제작기 블로그 글 초안을 만들어 줘. 이 폴더의 결과 영상·참고 이미지를 add_work(portfolio_visible: false)로 올리고, 제목·요약·표지·장면별 프롬프트 박스를 구성해서 save_post로 저장해 줘.`
      : postId
        ? `Continue drafting my TWINGS blog post (id: ${postId}) via TWINGS MCP. Upload the assets from this folder using add_work(portfolio_visible: false), organize scene prompt boxes and making-of notes, and save via save_post.`
        : `Create a making-of blog post draft via TWINGS MCP. Upload the final video and reference stills from this folder using add_work(portfolio_visible: false), structure headings, media, and prompt boxes, and save via save_post.`;

  function updateBlock(index: number, nextBlock: PostBlock) {
    setBlocks((prev) => prev.map((item, idx) => (idx === index ? nextBlock : item)));
  }

  function getMakeBuilderState(index: number): MakeBuilderCardState {
    const existing = makeBuilderByIndex[index];
    const defaultWorkId = resolveDefaultVideoWorkForPrompt(blocks, index, coverWorkId, worksById, videoWorks);
    if (existing) {
      return {
        ...existing,
        workId: existing.workId && worksById.has(existing.workId) ? existing.workId : defaultWorkId,
      };
    }
    return {
      workId: defaultWorkId,
      aspect: '16:9',
      duration: 10,
      royalty: 0,
    };
  }

  function patchMakeBuilderState(index: number, patch: Partial<MakeBuilderCardState>) {
    setMakeBuilderByIndex((prev) => ({
      ...prev,
      [index]: {
        ...getMakeBuilderState(index),
        ...patch,
      },
    }));
  }

  async function uploadSingleBlogWork(file: File): Promise<MakerWork | null> {
    const mime = inferWorkMime(file);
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
      return null;
    }

    if (presignData.mode === 'presigned' && presignData.uploadUrl && presignData.uploadId) {
      const putRes = await fetch(presignData.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': mime },
        body: file,
      });
      if (!putRes.ok) {
        setFeedback({ tone: 'error', message: blogCopy.errors.upload_failed });
        return null;
      }
      const completeRes = await fetch('/api/makers/works/complete', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uploadId: presignData.uploadId,
          mime,
          title: titleFromFile,
          portfolioVisible: false,
        }),
      });
      const completeData = (await completeRes.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        work?: MakerWork;
      };
      if (!completeRes.ok || !completeData.ok || !completeData.work) {
        setFeedback({ tone: 'error', message: errorMessage(blogCopy.errors, completeData.code ?? 'upload_failed') });
        return null;
      }
      return completeData.work;
    }

    const directRes = await fetch(
      `/api/makers/works?kind=work&portfolio=0&title=${encodeURIComponent(titleFromFile)}`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': mime },
        body: file,
      },
    );
    const directData = (await directRes.json().catch(() => ({}))) as {
      ok?: boolean;
      code?: string;
      work?: MakerWork;
    };
    if (!directRes.ok || !directData.ok || !directData.work) {
      setFeedback({ tone: 'error', message: errorMessage(blogCopy.errors, directData.code ?? 'upload_failed') });
      return null;
    }
    return directData.work;
  }

  async function uploadWorkFile(file: File, target: 'cover' | 'block' | 'append', blockIdx?: number) {
    if (disabled) return;
    setUploadingTarget(target === 'cover' ? 'cover' : 'block');
    setFeedback(null);
    try {
      const uploadedWork = await uploadSingleBlogWork(file);
      if (!uploadedWork) return;

      setLocalWorks((prev) => (prev.some((w) => w.id === uploadedWork.id) ? prev : [...prev, uploadedWork]));
      const nextCoverWorkId = target === 'cover' ? uploadedWork.id : coverWorkId;
      let nextBlocks = blocks;
      if (target === 'cover') {
        setCoverWorkId(uploadedWork.id);
      } else if (target === 'block' && typeof blockIdx === 'number') {
        const current = blocks[blockIdx];
        if (current?.type === 'media') {
          nextBlocks = blocks.map((b, idx) => (idx === blockIdx ? { ...current, workId: uploadedWork.id } : b));
          setBlocks(nextBlocks);
        }
      } else if (target === 'append' && blocks.length < POST_MAX_BLOCKS) {
        const insertIndex = typeof blockIdx === 'number' ? Math.min(blockIdx, insertAt) : insertAt;
        nextBlocks = [
          ...blocks.slice(0, insertIndex),
          { type: 'media', workId: uploadedWork.id },
          ...blocks.slice(insertIndex),
        ];
        setBlocks(nextBlocks);
        setSelectedIndex(insertIndex);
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

  async function uploadDroppedCanvasFiles(files: File[], insertIndex?: number) {
    if (disabled || files.length === 0) return;
    const supported = files.filter(isSupportedMediaFile);
    if (supported.length === 0) return;
    setUploadingTarget('block');
    setFeedback(null);
    try {
      let currentBlocks = [...blocks];
      let cursor = typeof insertIndex === 'number' ? Math.min(insertIndex, insertAt) : insertAt;
      for (const file of supported) {
        if (currentBlocks.length >= POST_MAX_BLOCKS) break;
        const uploadedWork = await uploadSingleBlogWork(file);
        if (!uploadedWork) break;
        setLocalWorks((prev) => (prev.some((w) => w.id === uploadedWork.id) ? prev : [...prev, uploadedWork]));
        currentBlocks.splice(cursor, 0, { type: 'media', workId: uploadedWork.id });
        cursor += 1;
      }
      setBlocks(currentBlocks);
      setSelectedIndex(Math.max(0, cursor - 1));
      router.refresh();
    } catch {
      setFeedback({ tone: 'error', message: blogCopy.errors.upload_failed });
    } finally {
      setUploadingTarget(null);
    }
  }

  async function handleCreateMakeCardFromPrompt(promptBlockIndex: number) {
    const block = blocks[promptBlockIndex];
    if (!block || block.type !== 'prompt' || block.kind !== 'video' || locked || creatingMakeCardIndex !== null) return;
    if (blocks.length >= POST_MAX_BLOCKS) {
      setFeedback({ tone: 'error', message: blogCopy.errors.too_large ?? blogCopy.errors.unavailable });
      return;
    }
    if (!rightsConfirmed) {
      setShowRights(true);
      setFeedback({ tone: 'error', message: blogCopy.errors.rights_required });
      return;
    }
    const builder = getMakeBuilderState(promptBlockIndex);
    if (!builder.workId) {
      setFeedback({ tone: 'error', message: blogCopy.errors.invalid_work });
      return;
    }
    setCreatingMakeCardIndex(promptBlockIndex);
    setFeedback(null);
    try {
      const res = await fetch('/api/makers/posts/make-card', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: block.title.trim() || title.trim() || blogCopy.blockTypes.prompt,
          titleKo: block.title.trim() || title.trim() || null,
          workId: builder.workId,
          kind: block.kind,
          prompt: block.prompt,
          aspect: builder.aspect,
          ...(block.kind === 'video' ? { duration: builder.duration } : {}),
          royaltyKrw: builder.royalty,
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
      setMakeBuilderOpenIndex(null);
      setFeedback({ tone: 'ok', message: blogCopy.makeBuilderCreatedNotice });
      router.refresh();
    } catch {
      setFeedback({ tone: 'error', message: blogCopy.errors.unavailable });
    } finally {
      setCreatingMakeCardIndex(null);
    }
  }

  function handleMove(index: number, delta: -1 | 1) {
    if (locked || index < 0) return;
    const result = moveBlock(blocks, index, delta);
    setBlocks(result.blocks);
    setSelectedIndex(result.nextIndex);
  }

  function handleDuplicate(index: number) {
    if (locked || index < 0 || blocks.length >= POST_MAX_BLOCKS) return;
    const result = duplicateBlock(blocks, index);
    setBlocks(result.blocks);
    setSelectedIndex(result.nextIndex);
  }

  function handleRemove(index: number) {
    if (locked || index < 0) return;
    const result = removeBlock(blocks, index);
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
      setShowRights(true);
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
      <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-xs text-[#3F3F46]">
        <input
          type="checkbox"
          data-post-rights-confirm
          checked={rightsConfirmed}
          disabled={disabled}
          className="size-4 accent-[#09090B]"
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
          className="min-h-10 w-56 max-w-full min-w-0 rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B] focus:border-[#09090B] focus:outline-none"
          onChange={(event) => {
            const pickedSlug = event.target.value;
            if (!pickedSlug) return;
            if (index !== undefined) updateBlock(index, { type: 'template', slug: pickedSlug });
            else setBlocks([...blocks, { type: 'template', slug: pickedSlug }]);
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
  const waiting = !!busy || !!uploadingTarget || creatingMakeCardIndex !== null;
  const disabled = locked || waiting;
  const coverFile = useRef<HTMLInputElement>(null);
  const toolbarPhotoInputRef = useRef<HTMLInputElement>(null);
  const toolbarVideoInputRef = useRef<HTMLInputElement>(null);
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

  function applyAiPatch(msgId: string, patch: SanitizedMakerPostPatch) {
    setAiUndoSnapshot({ title, summary, coverWorkId, blocks });
    if (patch.title !== undefined) setTitle(patch.title);
    if (patch.summary !== undefined) setSummary(patch.summary);
    if (patch.coverWorkId !== undefined) setCoverWorkId(patch.coverWorkId ?? '');
    if (patch.blocks && patch.blocks.length > 0) {
      setBlocks((prev) => {
        const last = prev.at(-1);
        const trailingTemplate = last?.type === 'template' && last.slug ? last : null;
        const incomingHasTemplate = patch.blocks!.some((b) => b.type === 'template');
        if (patch.mode === 'replace') {
          const next = [...patch.blocks!];
          if (trailingTemplate && !incomingHasTemplate && next.length < POST_MAX_BLOCKS) {
            next.push(trailingTemplate);
          }
          return next.slice(0, POST_MAX_BLOCKS);
        }
        const bodyOnly = trailingTemplate ? prev.slice(0, -1) : prev;
        const merged = [...bodyOnly, ...patch.blocks!];
        if (trailingTemplate && !incomingHasTemplate) {
          merged.push(trailingTemplate);
        }
        return merged.slice(0, POST_MAX_BLOCKS);
      });
    }
    setAiHistory((prev) => prev.map((m) => (m.id === msgId ? { ...m, applied: true } : m)));
    setFeedback({
      tone: 'ok',
      message: locale === 'ko' ? 'AI 제안을 본문에 반영했어요.' : 'Applied AI suggestion to draft.',
    });
  }

  function undoAiPatch() {
    if (!aiUndoSnapshot) return;
    setTitle(aiUndoSnapshot.title);
    setSummary(aiUndoSnapshot.summary);
    setCoverWorkId(aiUndoSnapshot.coverWorkId);
    setBlocks(aiUndoSnapshot.blocks);
    setAiUndoSnapshot(null);
    setFeedback({
      tone: 'ok',
      message: locale === 'ko' ? '직전 상태로 되돌렸어요.' : 'Reverted to previous draft.',
    });
  }

  async function sendAiInstruction(instructionOverride?: string) {
    const text = (instructionOverride ?? aiInput).trim();
    if (!text || aiSending || disabled) return;
    setAiError(null);
    const userMsg: PostAiMessage = { id: `u_${Date.now()}`, role: 'user', text };
    const nextHistory = [...aiHistory, userMsg];
    setAiHistory(nextHistory);
    if (!instructionOverride) setAiInput('');
    setAiSending(true);
    try {
      const response = await fetch('/api/makers/posts/copilot', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          locale: locale === 'en' ? 'en' : 'ko',
          instruction: text.slice(0, 1500),
          history: aiHistory.slice(-10).map((m) => ({ role: m.role, text: m.text.slice(0, 1500) })),
          draft: {
            title: title.slice(0, POST_TITLE_MAX + 40),
            summary: summary.slice(0, POST_SUMMARY_MAX + 40),
            coverWorkId: coverWorkId || null,
            blocksCount: blocks.length,
            blocks: blocks.slice(0, POST_MAX_BLOCKS).map((b) => ({
              type: b.type,
              summary: summarizeBlockForAi(b),
            })),
          },
          works: localWorks.slice(0, 40).map((w) => ({
            id: w.id,
            kind: w.kind,
            label: workLabel(w).slice(0, 120),
          })),
          templates: localTemplates.slice(0, 40).map((t) => ({
            slug: t.slug.slice(0, 120),
            title: t.title.slice(0, 120),
          })),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        reply?: { assistantMessage?: string; patch?: SanitizedMakerPostPatch | null };
      };
      if (!response.ok || !data.ok || !data.reply?.assistantMessage) {
        setAiError(
          data.code === 'api_key_missing'
            ? locale === 'ko'
              ? 'AI 글쓰기 도우미가 아직 연결되지 않았어요. MCP 연결로 로컬 AI를 바로 쓸 수 있어요.'
              : 'AI helper is unavailable right now. Connect via MCP to use your local AI.'
            : locale === 'ko'
              ? '응답을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'
              : 'Could not reach the AI writing helper. Please try again.',
        );
        return;
      }
      setAiHistory((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: data.reply!.assistantMessage!,
          patch: data.reply!.patch ?? null,
          applied: false,
        },
      ]);
    } catch {
      setAiError(
        locale === 'ko'
          ? '네트워크 오류가 발생했어요. 잠시 후 다시 시도해 주세요.'
          : 'Network error. Please try again shortly.',
      );
    } finally {
      setAiSending(false);
    }
  }

  function blockTools(index: number) {
    return (
      <div className="flex items-center gap-0.5 text-[11px] text-[#71717A] [&_button]:min-h-8 [&_button]:min-w-8 [&_button]:rounded-lg [&_button]:px-2 hover:[&_button]:text-[#09090B] [&_button:hover]:bg-[#F4F4F5] [&_button:disabled]:opacity-30">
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
      : 'mx-auto max-h-[64dvh] w-full rounded-[16px] object-contain';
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

  function templateCard(cardSlug: string, index: number, preview = false) {
    const item = templatesBySlug.get(cardSlug);
    return (
      <div data-post-linked-template={cardSlug} className="flex items-center gap-4 rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] p-4">
        {item ? (
          <a
            href={`${templateHref(locale, cardSlug)}#make`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 flex-1 items-center gap-4"
          >
            {item.card.poster?.src ? (
              // eslint-disable-next-line @next/next/no-img-element -- public template poster
              <img
                src={item.card.poster.src}
                alt=""
                className="h-20 w-16 shrink-0 rounded-xl object-cover object-[50%_15%]"
              />
            ) : null}
            <span className="min-w-0">
              <strong className="block text-base font-semibold tracking-tight text-[#09090B] [overflow-wrap:anywhere]">
                {item.title}
              </strong>
              <span className="mt-0.5 block text-xs text-[#63636B]">{blogCopy.editorOpenTemplate} ↗</span>
            </span>
          </a>
        ) : (
          <p className="flex-1 text-sm text-[#52525B]">{blogCopy.templateUnavailableNotice}</p>
        )}
        {!preview && (
          <button
            type="button"
            className="min-h-9 shrink-0 rounded-full px-3 text-xs font-medium text-[#63636B] hover:bg-[#E4E4E7]/60 hover:text-[#09090B]"
            onClick={() => handleRemove(index)}
          >
            {blogCopy.editorRemoveLink}
          </button>
        )}
      </div>
    );
  }

  const textStyle =
    'block w-full resize-none bg-transparent [field-sizing:content] placeholder:text-[#A1A1AA] focus-visible:outline-none';
  const quiet =
    'inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[#52525B] transition-colors hover:bg-[#F4F4F5] hover:text-[#09090B] disabled:opacity-40';
  const accepts = 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime';
  const commandTypes = POST_BLOCK_TYPES.filter((type) =>
    `${type} ${blogCopy.blockTypes[type]}`.toLowerCase().includes(slashFilter.toLowerCase()),
  );
  const slashIndex =
    slashOpen && selectedBlock?.type === 'text' && /^\s*\/[^\n\r]{0,32}$/.test(selectedBlock.text) ? selectedIndex : -1;
  const chooseCommand = (type: PostBlockType) =>
    addBlock(type, slashIndex < 0 ? insertAt : slashIndex, slashIndex >= 0);

  const commands = (
    <div
      data-post-slash-menu
      className="mt-1.5 flex flex-wrap items-center gap-1 rounded-2xl border border-[#E4E4E7] bg-white p-1.5 shadow-sm"
    >
      {commandTypes.length ? (
        commandTypes.map((type) => (
          <button
            key={type}
            type="button"
            className="inline-flex min-h-8 items-center rounded-xl px-3 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F4F4F5]"
            onClick={() => chooseCommand(type)}
          >
            {blogCopy.blockTypes[type]}
          </button>
        ))
      ) : (
        <span className="px-2 py-1 text-xs text-[#71717A]">{blogCopy.slashEmpty}</span>
      )}
    </div>
  );

  return (
    <div data-post-editor data-hide-tabs className={`${ds.dsRoot} flex min-h-dvh flex-col bg-white text-[#09090B]`}>
      <header className="sticky top-0 z-30 border-b border-[#09090B]/[0.06] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1120px] items-center justify-between gap-2 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <a
              href={backHref}
              aria-label={blogCopy.editorBack}
              onClick={(event) => {
                if ((changed || waiting) && !window.confirm(blogCopy.editorLeaveConfirm)) event.preventDefault();
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold text-[#52525B] transition-colors hover:bg-[#F4F4F5] hover:text-[#09090B]"
            >
              <span aria-hidden="true" className="text-base leading-none">
                ←
              </span>
              <span className="hidden sm:inline">{blogCopy.editorBack}</span>
            </a>
            <h1 className="sr-only">{postId ? blogCopy.editorEditTitle : blogCopy.editorNewTitle}</h1>
            <span data-post-status={status} role="status" className="truncate text-xs text-[#71717A]">
              {locked
                ? statusLabel
                : changed
                  ? blogCopy.editorModified
                  : postId && status === 'draft'
                    ? blogCopy.editorSaved
                    : statusLabel}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {!locked && (
              <button
                type="button"
                data-post-mcp-trigger
                aria-expanded={mcpOpen}
                onClick={() => setMcpOpen((prev) => !prev)}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                  mcpOpen
                    ? 'border-[#09090B] bg-[#09090B] text-white'
                    : 'border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#09090B]'
                }`}
              >
                <span>{blogCopy.mcpWriteCta}</span>
              </button>
            )}
            <button
              type="button"
              data-post-preview-toggle
              aria-pressed={previewMode}
              className={quiet}
              onClick={() => {
                setPreviewMode(!previewMode);
                if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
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

        {!previewMode && !locked && (
          <div
            data-post-top-toolbar
            className="border-t border-[#09090B]/[0.06] bg-[#FAFAFB]/95"
          >
            <input
              ref={toolbarPhotoInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={disabled}
              onChange={(e) => {
                const picked = Array.from(e.currentTarget.files ?? []);
                e.currentTarget.value = '';
                void uploadDroppedCanvasFiles(picked);
              }}
            />
            <input
              ref={toolbarVideoInputRef}
              type="file"
              multiple
              accept="video/mp4,video/quicktime"
              className="sr-only"
              disabled={disabled}
              onChange={(e) => {
                const picked = Array.from(e.currentTarget.files ?? []);
                e.currentTarget.value = '';
                void uploadDroppedCanvasFiles(picked);
              }}
            />
            <div className="mx-auto flex max-w-[740px] flex-wrap items-center gap-1 px-4 py-1.5 sm:px-5">
              <button
                type="button"
                data-post-toolbar-photo
                disabled={disabled || full}
                onClick={() => toolbarPhotoInputRef.current?.click()}
                className="inline-flex min-h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#18181B] transition-colors hover:bg-white hover:shadow-xs disabled:opacity-40"
              >
                <span>{locale === 'ko' ? '사진' : 'Photo'}</span>
              </button>
              <button
                type="button"
                data-post-toolbar-video
                disabled={disabled || full}
                onClick={() => toolbarVideoInputRef.current?.click()}
                className="inline-flex min-h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#18181B] transition-colors hover:bg-white hover:shadow-xs disabled:opacity-40"
              >
                <span>{locale === 'ko' ? '동영상' : 'Video'}</span>
              </button>
              <span aria-hidden className="mx-0.5 h-3.5 w-px bg-[#E4E4E7]" />
              <button
                type="button"
                data-post-toolbar-heading
                disabled={disabled || full}
                onClick={() => addBlock('heading')}
                className="inline-flex min-h-8 items-center rounded-full px-3 text-xs font-medium text-[#52525B] transition-colors hover:bg-white hover:text-[#09090B] disabled:opacity-40"
              >
                {locale === 'ko' ? '소제목' : 'Heading'}
              </button>
              <button
                type="button"
                data-post-toolbar-list
                disabled={disabled || full}
                onClick={() => addBlock('list')}
                className="inline-flex min-h-8 items-center rounded-full px-3 text-xs font-medium text-[#52525B] transition-colors hover:bg-white hover:text-[#09090B] disabled:opacity-40"
              >
                {locale === 'ko' ? '목록' : 'List'}
              </button>
              <button
                type="button"
                data-post-toolbar-prompt
                disabled={disabled || full}
                onClick={() => addBlock('prompt')}
                className="inline-flex min-h-8 items-center rounded-full px-3 text-xs font-medium text-[#52525B] transition-colors hover:bg-white hover:text-[#09090B] disabled:opacity-40"
              >
                {locale === 'ko' ? '프롬프트' : 'Prompt'}
              </button>
              <button
                type="button"
                data-post-toolbar-template
                disabled={disabled}
                onClick={() => {
                  const target = canvas.current?.querySelector<HTMLElement>('[data-post-attachment]');
                  target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  const sel = target?.querySelector<HTMLElement>('[data-post-template-select]');
                  sel?.focus();
                }}
                className="ml-auto inline-flex min-h-8 items-center rounded-full border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#09090B] transition-colors hover:border-[#09090B] disabled:opacity-40"
              >
                + {locale === 'ko' ? '내 템플릿 삽입' : 'Insert template'}
              </button>
            </div>
          </div>
        )}

        {showRights && !locked && status !== 'published' && (
          <div className="border-t border-[#09090B]/[0.06] bg-[#FAFAFA]">
            <div className="mx-auto flex max-w-[740px] items-center justify-between gap-3 px-5 py-2.5 text-sm">
              {rightsControl()}
              <button
                type="button"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-sm text-[#71717A] hover:bg-[#E4E4E7]/70 hover:text-[#09090B]"
                aria-label={blogCopy.editorBackToEdit}
                onClick={() => setShowRights(false)}
              >
                ×
              </button>
            </div>
          </div>
        )}

        {feedback && (feedback.tone === 'error' || !changed || feedback.message !== blogCopy.savedNotice) && (
          <div className="border-t border-[#09090B]/[0.06] bg-white">
            <p
              role={feedback.tone === 'error' ? 'alert' : 'status'}
              data-post-feedback={feedback.tone}
              className={`mx-auto max-w-[740px] px-5 py-2 text-xs font-medium ${
                feedback.tone === 'error' ? 'text-[var(--ds-status-danger)]' : 'text-[#52525B]'
              }`}
            >
              {feedback.message}
            </p>
          </div>
        )}
      </header>

      {mcpOpen && !locked && (
        <section
          data-post-mcp-popover
          className="border-b border-[#09090B]/[0.08] bg-[#FAFAFA] px-5 py-6"
        >
          <div className="mx-auto max-w-[740px] space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-[#09090B]">{blogCopy.mcpPopoverTitle}</h2>
                <p className="text-xs leading-relaxed text-[#63636B]">{blogCopy.mcpPopoverLead}</p>
              </div>
              <button
                type="button"
                aria-label={blogCopy.editorBackToEdit}
                onClick={() => setMcpOpen(false)}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-sm text-[#71717A] hover:bg-[#E4E4E7] hover:text-[#09090B]"
              >
                ×
              </button>
            </div>

            <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#09090B]">{blogCopy.mcpDraftPromptLabel}</span>
                <button
                  type="button"
                  data-post-mcp-copy-prompt
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(draftAgentPrompt);
                      setCopiedDraftPrompt(true);
                      setTimeout(() => setCopiedDraftPrompt(false), 1800);
                    } catch {
                      /* clipboard unavailable */
                    }
                  }}
                  className="inline-flex min-h-8 items-center rounded-full bg-[#09090B] px-3.5 text-xs font-semibold text-white hover:opacity-85"
                >
                  {copiedDraftPrompt ? blogCopy.aiDockMcpCopied : blogCopy.mcpDraftPromptCta}
                </button>
              </div>
              <p className="font-mono text-xs leading-relaxed text-[#3F3F46]">{draftAgentPrompt}</p>
            </div>

            {connectCopy ? (
              <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4">
                <McpQuickConnectPanel
                  initialTokens={initialTokens}
                  endpoint={resolvedMcpEndpoint}
                  locale={locale}
                  copy={connectCopy}
                />
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E4E7] bg-white p-4 text-xs">
                <span className="font-mono text-[#3F3F46]">{resolvedMcpEndpoint}</span>
                {worksAvailable && (
                  <a
                    href={`${CREATOR_WORKSPACE_PATH}#connect`}
                    target="_blank"
                    rel="noopener"
                    className="font-semibold text-[#09090B] underline underline-offset-4"
                  >
                    {blogCopy.aiDockMcpManageTokens} ↗
                  </a>
                )}
              </div>
            )}

            {worksAvailable && (
              <div className="flex justify-end">
                <a
                  href={`${CREATOR_WORKSPACE_PATH}#connect`}
                  target="_blank"
                  rel="noopener"
                  className="text-xs font-medium text-[#52525B] underline underline-offset-4 hover:text-[#09090B]"
                >
                  {blogCopy.aiDockMcpManageTokens} ↗
                </a>
              </div>
            )}
          </div>
        </section>
      )}

      <div
        ref={canvas}
        onDragOver={(event) => {
          if (disabled || previewMode) return;
          if (Array.from(event.dataTransfer.types).includes('Files')) {
            event.preventDefault();
            setCanvasDragOver(true);
          }
        }}
        onDragLeave={(event) => {
          if (event.currentTarget === event.target) setCanvasDragOver(false);
        }}
        onDrop={(event) => {
          if (disabled || previewMode) return;
          setCanvasDragOver(false);
          const dropped = Array.from(event.dataTransfer.files);
          if (dropped.length > 0 && !(event.target as HTMLElement | null)?.closest('[data-post-cover-dropzone]')) {
            event.preventDefault();
            void uploadDroppedCanvasFiles(dropped);
          }
        }}
        onPaste={(event) => {
          if (disabled || previewMode) return;
          const pastedFiles = Array.from(event.clipboardData?.files ?? []).filter(isSupportedMediaFile);
          if (pastedFiles.length > 0) {
            event.preventDefault();
            void uploadDroppedCanvasFiles(
              pastedFiles,
              selectedIndex >= 0 ? selectedIndex + 1 : insertAt,
            );
          }
        }}
        className={`flex-1 px-5 ${canvasDragOver ? 'bg-[#FAFAFA]' : 'bg-white'}`}
      >
        <div
          className={`mx-auto max-w-[720px] pt-10 sm:pt-14 ${
            !previewMode && !locked && chatDockOpen ? 'pb-60' : 'pb-28'
          }`}
        >
          {status === 'published' && (!publicProfile || !handle) ? (
            <div
              role="status"
              data-post-private-profile-notice
              className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#09090B]/[0.08] bg-[#FAFAFA] px-4 py-3 text-xs text-[#09090B]"
            >
              <p className="break-keep text-[#52525B]">{blogCopy.privateProfilePublishedNotice}</p>
              <a
                href={`${CREATOR_WORKSPACE_PATH}#profile`}
                target="_blank"
                rel="noopener"
                className="shrink-0 font-semibold text-[#CC1573] hover:underline"
              >
                {blogCopy.privateProfileSettingsLink}
              </a>
            </div>
          ) : null}

          {locked ? (
            <div
              role="alert"
              data-post-hidden-notice
              className="mb-8 rounded-2xl border border-[#09090B]/[0.08] bg-[#FAFAFA] p-4 text-sm text-[#09090B]"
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
                <figure className="overflow-hidden rounded-[16px] bg-[#F4F4F5]">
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
                          className="whitespace-pre-line break-keep text-[15px] leading-[1.7] text-[#3F3F46]"
                        >
                          {block.text}
                        </p>
                      );
                    case 'list':
                      return (
                        <ul key={index} className="list-disc space-y-1.5 pl-5 text-[15px] leading-[1.65] text-[#3F3F46]">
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
                      const itemMedia = worksById.get(block.workId);
                      if (!itemMedia) return null;
                      const src = makerWorkSrc(itemMedia.id, itemMedia.mime);
                      return (
                        <figure key={index} className="overflow-hidden rounded-[16px] bg-[#F4F4F5]">
                          {itemMedia.kind === 'image' ? (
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
                    case 'studio_preset':
                      return (
                        <div
                          key={index}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#09090B]/10 bg-[#F6F6F7] p-5"
                        >
                          <div className="min-w-0 space-y-1">
                            <p className="text-[11px] font-semibold text-[#52525B]">
                              {block.badge || 'Twing Studio'}
                            </p>
                            <p className="text-base font-bold text-[#09090B]">
                              {block.title || block.slug}
                            </p>
                          </div>
                          {block.slug ? (
                            <a
                              href={`/${locale}/direct?preset=${encodeURIComponent(block.slug)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
                            >
                              Create this video in TWING STUDIO →
                            </a>
                          ) : null}
                        </div>
                      );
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

              {/* Higgsfield / Notion clean title + quiet subtitle */}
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
                className={`${textStyle} text-[32px] leading-[1.18] font-bold tracking-[-0.035em] text-[#09090B] sm:text-[42px]`}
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
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    focusBlock(0);
                  }
                }}
                className={`${textStyle} mt-2.5 text-base leading-relaxed text-[#52525B] sm:text-lg`}
              />

              {/* Clean Add cover box (Higgsfield minimal cover card) */}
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
                    event.stopPropagation();
                    setCoverDragOver(false);
                    const file = event.dataTransfer.files[0];
                    if (file && !disabled) void uploadWorkFile(file, 'cover');
                  }}
                  className="group/cover relative rounded-[18px] data-[dragging=true]:ring-2 data-[dragging=true]:ring-[#09090B]"
                >
                  {coverWork ? (
                    <>
                      {media(coverWork)}
                      <div className="mt-2 flex items-center justify-end gap-1">
                        <button type="button" className={quiet} onClick={() => coverFile.current?.click()}>
                          {uploadingTarget === 'cover' ? blogCopy.uploadingMedia : blogCopy.coverReplace}
                        </button>
                        {localWorks.length > 0 && (
                          <button type="button" className={quiet} onClick={() => setCoverLibraryOpen((v) => !v)}>
                            {blogCopy.coverFromLibrary}
                          </button>
                        )}
                        <button type="button" data-post-cover-remove className={quiet} onClick={() => setCoverWorkId('')}>
                          {blogCopy.coverRemove}
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => coverFile.current?.click()}
                        className="flex min-h-44 w-full flex-col items-center justify-center gap-2 rounded-[18px] border border-dashed border-[#D4D4D8] bg-[#FAFAFA] px-4 text-center transition-colors hover:border-[#71717A] hover:bg-[#F4F4F5] sm:min-h-56"
                      >
                        <svg
                          width="24"
                          height="24"
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="text-[#71717A]"
                        >
                          <rect x="3" y="3" width="18" height="18" rx="3" />
                          <circle cx="8.5" cy="8.5" r="1.5" />
                          <path d="m21 15-5-5L5 21" />
                        </svg>
                        <span className="text-sm font-medium text-[#52525B]">
                          {uploadingTarget === 'cover' ? blogCopy.uploadingMedia : blogCopy.coverDropTitle}
                        </span>
                      </button>
                      {localWorks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setCoverLibraryOpen((v) => !v)}
                          className="absolute right-3 bottom-3 rounded-full bg-white/90 px-3 py-1 text-[11px] font-medium text-[#52525B] ring-1 ring-[#E4E4E7] transition-colors hover:text-[#09090B]"
                        >
                          {blogCopy.coverFromLibrary}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {coverLibraryOpen && localWorks.length > 0 && (
                  <div className="mt-2.5 flex gap-2 overflow-x-auto rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5">
                    {localWorks.map((work) => (
                      <button
                        key={work.id}
                        type="button"
                        aria-label={workLabel(work)}
                        aria-pressed={work.id === coverWorkId}
                        className="size-16 shrink-0 overflow-hidden rounded-xl aria-pressed:ring-2 aria-pressed:ring-[#09090B]"
                        onClick={() => {
                          setCoverWorkId(work.id);
                          setCoverLibraryOpen(false);
                        }}
                      >
                        {media(work, true)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Notion-style open writing canvas */}
              <div data-post-block-list className="mt-8 space-y-4">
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
                          className={`${textStyle} pt-4 text-[22px] leading-snug font-bold tracking-[-0.02em] text-[#09090B]`}
                          onChange={(event) => update({ ...block, text: event.target.value.replace(/[\n\r]/g, ' ') })}
                          onKeyDown={(event) => {
                            if (event.nativeEvent.isComposing) return;
                            if (event.key === 'Enter' && !event.shiftKey) {
                              event.preventDefault();
                              addBlock('text', index + 1);
                            }
                          }}
                        />
                      )}

                      {block.type === 'text' && (
                        <>
                          <textarea
                            data-block-input
                            rows={1}
                            aria-label={blogCopy.fieldTextBody}
                            value={block.text}
                            maxLength={POST_TEXT_MAX}
                            placeholder={index === 0 ? blogCopy.editorWriting : ''}
                            className={`${textStyle} min-h-8 text-[16px] leading-[1.8] tracking-[-0.01em] text-[#18181B]`}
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
                                return;
                              }
                              if (event.key === 'Enter' && !event.shiftKey && !slashOpen && insertAt > 0 && !full) {
                                const area = event.currentTarget;
                                if (area.selectionStart === block.text.length && area.selectionEnd === block.text.length) {
                                  event.preventDefault();
                                  addBlock('text', index + 1);
                                }
                              }
                              if (event.key === 'Backspace' && block.text === '' && insertAt > 1) {
                                event.preventDefault();
                                handleRemove(index);
                                focusBlock(Math.max(0, index - 1));
                              }
                            }}
                          />
                          {slashIndex === index && commands}
                        </>
                      )}

                      {block.type === 'list' && (
                        <ul className="list-disc space-y-1 pl-5 text-[#18181B]">
                          {block.items.map((entry, line) => (
                            <li key={line}>
                              <input
                                data-block-input
                                type="text"
                                maxLength={POST_LIST_ITEM_MAX}
                                value={entry}
                                aria-label={`${blogCopy.blockTypes.list} ${line + 1}`}
                                placeholder={blogCopy.blockTypes.list}
                                className={`${textStyle} text-[16px] leading-7`}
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
                        <div className="space-y-2 rounded-2xl border border-[#E4E4E7]/80 bg-[#FAFAFA]/60 p-3">
                          {work ? (
                            media(work)
                          ) : (
                            <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#D4D4D8] bg-white px-4 py-5 text-center transition-colors hover:border-[#71717A]">
                              <span className="text-xs font-semibold text-[#09090B]">
                                {uploadingTarget === 'block' && selectedIndex === index
                                  ? blogCopy.uploadingMedia
                                  : blogCopy.uploadMediaCta}
                              </span>
                              <span className="text-[11px] text-[#71717A]">{blogCopy.dropAnywhereHint}</span>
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
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            {work && (
                              <label className="inline-flex min-h-8 cursor-pointer items-center rounded-full border border-[#E4E4E7] bg-white px-3 text-[11px] font-medium text-[#52525B] hover:border-[#09090B] hover:text-[#09090B]">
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
                            )}
                            {localWorks.length > 0 && (
                              <select
                                className="min-h-8 min-w-0 max-w-xs rounded-full border border-[#E4E4E7] bg-white px-3 text-[11px] text-[#52525B]"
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
                            className={`${textStyle} py-1 text-center text-xs text-[#52525B]`}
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

                      {block.type === 'studio_preset' && (
                        <div className="space-y-3 rounded-2xl border border-[#09090B]/10 bg-[#F6F6F7] p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#09090B]">
                              {locale === 'ko' ? 'Twing Studio 프리셋 카드' : 'Twing Studio Preset Card'}
                            </span>
                            {block.slug ? (
                              <a
                                href={`/${locale}/direct?preset=${encodeURIComponent(block.slug)}`}
                                target="_blank"
                                rel="noreferrer"
                                data-post-editor-studio-preset-cta={block.slug}
                                className="inline-flex min-h-9 items-center justify-center rounded-full bg-[#FF58AE] px-4 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
                              >
                                Create this video in TWING STUDIO ↗
                              </a>
                            ) : null}
                          </div>
                          <input
                            data-block-input
                            type="text"
                            value={block.slug}
                            className={FIELD}
                            placeholder={locale === 'ko' ? '프리셋 슬러그 (예: giant-brawl-60m-happywan-20s)' : 'Preset slug (e.g. giant-brawl-60m-happywan-20s)'}
                            onChange={(event) => update({ ...block, slug: event.target.value })}
                          />
                          <div className="grid gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              value={block.title ?? ''}
                              className={FIELD}
                              placeholder={locale === 'ko' ? '카드 제목 (선택)' : 'Card title (optional)'}
                              onChange={(event) => update({ ...block, title: event.target.value })}
                            />
                            <input
                              type="text"
                              value={block.badge ?? ''}
                              className={FIELD}
                              placeholder={locale === 'ko' ? '배지 (예: HappyWan · 16:9 · 20s · 480p Draft)' : 'Badge (e.g. HappyWan · 16:9 · 20s)'}
                              onChange={(event) => update({ ...block, badge: event.target.value })}
                            />
                          </div>
                        </div>
                      )}

                      {/* Notion code-box style Prompt Block */}
                      {block.type === 'prompt' && (() => {
                        const hasExtras = Boolean(promptExtrasOpen[index] || block.meta?.trim() || block.note?.trim());
                        const builderOpen = makeBuilderOpenIndex === index;
                        const builderState = getMakeBuilderState(index);
                        return (
                          <div
                            data-post-prompt-codebox={index}
                            className="space-y-3 rounded-2xl border border-[#E4E4E7] bg-[#F8F8FA] p-4"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                data-block-input
                                id={`block-prompt-title-${index}`}
                                type="text"
                                disabled={locked}
                                value={block.title}
                                maxLength={POST_PROMPT_TITLE_MAX}
                                aria-label={blogCopy.fieldPromptTitle}
                                placeholder={blogCopy.fieldPromptTitle}
                                onChange={(event) =>
                                  updateBlock(index, {
                                    ...block,
                                    title: event.target.value,
                                  })
                                }
                                className="min-h-8 min-w-0 flex-1 bg-transparent text-sm font-semibold text-[#09090B] placeholder:text-[#A1A1AA] focus:outline-none"
                              />
                              <div className="inline-flex rounded-full border border-[#E4E4E7] bg-white p-0.5 text-[11px] font-medium">
                                {(['video', 'image'] as const).map((kindVal) => (
                                  <button
                                    key={kindVal}
                                    type="button"
                                    disabled={locked}
                                    aria-pressed={block.kind === kindVal}
                                    onClick={() => updateBlock(index, { ...block, kind: kindVal })}
                                    className={`rounded-full px-2.5 py-1 transition-colors ${
                                      block.kind === kindVal
                                        ? 'bg-[#09090B] text-white'
                                        : 'text-[#63636B] hover:text-[#09090B]'
                                    }`}
                                  >
                                    {kindVal === 'video' ? blogCopy.promptLockedKindVideo : blogCopy.promptLockedKindImage}
                                  </button>
                                ))}
                              </div>
                              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#52525B]">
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
                                  className="size-3.5 accent-[#09090B]"
                                />
                                <span>{blogCopy.fieldPromptPublicLabel}</span>
                              </label>
                            </div>

                            <textarea
                              id={`block-prompt-body-${index}`}
                              rows={
                                block.prompt.length > 2_000
                                  ? 18
                                  : block.prompt.length > 500
                                    ? Math.min(14, Math.max(10, block.prompt.split('\n').length))
                                    : 5
                              }
                              disabled={locked}
                              value={block.prompt}
                              maxLength={POST_PROMPT_MAX}
                              aria-label={blogCopy.fieldPromptBody}
                              placeholder={blogCopy.fieldPromptBody}
                              onChange={(event) =>
                                updateBlock(index, {
                                  ...block,
                                  prompt: event.target.value,
                                })
                              }
                              className="block max-h-[62dvh] w-full resize-y rounded-xl border border-[#E4E4E7] bg-white p-3.5 font-mono text-[13px] leading-relaxed text-[#18181B] placeholder:font-sans placeholder:text-[#A1A1AA] focus:border-[#09090B] focus:outline-none"
                            />

                            {hasExtras ? (
                              <div className="grid gap-2.5 sm:grid-cols-2">
                                <input
                                  id={`block-prompt-meta-${index}`}
                                  type="text"
                                  disabled={locked}
                                  value={block.meta ?? ''}
                                  aria-label={blogCopy.fieldPromptMeta}
                                  placeholder={blogCopy.fieldPromptMetaPlaceholder}
                                  maxLength={POST_PROMPT_META_MAX}
                                  onChange={(event) =>
                                    updateBlock(index, {
                                      ...block,
                                      meta: event.target.value,
                                    })
                                  }
                                  className="min-h-9 w-full rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B] placeholder:text-[#A1A1AA] focus:border-[#09090B] focus:outline-none"
                                />
                                <input
                                  id={`block-prompt-tip-${index}`}
                                  type="text"
                                  disabled={locked}
                                  value={block.note ?? ''}
                                  aria-label={blogCopy.fieldPromptTip}
                                  placeholder={blogCopy.fieldPromptTip}
                                  maxLength={POST_PROMPT_NOTE_MAX}
                                  onChange={(event) =>
                                    updateBlock(index, {
                                      ...block,
                                      note: event.target.value,
                                    })
                                  }
                                  className="min-h-9 w-full rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B] placeholder:text-[#A1A1AA] focus:border-[#09090B] focus:outline-none"
                                />
                              </div>
                            ) : null}

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
                              <div className="flex flex-wrap items-center gap-3">
                                {!hasExtras && (
                                  <button
                                    type="button"
                                    onClick={() => setPromptExtrasOpen((prev) => ({ ...prev, [index]: true }))}
                                    className="text-[11px] font-medium text-[#63636B] hover:text-[#09090B]"
                                  >
                                    + {blogCopy.promptExtraToggle}
                                  </button>
                                )}
                                {selfPublishEnabled && block.kind === 'video' && (
                                  <button
                                    type="button"
                                    data-post-make-builder-toggle={index}
                                    aria-expanded={builderOpen}
                                    onClick={() => setMakeBuilderOpenIndex(builderOpen ? null : index)}
                                    className="text-[11px] font-medium text-[#63636B] hover:text-[#09090B]"
                                  >
                                    {builderOpen ? '▾' : '▸'} {blogCopy.makeBuilderToggle}
                                  </button>
                                )}
                              </div>
                            </div>

                            {selfPublishEnabled && block.kind === 'video' && builderOpen && (
                              <div
                                data-post-make-builder={index}
                                className="space-y-3 rounded-xl border border-[#E4E4E7] bg-white p-3.5"
                              >
                                <p className="text-[11px] leading-relaxed break-keep text-[#63636B]">
                                  {blogCopy.makeBuilderHint}
                                </p>
                                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                                  <div>
                                    <label
                                      htmlFor={`make-builder-work-${index}`}
                                      className="block text-[11px] font-medium text-[#52525B]"
                                    >
                                      {blogCopy.makeBuilderWorkLabel}
                                    </label>
                                    <select
                                      id={`make-builder-work-${index}`}
                                      disabled={locked || videoWorks.length === 0}
                                      value={builderState.workId}
                                      onChange={(event) => patchMakeBuilderState(index, { workId: event.target.value })}
                                      className="mt-1 min-h-9 w-full rounded-lg border border-[#E4E4E7] bg-white px-2.5 text-xs"
                                    >
                                      {videoWorks.map((item) => (
                                        <option key={item.id} value={item.id}>
                                          {workLabel(item)}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <div>
                                    <label
                                      htmlFor={`make-builder-aspect-${index}`}
                                      className="block text-[11px] font-medium text-[#52525B]"
                                    >
                                      {blogCopy.makeBuilderAspectLabel}
                                    </label>
                                    <select
                                      id={`make-builder-aspect-${index}`}
                                      disabled={locked}
                                      value={builderState.aspect}
                                      onChange={(event) => patchMakeBuilderState(index, { aspect: event.target.value })}
                                      className="mt-1 min-h-9 w-full rounded-lg border border-[#E4E4E7] bg-white px-2.5 text-xs"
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
                                      className="block text-[11px] font-medium text-[#52525B]"
                                    >
                                      {blogCopy.makeBuilderDurationLabel}
                                    </label>
                                    <select
                                      id={`make-builder-duration-${index}`}
                                      disabled={locked}
                                      value={builderState.duration}
                                      onChange={(event) =>
                                        patchMakeBuilderState(index, { duration: Number(event.target.value) })
                                      }
                                      className="mt-1 min-h-9 w-full rounded-lg border border-[#E4E4E7] bg-white px-2.5 text-xs"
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
                                      className="block text-[11px] font-medium text-[#52525B]"
                                    >
                                      {blogCopy.makeBuilderRoyaltyLabel}
                                    </label>
                                    <select
                                      id={`make-builder-royalty-${index}`}
                                      disabled={locked}
                                      value={builderState.royalty}
                                      onChange={(event) =>
                                        patchMakeBuilderState(index, { royalty: Number(event.target.value) })
                                      }
                                      className="mt-1 min-h-9 w-full rounded-lg border border-[#E4E4E7] bg-white px-2.5 text-xs"
                                    >
                                      {[0, 500, 1000, 1500, 2000, 3000, 5000].map((krw) => (
                                        <option key={krw} value={krw}>
                                          {krw.toLocaleString()}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  data-post-make-builder-cta
                                  disabled={
                                    locked ||
                                    creatingMakeCardIndex !== null ||
                                    videoWorks.length === 0 ||
                                    blocks.length >= POST_MAX_BLOCKS
                                  }
                                  onClick={() => void handleCreateMakeCardFromPrompt(index)}
                                  className="inline-flex min-h-9 items-center rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-85 disabled:opacity-40"
                                >
                                  {creatingMakeCardIndex === index
                                    ? blogCopy.makeBuilderCreating
                                    : blogCopy.makeBuilderCreateCta}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {insertAt > 0 && block.type !== 'template' && (
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-1 sm:opacity-0 sm:transition-opacity sm:group-focus-within/block:opacity-100 sm:group-hover/block:opacity-100 [@media(pointer:coarse)]:opacity-100">
                          <button
                            type="button"
                            className="inline-flex min-h-7 items-center rounded-full px-2.5 text-[11px] font-medium text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#09090B]"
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

              {/* Minimal Notion block insert bar */}
              <div className="mt-6 flex flex-wrap items-center gap-1 pt-2">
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

              {/* Quiet document footer: linked template + optional import + rights */}
              <div className="mt-14 space-y-5 border-t border-[#09090B]/[0.08] pt-6">
                {attached ? (
                  <section data-post-attachment data-post-block-item={insertAt}>
                    {templateCard(attached.slug, insertAt)}
                  </section>
                ) : (
                  <section
                    data-post-attachment
                    className="flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <h2 className="text-sm font-semibold text-[#09090B]">{blogCopy.editorLinked}</h2>
                      <p className="mt-0.5 text-xs text-[#71717A]">
                        {localTemplates.length ? blogCopy.editorLinkHint : blogCopy.fieldTemplateEmpty}
                      </p>
                    </div>
                    {localTemplates.length > 0 && templatePicker()}
                  </section>
                )}

                {importableTemplates.length > 0 && (
                  <details data-post-import-panel className="text-xs text-[#52525B]">
                    <summary className="cursor-pointer select-none py-1 font-medium hover:text-[#09090B]">
                      {blogCopy.editorImportHeading}
                    </summary>
                    <p className={`${HINT} mt-1`}>{blogCopy.editorImportHint}</p>
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <select
                        aria-label={blogCopy.editorImportHeading}
                        data-post-import-select
                        className="min-h-9 min-w-0 flex-1 rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B]"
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

                <div className="space-y-2.5 pt-1">
                  {!showRights && status === 'draft' && rightsControl()}
                  {!locked && checklist.length > 0 && (
                    <div
                      data-post-publish-checklist
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#71717A]"
                    >
                      <span>{blogCopy.checklistHeading}</span>
                      {checklist.map((item) => (
                        <a
                          key={item.id}
                          href={item.href}
                          {...(!item.href.startsWith('#') ? { target: '_blank', rel: 'noopener' } : {})}
                          className="font-medium text-[#09090B] underline underline-offset-4"
                        >
                          {checklistLabels[item.id]}
                        </a>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px] text-[#71717A]">
                    <span>{interpolate(blogCopy.editorBlocksCount, { n: blocks.length, max: POST_MAX_BLOCKS })}</span>
                    <div className="flex items-center gap-2">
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
                </div>
              </div>
            </fieldset>
          )}
        </div>
      </div>

      {/* Fixed Bottom Collapsible AI · MCP Co-Authoring Dock (Open by default per Pillar 2 B안) */}
      {!previewMode && !locked && (
        <aside
          data-post-ai-dock
          data-dock-open={chatDockOpen ? 'true' : 'false'}
          aria-label={locale === 'ko' ? 'AI · MCP 글쓰기 도우미' : 'AI & MCP Writing Assistant'}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E4E4E7] bg-white/95 shadow-[0_-8px_30px_rgba(9,9,11,0.06)] backdrop-blur-md"
        >
          <div className="mx-auto max-w-[760px] px-4 py-2.5 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#09090B]">
                  <span aria-hidden className="size-2 rounded-full bg-[#FF58AE]" />
                  <span>{locale === 'ko' ? 'AI · MCP 글쓰기 도우미' : 'AI & MCP Co-Author'}</span>
                </span>
                <button
                  type="button"
                  data-post-dock-mcp
                  onClick={() => setMcpOpen((prev) => !prev)}
                  className="rounded-full border border-[#E4E4E7] bg-[#F6F6F7] px-2.5 py-0.5 text-[11px] font-medium text-[#52525B] transition-colors hover:border-[#09090B] hover:text-[#09090B]"
                >
                  {locale === 'ko' ? 'MCP 연결' : 'MCP Connect'}
                </button>
                {aiUndoSnapshot ? (
                  <button
                    type="button"
                    data-post-ai-undo
                    onClick={undoAiPatch}
                    className="rounded-full border border-[#E4E4E7] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#09090B] hover:border-[#09090B]"
                  >
                    {locale === 'ko' ? '방금 반영 되돌리기' : 'Undo last apply'}
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                data-post-ai-dock-toggle
                aria-expanded={chatDockOpen}
                onClick={() => setChatDockOpen((prev) => !prev)}
                className="inline-flex min-h-8 items-center rounded-full px-2.5 text-xs font-medium text-[#52525B] transition-colors hover:bg-[#F4F4F5] hover:text-[#09090B]"
              >
                {chatDockOpen
                  ? locale === 'ko'
                    ? '접기 ⌄'
                    : 'Minimize ⌄'
                  : locale === 'ko'
                    ? '열기 ▲'
                    : 'Open ▲'}
              </button>
            </div>

            {chatDockOpen ? (
              <div className="mt-2.5 space-y-2">
                {aiHistory.length > 0 ? (
                  <div
                    data-post-ai-messages
                    className="max-h-36 space-y-2 overflow-y-auto rounded-xl border border-[#E4E4E7] bg-[#FAFAFB] p-2.5 text-xs"
                  >
                    {aiHistory.slice(-4).map((msg) => (
                      <div
                        key={msg.id}
                        className={
                          msg.role === 'user'
                            ? 'ml-8 rounded-xl bg-[#09090B] px-3 py-2 text-white'
                            : 'mr-4 space-y-2 rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-[#09090B]'
                        }
                      >
                        <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.text}</p>
                        {msg.role === 'assistant' && msg.patch ? (
                          <button
                            type="button"
                            data-post-ai-apply
                            disabled={disabled}
                            onClick={() => applyAiPatch(msg.id, msg.patch!)}
                            className="inline-flex min-h-7 items-center rounded-full bg-[#FF58AE] px-3 text-[11px] font-bold text-[#09090B] hover:bg-[#FF389F] disabled:opacity-45"
                          >
                            {msg.applied
                              ? locale === 'ko'
                                ? '본문에 반영됨 ✓'
                                : 'Applied ✓'
                              : locale === 'ko'
                                ? '본문에 반영'
                                : 'Apply to post'}
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(locale === 'ko'
                      ? [
                          { label: '도입부 다듬기', prompt: '현재 제목과 요약을 바탕으로 독자가 끝까지 읽고 싶은 자연스러운 도입부 문단을 써 줘.' },
                          { label: '제작 과정 정리', prompt: '첨부한 작업물과 프롬프트를 기준으로 소제목과 단계별 제작 과정을 깔끔하게 정리해 줘.' },
                          { label: '연결 템플릿 소개 문구', prompt: '글 하단에 연결된 내 템플릿을 자연스럽게 써보도록 안내하는 마무리 문단을 작성해 줘.' },
                        ]
                      : [
                          { label: 'Polish intro', prompt: 'Write a crisp, natural opening paragraph based on my current title and summary.' },
                          { label: 'Structure making-of', prompt: 'Organize the making-of steps with clean subheadings and prompt notes.' },
                          { label: 'Template callout', prompt: 'Write a short closing note inviting readers to try the linked template below.' },
                        ]
                    ).map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        disabled={disabled || aiSending}
                        onClick={() => void sendAiInstruction(chip.prompt)}
                        className="rounded-full border border-[#E4E4E7] bg-[#F6F6F7] px-3 py-1 text-[11px] font-medium text-[#3F3F46] transition-colors hover:border-[#09090B] hover:bg-white hover:text-[#09090B] disabled:opacity-45"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                )}

                {aiError ? (
                  <p role="alert" className="text-xs font-medium text-[#CC1573]">
                    {aiError}
                  </p>
                ) : null}

                <div className="flex items-center gap-2 rounded-2xl border border-[#E4E4E7] bg-[#F6F6F7] px-3 py-1.5 focus-within:border-[#09090B] focus-within:bg-white">
                  <input
                    type="text"
                    data-post-ai-input
                    value={aiInput}
                    disabled={disabled || aiSending}
                    onChange={(e) => setAiInput(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void sendAiInstruction();
                      }
                    }}
                    placeholder={
                      locale === 'ko'
                        ? 'AI에게 글 구성·도입부 다듬기·프롬프트 정리를 요청하거나, MCP로 내 로컬 AI를 연결하세요...'
                        : 'Ask AI to outline, polish your intro, or organize prompts — or connect local AI via MCP...'
                    }
                    className="min-h-9 min-w-0 flex-1 bg-transparent text-xs text-[#09090B] placeholder:text-[#71717A] focus:outline-none"
                  />
                  <button
                    type="button"
                    data-post-ai-send
                    disabled={disabled || aiSending || !aiInput.trim()}
                    onClick={() => void sendAiInstruction()}
                    className="inline-flex min-h-8 shrink-0 items-center justify-center rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white transition-opacity disabled:opacity-40"
                  >
                    {aiSending
                      ? locale === 'ko'
                        ? '작성 중…'
                        : 'Writing…'
                      : locale === 'ko'
                        ? '보내기'
                        : 'Send'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </aside>
      )}
    </div>
  );
}
