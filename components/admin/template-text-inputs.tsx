'use client';

import { useMemo, useState } from 'react';
import { interpolate } from '@/lib/i18n/format';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import {
  AMBIENT_LANGUAGE_TEXT_INPUT_PRESET,
  TEMPLATE_TEXT_INPUT_LATIN_NAME_MAX_LENGTH,
  TEMPLATE_TEXT_INPUT_MAX_LENGTH_CAP,
  TEMPLATE_TEXT_INPUT_MAX_SLOTS,
  TEMPLATE_TEXT_INPUT_PATTERNS,
  effectiveMaxLength,
  validateCustomTextInputField,
  type TemplateTextInputPattern,
  type TemplateTextInputSpec,
} from '@/lib/prompts/text-inputs';

type TextInputsLabels = Dictionary['admin']['textInputs'];

export interface TemplateTextInputsProps {
  initialItems: readonly TemplateTextInputSpec[];
  schemaReady: boolean;
  promptText?: string;
  labels: TextInputsLabels;
}

function uniqueSlotIdentity(
  existing: readonly TemplateTextInputSpec[],
  baseKey: string,
  baseTokenPrefix: string,
): { key: string; token: string } {
  const usedKeys = new Set(existing.map((item) => item.key));
  const usedTokens = new Set(existing.map((item) => item.token));
  if (!usedKeys.has(baseKey) && !usedTokens.has(`[${baseTokenPrefix}]`)) {
    return { key: baseKey, token: `[${baseTokenPrefix}]` };
  }
  for (let n = 2; n <= 20; n += 1) {
    const key = `${baseKey}_${n}`;
    const token = `[${baseTokenPrefix}_${n}]`;
    if (!usedKeys.has(key) && !usedTokens.has(token)) {
      return { key, token };
    }
  }
  return {
    key: `${baseKey}_${Date.now().toString(36).slice(-4)}`,
    token: `[${baseTokenPrefix}_${Date.now().toString(36).slice(-4).toUpperCase()}]`,
  };
}

function cleanItemsForSave(items: readonly TemplateTextInputSpec[]): TemplateTextInputSpec[] {
  return items.map((item) => {
    const placeholderKo = item.placeholderKo?.trim();
    const placeholderEn = item.placeholderEn?.trim();
    const defaultValue = item.defaultValue?.trim();
    const options = item.options?.length
      ? item.options.map((opt) => ({
          value: opt.value.trim(),
          labelKo: opt.labelKo.trim(),
          labelEn: opt.labelEn.trim(),
          promptText: opt.promptText.trim(),
        }))
      : undefined;
    return {
      key: item.key.trim(),
      token: item.token.trim(),
      labelKo: item.labelKo.trim(),
      labelEn: item.labelEn.trim(),
      ...(placeholderKo ? { placeholderKo } : {}),
      ...(placeholderEn ? { placeholderEn } : {}),
      maxLength: effectiveMaxLength(item),
      pattern: item.pattern,
      required: item.required,
      ...(defaultValue ? { defaultValue } : {}),
      ...(options ? { options } : {}),
    };
  });
}

/**
 * Editable custom text input slot builder for `/admin/prompts/new` and `/admin/prompts/[id]`.
 *
 * Emits `textInputsJson` into the surrounding `<OpForm>` so `prompt.create` and `prompt.update`
 * validate and persist `prompt_items.text_inputs` atomically alongside other generation fields.
 */
