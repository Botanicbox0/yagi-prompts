'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { simulateMakerTemplateRevenue } from '@/lib/twings/template-price';
import {
  FREESTYLE_ASPECTS,
  FREESTYLE_IMAGE_RESOLUTIONS,
  FREESTYLE_VIDEO_RESOLUTIONS,
  DEFAULT_FREESTYLE_SETTINGS,
  type FreestyleAssetRole,
  type FreestyleCreditBalanceView,
  type FreestyleRunView,
  type FreestyleSessionSettings,
  type FreestyleSessionSummary,
  type FreestyleSessionView,
} from '@/lib/freestyle/contracts';
import {
  FREESTYLE_CREDIT_PACKS,
  quoteFreestyleCompareCredits,
  quoteFreestyleImageCredits,
  quoteFreestyleVideoCredits,
  type FreestyleCreditPackId,
} from '@/lib/freestyle/credit-packs';
import {
  FREESTYLE_IMAGE_MODEL_IDS,
  FREESTYLE_MODEL_EXPLANATIONS,
  FREESTYLE_VIDEO_MODEL_ID,
  freestyleModelLabel,
  secondaryImageModelFor,
  type FreestyleImageModelId,
} from '@/lib/freestyle/models';
import type { Locale } from '@/lib/i18n/config';
import { formatKrw } from '@/lib/i18n/format';
import { getFreestyleCopy } from '@/messages/freestyle-studio';
import { CreditPackModal } from './credit-pack-modal';
import { PromoteModal, type PublishedTemplateChoice } from './promote-modal';

export interface ShowcaseMediaItem {
  slug: string;
  title: string;
  posterSrc: string;
  aspectCss: string;
  authorLine: string | null;
}

export interface FreestyleStudioProps {
  locale: Locale;
  creatorWorkspaceHref: string;
  videoCatalogHref: string;
  showcaseMedia?: ShowcaseMediaItem | null;
}

interface BootstrapResponse {
  ok: boolean;
  signedIn: boolean;
  creditPacksOpen: boolean;
  balance: FreestyleCreditBalanceView | null;
  hasSavedSelfie: boolean;
  publishedTemplates: PublishedTemplateChoice[];
  sessions: FreestyleSessionSummary[];
  activeSession: FreestyleSessionView | null;
}

const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime,application/pdf,audio/mpeg,audio/wav';
const VIDEO_DURATIONS = [5, 8, 10, 15] as const;

