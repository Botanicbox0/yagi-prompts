import { ALL_ATLAS_CAPTURE_SCREENS, type ScreenAtlasEntry } from '@/lib/design/screen-atlas';

export interface LoomSsotPacket {
  entry: ScreenAtlasEntry;
  brief: string;
  theme: 'light' | 'dark';
  tasteRulings: string[];
  targetSourcePreview: string;
  designRules: string[];
  bannedCustomerTerms: readonly string[];
}

export const LOOM_BANNED_CUSTOMER_TERMS = [
  'RECIPE V2',
  'STAGE 01',
  '{{selfie}}',
  'owl-p-v1',
  'Slack',
  '슬랙',
  'A2UI',
  'PRODUCTION NOTE',
  'Higgsfield',
] as const;

/**
 * Extracts the most recent founder taste rows from `docs/design/TASTE.md` markdown table
 * so every variant agent sees what TWINGS explicitly approved and rejected before sketching.
 */
export function extractRecentTasteRulings(tasteMarkdown: string, limit = 10): string[] {
  const rows = tasteMarkdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^\|\s*20\d{2}-\d{2}-\d{2}\s*\|/.test(line));
  return rows.slice(-limit);
}

export function inferThemeForEntry(entry: ScreenAtlasEntry): 'light' | 'dark' {
  if (
    entry.id === 'consumer-direct-studio' ||
    entry.id === 'auth-consumer-direct' ||
    entry.id === 'consumer-maker-profile' ||
    entry.id === 'auth-consumer-maker-profile' ||
    entry.id === 'app-account' ||
    entry.id === 'consumer-brands-landing'
  ) {
    return 'dark';
  }
  return 'light';
}

export function buildLoomSsotPacket({
  screenId,
  brief,
  tasteMarkdown,
  targetSource,
}: {
  screenId: string;
  brief: string;
  tasteMarkdown: string;
  targetSource: string;
}): LoomSsotPacket {
  const entry = ALL_ATLAS_CAPTURE_SCREENS.find((item) => item.id === screenId);
  if (!entry) {
    throw new Error(`Unknown screenId "${screenId}" in ALL_ATLAS_CAPTURE_SCREENS.`);
  }
  const theme = inferThemeForEntry(entry);
  const tasteRulings = extractRecentTasteRulings(tasteMarkdown, 10);
  const designRules =
    theme === 'dark'
      ? [
          'TWINGS v2.4 Obsidian Dark Ladder: canvas #08080A, card #101013, interactive #17171C, ink #EFEFF1, muted #A1A1AA, hairline white/[0.08].',
          'Accent #FF58AE (hover #FF389F) with #09090B ink reserved strictly for 1 primary CTA and active focus ring (max 5% area, zero neon glow).',
          'Typography: Pretendard Variable + break-keep + tabular-nums for all metrics/prices/durations.',
        ]
      : [
          'TWINGS v2.4 Paper White Editorial: canvas #FFFFFF, subtle surface #F6F6F7, ink #09090B, secondary #52525B, muted #63636B/#71717A, hairline #09090B]/[0.08].',
          'Primary actions use monochrome #09090B or single #FF58AE CTA (text link #CC1573). Zero legacy red (#ED1E1E) or blue (#3875C5) on personal surfaces.',
          'Typography: Pretendard Variable + break-keep + tabular-nums; zero generic SaaS boxes or placeholder gradient cards.',
        ];

  return {
    entry,
    brief: brief.trim(),
    theme,
    tasteRulings,
    targetSourcePreview: targetSource.slice(0, 6000),
    designRules,
    bannedCustomerTerms: LOOM_BANNED_CUSTOMER_TERMS,
  };
}

/**
 * Compiles the surgical prompt for Codex CLI (`gpt-6.3-astra`, `model_reasoning_effort="ultra"`).
 * Locks all Korean copy to `./fixture` (`STUDY_FIXTURE`) so Astra focuses 100% on layout,
 * spatial rhythm, visual hierarchy, and click-to-outcome UX without awkward Korean phrasing.
 */
export function buildLoomAstraPrompt({
  studySlug,
  variantFileRel,
  fixtureFileRel,
  packet,
}: {
  studySlug: string;
  variantFileRel: string;
  fixtureFileRel: string;
  packet: LoomSsotPacket;
}): string {
  const { entry, brief, theme, tasteRulings, designRules, bannedCustomerTerms } = packet;
  return [
    `You are designing **Variant D (Outside-the-Box SOTA Challenger)** for TWINGS LOOM study \`${studySlug}\`.`,
    '',
    '## Target Screen SSOT',
    `- Screen ID: \`${entry.id}\` (${entry.title.ko} / ${entry.title.en})`,
    `- Production Route: \`${entry.samplePath}\` (\`${entry.file}\`)`,
    `- Surface: \`${entry.surface}\` | Theme: \`${theme}\``,
    `- Screen Intent: ${entry.intent.ko}`,
    `- Primary Action: ${entry.primaryAction.ko}`,
    ...(entry.designDecisions?.length
      ? ['- Locked Design Decisions:', ...entry.designDecisions.map((d) => `  - ${d}`)]
      : []),
    '',
    '## Founder Brief',
    brief,
    '',
    '## TWINGS Design System Rules (Non-Negotiable)',
    ...designRules.map((rule) => `- ${rule}`),
    `- NEVER expose internal terms in customer UI: ${bannedCustomerTerms.join(', ')}.`,
    '- Think outside the box on spatial rhythm, visual hierarchy, progressive disclosure, and interaction flow — NOT generic SaaS card grids or AI slop.',
    '- Consider what happens on click, hover, empty states, and 390px mobile viewport.',
    '',
    '## Recent Founder Taste Rulings (docs/design/TASTE.md)',
    ...(tasteRulings.length ? tasteRulings : ['- (No table rows found)']),
    '',
    '## Strict File & Copy Contract',
    `1. Read \`${fixtureFileRel}\` and \`${entry.file}\` first.`,
    `2. Edit ONLY \`${variantFileRel}\`. Do NOT edit any other file, do NOT commit, and do NOT run full test suites.`,
    '3. Keep `\'use client\';` at line 1 and `export default function VariantD({ state }: { state: string })`.',
    '4. Reuse ALL Korean strings from `STUDY_FIXTURE` in `./fixture` — do NOT invent unnatural Korean copy.',
    '5. Support every state id declared in `STUDY_FIXTURE.states` (default, filtered/active, empty, etc.) cleanly.',
    '6. Keep imports strictly browser-safe (React, Tailwind classes, `./fixture`, and `components/ui/*` if needed; NO `server-only`, NO `node:*`, NO admin/brand-app imports).',
  ].join('\n');
}
