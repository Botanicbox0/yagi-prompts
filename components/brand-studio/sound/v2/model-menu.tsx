'use client';
/**
 * Model selector for Sound Studio composer v2 (CONTRACT-v2 §A.2):
 * Suno v6 (default), Suno v6 Wild, MiniMax Music 3.0.
 * Reuses the studio's listbox keyboard/dismiss primitives (`gallery/menu`), `bs-chip-btn`, `bs-menu`, and `Tip`.
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { MusicModelId } from '@/lib/brand-studio/sound/engine';
import { interpolate } from '@/lib/i18n/format';
import type { StudioSoundV2Copy } from '@/messages/studio-sound-v2';
import { Tip } from '../../dock';
import { focusOption, moveFocus, useDismiss } from '../../gallery/menu';
import { StudioIcon } from '../../icons';
import v2s from './composer-v2.module.css';

export const SOUND_V2_MODEL_STORAGE_KEY = 'twings.sound.v2.model';
export const SOUND_V2_MODELS = ['suno-v6', 'suno-v6-wild', 'minimax-music-3'] as const satisfies readonly MusicModelId[];

export function isMusicModelId(value: unknown): value is MusicModelId {
  return value === 'suno-v6' || value === 'suno-v6-wild' || value === 'minimax-music-3';
}

export function readStoredSoundModel(): MusicModelId {
  if (typeof window === 'undefined') return 'suno-v6';
  try {
    const raw = window.localStorage.getItem(SOUND_V2_MODEL_STORAGE_KEY);
    return isMusicModelId(raw) ? raw : 'suno-v6';
  } catch {
    return 'suno-v6';
  }
}

export function writeStoredSoundModel(model: MusicModelId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_V2_MODEL_STORAGE_KEY, model);
  } catch {
    // Private mode / blocked storage: selection works in memory for this session.
  }
}

function modelEntry(copy: StudioSoundV2Copy['models'], id: MusicModelId) {
  if (id === 'suno-v6-wild') return copy.sunoV6Wild;
  if (id === 'minimax-music-3') return copy.minimaxMusic3;
  return copy.sunoV6;
}

export function SoundModelMenu({
  value,
  copy,
  disabled,
  initialOpen = false,
  onChange,
}: {
  value: MusicModelId;
  copy: StudioSoundV2Copy['models'];
  disabled?: boolean;
  initialOpen?: boolean;
  onChange: (next: MusicModelId) => void;
}) {
  const [open, setOpen] = useState(initialOpen);
  const chip = useRef<HTMLButtonElement>(null);
  const id = useId();
  const current = modelEntry(copy, value);

  const close = () => {
    setOpen(false);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (!document.activeElement || document.activeElement === document.body) {
          chip.current?.focus({ preventScroll: true });
        }
      });
    }
  };

  return (
    <div className={v2s.modelWrap}>
      <span className="bs-model" data-sound-model={value}>
        <button
          ref={chip}
          type="button"
          className="bs-chip-btn"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? `${id}-list` : undefined}
          aria-label={`${copy.label}: ${current.name}`}
          disabled={disabled}
          onClick={() => setOpen((cur) => !cur)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && !open) {
              event.preventDefault();
              setOpen(true);
            }
          }}
          data-sound-model-trigger
        >
          <span className="bs-chip-value">{current.name}</span>
          <StudioIcon name="chevron" />
        </button>
        {open ? (
          <SoundModelList
            id={`${id}-list`}
            value={value}
            copy={copy}
            onPick={(next) => {
              onChange(next);
              close();
            }}
            onClose={close}
          />
        ) : null}
      </span>
      <Tip id={`${id}-tip`} label={interpolate(copy.infoLabel, { name: current.name })}>
        <span>{current.tip}</span>
      </Tip>
    </div>
  );
}

function SoundModelList({
  id,
  value,
  copy,
  onPick,
  onClose,
}: {
  id: string;
  value: MusicModelId;
  copy: StudioSoundV2Copy['models'];
  onPick: (next: MusicModelId) => void;
  onClose: () => void;
}) {
  const box = useDismiss(onClose);
  useEffect(() => {
    focusOption(
      box.current,
      box.current?.querySelector<HTMLElement>('[aria-selected="true"]') ??
        box.current?.querySelector<HTMLElement>('[role="option"]'),
    );
  }, [box]);

  return (
    <div ref={box} className={`bs-menu bs-model-list ${v2s.modelMenuList}`} data-sound-model-list>
      <p className="bs-menu-title" id={`${id}-title`}>
        {copy.menuTitle}
      </p>
      <div
        id={id}
        role="listbox"
        aria-labelledby={`${id}-title`}
        onKeyDown={(event) => moveFocus(event, '[role="option"]')}
      >
        {SOUND_V2_MODELS.map((modelId) => {
          const entry = modelEntry(copy, modelId);
          const selected = modelId === value;
          return (
            <button
              key={modelId}
              type="button"
              role="option"
              aria-selected={selected}
              data-sound-model-option={modelId}
              onClick={() => onPick(modelId)}
            >
              <span className="bs-model-name">
                {entry.name}
                {selected ? <StudioIcon name="check" /> : null}
              </span>
              <span className="bs-model-hint">{entry.oneLiner}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