export function FreestyleStudio({
  locale,
  creatorWorkspaceHref,
  videoCatalogHref,
  showcaseMedia = null,
}: FreestyleStudioProps) {
  const copy = getFreestyleCopy(locale);
  const numLocale = locale === 'en' ? 'en-US' : 'ko-KR';

  const [signedIn, setSignedIn] = useState(false);
  const [creditPacksOpen, setCreditPacksOpen] = useState(true);
  const [balance, setBalance] = useState<FreestyleCreditBalanceView | null>(null);
  const [hasSavedSelfie, setHasSavedSelfie] = useState(false);
  const [publishedTemplates, setPublishedTemplates] = useState<PublishedTemplateChoice[]>([]);
  const [sessions, setSessions] = useState<FreestyleSessionSummary[]>([]);
  const [activeSession, setActiveSession] = useState<FreestyleSessionView | null>(null);
  const [draftSettings, setDraftSettings] = useState<FreestyleSessionSettings>(DEFAULT_FREESTYLE_SETTINGS);

  const [composerText, setComposerText] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [topupBanner, setTopupBanner] = useState<'success' | null>(null);

  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);
  const [topupModalOpen, setTopupModalOpen] = useState(false);
  const [topupInitialPack, setTopupInitialPack] = useState<FreestyleCreditPackId>('pack_3k');
  const [promoteState, setPromoteState] = useState<{
    mode: 'template' | 'blog';
    run: FreestyleRunView;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const settings = activeSession?.settings ?? draftSettings;

  const loadBootstrap = useCallback(async (sessionId?: string | null) => {
    try {
      const qs = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
      const res = await fetch(`/api/freestyle/bootstrap${qs}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as BootstrapResponse;
      if (!data.ok) return;
      setSignedIn(data.signedIn);
      setCreditPacksOpen(data.creditPacksOpen);
      setBalance(data.balance);
      setHasSavedSelfie(data.hasSavedSelfie);
      setPublishedTemplates(data.publishedTemplates ?? []);
      setSessions(data.sessions ?? []);
      setActiveSession(data.activeSession ?? null);
      if (data.activeSession?.settings) {
        setDraftSettings(data.activeSession.settings);
      }
    } catch {
      // Ignore transient network errors on initial hydration
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sid = params.get('session');
    if (params.get('topup') === 'success') {
      setTopupBanner('success');
      window.history.replaceState(null, '', window.location.pathname);
    }
    void loadBootstrap(sid);
  }, [loadBootstrap]);

  // Poll queued/running jobs automatically
  useEffect(() => {
    if (!activeSession) return;
    const pendingRuns = activeSession.runs.filter(
      (r) => r.status === 'queued' || r.status === 'running',
    );
    if (pendingRuns.length === 0) return;

    const timer = window.setInterval(() => {
      void Promise.all(
        pendingRuns.map(async (run) => {
          const res = await fetch(`/api/freestyle/runs/${run.id}/poll`, {
            method: 'POST',
            credentials: 'same-origin',
          });
          if (!res.ok) return null;
          return (await res.json()) as {
            ok?: boolean;
            run?: FreestyleRunView;
            balance?: FreestyleCreditBalanceView | null;
          };
        }),
      ).then((results) => {
        const updatedMap = new Map<string, FreestyleRunView>();
        let latestBalance: FreestyleCreditBalanceView | null = null;
        for (const item of results) {
          if (item?.ok && item.run) {
            updatedMap.set(item.run.id, item.run);
          }
          if (item?.balance) {
            latestBalance = item.balance;
          }
        }
        if (updatedMap.size > 0) {
          setActiveSession((prev) =>
            prev
              ? {
                  ...prev,
                  runs: prev.runs.map((r) => updatedMap.get(r.id) ?? r),
                }
              : prev,
          );
        }
        if (latestBalance) {
          setBalance(latestBalance);
        }
      });
    }, 2500);

    return () => window.clearInterval(timer);
  }, [activeSession]);

  const ensureSession = useCallback(async (): Promise<FreestyleSessionView | null> => {
    if (activeSession) return activeSession;
    const res = await fetch('/api/freestyle/sessions', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale, settings: draftSettings }),
    });
    if (res.status === 401) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(`/${locale}/direct`)}`);
      return null;
    }
    const data = (await res.json()) as { ok?: boolean; session?: FreestyleSessionView; code?: string };
    if (!res.ok || !data.ok || !data.session) {
      setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
      return null;
    }
    setActiveSession(data.session);
    setSessions((prev) => [
      {
        id: data.session!.id,
        title: data.session!.title,
        locale: data.session!.locale,
        runCount: 0,
        lastThumbnailUrl: null,
        promotedFormatId: null,
        promotedPostId: null,
        updatedAt: data.session!.updatedAt,
        createdAt: data.session!.createdAt,
      },
      ...prev.filter((s) => s.id !== data.session!.id),
    ]);
    return data.session;
  }, [activeSession, copy.errors, draftSettings, locale]);

  async function patchSettings(patch: Partial<FreestyleSessionSettings>) {
    const next = { ...settings, ...patch };
    setDraftSettings(next);
    if (!activeSession) return;
    setActiveSession((prev) => (prev ? { ...prev, settings: next } : prev));
    await fetch(`/api/freestyle/sessions/${activeSession.id}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: patch }),
    }).catch(() => undefined);
  }

  async function createNewSession() {
    setErrorBanner(null);
    setStatusNotice(null);
    if (!signedIn) {
      setActiveSession(null);
      setComposerText('');
      return;
    }
    const res = await fetch('/api/freestyle/sessions', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale, settings: DEFAULT_FREESTYLE_SETTINGS }),
    });
    const data = (await res.json()) as { ok?: boolean; session?: FreestyleSessionView };
    if (res.ok && data.ok && data.session) {
      setActiveSession(data.session);
      setDraftSettings(data.session.settings);
      void loadBootstrap(data.session.id);
    }
  }

  async function selectSession(id: string) {
    setErrorBanner(null);
    setStatusNotice(null);
    await loadBootstrap(id);
  }

  async function handleFileUpload(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    if (!signedIn) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(`/${locale}/direct`)}`);
      return;
    }
    setUploadingAsset(true);
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      const session = await ensureSession();
      if (!session) return;

      for (const file of Array.from(fileList).slice(0, 6)) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('locale', locale);
        const res = await fetch(`/api/freestyle/sessions/${session.id}/assets`, {
          method: 'POST',
          credentials: 'same-origin',
          body: fd,
        });
        const data = (await res.json()) as { ok?: boolean; code?: string };
        if (!res.ok || !data.ok) {
          setErrorBanner(copy.errors[data.code ?? 'bad_file'] ?? copy.errors.unavailable ?? '');
          break;
        }
      }
      await loadBootstrap(session.id);
    } finally {
      setUploadingAsset(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleAttachSavedSelfie() {
    if (!signedIn) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(`/${locale}/direct`)}`);
      return;
    }
    setUploadingAsset(true);
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      const session = await ensureSession();
      if (!session) return;
      const res = await fetch(`/api/freestyle/sessions/${session.id}/assets`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useSavedSelfie: true }),
      });
      const data = (await res.json()) as { ok?: boolean; code?: string };
      if (!res.ok || !data.ok) {
        if (data.code === 'selfie_missing') {
          setStatusNotice(copy.attachSelfieMissing);
        } else {
          setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
        }
        return;
      }
      setStatusNotice(copy.attachSelfieAdded);
      await loadBootstrap(session.id);
    } finally {
      setUploadingAsset(false);
    }
  }

  async function handleUpdateAsset(assetId: string, patch: { role?: FreestyleAssetRole; rightsConfirmed?: boolean }) {
    if (!activeSession) return;
    const res = await fetch(`/api/freestyle/sessions/${activeSession.id}/assets`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId, ...patch }),
    });
    const data = (await res.json()) as { ok?: boolean };
    if (res.ok && data.ok) {
      await loadBootstrap(activeSession.id);
    }
  }

  async function handleDeleteAsset(assetId: string) {
    if (!activeSession) return;
    const res = await fetch(
      `/api/freestyle/sessions/${activeSession.id}/assets?assetId=${encodeURIComponent(assetId)}`,
      { method: 'DELETE', credentials: 'same-origin' },
    );
    if (res.ok) {
      await loadBootstrap(activeSession.id);
    }
  }

  async function handleSendChat() {
    const text = composerText.trim();
    if (!text || sendingChat) return;
    if (!signedIn) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(`/${locale}/direct`)}`);
      return;
    }
    setSendingChat(true);
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      const session = await ensureSession();
      if (!session) return;
      const res = await fetch(`/api/freestyle/sessions/${session.id}/chat`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, locale, settings: draftSettings }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        session?: FreestyleSessionView;
      };
      if (!res.ok || !data.ok || !data.session) {
        setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
        return;
      }
      setComposerText('');
      setActiveSession(data.session);
      setDraftSettings(data.session.settings);
    } finally {
      setSendingChat(false);
    }
  }

  async function handleGenerate(opts: {
    medium: 'image' | 'video';
    mode: 'single' | 'compare_two' | 'video' | 'finalize';
    prompt?: string;
    secondaryPrompt?: string;
    modelId?: string;
    secondaryModelId?: string;
    videoResolution?: '480p' | '720p' | '1080p';
    videoMode?: 'direct_reference' | 'blueprint' | 'image_to_video' | 'text_to_video';
    sourceRunId?: string;
  }) {
    if (!signedIn) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(`/${locale}/direct`)}`);
      return;
    }
    if (generating) return;
    setGenerating(true);
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      const session = await ensureSession();
      if (!session) return;
      const res = await fetch(`/api/freestyle/sessions/${session.id}/generate`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          medium: opts.medium,
          mode: opts.mode,
          prompt: opts.prompt ?? (composerText.trim() || undefined),
          secondaryPrompt: opts.secondaryPrompt,
          modelId:
            opts.modelId ??
            (settings.imageModelMode === 'manual' ? settings.selectedImageModel : undefined),
          secondaryModelId: opts.secondaryModelId,
          aspect: settings.aspect,
          imageResolution: settings.imageResolution,
          videoResolution: opts.videoResolution ?? settings.videoResolution,
          durationSeconds: settings.durationSeconds,
          videoMode: opts.videoMode ?? settings.videoMode,
          sourceRunId: opts.sourceRunId,
          rightsConfirmed: hasConfirmedVideoRights,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        balance?: FreestyleCreditBalanceView;
      };
      if (!res.ok || !data.ok) {
        if (data.code === 'insufficient_credits') {
          setErrorBanner(copy.errors.insufficient_credits ?? '');
          setTopupModalOpen(true);
        } else {
          setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
        }
        return;
      }
      if (data.balance) setBalance(data.balance);
      await loadBootstrap(session.id);
    } finally {
      setGenerating(false);
    }
  }

  async function handleSelectWinner(runId: string) {
    if (!activeSession) return;
    const res = await fetch(`/api/freestyle/runs/${runId}/poll`, {
      method: 'PATCH',
      credentials: 'same-origin',
    });
    if (res.ok) {
      await loadBootstrap(activeSession.id);
    }
  }

  async function handleUseImageForVideo(runId: string) {
    if (!activeSession) return;
    setErrorBanner(null);
    const res = await fetch(`/api/freestyle/sessions/${activeSession.id}/assets`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromRunId: runId, role: 'reference' }),
    });
    const data = (await res.json()) as { ok?: boolean; code?: string };
    if (!res.ok || !data.ok) {
      setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
      return;
    }
    await patchSettings({ medium: 'video', videoResolution: '480p' });
    setComposerText((prev) =>
      prev.trim()
        ? prev
        : locale === 'ko'
          ? '첨부한 이미지를 시작 장면으로 5초 480p 초안 영상을 만들어줘.'
          : 'Animate the attached image into a 5-second 480p draft video.',
    );
    await loadBootstrap(activeSession.id);
  }

  const assets = useMemo(() => activeSession?.assets ?? [], [activeSession]);
  const videoAssets = useMemo(() => assets.filter((a) => a.kind === 'video'), [assets]);
  const imageAssets = useMemo(() => assets.filter((a) => a.kind === 'image'), [assets]);
  const hasVideo = videoAssets.length > 0;
  const hasConfirmedVideoRights = videoAssets.every((v) => v.rightsConfirmed);

  // Live sidebar credit quotes
  const liveQuotes = useMemo(() => {
    const primary = settings.selectedImageModel;
    const secondary = secondaryImageModelFor(primary);
    const singleImage = quoteFreestyleImageCredits({
      modelId: primary,
      resolution: settings.imageResolution,
      references: imageAssets.length,
      aspect: settings.aspect,
    });
    const compare = quoteFreestyleCompareCredits(
      { modelId: primary, resolution: settings.imageResolution, references: imageAssets.length, aspect: settings.aspect },
      { modelId: secondary, resolution: settings.imageResolution, references: imageAssets.length, aspect: settings.aspect },
    ).totalCredits;
    const refSec = videoAssets[0]?.durationSeconds ?? settings.durationSeconds;
    const videoModeForQuote = hasVideo
      ? settings.videoMode === 'blueprint'
        ? 'blueprint'
        : 'direct_reference'
      : 'text_to_video';
    const videoDraft480 = quoteFreestyleVideoCredits({
      resolution: '480p',
      seconds: settings.durationSeconds,
      videoMode: videoModeForQuote,
      referenceVideoSeconds: refSec,
    });
    const videoSelected = quoteFreestyleVideoCredits({
      resolution: settings.videoResolution,
      seconds: settings.durationSeconds,
      videoMode: videoModeForQuote,
      referenceVideoSeconds: refSec,
    });
    return { singleImage, compare, videoDraft480, videoSelected };
  }, [hasVideo, imageAssets.length, settings, videoAssets]);

  // Group Compare-2 batches cleanly while keeping chronological order
  const runGroups = useMemo(() => {
    const runs = activeSession?.runs ?? [];
    const groups: Array<{ key: string; batchId: string | null; runs: FreestyleRunView[] }> = [];
    const seenBatch = new Map<string, number>();
    for (const run of runs) {
      if (run.batchId) {
        const idx = seenBatch.get(run.batchId);
        if (idx !== undefined) {
          groups[idx]!.runs.push(run);
          continue;
        }
        seenBatch.set(run.batchId, groups.length);
        groups.push({ key: run.batchId, batchId: run.batchId, runs: [run] });
      } else {
        groups.push({ key: run.id, batchId: null, runs: [run] });
      }
    }
    return groups;
  }, [activeSession?.runs]);

  const sampleSim = useMemo(
    () =>
      simulateMakerTemplateRevenue({
        medium: 'video',
        providerUsd: 0.35,
        royaltyKrw: 1000,
      }),
    [],
  );

  const settingsSidebarBody = (
    <div className="space-y-5">
      <div className="flex items-center justify-between lg:hidden">
        <h2 className="text-sm font-bold text-[#09090B]">{copy.settingsTitle}</h2>
        <button
          type="button"
          onClick={() => setMobileSettingsOpen(false)}
          className="rounded-full bg-[#F4F4F5] px-3 py-1.5 text-xs font-semibold text-[#09090B]"
        >
          {copy.settingsMobileClose}
        </button>
      </div>

      {/* Medium Switch */}
      <div>
        <div className="grid grid-cols-2 gap-1.5 rounded-[12px] bg-[#F4F4F5] p-1">
          {(['image', 'video'] as const).map((m) => (
            <button
              key={m}
              type="button"
              data-freestyle-medium={m}
              aria-pressed={settings.medium === m}
              onClick={() => void patchSettings({ medium: m })}
              className={[
                'min-h-10 rounded-[10px] px-3 text-xs font-semibold transition-colors duration-[160ms]',
                settings.medium === m
                  ? 'bg-[#09090B] text-white'
                  : 'text-[#52525B] hover:text-[#09090B]',
              ].join(' ')}
            >
              {m === 'image' ? copy.mediumImage : copy.mediumVideo}
            </button>
          ))}
        </div>
      </div>

      {/* Image Model & Options */}
      {settings.medium === 'image' ? (
        <div className="space-y-4">
          <div>
            <p className="text-xs font-semibold text-[#09090B]">{copy.imageModelModeLabel}</p>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                aria-pressed={settings.imageModelMode === 'auto'}
                onClick={() => void patchSettings({ imageModelMode: 'auto' })}
                className={[
                  'min-h-9 rounded-[10px] border px-2.5 text-xs font-semibold transition-colors duration-[160ms]',
                  settings.imageModelMode === 'auto'
                    ? 'border-[#09090B] bg-[#09090B] text-white'
                    : 'border-[#E4E4E7] bg-white text-[#09090B]',
                ].join(' ')}
              >
                {copy.imageModelAuto}
              </button>
              <button
                type="button"
                aria-pressed={settings.imageModelMode === 'manual'}
                onClick={() => void patchSettings({ imageModelMode: 'manual' })}
                className={[
                  'min-h-9 rounded-[10px] border px-2.5 text-xs font-semibold transition-colors duration-[160ms]',
                  settings.imageModelMode === 'manual'
                    ? 'border-[#09090B] bg-[#09090B] text-white'
                    : 'border-[#E4E4E7] bg-white text-[#09090B]',
                ].join(' ')}
              >
                {copy.imageModelManual}
              </button>
            </div>
          </div>

          <div className="space-y-1.5" role="radiogroup" aria-label={copy.imageModelModeLabel}>
            {FREESTYLE_IMAGE_MODEL_IDS.map((modelId: FreestyleImageModelId) => {
              const info = FREESTYLE_MODEL_EXPLANATIONS[modelId];
              const active = settings.selectedImageModel === modelId;
              return (
                <button
                  key={modelId}
                  type="button"
                  data-freestyle-model={modelId}
                  aria-pressed={active}
                  onClick={() =>
                    void patchSettings({ imageModelMode: 'manual', selectedImageModel: modelId })
                  }
                  className={[
                    'w-full rounded-[12px] border p-2.5 text-left transition-colors duration-[160ms]',
                    active
                      ? 'border-[#09090B] bg-[#F4F4F5]'
                      : 'border-[#E4E4E7] bg-white hover:border-[#09090B]/30',
                  ].join(' ')}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#09090B]">
                      {info?.label ?? modelId}
                    </span>
                    <span className="text-[11px] font-medium tabular-nums text-[#71717A]">
                      {quoteFreestyleImageCredits({
                        modelId,
                        resolution: settings.imageResolution,
                        references: imageAssets.length,
                        aspect: settings.aspect,
                      })}{' '}
                      cr
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-[#52525B]">
                    {locale === 'ko' ? info?.taglineKo : info?.taglineEn}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Compare 2 Toggle */}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-[12px] border border-[#E4E4E7] bg-white p-3">
            <input
              type="checkbox"
              data-freestyle-compare-toggle
              checked={settings.compareTwo}
              onChange={(e) => void patchSettings({ compareTwo: e.target.checked })}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#09090B]"
            />
            <div>
              <p className="text-xs font-semibold text-[#09090B]">{copy.compareTwoLabel}</p>
              <p className="mt-0.5 text-[11px] leading-snug text-[#52525B]">{copy.compareTwoDesc}</p>
            </div>
          </label>

          {/* Aspect & Image Resolution */}
          <div>
            <p className="text-xs font-semibold text-[#09090B]">{copy.imageAspectLabel}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {FREESTYLE_ASPECTS.map((aspect) => (
                <button
                  key={aspect}
                  type="button"
                  aria-pressed={settings.aspect === aspect}
                  onClick={() => void patchSettings({ aspect })}
                  className={[
                    'rounded-full border px-3 py-1 text-xs font-semibold tabular-nums transition-colors duration-[160ms]',
                    settings.aspect === aspect
                      ? 'border-[#09090B] bg-[#09090B] text-white'
                      : 'border-[#E4E4E7] bg-white text-[#09090B]',
                  ].join(' ')}
                >
                  {aspect}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-[#09090B]">{copy.imageResolutionLabel}</p>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              {FREESTYLE_IMAGE_RESOLUTIONS.map((res) => (
                <button
                  key={res}
                  type="button"
                  aria-pressed={settings.imageResolution === res}
                  onClick={() => void patchSettings({ imageResolution: res })}
                  className={[
                    'min-h-9 rounded-[10px] border text-xs font-semibold transition-colors duration-[160ms]',
                    settings.imageResolution === res
                      ? 'border-[#09090B] bg-[#09090B] text-white'
                      : 'border-[#E4E4E7] bg-white text-[#09090B]',
                  ].join(' ')}
                >
                  {res}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* Video Settings — Seedance 2.5 Fixed */
        <div className="space-y-4">
          <div className="rounded-[12px] border border-[#E4E4E7] bg-[#F4F4F5] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#09090B]">
                {freestyleModelLabel(FREESTYLE_VIDEO_MODEL_ID)}
              </span>
              <span className="rounded-full bg-[#09090B] px-2 py-0.5 text-[10px] font-semibold text-white">
                {copy.videoDraftBadge}
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[#52525B]">
              {copy.videoEngineFixedNote}
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold text-[#09090B]">{copy.videoResolutionLabel}</p>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {FREESTYLE_VIDEO_RESOLUTIONS.map((res) => (
                <button
                  key={res}
                  type="button"
                  data-freestyle-video-res={res}
                  aria-pressed={settings.videoResolution === res}
                  onClick={() => void patchSettings({ videoResolution: res })}
                  className={[
                    'min-h-9 rounded-[10px] border text-xs font-semibold transition-colors duration-[160ms]',
                    settings.videoResolution === res
                      ? 'border-[#09090B] bg-[#09090B] text-white'
                      : 'border-[#E4E4E7] bg-white text-[#09090B]',
                  ].join(' ')}
                >
                  {res === '480p' ? '480p Draft' : res}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-snug text-[#71717A]">
              {copy.videoDraftNotice}
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold text-[#09090B]">{copy.videoDurationLabel}</p>
            <div className="mt-1.5 grid grid-cols-4 gap-1.5">
              {VIDEO_DURATIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  aria-pressed={settings.durationSeconds === sec}
                  onClick={() => void patchSettings({ durationSeconds: sec })}
                  className={[
                    'min-h-9 rounded-[10px] border text-xs font-semibold tabular-nums transition-colors duration-[160ms]',
                    settings.durationSeconds === sec
                      ? 'border-[#09090B] bg-[#09090B] text-white'
                      : 'border-[#E4E4E7] bg-white text-[#09090B]',
                  ].join(' ')}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-[#09090B]">{copy.imageAspectLabel}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {FREESTYLE_ASPECTS.map((aspect) => (
                <button
                  key={aspect}
                  type="button"
                  aria-pressed={settings.aspect === aspect}
                  onClick={() => void patchSettings({ aspect })}
                  className={[
                    'rounded-full border px-3 py-1 text-xs font-semibold tabular-nums transition-colors duration-[160ms]',
                    settings.aspect === aspect
                      ? 'border-[#09090B] bg-[#09090B] text-white'
                      : 'border-[#E4E4E7] bg-white text-[#09090B]',
                  ].join(' ')}
                >
                  {aspect}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-[#09090B]">{copy.videoModeLabel}</p>
            <div className="mt-1.5 space-y-2">
              {(
                [
                  {
                    id: 'direct_reference' as const,
                    title: copy.videoModeDirectTitle,
                    desc: copy.videoModeDirectDesc,
                  },
                  {
                    id: 'blueprint' as const,
                    title: copy.videoModeBlueprintTitle,
                    desc: copy.videoModeBlueprintDesc,
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-freestyle-video-mode={opt.id}
                  aria-pressed={settings.videoMode === opt.id}
                  onClick={() => void patchSettings({ videoMode: opt.id })}
                  className={[
                    'w-full rounded-[12px] border p-2.5 text-left transition-colors duration-[160ms]',
                    settings.videoMode === opt.id
                      ? 'border-[#09090B] bg-[#F4F4F5]'
                      : 'border-[#E4E4E7] bg-white hover:border-[#09090B]/30',
                  ].join(' ')}
                >
                  <p className="text-xs font-bold text-[#09090B]">{opt.title}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-[#52525B]">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Credit Balance & 3-Tier Top-Up Card */}
      <div
        data-freestyle-credits-card
        className="rounded-[14px] border border-[#E4E4E7] bg-[#F4F4F5] p-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#09090B]">{copy.creditsBadgeLabel}</span>
          {creditPacksOpen && (
            <button
              type="button"
              data-freestyle-open-topup
              onClick={() => {
                setTopupInitialPack('pack_3k');
                setTopupModalOpen(true);
              }}
              className="rounded-full bg-[#09090B] px-3 py-1 text-[11px] font-semibold text-white hover:opacity-85"
            >
              {copy.creditsTopupCta}
            </button>
          )}
        </div>

        {signedIn && balance ? (
          <div className="mt-2.5 space-y-1 text-xs tabular-nums text-[#09090B]">
            <div className="flex justify-between">
              <span className="text-[#52525B]">{copy.subscriptionCreditsLabel}</span>
              <span className="font-semibold">
                {balance.subscriptionAvailable.toLocaleString(numLocale)} cr
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#52525B]">{copy.packCreditsLabel}</span>
              <span className="font-semibold">
                {balance.packAvailable.toLocaleString(numLocale)} cr
              </span>
            </div>
            {balance.subscriptionPlanId === 'starter' && (
              <p className="pt-1 text-[11px] leading-snug text-[#71717A]">
                {copy.starterVideoNotice}
              </p>
            )}
          </div>
        ) : (
          <p className="mt-1.5 text-[11px] leading-snug text-[#52525B]">
            {copy.deductionOrderNote}
          </p>
        )}

        {creditPacksOpen && (
          <div className="mt-3 grid grid-cols-2 gap-1.5">
            {FREESTYLE_CREDIT_PACKS.map((pack) => (
              <button
                key={pack.id}
                type="button"
                data-freestyle-pack-chip={pack.id}
                onClick={() => {
                  setTopupInitialPack(pack.id);
                  setTopupModalOpen(true);
                }}
                className="rounded-[10px] border border-[#E4E4E7] bg-white px-2 py-2 text-center transition-colors duration-[160ms] hover:border-[#09090B]/40"
              >
                <span className="block text-[11px] font-bold tabular-nums text-[#09090B]">
                  {formatKrw(pack.amountKrw, locale)}
                </span>
                <span className="block text-[10px] font-medium tabular-nums text-[#52525B]">
                  {pack.credits.toLocaleString(numLocale)} cr
                </span>
              </button>
            ))}
          </div>
        )}

        <p className="mt-2.5 text-[10px] leading-relaxed text-[#71717A]">
          {copy.deductionOrderNote}
        </p>
      </div>
    </div>
  );

  return (
    <div data-freestyle-studio className="space-y-6">
      {topupBanner === 'success' && (
        <div
          role="status"
          data-freestyle-topup-success
          className="flex items-center justify-between gap-3 rounded-[14px] border border-[#09090B]/15 bg-[#F4F4F5] px-4 py-3 text-sm font-medium text-[#09090B]"
        >
          <span>{copy.topupSuccessBanner}</span>
          <button
            type="button"
            onClick={() => setTopupBanner(null)}
            className="text-xs font-semibold underline"
          >
            {copy.closeLabel}
          </button>
        </div>
      )}

      {!signedIn && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#E4E4E7] bg-[#F4F4F5] px-4 py-3">
          <p className="text-sm text-[#09090B]">{copy.signInBanner}</p>
          <a
            href={`/auth/signin?next=${encodeURIComponent(`/${locale}/direct`)}`}
            className="inline-flex min-h-9 items-center rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white hover:opacity-85"
          >
            {copy.signInCta}
          </a>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* Main Chat-First Canvas */}
        <div className="flex min-w-0 flex-col rounded-[20px] border border-[#E4E4E7] bg-white">
          {/* Session Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] px-4 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void createNewSession()}
                className="inline-flex min-h-9 shrink-0 items-center rounded-full bg-[#09090B] px-3.5 text-xs font-semibold text-white hover:opacity-85"
              >
                + {copy.sessionNew}
              </button>
              {sessions.length > 0 && (
                <select
                  aria-label={copy.sessionListLabel}
                  value={activeSession?.id ?? ''}
                  onChange={(e) => {
                    if (e.target.value) void selectSession(e.target.value);
                  }}
                  className="max-w-[200px] truncate rounded-full border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B]"
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title || copy.sessionUntitled}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-2">
              {signedIn && balance && (
                <button
                  type="button"
                  onClick={() => {
                    if (creditPacksOpen) setTopupModalOpen(true);
                  }}
                  className="inline-flex min-h-9 items-center rounded-full border border-[#E4E4E7] bg-[#F4F4F5] px-3 text-xs font-semibold tabular-nums text-[#09090B]"
                >
                  {(settings.medium === 'video'
                    ? balance.totalAvailableForVideo
                    : balance.totalAvailableForImage
                  ).toLocaleString(numLocale)}{' '}
                  cr +
                </button>
              )}
              <button
                type="button"
                onClick={() => setMobileSettingsOpen(true)}
                className="inline-flex min-h-9 items-center rounded-full border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#09090B] lg:hidden"
              >
                {copy.settingsMobileOpen}
              </button>
            </div>
          </div>

          {/* Empty State OR Active Thread */}
          <div className="min-h-[380px] space-y-6 p-4 sm:p-6">
            {(!activeSession || (activeSession.messages.length === 0 && activeSession.runs.length === 0)) && (
              <div className="space-y-6">
                {/* 80% Template Promotion Appeal + Optional Showcase Strip */}
                <div className="grid items-center gap-5 rounded-[16px] bg-[#F4F4F5] p-5 sm:grid-cols-[1fr_auto]">
                  <div className="min-w-0 space-y-2.5">
                    <span className="inline-flex items-center rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#09090B]">
                      {copy.emptyHeroBadge}
                    </span>
                    <h2 className="text-xl font-bold tracking-tight text-[#09090B]">
                      {copy.emptyHeroTitle}
                    </h2>
                    <p className="text-sm leading-relaxed text-[#52525B]">{copy.emptyHeroBody}</p>
                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      <a
                        href={creatorWorkspaceHref}
                        className="text-xs font-semibold text-[#09090B] underline underline-offset-4 hover:opacity-75"
                      >
                        {copy.emptyDirectUploadCta}
                      </a>
                      <a
                        href={videoCatalogHref}
                        className="text-xs font-medium text-[#52525B] underline underline-offset-4 hover:text-[#09090B]"
                      >
                        {copy.emptyVideoCatalogCta}
                      </a>
                    </div>
                    <details className="pt-1 text-xs text-[#52525B]">
                      <summary className="cursor-pointer font-semibold text-[#09090B]">
                        {copy.emptyEarningsToggle}
                      </summary>
                      <p className="mt-2 leading-relaxed">
                        {locale === 'ko'
                          ? `예시 기준(+1,000원 설정 시): 1회 제작당 예상 수익 ${sampleSim.perMake.creator.toLocaleString('ko-KR')}원 · 100회 제작 시 ${(sampleSim.perMake.creator * 100).toLocaleString('ko-KR')}원 정산`
                          : `Sample (+1,000 KRW bonus): ${sampleSim.perMake.creator.toLocaleString('en-US')} KRW per make · ${(sampleSim.perMake.creator * 100).toLocaleString('en-US')} KRW at 100 makes`}
                      </p>
                    </details>
                  </div>

                  {showcaseMedia && (
                    <figure
                      data-direct-hero-media
                      className="mx-auto w-32 shrink-0 sm:w-36"
                    >
                      <div
                        className="overflow-hidden rounded-[12px] bg-white"
                        style={{ aspectRatio: showcaseMedia.aspectCss }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- public catalogue poster */}
                        <img
                          src={showcaseMedia.posterSrc}
                          alt={showcaseMedia.title}
                          loading="eager"
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <figcaption className="mt-1.5 truncate text-center text-[11px] text-[#71717A]">
                        {showcaseMedia.title}
                      </figcaption>
                    </figure>
                  )}
                </div>

                {/* Clickable Starters */}
                <div>
                  <p className="text-xs font-semibold text-[#71717A]">{copy.starterTitle}</p>
                  <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
                    {copy.starters.map((starter) => (
                      <button
                        key={starter.id}
                        type="button"
                        onClick={() => {
                          setComposerText(starter.prompt);
                          void patchSettings({
                            medium: starter.medium,
                            compareTwo: starter.compareTwo,
                          });
                        }}
                        className="rounded-[14px] border border-[#E4E4E7] bg-white p-3.5 text-left transition-colors duration-[160ms] hover:border-[#09090B]/35 hover:bg-[#F4F4F5]"
                      >
                        <span className="block text-[11px] font-semibold text-[#71717A]">
                          {starter.badge}
                        </span>
                        <span className="mt-1 block text-xs font-bold leading-snug text-[#09090B]">
                          {starter.label}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Chat Messages */}
            {activeSession?.messages.map((msg) => (
              <div
                key={msg.id}
                className={[
                  'flex flex-col gap-2',
                  msg.role === 'user' ? 'items-end' : 'items-start',
                ].join(' ')}
              >
                <div
                  className={[
                    'max-w-[90%] rounded-[16px] px-4 py-3 text-sm leading-relaxed sm:max-w-[82%]',
                    msg.role === 'user'
                      ? 'bg-[#09090B] text-white'
                      : 'border border-[#E4E4E7] bg-[#F4F4F5] text-[#09090B]',
                  ].join(' ')}
                >
                  <p className="whitespace-pre-line">{msg.content}</p>

                  {msg.role === 'assistant' && msg.directorPlan && (
                    <div className="mt-3 space-y-3 border-t border-[#E4E4E7] pt-3">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                        <span className="rounded-full bg-white px-2.5 py-1 text-[#09090B]">
                          {freestyleModelLabel(msg.directorPlan.recommendedImageModel)}
                        </span>
                        {msg.directorPlan.suggestCompareTwo && (
                          <span className="rounded-full bg-white px-2.5 py-1 text-[#52525B]">
                            vs {freestyleModelLabel(msg.directorPlan.secondaryImageModel)}
                          </span>
                        )}
                        <span className="rounded-full bg-white px-2.5 py-1 text-[#52525B]">
                          {freestyleModelLabel(FREESTYLE_VIDEO_MODEL_ID)} ·{' '}
                          {msg.directorPlan.suggestedVideoResolution}
                        </span>
                      </div>

                      <details className="text-xs text-[#52525B]">
                        <summary className="cursor-pointer font-semibold text-[#09090B]">
                          {copy.promptDisclosureLabel}
                        </summary>
                        <div className="mt-2 space-y-2 rounded-[10px] bg-white p-3 text-[11px] leading-relaxed text-[#09090B]">
                          <p>{msg.directorPlan.compiledImagePrompts.primary}</p>
                          {msg.directorPlan.compiledVideoPrompt && (
                            <p className="border-t border-[#E4E4E7] pt-2">
                              {msg.directorPlan.compiledVideoPrompt}
                            </p>
                          )}
                        </div>
                      </details>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={generating}
                          onClick={() =>
                            void handleGenerate({
                              medium: 'image',
                              mode: 'single',
                              modelId: msg.directorPlan!.recommendedImageModel,
                              prompt: msg.directorPlan!.compiledImagePrompts.primary,
                            })
                          }
                          className="inline-flex min-h-9 items-center rounded-full bg-[#09090B] px-3.5 text-xs font-semibold text-white hover:opacity-85 disabled:opacity-45"
                        >
                          {copy.generateSingleCta} (
                          {freestyleModelLabel(msg.directorPlan.recommendedImageModel)} ·{' '}
                          {msg.directorPlan.quotes?.imageSingleCredits ?? liveQuotes.singleImage} cr)
                        </button>
                        <button
                          type="button"
                          disabled={generating}
                          onClick={() =>
                            void handleGenerate({
                              medium: 'image',
                              mode: 'compare_two',
                              modelId: msg.directorPlan!.recommendedImageModel,
                              secondaryModelId: msg.directorPlan!.secondaryImageModel,
                              prompt: msg.directorPlan!.compiledImagePrompts.primary,
                              secondaryPrompt: msg.directorPlan!.compiledImagePrompts.secondary,
                            })
                          }
                          className="inline-flex min-h-9 items-center rounded-full border border-[#09090B] bg-white px-3.5 text-xs font-semibold text-[#09090B] hover:bg-[#F4F4F5] disabled:opacity-45"
                        >
                          {copy.generateCompareCta} (
                          {msg.directorPlan.quotes?.imageCompareCredits ?? liveQuotes.compare} cr)
                        </button>
                        <button
                          type="button"
                          disabled={generating}
                          onClick={() =>
                            void handleGenerate({
                              medium: 'video',
                              mode: 'video',
                              videoResolution: '480p',
                              prompt: msg.directorPlan!.compiledVideoPrompt,
                              videoMode:
                                msg.directorPlan!.recommendedVideoMode === 'blueprint'
                                  ? 'blueprint'
                                  : msg.directorPlan!.recommendedVideoMode === 'direct_reference'
                                    ? 'direct_reference'
                                    : settings.videoMode,
                            })
                          }
                          className="inline-flex min-h-9 items-center rounded-full border border-[#E4E4E7] bg-white px-3.5 text-xs font-semibold text-[#09090B] hover:border-[#09090B]/40 disabled:opacity-45"
                        >
                          {copy.generateVideoCta} 480p Draft (
                          {msg.directorPlan.quotes?.videoDraft480Credits ?? liveQuotes.videoDraft480} cr)
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {/* Generated Result Groups */}
            {runGroups.map((group) => (
              <div
                key={group.key}
                data-freestyle-run-group={group.batchId ? 'compare' : 'single'}
                className={
                  group.runs.length > 1
                    ? 'grid grid-cols-1 gap-4 sm:grid-cols-2'
                    : 'grid grid-cols-1'
                }
              >
                {group.runs.map((run) => (
                  <div
                    key={run.id}
                    data-freestyle-run={run.id}
                    className={[
                      'rounded-[16px] border bg-white p-4',
                      run.selected ? 'border-[#09090B]' : 'border-[#E4E4E7]',
                    ].join(' ')}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[#F4F4F5] px-2.5 py-1 font-bold text-[#09090B]">
                          {run.modelLabel}
                        </span>
                        <span className="rounded-full bg-[#F4F4F5] px-2 py-0.5 font-medium text-[#52525B]">
                          {run.aspect} · {run.resolution}
                          {run.durationSeconds ? ` · ${run.durationSeconds}s` : ''}
                        </span>
                        {run.videoMode === 'direct_reference' && (
                          <span className="rounded-full bg-[#F4F4F5] px-2 py-0.5 text-[11px] text-[#52525B]">
                            {locale === 'ko' ? '직접 참조' : 'Direct Ref'}
                          </span>
                        )}
                        {run.videoMode === 'blueprint' && (
                          <span className="rounded-full bg-[#F4F4F5] px-2 py-0.5 text-[11px] text-[#52525B]">
                            {locale === 'ko' ? '블루프린트' : 'Blueprint'}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-[#71717A]">
                        {run.status === 'succeeded'
                          ? `${copy.runStatusSucceeded} · ${run.estimatedCredits} cr`
                          : run.status === 'failed'
                            ? copy.runStatusFailed
                            : copy.runStatusPending}
                      </span>
                    </div>

                    {run.status === 'succeeded' && run.outputUrl && (
                      <div className="mt-3 overflow-hidden rounded-[12px] bg-[#F4F4F5]">
                        {run.medium === 'video' ? (
                          <video
                            src={run.outputUrl}
                            controls
                            playsInline
                            className="max-h-[420px] w-full object-contain"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element -- authenticated user output
                          <img
                            src={run.outputUrl}
                            alt={run.modelLabel}
                            className="max-h-[420px] w-full object-contain"
                          />
                        )}
                      </div>
                    )}

                    {run.status === 'failed' && (
                      <p className="mt-3 rounded-[10px] bg-[#F4F4F5] p-3 text-xs text-[#52525B]">
                        {copy.errors[run.errorCode ?? 'unavailable'] ?? copy.errors.unavailable}
                      </p>
                    )}

                    {run.status === 'succeeded' && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {group.runs.length > 1 && (
                          <button
                            type="button"
                            onClick={() => void handleSelectWinner(run.id)}
                            className={[
                              'inline-flex min-h-8 items-center rounded-full px-3 text-xs font-semibold',
                              run.selected
                                ? 'bg-[#09090B] text-white'
                                : 'border border-[#E4E4E7] bg-white text-[#09090B]',
                            ].join(' ')}
                          >
                            {run.selected ? copy.runActionSelected : copy.runActionSelect}
                          </button>
                        )}
                        {run.medium === 'image' && (
                          <button
                            type="button"
                            onClick={() => void handleUseImageForVideo(run.id)}
                            className="inline-flex min-h-8 items-center rounded-full border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#09090B] hover:border-[#09090B]/40"
                          >
                            {copy.runActionToVideo}
                          </button>
                        )}
                        {run.canFinalize1080 && (
                          <button
                            type="button"
                            disabled={generating}
                            onClick={() =>
                              void handleGenerate({
                                medium: 'video',
                                mode: 'finalize',
                                sourceRunId: run.id,
                              })
                            }
                            className="inline-flex min-h-8 items-center rounded-full bg-[#09090B] px-3 text-xs font-semibold text-white hover:opacity-85 disabled:opacity-45"
                          >
                            {copy.runActionFinalize1080} ({run.finalizeCredits} cr)
                          </button>
                        )}
                        {run.medium === 'video' && run.resolution === '480p' && (
                          <button
                            type="button"
                            disabled={generating}
                            onClick={() =>
                              void handleGenerate({
                                medium: 'video',
                                mode: 'video',
                                videoResolution: '720p',
                                prompt: run.compiledPrompt,
                                videoMode:
                                  run.videoMode === 'blueprint' ||
                                  run.videoMode === 'direct_reference' ||
                                  run.videoMode === 'image_to_video' ||
                                  run.videoMode === 'text_to_video'
                                    ? run.videoMode
                                    : 'text_to_video',
                              })
                            }
                            className="inline-flex min-h-8 items-center rounded-full border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#09090B]"
                          >
                            {copy.runActionRemake720}
                          </button>
                        )}
                        <button
                          type="button"
                          data-freestyle-promote-trigger
                          onClick={() => setPromoteState({ mode: 'template', run })}
                          className="inline-flex min-h-8 items-center rounded-full border border-[#09090B] bg-white px-3 text-xs font-semibold text-[#09090B] hover:bg-[#F4F4F5]"
                        >
                          {copy.runActionPromote}
                        </button>
                        <button
                          type="button"
                          data-freestyle-blog-trigger
                          onClick={() => setPromoteState({ mode: 'blog', run })}
                          className="inline-flex min-h-8 items-center rounded-full border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#09090B] hover:border-[#09090B]/40"
                        >
                          {copy.runActionBlog}
                        </button>
                        {run.outputUrl && (
                          <a
                            href={
                              run.outputUrl.startsWith('/api/freestyle/media/')
                                ? `${run.outputUrl}${run.outputUrl.includes('?') ? '&' : '?'}download=1`
                                : run.outputUrl
                            }
                            download
                            target={run.outputUrl.startsWith('/api/freestyle/media/') ? undefined : '_blank'}
                            rel={run.outputUrl.startsWith('/api/freestyle/media/') ? undefined : 'noreferrer'}
                            className="inline-flex min-h-8 items-center rounded-full bg-[#F4F4F5] px-3 text-xs font-medium text-[#52525B] hover:text-[#09090B]"
                          >
                            {copy.runActionDownload}
                          </a>
                        )}
                      </div>
                    )}

                    {run.canFinalize1080 && run.draftExpiresAt && (
                      <p className="mt-2 text-[11px] text-[#71717A]">
                        {copy.draftExpiresNote}{' '}
                        {new Date(run.draftExpiresAt).toLocaleDateString(numLocale)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>

          {/* Composer & Attachment Tray */}
          <div className="border-t border-[#E4E4E7] bg-[#F4F4F5]/60 p-4 sm:p-5">
            {assets.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2">
                {assets.map((asset) => (
                  <div
                    key={asset.id}
                    data-freestyle-asset={asset.id}
                    className="flex items-center gap-2 rounded-[12px] border border-[#E4E4E7] bg-white p-1.5 pr-2 text-xs"
                  >
                    {asset.kind === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element -- owner session asset thumbnail
                      <img
                        src={asset.url}
                        alt={asset.filename}
                        className="h-9 w-9 shrink-0 rounded-[8px] object-cover"
                      />
                    ) : (
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[#F4F4F5] text-[10px] font-bold uppercase text-[#09090B]">
                        {asset.kind}
                      </span>
                    )}
                    <div className="min-w-0 max-w-[160px]">
                      <p className="truncate text-[11px] font-semibold text-[#09090B]">
                        {asset.filename}
                      </p>
                      {asset.kind === 'image' ? (
                        <select
                          value={asset.role}
                          onChange={(e) =>
                            void handleUpdateAsset(asset.id, {
                              role: e.target.value as FreestyleAssetRole,
                            })
                          }
                          className="mt-0.5 rounded bg-[#F4F4F5] px-1 py-0.5 text-[10px] font-medium text-[#52525B]"
                        >
                          {(['person', 'outfit', 'backdrop', 'prop', 'reference'] as const).map(
                            (r) => (
                              <option key={r} value={r}>
                                {copy.roleLabels[r]}
                              </option>
                            ),
                          )}
                        </select>
                      ) : (
                        <span className="block truncate text-[10px] text-[#71717A]">
                          {copy.roleLabels[asset.role]}
                          {asset.durationSeconds ? ` · ${asset.durationSeconds}s` : ''}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteAsset(asset.id)}
                      aria-label={copy.closeLabel}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#09090B]"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            {hasVideo && settings.videoMode === 'direct_reference' && (
              <div className="mb-3 rounded-[12px] border border-[#E4E4E7] bg-white p-3">
                <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#09090B]">
                  <input
                    type="checkbox"
                    checked={hasConfirmedVideoRights}
                    onChange={(e) => {
                      if (e.target.checked) {
                        for (const v of videoAssets) {
                          if (!v.rightsConfirmed) {
                            void handleUpdateAsset(v.id, { rightsConfirmed: true });
                          }
                        }
                      }
                    }}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#09090B]"
                  />
                  <span>{copy.rightsLabel}</span>
                </label>
                {!hasConfirmedVideoRights && (
                  <p className="mt-1 text-[11px] text-[#71717A]">{copy.rightsRequiredNotice}</p>
                )}
              </div>
            )}

            {statusNotice && (
              <p role="status" className="mb-2.5 text-xs font-medium text-[#09090B]">
                {statusNotice}
              </p>
            )}
            {errorBanner && (
              <p role="alert" className="mb-2.5 text-xs font-medium text-[#B91C1C]">
                {errorBanner}
              </p>
            )}

            <div className="rounded-[14px] border border-[#E4E4E7] bg-white p-3">
              <textarea
                rows={3}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void handleSendChat();
                  }
                }}
                placeholder={copy.composerPlaceholder}
                className="w-full resize-none bg-transparent text-sm text-[#09090B] placeholder:text-[#71717A] focus:outline-none"
              />
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#E4E4E7] pt-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={IMAGE_ACCEPT}
                    onChange={(e) => void handleFileUpload(e.target.files)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingAsset}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-9 items-center rounded-full border border-[#E4E4E7] bg-[#F4F4F5] px-3 text-xs font-medium text-[#09090B] hover:border-[#09090B]/30 disabled:opacity-50"
                  >
                    + {copy.attachLabel}
                  </button>
                  <button
                    type="button"
                    disabled={uploadingAsset}
                    onClick={() => void handleAttachSavedSelfie()}
                    className="inline-flex min-h-9 items-center rounded-full border border-[#E4E4E7] bg-white px-3 text-xs font-medium text-[#09090B] hover:border-[#09090B]/30 disabled:opacity-50"
                  >
                    {copy.attachSelfieLabel}
                    {signedIn && !hasSavedSelfie ? ' ↗' : ''}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={generating}
                    onClick={() =>
                      void handleGenerate(
                        settings.medium === 'video'
                          ? { medium: 'video', mode: 'video' }
                          : {
                              medium: 'image',
                              mode: settings.compareTwo ? 'compare_two' : 'single',
                            },
                      )
                    }
                    className="inline-flex min-h-10 items-center rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white hover:opacity-85 disabled:opacity-45"
                  >
                    {generating
                      ? copy.generatingLabel
                      : settings.medium === 'video'
                        ? `${copy.generateVideoCta} (${liveQuotes.videoSelected} cr)`
                        : settings.compareTwo
                          ? `${copy.generateCompareCta} (${liveQuotes.compare} cr)`
                          : `${copy.generateSingleCta} (${liveQuotes.singleImage} cr)`}
                  </button>
                  <button
                    type="button"
                    data-freestyle-send-chat
                    disabled={sendingChat || !composerText.trim()}
                    onClick={() => void handleSendChat()}
                    className="inline-flex min-h-10 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F] disabled:opacity-45"
                  >
                    {sendingChat ? copy.sendingLabel : copy.sendChatCta}
                  </button>
                </div>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-[#71717A]">{copy.attachHints}</p>
          </div>
        </div>

        {/* Desktop Sidebar */}
        <aside className="hidden rounded-[20px] border border-[#E4E4E7] bg-white p-5 lg:block">
          <h2 className="mb-4 text-sm font-bold text-[#09090B]">{copy.settingsTitle}</h2>
          {settingsSidebarBody}
        </aside>
      </div>

      {/* Mobile Settings Drawer */}
      {mobileSettingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-40 flex items-end bg-[#09090B]/45 lg:hidden"
        >
          <div className="max-h-[85vh] w-full overflow-y-auto rounded-t-[20px] border-t border-[#E4E4E7] bg-white p-5">
            {settingsSidebarBody}
          </div>
        </div>
      )}

      {/* Top-Up Credit Pack Modal */}
      <CreditPackModal
        open={topupModalOpen}
        locale={locale}
        signedIn={signedIn}
        sessionId={activeSession?.id ?? null}
        initialPackId={topupInitialPack}
        onClose={() => setTopupModalOpen(false)}
      />

      {/* Promote / Blog Draft Modal */}
      {activeSession && promoteState && (
        <PromoteModal
          key={`${promoteState.mode}-${promoteState.run.id}`}
          mode={promoteState.mode}
          locale={locale}
          sessionId={activeSession.id}
          sessionTitle={activeSession.title}
          run={promoteState.run}
          assets={assets}
          publishedTemplates={publishedTemplates}
          onClose={() => setPromoteState(null)}
        />
      )}
    </div>
  );
}
