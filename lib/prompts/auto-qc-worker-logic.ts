import { z } from 'zod';
import { QC_VERDICTS } from '@/lib/prompts/qc-types';

/**
 * Pure prompt-building, frame-sampling, and structured JSON output parser for the local
 * Hydrogen (`gemini-4-hydrogen-high`) visual Template QC worker (`scripts/template-qc-hydrogen-worker.ts`).
 */

export const HydrogenQcVerdictSchema = z.object({
  verdict: z.enum(QC_VERDICTS),
  confidence: z.number().min(0).max(1),
  summary: z.string().trim().min(1).max(1000),
  checks: z
    .object({
      similarity: z.number().min(0).max(1).optional(),
      templateMatch: z.number().min(0).max(1).optional(),
      artifactsDetected: z.boolean().optional(),
      aspectMatch: z.boolean().optional(),
      notes: z.string().trim().max(400).optional(),
    })
    .optional(),
});

export type HydrogenQcVerdict = z.infer<typeof HydrogenQcVerdictSchema>;

export interface HydrogenQcPromptJobInput {
  autoJobId: string;
  slug: string;
  title: string;
  titleKo: string | null;
  medium: 'image' | 'video';
  cast: 'solo' | 'couple' | 'pet';
  look: 'any' | 'female' | 'male';
  engine: string | null;
  aspectDefault: string | null;
  runtimeSeconds: number | null;
  versionNumber: number;
  targetResolution: string;
  promptText: string;
  subjectLabel: string | null;
  subjectLabelKo: string | null;
}

export function computeKeyframeFractions(count = 4): number[] {
  const n = Math.max(1, Math.min(8, Math.floor(count)));
  if (n === 1) return [0.5];
  if (n === 4) return [0.1, 0.35, 0.65, 0.9];
  const fractions: number[] = [];
  for (let i = 0; i < n; i += 1) {
    fractions.push(Math.round((0.1 + (0.8 * i) / (n - 1)) * 100) / 100);
  }
  return fractions;
}

export function buildHydrogenQcPrompt(args: {
  job: HydrogenQcPromptJobInput;
  subjectImagePath: string;
  templatePreviewPaths: readonly string[];
  resultPaths: readonly string[];
  resultJsonOutPath: string;
}): string {
  const titleLine = args.job.titleKo ? `${args.job.titleKo} (${args.job.title})` : args.job.title;
  const previewList =
    args.templatePreviewPaths.length > 0
      ? args.templatePreviewPaths.map((p, i) => `  - Preview ${i + 1}: ${p}`).join('\n')
      : '  - (none saved yet; compare against prompt intent below)';
  const resultList = args.resultPaths.map((p, i) => `  - Output ${i + 1}: ${p}`).join('\n');

  return [
    'You are the TWINGS Automated Template Visual QC Reviewer.',
    'Do NOT modify any repository files. Your ONLY task is to inspect the local images listed below using read_file and write one valid JSON file at the exact output path.',
    '',
    '## Template Metadata',
    `- Auto-QC Job ID: ${args.job.autoJobId}`,
    `- Slug: ${args.job.slug} (v${args.job.versionNumber})`,
    `- Title: ${titleLine}`,
    `- Medium / Engine / Quality: ${args.job.medium} / ${args.job.engine ?? 'default'} / ${args.job.targetResolution}`,
    `- Cast / Target Look / Aspect: ${args.job.cast} / ${args.job.look} / ${args.job.aspectDefault ?? 'default'}`,
    `- Standard Subject: ${args.job.subjectLabelKo ?? args.job.subjectLabel ?? 'default subject'}`,
    '',
    '## Template Prompt Intent',
    '```text',
    args.job.promptText.slice(0, 6000),
    '```',
    '',
    '## Local Files to Visually Inspect with read_file',
    `1. Input Standard Subject Face:\n  - ${args.subjectImagePath}`,
    `2. Template Showcase / Reference Frames:\n${previewList}`,
    `3. Generated 720p/Image Output Frames to Judge:\n${resultList}`,
    '',
    '## Visual QC Rubric',
    '- **similarity** (0..1): Does the generated face clearly match the input subject identity (bone structure, eyes, nose, lips, skin tone, hair behavior allowed by template) without melting or drifting into a different person?',
    '- **templateMatch** (0..1): Does the output match the template showcase framing, camera movement/composition, outfit/setting mood, and prompt description?',
    '- **artifactsDetected** (boolean): True if you see severe anatomy glitches (extra limbs/fingers, distorted eyes/mouth, double face, broken lip-sync, garbled text overlay, heavy blur/flicker) or wrong cast.',
    '- **aspectMatch** (boolean): True if framing matches expected aspect without corrupted letterbox/cropping.',
    '',
    '## Verdict Policy',
    '- Return `verdict: "pass"` with `confidence >= 0.85` ONLY when identity preservation is strong, output matches template intent/showcase cleanly, and there are no noticeable defects.',
    '- Return `verdict: "fail"` when the face clearly mismatches the subject, the scene completely ignores the template, or severe artifacts make it unpublishable.',
    '- Return `verdict: "hold"` (or `confidence < 0.85`) when borderline or uncertain so a human team member reviews it.',
    '- Write concise Korean explanations for `summary` and `checks.notes` (1-2 factual sentences, no hype words).',
    '',
    `## Required Output File`,
    `Write pure UTF-8 JSON ONLY (no markdown fence in file) to: ${args.resultJsonOutPath}`,
    'Schema:',
    '{"verdict":"pass|hold|fail","confidence":0.92,"summary":"한국어 1~2문장 요약","checks":{"similarity":0.91,"templateMatch":0.94,"artifactsDetected":false,"aspectMatch":true,"notes":"핵심 관찰 사실"}}',
  ].join('\n');
}

export function parseHydrogenQcOutput(rawText: string): HydrogenQcVerdict | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const candidates: string[] = [trimmed];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1]) {
    candidates.unshift(fenced[1].trim());
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      const validated = HydrogenQcVerdictSchema.safeParse(parsed);
      if (validated.success) {
        return validated.data;
      }
    } catch {
      // Try next extracted JSON slice.
    }
  }
  return null;
}
