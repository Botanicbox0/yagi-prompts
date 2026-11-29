'use client';
/**
 * Sound Studio music composer v2 (CONTRACT-v2 §A):
 *  - TopBar: `간단히 | 직접 쓰기` (`data-sound-v2-mode`) + model menu (`Suno v6`, `Suno v6 Wild`, `MiniMax Music 3.0`).
 *  - Attach row hidden in B4 (`SOUND_ATTACHMENTS_OPEN = false`).
 *  - Simple mode: one description textarea + `보컬 없이` switch + sentence length readout (`parseRequestedSeconds`)
 *    + `>75s` cap notice on MiniMax + paid create button.
 *  - Advanced mode: Lyrics card, Styles card, collapsed More options card, optional Title field, bottom bar.
 *  - Credits come strictly from `musicQuoteForModel` + `creditsOf` (zero client price tables).
 */
import { useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import {
  SOUND_VOICE_ATTACHMENT_ENABLED,
  type MusicAttachmentItem,
  type SoundReadingPurpose,
  type SoundReadingView,
} from '@/lib/brand-studio/contracts';
import { creditsOf, formatCredits } from '@/lib/brand-studio/credits';
import { musicEngineOfModel, type MusicModelId } from '@/lib/brand-studio/sound/engine';
import type { SoundTrackView } from '@/lib/brand-studio/sound/library';
import { defaultStructure, LYRICS_LIMITS, ownLyrics } from '@/lib/brand-studio/sound/lyrics';
import { MUSIC_LIMITS, musicQuoteForModel } from '@/lib/brand-studio/sound/music-limits';
import { namedArtist } from '@/lib/brand-studio/sound/names';
import { parseRequestedSeconds } from '@/lib/brand-studio/sound/requested-seconds';
import { interpolate } from '@/lib/i18n/format';
import type { StudioSoundCopy } from '@/messages/studio-sound';
import type { StudioSoundV2Copy } from '@/messages/studio-sound-v2';
import { StudioIcon } from '../../icons';
import type { ComposerDesign, LyricsDraftRequest } from '../composer';
import type { LyricsVideo } from '../lyrics-kit';
import { AttachRow, type AttachedInspoChip, type AttachedReferenceChip } from './attach-row';
import v2s from './composer-v2.module.css';
import { LyricsCard } from './lyrics-card';
import { isMusicModelId, readStoredSoundModel, SoundModelMenu, writeStoredSoundModel } from './model-menu';
import { MoreOptionsCard, type MinimaxLengthMode, type SunoLengthChoice } from './more-options-card';
import { StylesCard } from './styles-card';

/** Flipped to true in B5 for the reference audio, voice, and inspo attach row. */
export const SOUND_ATTACHMENTS_OPEN = true;

export type ComposerV2Mode = 'simple' | 'advanced';

const SIMPLE_EXAMPLES = ['skincare', 'fashion', 'shortform', 'launch'] as const;
const MINIMAX_DEFAULT_DURATION = 60;

export interface ComposerV2Handle {
  fill(settings: {
    model?: string;
    composerMode?: 'simple' | 'advanced';
    prompt: string;
    vocal: boolean;
    lyrics?: string | null;
    careful?: boolean;
    targetSeconds?: number | null;
    durationSeconds?: number | null;
    title?: string | null;
  }): void;
  redesign(settings: {
    model?: string;
    composerMode?: 'simple' | 'advanced';
    prompt: string;
    vocal: boolean;
    lyrics?: string | null;
    careful?: boolean;
    targetSeconds?: number | null;
    durationSeconds?: number | null;
    title?: string | null;
  }): void;
}

export interface ComposerV2StateInput {
  model: MusicModelId;
  composerMode: ComposerV2Mode;
  prompt: string;
  vocal: boolean;
  lyrics: string;
  title: string;
  careful: boolean;
  architect: boolean;
  sunoLength: SunoLengthChoice;
  minimaxLengthMode: MinimaxLengthMode;
  minimaxDuration: number;
  videoAssetId?: string;
  lyricsBy?: { flow: 'topic' | 'polish'; model: string };
  bpm?: number;
  designed?: { style: string; title?: string };
  attachments?: MusicAttachmentItem[];
}

export function soundMusicV2CreateInput(
  input: ComposerV2StateInput,
  opts: { organizationId: string; locale: 'ko' | 'en'; requestId: string; brandProjectId?: string | null; maxMode: boolean },
) {
  const isMinimax = input.model === 'minimax-music-3';
  const isSimple = input.composerMode === 'simple';
  const prompt = input.prompt.trim();
  const hasLyrics = !isSimple && input.vocal && Boolean(input.lyrics.trim());
  const effectiveCareful = !isSimple && !isMinimax && opts.maxMode && input.careful;
  const sunoTarget =
    !isSimple && !isMinimax && typeof input.sunoLength === 'number' ? input.sunoLength : undefined;
  const videoId =
    !isSimple && ((isMinimax && input.minimaxLengthMode === 'video') || (!isMinimax && input.sunoLength === 'video'))
      ? input.videoAssetId
      : undefined;
  const explicitTitle = !isSimple ? input.title.trim() : '';

  return {
    kind: 'music' as const,
    organizationId: opts.organizationId,
    requestId: opts.requestId,
    model: input.model,
    composerMode: input.composerMode,
    prompt,
    vocal: input.vocal,
    language: opts.locale,
    architect: isSimple ? true : input.architect,
    ...(opts.brandProjectId ? { brandProjectId: opts.brandProjectId } : {}),
    ...(explicitTitle ? { title: explicitTitle } : {}),
    ...(hasLyrics
      ? {
          // Customer's own lyrics are sent byte-identical; only non-empty check gates inclusion.
          lyrics: input.lyrics,
          ...(input.lyricsBy ? { lyricsBy: input.lyricsBy } : {}),
          ...(input.bpm ? { bpm: input.bpm } : {}),
          ...(!isMinimax && sunoTarget ? { structure: defaultStructure(sunoTarget) } : {}),
        }
      : {}),
    ...(effectiveCareful ? { careful: true } : {}),
    ...(!isMinimax && sunoTarget ? { targetSeconds: sunoTarget } : {}),
    ...(isMinimax && !isSimple && !videoId
      ? { durationSeconds: Math.min(75, Math.max(1, Math.round(input.minimaxDuration))) }
      : {}),
    ...(videoId ? { videoAssetId: videoId } : {}),
    ...(!isSimple && input.architect && input.designed ? { designed: input.designed } : {}),
    ...(input.attachments?.length ? { attachments: input.attachments } : {}),
  };
}

export function soundMusicV2DesignInput(
  input: ComposerV2StateInput & { avoid?: boolean },
  opts: { organizationId: string; locale: 'ko' | 'en'; maxMode: boolean },
) {
  const isMinimax = input.model === 'minimax-music-3';
  const hasLyrics = input.vocal && Boolean(input.lyrics.trim());
  const effectiveCareful = !isMinimax && opts.maxMode && input.careful;
  const sunoTarget = !isMinimax && typeof input.sunoLength === 'number' ? input.sunoLength : undefined;
  const videoId =
    (isMinimax && input.minimaxLengthMode === 'video') || (!isMinimax && input.sunoLength === 'video')
      ? input.videoAssetId
      : undefined;
  const explicitTitle = input.title.trim();

  return {
    organizationId: opts.organizationId,
    model: input.model,
    composerMode: input.composerMode,
    prompt: input.prompt.trim(),
    vocal: input.vocal,
    language: opts.locale,
    ...(explicitTitle ? { title: explicitTitle } : {}),
    ...(hasLyrics
      ? {
          lyrics: input.lyrics,
          ...(input.lyricsBy ? { lyricsBy: input.lyricsBy } : {}),
          ...(input.bpm ? { bpm: input.bpm } : {}),
          ...(!isMinimax && sunoTarget ? { structure: defaultStructure(sunoTarget) } : {}),
        }
      : {}),
    ...(effectiveCareful ? { careful: true } : {}),
    ...(!isMinimax && sunoTarget ? { targetSeconds: sunoTarget } : {}),
    ...(isMinimax && !videoId
      ? { durationSeconds: Math.min(75, Math.max(1, Math.round(input.minimaxDuration))) }
      : {}),
    ...(videoId ? { videoAssetId: videoId } : {}),
    ...(input.attachments?.length ? { attachments: input.attachments } : {}),
    ...(input.avoid ? { avoid: true } : {}),
  };
}

export function MusicComposerV2({
  composerRef,
  organizationId,
  brandProjectId,
  locale,
  copy,
  v2Copy,
  amountTemplate,
  busy,
  closed,
  showExamples,
  maxMode,
  videos,
  libraryTracks = [],
  audioMaxMb = 15,
  voiceAttachmentEnabled = SOUND_VOICE_ATTACHMENT_ENABLED,
  error,
  onClearError,
  onCreate,
  onDesign,
  onDraft,
  onUploadAudio,
  onReadSound,
}: {
  composerRef?: RefObject<ComposerV2Handle | null>;
  organizationId: string;
  brandProjectId?: string | null;
  locale: 'ko' | 'en';
  copy: StudioSoundCopy;
  v2Copy: StudioSoundV2Copy;
  amountTemplate: string;
  busy: boolean;
  closed?: boolean;
  showExamples: boolean;
  maxMode: boolean;
  videos: readonly LyricsVideo[];
  libraryTracks?: readonly SoundTrackView[];
  audioMaxMb?: number;
  voiceAttachmentEnabled?: boolean;
  error: string | null;
  onClearError: () => void;
  onCreate: (payload: ReturnType<typeof soundMusicV2CreateInput>, quotedCredits: number) => void;
  onDesign: (
    payload: ReturnType<typeof soundMusicV2DesignInput>,
  ) => Promise<{ design: ComposerDesign } | { error: string } | { allowanceCode: 'allowance_closed' | 'allowance_exhausted' }>;
  onDraft: (
    request: LyricsDraftRequest,
  ) => Promise<{ lyrics: string; model: string; bpm?: number } | { error: string } | { allowanceCode: 'allowance_closed' | 'allowance_exhausted' }>;
  onUploadAudio?: (file: File) => Promise<{ assetId: string; name: string } | { error: string }>;
  onReadSound?: (input: {
    assetId: string;
    purpose: SoundReadingPurpose;
    consent?: { confirmed: true; version: string };
  }) => Promise<
    | { reading: SoundReadingView; cached: boolean }
    | { error: string; code?: string }
    | { allowanceCode: 'allowance_closed' | 'allowance_exhausted' }
  >;
}) {
  const [model, setModel] = useState<MusicModelId>('suno-v6');
  const [composerMode, setComposerMode] = useState<ComposerV2Mode>('simple');
  const [description, setDescription] = useState('');
  const [styleText, setStyleText] = useState('');
  const [lyrics, setLyrics] = useState('');
  const [title, setTitle] = useState('');
  const [instrumental, setInstrumental] = useState(false);
  const [architect, setArchitect] = useState(true);
  const [careful, setCareful] = useState(false);
  const [sunoLength, setSunoLength] = useState<SunoLengthChoice>(null);
  const [minimaxLengthMode, setMinimaxLengthMode] = useState<MinimaxLengthMode>('seconds');
  const [minimaxDuration, setMinimaxDuration] = useState<number>(MINIMAX_DEFAULT_DURATION);
  const [selectedVideo, setSelectedVideo] = useState<LyricsVideo | null>(() => videos[0] ?? null);
  const [lyricsBy, setLyricsBy] = useState<{ flow: 'topic' | 'polish'; model: string } | null>(null);
  const [draftBpm, setDraftBpm] = useState<number | null>(null);
  const [designed, setDesigned] = useState<ComposerDesign | null>(null);
  const [designing, setDesigning] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [designAsked, setDesignAsked] = useState<{ avoid: boolean } | null>(null);
  const [audioRef, setAudioRef] = useState<AttachedReferenceChip | null>(null);
  const [voiceRef, setVoiceRef] = useState<AttachedReferenceChip | null>(null);
  const [inspoRefs, setInspoRefs] = useState<AttachedInspoChip[]>([]);
  const simpleField = useRef<HTMLTextAreaElement | null>(null);
  const hintId = useId();
  const errorId = useId();

  useEffect(() => {
    setModel(readStoredSoundModel());
  }, []);

  const selectModel = (next: MusicModelId) => {
    setModel(next);
    writeStoredSoundModel(next);
    setDesigned(null);
    if (localError) setLocalError(null);
    if (error) onClearError();
  };

  const isMinimax = model === 'minimax-music-3';
  const isSimple = composerMode === 'simple';
  const caps = musicEngineOfModel(model)?.capabilities;
  const maxPrompt = isMinimax ? (caps?.limits.prompt ?? 2000) : MUSIC_LIMITS.promptMax;
  const maxLyrics = isMinimax ? (caps?.limits.lyrics ?? 3500) : LYRICS_LIMITS.max;
  const maxStyle = isMinimax ? (caps?.limits.style ?? 2000) : MUSIC_LIMITS.promptMax;

  const activePrompt = isSimple ? description : styleText;
  const activeStyleText = designed ? designed.style : styleText;
  const trimmedPrompt = activePrompt.trim();
  const vocal = !instrumental;
  const hasLyrics = !isSimple && vocal && Boolean(ownLyrics(lyrics));
  const effectiveCareful = !isSimple && !isMinimax && maxMode && careful;

  // Same server formula: `musicQuoteForModel` -> `musicQuoteKrw` -> `creditsOf`.
  const quoteCredits = creditsOf(
    musicQuoteForModel(model, {
      mode: hasLyrics || effectiveCareful ? 'custom' : 'describe',
      careful: effectiveCareful,
    }),
  );
  const creditsText = formatCredits(quoteCredits, locale);

  // Simple mode length readout from the shared `parseRequestedSeconds` helper.
  const readSeconds = isSimple ? parseRequestedSeconds(description) : null;
  const shownReadSeconds =
    readSeconds === null ? null : isMinimax ? Math.min(75, Math.max(1, readSeconds)) : Math.min(240, Math.max(5, readSeconds));
  const showCapNote =
    isMinimax &&
    ((isSimple && readSeconds !== null && readSeconds > 75) ||
      (!isSimple && minimaxLengthMode === 'video' && selectedVideo !== null && selectedVideo.seconds > 75));

  const overPromptLimit = isSimple ? description.length > maxPrompt : activeStyleText.length > maxStyle;
  const overLyricsLimit = !isSimple && vocal && lyrics.length > maxLyrics;
  const overTitleLimit = !isSimple && title.trim().length > MUSIC_LIMITS.titleMax;
  const overLimit = overPromptLimit || overLyricsLimit || overTitleLimit;

  const clearErrors = () => {
    if (localError) setLocalError(null);
    if (error) onClearError();
  };

  const activeReadyAttachments = (): MusicAttachmentItem[] | undefined => {
    const out: MusicAttachmentItem[] = [];
    if (audioRef?.status === 'ready') {
      out.push({ purpose: 'audio', assetId: audioRef.assetId });
    }
    if (voiceAttachmentEnabled && vocal && voiceRef?.status === 'ready') {
      out.push({ purpose: 'voice', assetId: voiceRef.assetId });
    }
    if (!isSimple) {
      for (const item of inspoRefs) {
        if (item.status !== 'ready') continue;
        if (item.outputId) out.push({ purpose: 'inspo', outputId: item.outputId });
        else if (item.assetId) out.push({ purpose: 'inspo', assetId: item.assetId });
      }
    }
    return out.length > 0 ? out : undefined;
  };
  const readyAttachments = activeReadyAttachments();

  const designKey = JSON.stringify([
    model,
    composerMode,
    styleText.trim(),
    vocal,
    ownLyrics(lyrics),
    title.trim(),
    sunoLength,
    minimaxLengthMode,
    minimaxDuration,
    selectedVideo?.assetId ?? null,
    architect,
    effectiveCareful,
    readyAttachments ?? null,
  ]);
  const designKeyRef = useRef(designKey);
  designKeyRef.current = designKey;
  useEffect(() => {
    setDesigned(null);
  }, [designKey]);

  const activeVideoAssetId =
    (!isMinimax && sunoLength === 'video') || (isMinimax && minimaxLengthMode === 'video')
      ? selectedVideo?.assetId
      : undefined;

  const currentStateInput = (overridePrompt?: string): ComposerV2StateInput => ({
    model,
    composerMode,
    prompt: overridePrompt ?? activePrompt,
    vocal,
    lyrics,
    title,
    careful,
    architect,
    sunoLength,
    minimaxLengthMode,
    minimaxDuration,
    videoAssetId: activeVideoAssetId,
    ...(readyAttachments ? { attachments: readyAttachments } : {}),
    ...(lyricsBy ? { lyricsBy } : {}),
    ...(draftBpm ? { bpm: draftBpm } : {}),
    ...(designed ? { designed: { style: designed.style, ...(designed.title ? { title: designed.title } : {}) } } : {}),
  });

  const designNow = async (avoid = false) => {
    const cleanStyle = styleText.trim();
    if (!cleanStyle || designing) return;
    if (namedArtist(cleanStyle)) {
      setLocalError(copy.errors.artist);
      return;
    }
    if (vocal && ownLyrics(lyrics) && namedArtist(lyrics)) {
      setLocalError(copy.composer.lyricsBlocked);
      return;
    }
    if (title.trim() && namedArtist(title)) {
      setLocalError(copy.errors.artist);
      return;
    }
    const askedFor = designKeyRef.current;
    setDesigning(true);
    clearErrors();
    const payload = soundMusicV2DesignInput(
      { ...currentStateInput(cleanStyle), avoid },
      { organizationId, locale, maxMode },
    );
    const answer = await onDesign(payload);
    setDesigning(false);
    if (designKeyRef.current !== askedFor) return;
    if ('design' in answer) {
      setDesigned(answer.design);
    } else if ('allowanceCode' in answer) {
      setLocalError(null);
    } else {
      setLocalError(answer.error || v2Copy.errors.designFailed);
    }
  };

  useEffect(() => {
    if (!designAsked) return;
    setDesignAsked(null);
    void designNow(designAsked.avoid);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires once after `redesign` updates state
  }, [designAsked]);

  useImperativeHandle(composerRef, () => ({
    fill(settings) {
      const nextModel: MusicModelId = isMusicModelId(settings.model) ? settings.model : 'suno-v6';
      const nextMode: ComposerV2Mode =
        settings.composerMode === 'simple' || settings.composerMode === 'advanced'
          ? settings.composerMode
          : settings.lyrics?.trim() || settings.careful
            ? 'advanced'
            : 'simple';
      setModel(nextModel);
      writeStoredSoundModel(nextModel);
      setComposerMode(nextMode);
      setInstrumental(!settings.vocal);
      if (nextMode === 'simple') {
        setDescription(settings.prompt);
      } else {
        setStyleText(settings.prompt);
      }
      setLyrics(settings.lyrics ?? '');
      setTitle(settings.title ?? '');
      setCareful(maxMode && nextModel !== 'minimax-music-3' && settings.careful === true);
      if (nextModel === 'minimax-music-3') {
        if (typeof settings.durationSeconds === 'number' && Number.isFinite(settings.durationSeconds)) {
          setMinimaxLengthMode('seconds');
          setMinimaxDuration(Math.min(75, Math.max(1, Math.round(settings.durationSeconds))));
        } else {
          setMinimaxLengthMode('seconds');
          setMinimaxDuration(MINIMAX_DEFAULT_DURATION);
        }
      } else if (settings.targetSeconds === 15 || settings.targetSeconds === 30 || settings.targetSeconds === 60) {
        setSunoLength(settings.targetSeconds);
      } else {
        setSunoLength(null);
      }
      setLyricsBy(null);
      setDraftBpm(null);
      setDesigned(null);
      setLocalError(null);
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => simpleField.current?.focus());
      }
    },
    redesign(settings) {
      this.fill({ ...settings, composerMode: 'advanced' });
      setArchitect(true);
      setDesignAsked({ avoid: true });
    },
  }));

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!trimmedPrompt || busy || drafting || closed || overLimit) return;
    if (namedArtist(trimmedPrompt)) {
      setLocalError(copy.errors.artist);
      return;
    }
    if (!isSimple && vocal && ownLyrics(lyrics) && namedArtist(lyrics)) {
      setLocalError(copy.composer.lyricsBlocked);
      return;
    }
    if (!isSimple && title.trim() && namedArtist(title)) {
      setLocalError(copy.errors.artist);
      return;
    }
    const payload = soundMusicV2CreateInput(currentStateInput(), {
      organizationId,
      locale,
      requestId: '',
      brandProjectId,
      maxMode,
    });
    onCreate(payload, quoteCredits);
  };

  const onSimpleKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submit();
    }
  };

  const clearAll = () => {
    setDescription('');
    setStyleText('');
    setLyrics('');
    setTitle('');
    setInstrumental(false);
    setCareful(false);
    setArchitect(true);
    setSunoLength(null);
    setMinimaxLengthMode('seconds');
    setMinimaxDuration(MINIMAX_DEFAULT_DURATION);
    setLyricsBy(null);
    setDraftBpm(null);
    setDesigned(null);
    setAudioRef(null);
    setVoiceRef(null);
    setInspoRefs([]);
    clearErrors();
  };

  const runRead = async (
    purpose: 'audio' | 'voice' | 'inspo',
    target: { key?: string; assetId: string; name: string; consent?: { confirmed: true; version: string } },
  ) => {
    const readPurpose: SoundReadingPurpose = purpose === 'voice' ? 'voice' : 'audio';
    if (!onReadSound) {
      if (purpose === 'audio') setAudioRef({ assetId: target.assetId, name: target.name, status: 'failed' });
      else if (purpose === 'voice') setVoiceRef({ assetId: target.assetId, name: target.name, status: 'failed' });
      else if (target.key) {
        setInspoRefs((all) => all.map((i) => (i.key === target.key ? { ...i, status: 'failed' } : i)));
      }
      return;
    }
    const answer = await onReadSound({
      assetId: target.assetId,
      purpose: readPurpose,
      ...(target.consent ? { consent: target.consent } : {}),
    });
    const needsConsent = 'error' in answer && answer.code === 'invalid' && !target.consent;
    const updateRef = (
      set: (updater: (cur: AttachedReferenceChip | null) => AttachedReferenceChip | null) => void,
    ) => {
      set((current) => {
        if (!current || current.assetId !== target.assetId) return current;
        if ('reading' in answer) {
          return { assetId: target.assetId, name: target.name, status: 'ready', reading: answer.reading, consent: target.consent };
        }
        return {
          assetId: target.assetId,
          name: target.name,
          status: 'failed',
          consent: target.consent,
          ...(needsConsent ? { needsConsent: true } : {}),
        };
      });
    };
    if (purpose === 'audio') updateRef(setAudioRef);
    else if (purpose === 'voice') updateRef(setVoiceRef);
    else if (target.key) {
      setInspoRefs((all) =>
        all.map((item) => {
          if (item.key !== target.key) return item;
          return 'reading' in answer
            ? { ...item, status: 'ready', reading: answer.reading, consent: target.consent }
            : { ...item, status: 'failed', ...(needsConsent ? { needsConsent: true } : {}) };
        }),
      );
    }
  };

  const handlePickLibraryAudio = (track: SoundTrackView, purpose: 'audio' | 'voice') => {
    if (!track.assetId) return;
    const chip: AttachedReferenceChip = {
      assetId: track.assetId,
      name: track.displayName ?? track.key,
      status: 'loading',
    };
    if (purpose === 'audio') setAudioRef(chip);
    else setVoiceRef(chip);
    void runRead(purpose, { assetId: track.assetId, name: chip.name });
  };

  const handleUploadReferenceAudio = async (
    file: File,
    purpose: 'audio' | 'voice',
    consent: { confirmed: true; version: string },
  ): Promise<{ ok: true } | { error: string }> => {
    if (!onUploadAudio) return { error: v2Copy.attach.uploadFailed };
    const uploaded = await onUploadAudio(file);
    if ('error' in uploaded) return { error: uploaded.error };
    const chip: AttachedReferenceChip = {
      assetId: uploaded.assetId,
      name: uploaded.name,
      status: 'loading',
      consent,
    };
    if (purpose === 'audio') setAudioRef(chip);
    else setVoiceRef(chip);
    void runRead(purpose, { assetId: uploaded.assetId, name: uploaded.name, consent });
    return { ok: true };
  };

  const handlePickInspo = (track: SoundTrackView) => {
    if (inspoRefs.length >= 3 || inspoRefs.some((i) => i.key === track.key)) return;
    if (track.outputId) {
      setInspoRefs((all) => [
        ...all.slice(0, 2),
        {
          key: track.key,
          outputId: track.outputId!,
          ...(track.assetId ? { assetId: track.assetId } : {}),
          name: track.displayName ?? track.key,
          isMadeHere: true,
          status: 'ready',
        },
      ]);
      return;
    }
    if (!track.assetId) return;
    const item: AttachedInspoChip = {
      key: track.key,
      assetId: track.assetId,
      name: track.displayName ?? track.key,
      isMadeHere: false,
      status: 'loading',
    };
    setInspoRefs((all) => [...all.slice(0, 2), item]);
    void runRead('inspo', { key: track.key, assetId: track.assetId, name: item.name });
  };

  const handleDraftLyrics = async (topic: string): Promise<{ ok: true } | { error: string }> => {
    if (namedArtist(topic)) return { error: copy.errors.artist };
    setDrafting(true);
    clearErrors();
    const seconds = isMinimax
      ? minimaxLengthMode === 'video' && selectedVideo
        ? Math.min(75, Math.max(5, Math.round(selectedVideo.seconds)))
        : Math.min(75, Math.max(5, minimaxDuration))
      : typeof sunoLength === 'number'
        ? sunoLength
        : sunoLength === 'video' && selectedVideo
          ? Math.min(240, Math.max(5, Math.round(selectedVideo.seconds)))
          : 30;
    const answer = await onDraft({
      flow: 'topic',
      topic,
      language: locale,
      seconds,
      structure: defaultStructure(seconds),
      ...((!isMinimax && sunoLength === 'video') || (isMinimax && minimaxLengthMode === 'video')
        ? selectedVideo
          ? { videoAssetId: selectedVideo.assetId }
          : {}
        : {}),
    });
    setDrafting(false);
    if ('lyrics' in answer) {
      setLyrics(answer.lyrics.slice(0, maxLyrics));
      setLyricsBy({ flow: 'topic', model: answer.model });
      setDraftBpm(answer.bpm ?? null);
      return { ok: true };
    }
    if ('allowanceCode' in answer) return { error: copy.errors.closed };
    return { error: answer.error };
  };

  const baseHint = isMinimax ? v2Copy.footer.hintMinimax : v2Copy.footer.hintSuno;
  const readLengthLabel =
    shownReadSeconds !== null
      ? interpolate(isMinimax ? v2Copy.footer.readLengthMinimax : v2Copy.footer.readLengthSuno, {
          seconds: String(shownReadSeconds),
        })
      : null;
  const shownError = localError ?? error;

  return (
    <form className={v2s.composer} onSubmit={submit} data-sound-composer data-sound-composer-v2 aria-busy={busy}>
      {/* Row 1: Simple | Advanced segmented toggle + Model menu */}
      <div className={v2s.topBar}>
        <div className={v2s.modeSeg} role="radiogroup" aria-label={v2Copy.mode.groupLabel} data-sound-v2-mode={composerMode}>
          {(['simple', 'advanced'] as const).map((modeOption) => (
            <button
              key={modeOption}
              type="button"
              role="radio"
              aria-checked={composerMode === modeOption}
              className={v2s.modeBtn}
              onClick={() => {
                setComposerMode(modeOption);
                clearErrors();
              }}
              data-sound-v2-mode-option={modeOption}
            >
              {v2Copy.mode[modeOption]}
            </button>
          ))}
        </div>
        <SoundModelMenu value={model} copy={v2Copy.models} disabled={busy} onChange={selectModel} />
      </div>

      {/* Row 2: Attach row (renders when SOUND_ATTACHMENTS_OPEN === true) */}
      {SOUND_ATTACHMENTS_OPEN ? (
        <AttachRow
          composerMode={composerMode}
          instrumental={instrumental}
          voiceEnabled={voiceAttachmentEnabled}
          locale={locale}
          copy={v2Copy.attach}
          libraryTracks={libraryTracks}
          audioMaxMb={audioMaxMb}
          audioRef={audioRef}
          voiceRef={voiceRef}
          inspoRefs={inspoRefs}
          onPickLibraryAudio={handlePickLibraryAudio}
          onUploadAudio={handleUploadReferenceAudio}
          onPickInspo={handlePickInspo}
          onRetryAudio={(consent) => {
            if (!audioRef) return;
            const nextConsent = consent ?? audioRef.consent;
            setAudioRef({ ...audioRef, status: 'loading', needsConsent: false, consent: nextConsent });
            void runRead('audio', { assetId: audioRef.assetId, name: audioRef.name, consent: nextConsent });
          }}
          onRetryVoice={(consent) => {
            if (!voiceRef) return;
            const nextConsent = consent ?? voiceRef.consent;
            setVoiceRef({ ...voiceRef, status: 'loading', needsConsent: false, consent: nextConsent });
            void runRead('voice', { assetId: voiceRef.assetId, name: voiceRef.name, consent: nextConsent });
          }}
          onRetryInspo={(key, consent) => {
            const target = inspoRefs.find((i) => i.key === key);
            if (!target?.assetId) return;
            const nextConsent = consent ?? target.consent;
            setInspoRefs((all) =>
              all.map((i) => (i.key === key ? { ...i, status: 'loading', needsConsent: false, consent: nextConsent } : i)),
            );
            void runRead('inspo', { key, assetId: target.assetId, name: target.name, consent: nextConsent });
          }}
          onRemoveAudio={() => setAudioRef(null)}
          onRemoveVoice={() => setVoiceRef(null)}
          onRemoveInspo={(key) => setInspoRefs((all) => all.filter((i) => i.key !== key))}
        />
      ) : null}

      {isSimple ? (
        <div className={v2s.simpleBody} data-sound-simple>
          {showExamples && !description.trim() ? (
            <div className={v2s.examples} role="group" aria-label={v2Copy.simple.examplesLabel} data-sound-examples>
              {SIMPLE_EXAMPLES.map((key) => (
                <button
                  key={key}
                  type="button"
                  className={v2s.exampleChip}
                  onClick={() => {
                    setDescription(v2Copy.simple.examples[key]);
                    clearErrors();
                  }}
                  data-sound-example={key}
                >
                  {v2Copy.simple.examples[key]}
                </button>
              ))}
            </div>
          ) : null}
          <label className={`${v2s.well} ${v2s.simpleWell}`}>
            <span className="bs-sr">{v2Copy.simple.label}</span>
            <textarea
              ref={simpleField}
              value={description}
              rows={4}
              placeholder={v2Copy.simple.placeholder}
              onChange={(event) => {
                setDescription(event.target.value);
                clearErrors();
              }}
              onKeyDown={onSimpleKey}
              aria-describedby={`${hintId}${shownError ? ` ${errorId}` : ''}`}
              aria-invalid={overPromptLimit || Boolean(shownError) ? true : undefined}
              data-over-limit={overPromptLimit ? '' : undefined}
              data-sound-prompt
            />
          </label>
          {overPromptLimit ? (
            <p className={v2s.error} role="alert" data-sound-prompt-over-limit>
              {v2Copy.errors.overLimit}
            </p>
          ) : null}
          <div className={v2s.simpleControls}>
            <button
              type="button"
              role="switch"
              aria-checked={instrumental}
              className="bs-switch"
              onClick={() => {
                setInstrumental((cur) => !cur);
                clearErrors();
              }}
              data-sound-instrumental={instrumental ? 'on' : 'off'}
            >
              <span className="bs-switch-knob" aria-hidden="true" />
              <span>{v2Copy.simple.instrumental}</span>
            </button>
            <span className={v2s.counter} data-over={overPromptLimit ? '' : undefined} data-sound-prompt-count>
              {description.length} / {maxPrompt}
            </span>
          </div>
        </div>
      ) : (
        <>
          <LyricsCard
            model={model}
            instrumental={instrumental}
            lyrics={lyrics}
            maxLyrics={maxLyrics}
            styleFallbackTopic={styleText}
            copy={v2Copy.lyrics}
            overLimitError={v2Copy.errors.overLimit}
            draftNeedTopicError={v2Copy.errors.draftNeedTopic}
            drafting={drafting}
            onToggleInstrumental={(next) => {
              setInstrumental(next);
              clearErrors();
            }}
            onChangeLyrics={(next) => {
              setLyrics(next);
              setLyricsBy(null);
              if (!next.trim()) setDraftBpm(null);
              clearErrors();
            }}
            onDraftLyrics={handleDraftLyrics}
          />

          <StylesCard
            model={model}
            styleText={styleText}
            maxStyle={maxStyle}
            architect={architect}
            designing={designing}
            busy={busy}
            designed={designed}
            copy={v2Copy.styles}
            overLimitError={v2Copy.errors.overLimit}
            onChangeStyle={(next) => {
              setStyleText(next);
              setDesigned(null);
              clearErrors();
            }}
            onEditDesigned={(nextStyle) => {
              if (!designed) return;
              setDesigned({ ...designed, style: nextStyle });
              clearErrors();
            }}
            onDesignNow={() => void designNow(false)}
            onUndoDesign={() => setDesigned(null)}
            onSubmitShortcut={submit}
          />

          <MoreOptionsCard
            model={model}
            maxMode={maxMode}
            architect={architect}
            careful={careful}
            sunoLength={sunoLength}
            minimaxLengthMode={minimaxLengthMode}
            minimaxDuration={minimaxDuration}
            videos={videos}
            selectedVideo={selectedVideo}
            copy={v2Copy.moreOptions}
            onChangeArchitect={(next) => {
              setArchitect(next);
              clearErrors();
            }}
            onChangeCareful={(next) => {
              setCareful(next);
              clearErrors();
            }}
            onChangeSunoLength={(next) => {
              setSunoLength(next);
              if (next === 'video' && !selectedVideo && videos[0]) setSelectedVideo(videos[0]);
              clearErrors();
            }}
            onChangeMinimaxDuration={(nextSeconds) => {
              setMinimaxLengthMode('seconds');
              setMinimaxDuration(nextSeconds);
              clearErrors();
            }}
            onSelectMinimaxVideoMode={() => {
              setMinimaxLengthMode('video');
              if (!selectedVideo && videos[0]) setSelectedVideo(videos[0]);
              clearErrors();
            }}
            onSelectVideo={(video) => {
              setSelectedVideo(video);
              clearErrors();
            }}
          />

          <label className={v2s.titleRow}>
            <span className={v2s.titleLabel}>{v2Copy.titleField.label}</span>
            <input
              type="text"
              value={title}
              maxLength={MUSIC_LIMITS.titleMax}
              placeholder={v2Copy.titleField.placeholder}
              className={v2s.titleInput}
              onChange={(event) => {
                setTitle(event.target.value.slice(0, MUSIC_LIMITS.titleMax));
                clearErrors();
              }}
              data-sound-title-input
            />
          </label>
        </>
      )}

      {/* Bottom bar */}
      <div className={v2s.footer}>
        {showCapNote ? (
          <p className={v2s.capNote} role="status" data-sound-length-cap>
            {v2Copy.footer.minimaxCapNote}
          </p>
        ) : null}
        <div className={v2s.footerBar}>
          <button
            type="button"
            className="bs-btn"
            data-variant="ghost"
            data-size="sm"
            onClick={clearAll}
            disabled={busy}
            aria-label={v2Copy.footer.clear}
            title={v2Copy.footer.clear}
            data-sound-clear
          >
            <StudioIcon name="trash" />
          </button>
          <p id={hintId} className={v2s.priceNote} data-sound-price-note>
            {baseHint}
            {readLengthLabel ? (
              <>
                {' · '}
                <span className={v2s.readLength} data-sound-read-length={String(shownReadSeconds)}>
                  {readLengthLabel}
                </span>
              </>
            ) : null}
          </p>
          <button
            type="submit"
            className="bs-btn"
            data-variant="solid"
            data-size="md"
            disabled={!trimmedPrompt || busy || drafting || closed || overLimit}
            aria-label={interpolate(v2Copy.footer.createLabel, { credits: creditsText })}
            data-sound-create
          >
            <span>{busy ? v2Copy.footer.creating : v2Copy.footer.create}</span>
            <span className={v2s.cost} data-sound-cost>
              {interpolate(amountTemplate, { n: creditsText })}
            </span>
          </button>
        </div>
        {shownError ? (
          <p id={errorId} className={v2s.error} role="alert" data-sound-composer-error>
            {shownError}
          </p>
        ) : null}
      </div>
    </form>
  );
}

export function SoundStudioV2Split({
  composer,
  notice,
  list,
}: {
  composer: ReactNode;
  notice?: ReactNode;
  list: ReactNode;
}) {
  return (
    <div className={v2s.split} data-sound-v2-split>
      <div className={v2s.composerCol}>
        {composer}
        {notice}
      </div>
      <div className={v2s.listCol}>{list}</div>
    </div>
  );
}
