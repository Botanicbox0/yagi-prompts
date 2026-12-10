import type { Dictionary } from '@/lib/i18n/dictionaries';
import { interpolate } from '@/lib/i18n/format';
import type { PersonalDirectorSpec } from './schema';

/**
 * Shared client-safe formatter converting `PersonalDirectorSpec` into concise summary lines for
 * both `/admin/prompts/qc` (`QcRunCard`) and `/admin/renders/[id]` (`RenderPromptPanel`).
 */
export function formatDirectorSpecSummaryLines(
  spec: PersonalDirectorSpec | null | undefined,
  dict: Dictionary,
): string[] {
  if (!spec) return [];
  const qc = dict.adminConsole.promptsQc;
  const lines: string[] = [];
  if (spec.userMessage && spec.userMessage.trim()) {
    lines.push(spec.userMessage.trim());
  }
  if (spec.sheet) {
    for (const item of spec.sheet.change) {
      const slotLabel = dict.editSheet.slots[item.slot] ?? item.slot;
      const range = item.shots
        ? ` (${
            item.shots.from === item.shots.to
              ? interpolate(dict.editSheet.shotOne, { n: item.shots.from })
              : interpolate(dict.editSheet.shotRange, { from: item.shots.from, to: item.shots.to })
          })`
        : '';
      lines.push(`[${dict.editSheet.changeHeading} · ${slotLabel}] ${item.text}${range}`);
    }
    for (const kept of spec.sheet.keep) {
      lines.push(`[${dict.editSheet.keepHeading}] ${kept}`);
    }
    for (const excl of spec.sheet.exclude) {
      lines.push(`[${dict.editSheet.excludeHeading}] ${excl}`);
    }
  } else if (spec.summaryChips && spec.summaryChips.length > 0) {
    for (const chip of spec.summaryChips) {
      lines.push(`[${chip.labelKo}] ${chip.summaryKo}`);
    }
  }
  if (spec.own?.includes('hair')) lines.push(qc.ownHairLabel);
  if (spec.own?.includes('makeup')) lines.push(qc.ownMakeupLabel);
  if (spec.audioMode === 'bgm') {
    lines.push(interpolate(qc.bgmLabel, { mood: spec.bgmMood ?? 'cinematic' }));
  }
  return lines;
}
