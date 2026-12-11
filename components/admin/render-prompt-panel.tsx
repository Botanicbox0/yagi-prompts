'use client';

import { useState } from 'react';
import type { CompiledPromptInputHandle } from '@/lib/renders/compiled-prompt';

export type AdminRenderPromptSourceKind =
  | 'compiled_snapshot'
  | 'subscription_prepared'
  | 'recipe_snapshot'
  | 'version_reconstructed'
  | 'current_template_fallback';

export interface RenderPromptPanelStep {
  stepId: string;
  kind: 'image' | 'video';
  engine: string;
  prompt: string;
  inputs?: CompiledPromptInputHandle[];
  aspect?: string;
  resolution?: string | null;
  seconds?: number | null;
}

export interface RenderPromptPanelProps {
  source: AdminRenderPromptSourceKind;
  mode: 'single' | 'recipe';
  templateVersion: number;
  promptText: string | null;
  steps: RenderPromptPanelStep[];
  customTextInputs: Record<string, string> | null;
  directorLines: string[];
  selectedFrames: number[] | null;
  labels: {
    heading: string;
    copyPrompt: string;
    copied: string;
    expandPrompt: string;
    collapsePrompt: string;
    versionChip: string;
    charsChip: string;
    stepHeading: string;
    stepInputsLabel: string;
    customTextInputsLabel: string;
    directorSpecLabel: string;
    selectedFramesLabel: string;
    emptyPrompt: string;
    sources: Record<AdminRenderPromptSourceKind, string>;
  };
}

function PromptCopyBlock({
  text,
  copyLabel,
  copiedLabel,
  expandLabel,
  collapseLabel,
  charsLabel,
  testAttr,
}: {
  text: string;
  copyLabel: string;
  copiedLabel: string;
  expandLabel: string;
  collapseLabel: string;
  charsLabel: string;
  testAttr?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const lineCount = text.split(/\r?\n/).length;
  const isLong = lineCount > 16 || text.length > 900;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in SSR / constrained browser contexts.
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11.5px] text-[var(--admin-muted)]">{charsLabel}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {isLong ? (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              data-size="sm"
              className="admin-btn"
            >
              {expanded ? collapseLabel : expandLabel.replace('{lines}', String(lineCount))}
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleCopy}
            data-size="sm"
            className="admin-btn"
          >
            {copied ? copiedLabel : copyLabel}
          </button>
        </div>
      </div>
      <pre
        data-admin-render-prompt-text={testAttr}
        className={`overflow-x-auto whitespace-pre-wrap break-words rounded-[10px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-3.5 font-mono text-[12px] leading-relaxed text-[var(--admin-ink)] ${
          isLong && !expanded ? 'max-h-72 overflow-y-auto' : ''
        }`}
      >
        {text}
      </pre>
    </div>
  );
}

/**
 * Full-width prompt and run-input inspection section rendered on `/admin/renders/[id]`.
 */
