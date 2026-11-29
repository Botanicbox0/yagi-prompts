'use client';
/**
 * Advanced mode Styles card (CONTRACT-v2 §A.2):
 *  - Collapsible card with model-specific counter (`1000` Suno / `2000` MiniMax).
 *  - Suggestion chips row + shuffle, plus the Prompt Architect `지금 설계하기` / undo flow.
 */
import { useId, useState, type KeyboardEvent } from 'react';
import type { MusicModelId } from '@/lib/brand-studio/sound/engine';
import type { StudioSoundV2Copy } from '@/messages/studio-sound-v2';
import type { ComposerDesign } from '../composer';
import { StudioIcon } from '../../icons';
import v2s from './composer-v2.module.css';

const VISIBLE_SUGGESTIONS = 5;

export function StylesCard({
  model,
  styleText,
  maxStyle,
  architect,
  designing,
  busy,
  designed,
  copy,
  overLimitError,
  onChangeStyle,
  onEditDesigned,
  onDesignNow,
  onUndoDesign,
  onSubmitShortcut,
}: {
  model: MusicModelId;
  styleText: string;
  maxStyle: number;
  architect: boolean;
  designing: boolean;
  busy: boolean;
  designed: ComposerDesign | null;
  copy: StudioSoundV2Copy['styles'];
  overLimitError: string;
  onChangeStyle: (next: string) => void;
  onEditDesigned: (nextStyle: string) => void;
  onDesignNow: () => void;
  onUndoDesign: () => void;
  onSubmitShortcut: () => void;
}) {
  const [open, setOpen] = useState(true);
  const [chipOffset, setChipOffset] = useState(0);
  const bodyId = useId();
  const shownText = designed ? designed.style : styleText;
  const overLimit = shownText.length > maxStyle;
  const total = copy.suggestions.length;
  const chips = Array.from({ length: Math.min(VISIBLE_SUGGESTIONS, total) }, (_, i) => copy.suggestions[(chipOffset + i) % total]!);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      onSubmitShortcut();
    }
  };

  return (
    <section className={v2s.card} data-sound-card="styles" data-open={open ? '' : undefined}>
      <div className={v2s.cardHead}>
        <button
          type="button"
          className={v2s.cardToggle}
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={copy.toggleCard}
          onClick={() => setOpen((cur) => !cur)}
          data-sound-card-toggle="styles"
        >
          <span className="chevron">
            <StudioIcon name="chevron" />
          </span>
          <span>{copy.title}</span>
        </button>
        <span className={v2s.counter} data-over={overLimit ? '' : undefined} data-sound-style-count>
          {shownText.length} / {maxStyle}
        </span>
      </div>
      {open ? (
        <div id={bodyId} className={v2s.cardBody}>
          {designed ? (
            <div className={v2s.designMeta} data-sound-design={designed.source}>
              <p className={v2s.hint}>{designed.source === 'model' ? (designed.notes ?? copy.designedNote) : copy.fallbackNote}</p>
              <button type="button" className={v2s.textBtn} onClick={onUndoDesign} data-sound-design-undo>
                {copy.undo}
              </button>
            </div>
          ) : null}
          <label className={v2s.well}>
            <span className="bs-sr">{copy.title}</span>
            <textarea
              value={shownText}
              rows={3}
              placeholder={model === 'minimax-music-3' ? copy.placeholderMinimax : copy.placeholderSuno}
              onChange={(event) => {
                if (designed) onEditDesigned(event.target.value);
                else onChangeStyle(event.target.value);
              }}
              onKeyDown={onKeyDown}
              aria-invalid={overLimit ? true : undefined}
              data-over-limit={overLimit ? '' : undefined}
              data-sound-prompt
            />
          </label>
          {overLimit ? (
            <p className={v2s.error} role="alert" data-sound-style-over-limit>
              {overLimitError}
            </p>
          ) : null}
          <div className={v2s.chipsRow} role="group" aria-label={copy.chipsLabel} data-sound-style-chips>
            {chips.map((tag) => (
              <button
                key={tag}
                type="button"
                className={v2s.chip}
                onClick={() => {
                  const base = styleText.trim();
                  onChangeStyle(base ? `${base}, ${tag}` : tag);
                }}
                data-sound-style-chip={tag}
              >
                + {tag}
              </button>
            ))}
            <button
              type="button"
              className={v2s.textBtn}
              onClick={() => setChipOffset((cur) => (cur + VISIBLE_SUGGESTIONS) % Math.max(1, total))}
              data-sound-style-shuffle
            >
              {copy.shuffle}
            </button>
          </div>
          {architect ? (
            <div className={v2s.cardActions}>
              <button
                type="button"
                className="bs-btn"
                data-variant="soft"
                data-size="sm"
                disabled={!styleText.trim() || designing || busy}
                onClick={onDesignNow}
                data-sound-design-now
              >
                <StudioIcon name="sparkles" />
                <span>{designing ? copy.designing : copy.designNow}</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