export function TemplateTextInputs({
  initialItems,
  schemaReady,
  promptText,
  labels,
}: TemplateTextInputsProps) {
  const [items, setItems] = useState<TemplateTextInputSpec[]>(() =>
    initialItems.map((item) => ({ ...item })),
  );

  const serialized = useMemo(() => {
    if (!schemaReady) return '';
    const cleaned = cleanItemsForSave(items);
    return cleaned.length === 0 ? '[]' : JSON.stringify(cleaned);
  }, [schemaReady, items]);

  const atCap = items.length >= TEMPLATE_TEXT_INPUT_MAX_SLOTS;

  const addEnglishNamePreset = () => {
    if (!schemaReady || atCap) return;
    setItems((prev) => {
      if (prev.length >= TEMPLATE_TEXT_INPUT_MAX_SLOTS) return prev;
      const { key, token } = uniqueSlotIdentity(prev, 'custom_name', 'CUSTOM_NAME');
      return [
        ...prev,
        {
          key,
          token,
          labelKo: '영문 이름',
          labelEn: 'Name (English)',
          placeholderKo: '예: MINJI',
          placeholderEn: 'e.g. MINJI',
          maxLength: TEMPLATE_TEXT_INPUT_LATIN_NAME_MAX_LENGTH,
          pattern: 'latin_name',
          required: true,
        },
      ];
    });
  };

  const addAmbientLanguagePreset = () => {
    if (!schemaReady || atCap) return;
    setItems((prev) => {
      if (prev.length >= TEMPLATE_TEXT_INPUT_MAX_SLOTS) return prev;
      const { key, token } = uniqueSlotIdentity(prev, 'ambient_language', 'AMBIENT_SPEECH_DIRECTIVE');
      return [
        ...prev,
        {
          ...AMBIENT_LANGUAGE_TEXT_INPUT_PRESET,
          key,
          token,
          options: AMBIENT_LANGUAGE_TEXT_INPUT_PRESET.options?.map((opt) => ({ ...opt })),
        },
      ];
    });
  };

  const addBlankSlot = () => {
    if (!schemaReady || atCap) return;
    setItems((prev) => {
      if (prev.length >= TEMPLATE_TEXT_INPUT_MAX_SLOTS) return prev;
      const { key, token } = uniqueSlotIdentity(prev, 'custom_text', 'CUSTOM_TEXT');
      return [
        ...prev,
        {
          key,
          token,
          labelKo: '',
          labelEn: '',
          maxLength: 40,
          pattern: 'free_short',
          required: true,
        },
      ];
    });
  };

  const updateItem = (index: number, patch: Partial<TemplateTextInputSpec>) => {
    setItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const merged = { ...item, ...patch };
        return {
          ...merged,
          maxLength: effectiveMaxLength({
            maxLength: merged.maxLength,
            pattern: merged.pattern,
          }),
        };
      }),
    );
  };

  const removeItem = (index: number) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  return (
    <details
      open={items.length > 0}
      data-template-text-inputs-editor
      className="rounded-[12px] border border-hairline bg-white p-3.5"
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-[13px] font-semibold text-[var(--admin-ink)]">
        <div className="flex flex-wrap items-center gap-2">
          <span>{labels.heading}</span>
          <span className="admin-pill" data-tone={items.length > 0 ? 'progress' : 'hold'}>
            {interpolate(labels.countBadge, { count: items.length })}
          </span>
        </div>
      </summary>

      <input type="hidden" name="textInputsJson" value={serialized} />

      <div className="mt-3 flex flex-col gap-3 border-t border-hairline pt-3">
        <p className="text-[12px] text-[var(--admin-muted)]">{labels.subheading}</p>

        {!schemaReady ? (
          <p className="rounded-[8px] border border-hairline bg-[var(--admin-canvas)] px-3 py-2 text-[12px] text-[var(--admin-muted)]">
            {labels.schemaMissing}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-add-text-input-preset="latin_name"
                disabled={atCap}
                onClick={addEnglishNamePreset}
                className="admin-btn"
                data-size="sm"
              >
                {labels.addEnglishNamePreset}
              </button>
              <button
                type="button"
                data-add-text-input-preset="ambient_language"
                disabled={atCap}
                onClick={addAmbientLanguagePreset}
                className="admin-btn"
                data-size="sm"
              >
                {labels.addAmbientLanguagePreset}
              </button>
              <button
                type="button"
                data-add-text-input-slot
                disabled={atCap}
                onClick={addBlankSlot}
                className="admin-btn"
                data-size="sm"
              >
                {labels.addSlot}
              </button>
              {atCap ? (
                <span className="text-[11.5px] text-[var(--admin-muted)]">
                  {interpolate(labels.maxSlotsReached, { max: TEMPLATE_TEXT_INPUT_MAX_SLOTS })}
                </span>
              ) : null}
            </div>

            {items.length === 0 ? (
              <p className="rounded-[8px] border border-hairline bg-[var(--admin-canvas)] px-3 py-2.5 text-[12px] text-[var(--admin-muted)]">
                {labels.empty}
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {items.map((item, index) => {
                  const maxCap =
                    item.pattern === 'latin_name'
                      ? TEMPLATE_TEXT_INPUT_LATIN_NAME_MAX_LENGTH
                      : TEMPLATE_TEXT_INPUT_MAX_LENGTH_CAP;
                  const tokenUsed =
                    typeof promptText === 'string' && item.token.trim().length > 0
                      ? promptText.includes(item.token.trim())
                      : null;
                  const defaultCheck =
                    item.defaultValue && item.defaultValue.trim().length > 0
                      ? validateCustomTextInputField(item, item.defaultValue)
                      : { ok: true as const };

                  return (
                    <div
                      key={index}
                      data-text-input-slot={index}
                      className="rounded-[10px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-3"
                    >
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11.5px] font-semibold text-[var(--admin-ink)]">
                            #{index + 1} {item.key || 'slot'}
                          </span>
                          {tokenUsed !== null ? (
                            <span
                              className="admin-pill"
                              data-tone={tokenUsed ? 'done' : 'warn'}
                            >
                              {tokenUsed ? labels.tokenMatched : labels.tokenMissing}
                            </span>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          data-remove-text-input-slot={index}
                          data-size="sm"
                          onClick={() => removeItem(index)}
                          className="admin-btn admin-text-danger hover:border-[var(--op-danger-ink)] hover:bg-[var(--op-danger-bg)]"
                        >
                          {labels.removeSlot}
                        </button>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <label className="flex flex-col gap-1 text-[11.5px]">
                          <span className="font-medium text-[var(--admin-body)]">{labels.keyLabel}</span>
                          <input
                            type="text"
                            value={item.key}
                            maxLength={32}
                            onChange={(ev) => updateItem(index, { key: ev.target.value })}
                            placeholder={labels.keyHint}
                            className="admin-input px-2.5 py-1.5 font-mono text-[12px]"
                          />
                          <span className="text-[10.5px] text-[var(--admin-muted)]">{labels.keyHint}</span>
                        </label>

                        <label className="flex flex-col gap-1 text-[11.5px]">
                          <span className="font-medium text-[var(--admin-body)]">{labels.tokenLabel}</span>
                          <input
                            type="text"
                            value={item.token}
                            onChange={(ev) => updateItem(index, { token: ev.target.value })}
                            placeholder="[CUSTOM_NAME]"
                            className="admin-input px-2.5 py-1.5 font-mono text-[12px]"
                          />
                          <span className="text-[10.5px] text-[var(--admin-muted)]">{labels.tokenHint}</span>
                        </label>

                        <label className="flex flex-col gap-1 text-[11.5px]">
                          <span className="font-medium text-[var(--admin-body)]">{labels.labelKoLabel}</span>
                          <input
                            type="text"
                            value={item.labelKo}
                            onChange={(ev) => updateItem(index, { labelKo: ev.target.value })}
                            placeholder="예: 영문 이름"
                            className="admin-input px-2.5 py-1.5 text-[12.5px]"
                          />
                        </label>

                        <label className="flex flex-col gap-1 text-[11.5px]">
                          <span className="font-medium text-[var(--admin-body)]">{labels.labelEnLabel}</span>
                          <input
                            type="text"
                            value={item.labelEn}
                            onChange={(ev) => updateItem(index, { labelEn: ev.target.value })}
                            placeholder="e.g. Name (English)"
                            className="admin-input px-2.5 py-1.5 text-[12.5px]"
                          />
                        </label>

                        <label className="flex flex-col gap-1 text-[11.5px]">
                          <span className="font-medium text-[var(--admin-body)]">{labels.placeholderKoLabel}</span>
                          <input
                            type="text"
                            value={item.placeholderKo ?? ''}
                            onChange={(ev) => updateItem(index, { placeholderKo: ev.target.value })}
                            placeholder="예: MINJI"
                            className="admin-input px-2.5 py-1.5 text-[12.5px]"
                          />
                        </label>

                        <label className="flex flex-col gap-1 text-[11.5px]">
                          <span className="font-medium text-[var(--admin-body)]">{labels.placeholderEnLabel}</span>
                          <input
                            type="text"
                            value={item.placeholderEn ?? ''}
                            onChange={(ev) => updateItem(index, { placeholderEn: ev.target.value })}
                            placeholder="e.g. MINJI"
                            className="admin-input px-2.5 py-1.5 text-[12.5px]"
                          />
                        </label>
                      </div>

                      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
                        <label className="flex flex-col gap-1 text-[11.5px]">
                          <span className="font-medium text-[var(--admin-body)]">{labels.patternLabel}</span>
                          <select
                            value={item.pattern}
                            onChange={(ev) =>
                              updateItem(index, {
                                pattern: ev.target.value as TemplateTextInputPattern,
                              })
                            }
                            className="admin-input px-2.5 py-1.5 text-[12.5px]"
                          >
                            {TEMPLATE_TEXT_INPUT_PATTERNS.map((pat) => (
                              <option key={pat} value={pat}>
                                {labels.patterns[pat]}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex flex-col gap-1 text-[11.5px]">
                          <span className="font-medium text-[var(--admin-body)]">{labels.maxLengthLabel}</span>
                          <input
                            type="number"
                            min={1}
                            max={maxCap}
                            value={item.maxLength}
                            onChange={(ev) => {
                              const parsed = Number.parseInt(ev.target.value, 10);
                              updateItem(index, {
                                maxLength: Number.isFinite(parsed) && parsed >= 1 ? parsed : maxCap,
                              });
                            }}
                            className="admin-input px-2.5 py-1.5 font-mono text-[12.5px]"
                          />
                        </label>

                        <label className="flex flex-col gap-1 text-[11.5px]">
                          <span className="font-medium text-[var(--admin-body)]">{labels.defaultValueLabel}</span>
                          <input
                            type="text"
                            value={item.defaultValue ?? ''}
                            maxLength={maxCap}
                            onChange={(ev) => updateItem(index, { defaultValue: ev.target.value })}
                            className="admin-input px-2.5 py-1.5 text-[12.5px]"
                          />
                        </label>
                      </div>

                      {!defaultCheck.ok ? (
                        <p className="admin-text-danger mt-2 text-[11.5px]">
                          {labels.defaultValueInvalid}
                        </p>
                      ) : null}

                      {item.options && item.options.length > 0 ? (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--admin-muted)]">
                          <span className="font-medium text-[var(--admin-body)]">
                            {interpolate(labels.optionsSummaryLabel, { count: item.options.length })}:
                          </span>
                          {item.options.map((opt) => (
                            <span
                              key={opt.value}
                              className="rounded-full border border-hairline bg-white px-2 py-0.5 text-[11px] text-[var(--admin-ink)]"
                            >
                              {opt.labelKo} ({opt.value})
                            </span>
                          ))}
                        </div>
                      ) : null}

                      <label className="mt-2.5 inline-flex items-center gap-2 text-[12px] font-medium text-[var(--admin-ink)]">
                        <input
                          type="checkbox"
                          checked={item.required}
                          onChange={(ev) => updateItem(index, { required: ev.target.checked })}
                          className="h-3.5 w-3.5"
                          style={{ accentColor: '#09090b' }}
                        />
                        {labels.requiredLabel}
                      </label>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </details>
  );
}