export function RenderPromptPanel({
  source,
  mode,
  templateVersion,
  promptText,
  steps,
  customTextInputs,
  directorLines,
  selectedFrames,
  labels,
}: RenderPromptPanelProps) {
  const textEntries = customTextInputs ? Object.entries(customTextInputs) : [];
  const sourceLabel = labels.sources[source].replace('{version}', String(templateVersion));
  const versionLabel = labels.versionChip.replace('{version}', String(templateVersion));
  const fullCombinedCopy =
    mode === 'recipe' && steps.length > 0
      ? steps.map((step, i) => `[Step ${i + 1}: ${step.stepId} (${step.engine})]\n${step.prompt}`).join('\n\n')
      : (promptText ?? '');

  return (
    <section
      className="admin-section"
      data-admin-render-prompt={source}
      aria-labelledby="render-prompt-heading"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="render-prompt-heading">{labels.heading}</h2>
          <span
            className="admin-pill"
            data-tone={source === 'compiled_snapshot' ? 'done' : 'action'}
          >
            {sourceLabel}
          </span>
          <span className="admin-pill">{versionLabel}</span>
        </div>
      </div>

      {textEntries.length > 0 || directorLines.length > 0 || (selectedFrames && selectedFrames.length > 0) ? (
        <div className="mb-3.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {textEntries.length > 0 ? (
            <div
              data-admin-render-custom-text-inputs
              className="rounded-[10px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-3"
            >
              <p className="mb-1.5 text-[11px] font-semibold text-[var(--admin-muted)]">
                {labels.customTextInputsLabel}
              </p>
              <ul className="space-y-1 text-[12px]">
                {textEntries.map(([key, value]) => (
                  <li key={key} className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[var(--admin-muted)]">{key}</span>
                    <span className="font-medium text-[var(--admin-ink)]">{value}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {directorLines.length > 0 ? (
            <div
              data-admin-render-director-spec
              className="rounded-[10px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-3"
            >
              <p className="mb-1.5 text-[11px] font-semibold text-[var(--admin-muted)]">
                {labels.directorSpecLabel}
              </p>
              <ul className="space-y-1 text-[12px] text-[var(--admin-ink)]">
                {directorLines.map((line, index) => (
                  <li key={`${index}-${line.slice(0, 24)}`} className="break-words">
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {selectedFrames && selectedFrames.length > 0 ? (
            <div
              data-admin-render-selected-frames
              className="rounded-[10px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] p-3"
            >
              <p className="mb-1.5 text-[11px] font-semibold text-[var(--admin-muted)]">
                {labels.selectedFramesLabel}
              </p>
              <p className="font-mono text-[12px] text-[var(--admin-ink)]">
                {selectedFrames.map((f) => `#${f + 1}`).join(', ')}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {mode === 'recipe' && steps.length > 0 ? (
        <div className="space-y-3" data-admin-render-recipe-prompts>
          {steps.map((step, index) => (
            <div
              key={step.stepId}
              data-admin-render-prompt-step={step.stepId}
              className="rounded-[12px] border border-[var(--admin-line)] bg-white p-3.5"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <strong className="text-[13px] font-semibold text-[var(--admin-ink)]">
                    {labels.stepHeading
                      .replace('{index}', String(index + 1))
                      .replace('{stepId}', step.stepId)}
                  </strong>
                  <span className="admin-pill">{step.kind}</span>
                  <span className="admin-pill">{step.engine}</span>
                  {step.aspect ? <span className="admin-pill">{step.aspect}</span> : null}
                  {step.resolution ? <span className="admin-pill">{step.resolution}</span> : null}
                  {typeof step.seconds === 'number' ? <span className="admin-pill">{step.seconds}s</span> : null}
                </div>
              </div>
              {step.inputs && step.inputs.length > 0 ? (
                <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-medium text-[var(--admin-muted)]">{labels.stepInputsLabel}:</span>
                  {step.inputs.map((input) => (
                    <span
                      key={`${step.stepId}-${input.handle}`}
                      className="rounded-[6px] border border-[var(--admin-line)] bg-[var(--admin-canvas)] px-1.5 py-0.5 font-mono text-[var(--admin-ink)]"
                    >
                      {input.handle} → {input.name}
                    </span>
                  ))}
                </div>
              ) : null}
              <PromptCopyBlock
                text={step.prompt}
                copyLabel={labels.copyPrompt}
                copiedLabel={labels.copied}
                expandLabel={labels.expandPrompt}
                collapseLabel={labels.collapsePrompt}
                charsLabel={labels.charsChip.replace('{chars}', step.prompt.length.toLocaleString())}
                testAttr={step.stepId}
              />
            </div>
          ))}
        </div>
      ) : fullCombinedCopy ? (
        <PromptCopyBlock
          text={fullCombinedCopy}
          copyLabel={labels.copyPrompt}
          copiedLabel={labels.copied}
          expandLabel={labels.expandPrompt}
          collapseLabel={labels.collapsePrompt}
          charsLabel={labels.charsChip.replace('{chars}', fullCombinedCopy.length.toLocaleString())}
          testAttr="single"
        />
      ) : (
        <p className="admin-empty">{labels.emptyPrompt}</p>
      )}
    </section>
  );
}
