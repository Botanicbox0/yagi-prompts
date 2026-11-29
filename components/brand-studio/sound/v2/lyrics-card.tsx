'use client';
/**
 * Advanced mode Lyrics card (CONTRACT-v2 §A.2):
 *  - Header: collapsible toggle, `보컬 없이` switch (`data-sound-instrumental`), and character counter (`3000` Suno / `3500` MiniMax).
 *  - When `instrumental` is ON, the lyrics textarea, MiniMax tag hint, and helper button unmount completely.
 *  - One helper button (`가사 써 주기`) opens a compact popover with 1 topic input + 1 button calling `lyrics.draft`.
 */
import { useId, useState } from 'react';
import type { MusicModelId } from '@/lib/brand-studio/sound/engine';
import type { StudioSoundV2Copy } from '@/messages/studio-sound-v2';
import { useDismiss } from '../../gallery/menu';
import { StudioIcon } from '../../icons';
import v2s from './composer-v2.module.css';

const MINIMAX_BARE_TAG_LINE = /^\s*\[(Intro|Verse|Pre-Chorus|Chorus|Post-Chorus|Bridge|Instrumental|Solo|Outro)\]\s*$/i;

export function hasNonBareMinimaxTagLine(lyrics: string): boolean {
  return lyrics.split(/\r?\n/).some((line) => /^\s*\[/.test(line) && !MINIMAX_BARE_TAG_LINE.test(line));
}

export function LyricsCard({
  model,
  instrumental,
  lyrics,
  maxLyrics,
  styleFallbackTopic,
  copy,
  overLimitError,
  draftNeedTopicError,
  drafting,
  onToggleInstrumental,
  onChangeLyrics,
  onDraftLyrics,
}: {
  model: MusicModelId;
  instrumental: boolean;
  lyrics: string;
  maxLyrics: number;
  styleFallbackTopic: string;
  copy: StudioSoundV2Copy['lyrics'];
  overLimitError: string;
  draftNeedTopicError: string;
  drafting: boolean;
  onToggleInstrumental: (next: boolean) => void;
  onChangeLyrics: (next: string) => void;
  onDraftLyrics: (topic: string) => Promise<{ ok: true } | { error: string }>;
}) {
  const [open, setOpen] = useState(true);
  const [helperOpen, setHelperOpen] = useState(false);
  const [topic, setTopic] = useState('');
  const [helperError, setHelperError] = useState<string | null>(null);
  const bodyId = useId();
  const helperId = useId();
  const overLimit = !instrumental && lyrics.length > maxLyrics;
  const showMinimaxTagNote = !instrumental && model === 'minimax-music-3' && hasNonBareMinimaxTagLine(lyrics);

  return (
    <section className={v2s.card} data-sound-card="lyrics" data-open={open ? '' : undefined}>
      <div className={v2s.cardHead}>
        <button
          type="button"
          className={v2s.cardToggle}
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={copy.toggleCard}
          onClick={() => setOpen((cur) => !cur)}
          data-sound-card-toggle="lyrics"
        >
          <span className="chevron">
            <StudioIcon name="chevron" />
          </span>
          <span>{copy.title}</span>
        </button>
        {!instrumental ? (
          <span className={v2s.counter} data-over={overLimit ? '' : undefined} data-sound-lyrics-count>
            {lyrics.length} / {maxLyrics}
          </span>
        ) : null}
        <button
          type="button"
          role="switch"
          aria-checked={instrumental}
          className="bs-switch"
          onClick={() => {
            const next = !instrumental;
            if (next) setHelperOpen(false);
            onToggleInstrumental(next);
          }}
          data-sound-instrumental={instrumental ? 'on' : 'off'}
        >
          <span className="bs-switch-knob" aria-hidden="true" />
          <span>{copy.instrumental}</span>
        </button>
      </div>
      {open && !instrumental ? (
        <div id={bodyId} className={v2s.cardBody}>
          <label className={v2s.well}>
            <span className="bs-sr">{copy.title}</span>
            <textarea
              value={lyrics}
              rows={4}
              placeholder={model === 'minimax-music-3' ? copy.placeholderMinimax : copy.placeholderSuno}
              onChange={(event) => onChangeLyrics(event.target.value)}
              aria-invalid={overLimit ? true : undefined}
              data-over-limit={overLimit ? '' : undefined}
              data-sound-lyrics
            />
          </label>
          {overLimit ? (
            <p className={v2s.error} role="alert" data-sound-lyrics-over-limit>
              {overLimitError}
            </p>
          ) : null}
          {showMinimaxTagNote ? (
            <p className={v2s.tagNote} role="status" data-sound-tag-note>
              {copy.minimaxTagNote}
            </p>
          ) : null}
          <div className={v2s.cardActions}>
            <button
              type="button"
              className="bs-btn"
              data-variant="soft"
              data-size="sm"
              aria-expanded={helperOpen}
              aria-controls={helperOpen ? helperId : undefined}
              onClick={() => {
                setHelperError(null);
                setHelperOpen((cur) => {
                  const next = !cur;
                  if (next && !topic.trim() && styleFallbackTopic.trim()) {
                    setTopic(styleFallbackTopic.trim().slice(0, 200));
                  }
                  return next;
                });
              }}
              data-sound-draft-trigger
            >
              <StudioIcon name="spark" />
              <span>{copy.helperButton}</span>
            </button>
            {helperOpen ? (
              <DraftPopover
                id={helperId}
                topic={topic}
                drafting={drafting}
                error={helperError}
                copy={copy}
                onChangeTopic={(next) => {
                  setTopic(next);
                  if (helperError) setHelperError(null);
                }}
                onClose={() => setHelperOpen(false)}
                onSubmit={async () => {
                  const clean = topic.trim() || styleFallbackTopic.trim();
                  if (!clean) {
                    setHelperError(draftNeedTopicError);
                    return;
                  }
                  const res = await onDraftLyrics(clean);
                  if ('ok' in res) {
                    setHelperError(null);
                    setHelperOpen(false);
                  } else {
                    setHelperError(res.error);
                  }
                }}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function DraftPopover({
  id,
  topic,
  drafting,
  error,
  copy,
  onChangeTopic,
  onClose,
  onSubmit,
}: {
  id: string;
  topic: string;
  drafting: boolean;
  error: string | null;
  copy: StudioSoundV2Copy['lyrics'];
  onChangeTopic: (next: string) => void;
  onClose: () => void;
  onSubmit: () => Promise<void>;
}) {
  const box = useDismiss(onClose);
  return (
    <div ref={box} id={id} className={`bs-popover ${v2s.draftPopover}`} role="dialog" aria-label={copy.helperTitle} data-sound-draft-popover>
      <p className="bs-popover-title">{copy.helperTitle}</p>
      <label className="bs-sr" htmlFor={`${id}-topic`}>
        {copy.helperTitle}
      </label>
      <input
        id={`${id}-topic`}
        type="text"
        className={v2s.popoverInput}
        value={topic}
        placeholder={copy.helperPlaceholder}
        onChange={(event) => onChangeTopic(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void onSubmit();
          }
        }}
        data-sound-draft-topic
      />
      {error ? (
        <p className={v2s.error} role="alert" data-sound-draft-error>
          {error}
        </p>
      ) : null}
      <div className={v2s.popoverActions}>
        <button type="button" className="bs-btn" data-variant="ghost" data-size="sm" onClick={onClose}>
          {copy.helperClose}
        </button>
        <button
          type="button"
          className="bs-btn"
          data-variant="soft"
          data-size="sm"
          disabled={drafting}
          onClick={() => void onSubmit()}
          data-sound-draft-submit
        >
          {drafting ? copy.helperDrafting : copy.helperSubmit}
        </button>
      </div>
    </div>
  );
}
