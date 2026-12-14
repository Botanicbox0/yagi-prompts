'use client';

import type { TemplateChatStudioCopy } from '@/messages/template-chat-studio';
import type { TemplateAudience } from '@/lib/template-look/look';

export interface TemplateChatEngineOption {
  id: string;
  label: string;
  kind: 'image' | 'video';
}

export interface TemplateChatWorkbenchProps {
  variant: 'personal' | 'admin';
  copy: TemplateChatStudioCopy;
  medium: 'video' | 'image';
  look: TemplateAudience;
  engineMode: 'auto' | 'manual';
  manualEngine: string;
  engines: readonly TemplateChatEngineOption[];
  disabled?: boolean;
  onSelectStarter: (choice: 'video' | 'image' | 'import') => void;
  onChangeLook: (look: TemplateAudience) => void;
  onChangeEngineMode: (mode: 'auto' | 'manual') => void;
  onChangeManualEngine: (engineId: string) => void;
}

export function TemplateChatWorkbench({
  variant,
  copy,
  medium,
  look,
  engineMode,
  manualEngine,
  engines,
  disabled = false,
  onSelectStarter,
  onChangeLook,
  onChangeEngineMode,
  onChangeManualEngine,
}: TemplateChatWorkbenchProps) {
  const autoBadge = medium === 'video' ? copy.modelAutoBadgeVideo : copy.modelAutoBadgeImage;
  const filteredEngines = engines.filter((e) => e.kind === medium);
  const activeBorder = variant === 'personal' ? 'border-[#09090B] bg-[#09090B] text-white' : 'border-[#09090B] bg-[#09090B] text-white';

  return (
    <section
      data-template-chat-workbench={variant}
      className="space-y-4 rounded-2xl border border-[#ECECEF] bg-white p-5"
    >
      {/* 1. Conversational Starter: 어떤 템플릿을 만들까요? */}
      <div data-template-chat-starter className="space-y-2.5">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#09090B]">{copy.starterQuestion}</h2>
          <p className="mt-0.5 text-xs text-[#63636B]">{copy.starterHint}</p>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            data-starter-medium="video"
            aria-pressed={medium === 'video'}
            disabled={disabled}
            onClick={() => onSelectStarter('video')}
            className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors ${
              medium === 'video'
                ? activeBorder
                : 'border-[#E4E4E7] bg-[#F6F6F7] text-[#09090B] hover:border-[#09090B]'
            }`}
          >
            <span className="text-xs font-semibold">{copy.starterVideo}</span>
            <span className={`text-[11px] leading-snug ${medium === 'video' ? 'text-white/80' : 'text-[#63636B]'}`}>
              {copy.starterVideoDesc}
            </span>
          </button>

          <button
            type="button"
            data-starter-medium="image"
            aria-pressed={medium === 'image'}
            disabled={disabled}
            onClick={() => onSelectStarter('image')}
            className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors ${
              medium === 'image'
                ? activeBorder
                : 'border-[#E4E4E7] bg-[#F6F6F7] text-[#09090B] hover:border-[#09090B]'
            }`}
          >
            <span className="text-xs font-semibold">{copy.starterImage}</span>
            <span className={`text-[11px] leading-snug ${medium === 'image' ? 'text-white/80' : 'text-[#63636B]'}`}>
              {copy.starterImageDesc}
            </span>
          </button>

          <button
            type="button"
            data-starter-medium="import"
            disabled={disabled}
            onClick={() => onSelectStarter('import')}
            className="flex flex-col items-start gap-1 rounded-xl border border-[#E4E4E7] bg-[#F6F6F7] p-3 text-left text-[#09090B] transition-colors hover:border-[#09090B]"
          >
            <span className="text-xs font-semibold">{copy.starterImport}</span>
            <span className="text-[11px] leading-snug text-[#63636B]">{copy.starterImportDesc}</span>
          </button>
        </div>
      </div>

      {/* 2. Target Gender / Look: 여성 · 남성 · 둘 다 */}
      <div data-template-look-picker className="space-y-2 border-t border-[#ECECEF] pt-3.5">
        <p className="text-xs font-semibold text-[#09090B]">{copy.lookQuestion}</p>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { value: 'female', label: copy.lookFemale },
              { value: 'male', label: copy.lookMale },
              { value: 'any', label: copy.lookAny },
            ] as const
          ).map((item) => {
            const active = look === item.value;
            return (
              <button
                key={item.value}
                type="button"
                data-look-option={item.value}
                {...(variant === 'personal' ? { 'data-recipe-look': item.value } : {})}
                aria-pressed={active}
                disabled={disabled}
                onClick={() => onChangeLook(item.value)}
                className={`min-h-9 rounded-full border px-4 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[#09090B] bg-[#09090B] text-white'
                    : 'border-[#E4E4E7] bg-[#F6F6F7] text-[#52525B] hover:border-[#09090B] hover:text-[#09090B]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-[#63636B]">{copy.lookHint}</p>
      </div>

      {/* 3. Model Selection: Auto Default + Optional Manual Override */}
      <div data-template-engine-picker className="space-y-2 border-t border-[#ECECEF] pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#09090B]">{copy.modelLabel}</span>
          <div className="inline-flex rounded-full border border-[#E4E4E7] bg-[#F6F6F7] p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              data-engine-mode="auto"
              aria-pressed={engineMode === 'auto'}
              disabled={disabled}
              onClick={() => onChangeEngineMode('auto')}
              className={`rounded-full px-3 py-1 transition-colors ${
                engineMode === 'auto' ? 'bg-[#09090B] text-white' : 'text-[#52525B] hover:text-[#09090B]'
              }`}
            >
              {copy.modelAutoPill}
            </button>
            <button
              type="button"
              data-engine-mode="manual"
              aria-pressed={engineMode === 'manual'}
              disabled={disabled}
              onClick={() => onChangeEngineMode('manual')}
              className={`rounded-full px-3 py-1 transition-colors ${
                engineMode === 'manual' ? 'bg-[#09090B] text-white' : 'text-[#52525B] hover:text-[#09090B]'
              }`}
            >
              {copy.modelManualLabel}
            </button>
          </div>
        </div>

        {engineMode === 'auto' ? (
          <p className="rounded-xl bg-[#F6F6F7] px-3 py-2 text-[11.5px] font-medium text-[#09090B]">
            {autoBadge}
          </p>
        ) : (
          <select
            aria-label={copy.modelLabel}
            value={manualEngine}
            disabled={disabled}
            onChange={(e) => onChangeManualEngine(e.target.value)}
            className="w-full rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B]"
          >
            {filteredEngines.map((eng) => (
              <option key={eng.id} value={eng.id}>
                {eng.label}
              </option>
            ))}
          </select>
        )}
        <p className="text-[11px] text-[#63636B]">{copy.directSelfieNote}</p>
      </div>
    </section>
  );
}
