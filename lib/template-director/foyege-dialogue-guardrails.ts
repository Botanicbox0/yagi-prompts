/**
 * Empirical v6 FOYEGE Pet-Dialogue & Multi-Clip Video Production Guardrails (7 Rules).
 *
 * Distilled from controlled happywan 480p v3->v6 experiments
 * (`D:\dev\Video-Creator\projects\2026-12-16-yunseol-pet-sitcom-template\TWINGS-FOYEGE-VOICE-AND-FLOW-PATCH-SPEC.md`).
 * Pure, browser-safe module used by `template-director`, `scene-plate-helper`, and `manifest-import`.
 */

export type FoyegeGuardrailRuleId =
  | 'hard_one_shot_one_speaker'
  | 'collarbone_down_macro_crop'
  | 'unobstructed_owner_mouth_speech'
  | 'clip_duration_12_18s_linear_path'
  | 'dual_scene_plate_and_prop_noun_hygiene'
  | 'no_swallow_whole_or_boundary_repeat'
  | 'zero_bgm_neutral_headers_and_ko_natural_tone';

export interface FoyegePetDialogueLaw {
  id: FoyegeGuardrailRuleId;
  titleKo: string;
  titleEn: string;
  ruleEn: string;
}

export const COLLARBONE_DOWN_PET_CROP_LOCK_EN =
  'STRICT FRAMING CROP: the top border of the frame cuts strictly BELOW the owner’s collarbone across chest fabric ONLY — STRICTLY ZERO human neck, chin, jaw, lips, mouth, or nose enters any edge or corner of the frame.' as const;

/** The 7 empirical production guardrails verified across v3->v6 pet-dialogue renders. */
export const FOYEGE_PET_DIALOGUE_PRODUCTION_LAWS: readonly FoyegePetDialogueLaw[] = [
  {
    id: 'hard_one_shot_one_speaker',
    titleKo: 'Hard 1-Shot = 1-Speaker 샷·역샷 격리',
    titleEn: 'Hard 1-Shot = 1-Speaker Shot/Reverse-Shot Isolation',
    ruleEn:
      'Never place owner speech and Pet_VO in the same camera shot. Every Pet_VO line must sit inside a dedicated tight solo pet close-up with 0% human face, chin, or lips in frame and the pet’s mouth strictly closed.',
  },
  {
    id: 'collarbone_down_macro_crop',
    titleKo: '포옹·품속 컷 쇄골 아래 크롭 강제',
    titleEn: 'Collarbone-Down Macro Crop on Held/Lap Pet_VO Shots',
    ruleEn: COLLARBONE_DOWN_PET_CROP_LOCK_EN,
  },
  {
    id: 'unobstructed_owner_mouth_speech',
    titleKo: '보호자 발화 중 와인잔·음식 입 가림 금지',
    titleEn: 'Unobstructed Owner Mouth During Spoken Timestamps',
    ruleEn:
      'Never overlap wine-glass sipping or food chewing with owner dialogue timestamps; keep drinks lowered at chest height so lips remain 100% unobstructed while speaking.',
  },
  {
    id: 'clip_duration_12_18s_linear_path',
    titleKo: '멀티컷 12–18초 클립 분할 & 직선 1방향 동선',
    titleEn: '12–18s Multi-Cut Clip Ceiling & Single-Direction Linear Path',
    ruleEn:
      'Split dense multi-cut comedy/chase sequences into 12–18s clips (3–4 cuts) and allow only simple front-open single-direction linear paths (no circular chases around furniture) to prevent pet duplication or subject vanishing.',
  },
  {
    id: 'dual_scene_plate_and_prop_noun_hygiene',
    titleKo: 'Dual Scene Plate & 소품 명사 위생',
    titleEn: 'Dual Scene Plate State Split & Prop Noun Hygiene',
    ruleEn:
      'Use separate pixel-matched `scene_init` (closed lid / empty glass) and `scene_active` (open tray / poured glass) plates across state transitions, and never put animal modifiers like "dog glass" on tabletop props (use neutral material nouns like "tiny empty clear shot glass").',
  },
  {
    id: 'no_swallow_whole_or_boundary_repeat',
    titleKo: '삼키기 프레임 및 클립 경계 동작 반복 금지',
    titleEn: 'Ban Swallow-Whole Frames & Cross-Clip Boundary Action Repeats',
    ruleEn:
      'Replace "swallows whole" with two polite closed-lip chews followed by one brief pink tongue nose-lick (mouth closed) to avoid gaping canine horror frames, and never repeat the previous clip’s ending sigh/beat at 0.0s of the next clip.',
  },
  {
    id: 'zero_bgm_neutral_headers_and_ko_natural_tone',
    titleKo: '무BGM 헤더 장르어 배제 & 한국어 번역투 차단',
    titleEn: 'Neutral Live-Action Headers Under No-BGM & Anti-Translationese Korean',
    ruleEn:
      'Strip "COMEDIC SMASH" / "SITCOM" from timeline headers when enforcing 0% BGM so video engines do not insert pizzicato musical stings, and avoid stiff Korean translationese ("후훗", "이 조그만 거짓말쟁이", "꿈에도 하지 마").',
  },
] as const;

export const KO_TRANSLATIONESE_PATTERNS: readonly { pattern: RegExp; label: string }[] = [
  { pattern: /후훗/u, label: '후훗' },
  { pattern: /이\s*조그만\s*거짓말쟁이/u, label: '이 조그만 거짓말쟁이' },
  { pattern: /꿈에도\s*하지\s*마/u, label: '꿈에도 하지 마' },
  { pattern: /어머나\s*세상에/u, label: '어머나 세상에' },
];

const PROP_NOUN_DOG_GLASS_RE =
  /\b(?:tiny\s+miniature|miniature|tiny|small)\s+(?:dog|puppy|pet)\s+(?:wine\s+|shot\s+)?(?:glass|cup)\b/gi;
const PROP_NOUN_DOG_GLASS_SHORT_RE = /\b(?:dog|puppy|pet)\s+(?:wine\s+|shot\s+)glass\b/gi;
const PROP_NOUN_CAT_CUP_RE = /\b(?:tiny\s+|miniature\s+)?cat\s+(?:wine\s+)?(?:glass|cup)\b/gi;
const SWALLOW_WHOLE_RE = /\bswallows?\s+(?:it\s+)?whole\b/gi;

/**
 * Deterministic sanitizer applying Rules 5, 6, and 7 in-place without disturbing clean prompts.
 */
export function sanitizeFoyegePetDialoguePrompt(
  rawPrompt: string,
  opts?: { noBgm?: boolean },
): string {
  let out = rawPrompt;
  out = out
    .replace(PROP_NOUN_DOG_GLASS_RE, 'tiny empty clear shot glass')
    .replace(PROP_NOUN_DOG_GLASS_SHORT_RE, 'tiny empty clear shot glass')
    .replace(PROP_NOUN_CAT_CUP_RE, 'tiny ceramic espresso cup')
    .replace(
      SWALLOW_WHOLE_RE,
      'gives two polite closed-lip chews followed by one brief pink tongue nose-lick with mouth closed',
    );

  if (opts?.noBgm !== false) {
    out = out
      .replace(/\bCOMEDIC\s+SMASH(?:\s+CUT)?\b/g, 'HARD CUT')
      .replace(/\bSITCOM\b/g, 'LIVE-ACTION VIGNETTE');
  }
  return out;
}

export interface FoyegeGuardrailViolation {
  ruleId: FoyegeGuardrailRuleId;
  stepId?: string;
  detail: string;
}

export interface FoyegeAuditStepInput {
  id: string;
  durationSec: number;
  prompt: string;
  sceneSlot?: string | null;
}

const TIMESTAMP_SHOT_SPLIT_RE = /(?=(?:^|\n)\s*\d+(?:\.\d+)?\s*[–-]\s*\d+(?:\.\d+)?\s*(?:s\b|\|))/;
const OWNER_SPEECH_LINE_RE =
  /^\s*(?:Adult_Woman|Adult_Man|SPEAKER\s*A)\s*\([^)\n]*\)\s*:\s*(?:\{|")/im;
const PET_VO_SPEECH_LINE_RE =
  /^\s*(?:Little_Girl_VO|Little_Boy_VO|Young_Man_VO|Young_Woman_VO|Pet_VO|SPEAKER\s*B)\s*\([^)\n]*\)\s*:\s*(?:\{|")/im;
const TWO_SHOT_RE = /\b(?:two[- ]shot|mid[- ]wide\s+two[- ]shot)\b/i;
const LAP_OR_HUG_RE = /\b(?:in\s+(?:her|his)\s+lap|tucked\s+against|held\s+against|in\s+(?:her|his)\s+arms|chest\s+fabric|scoops?\s+[^.\n]{0,40}lap)\b/i;
const COLLARBONE_CROP_RE = /below\s+(?:the\s+(?:woman|man|owner)[’']?s\s+)?collarbone/i;
const MOUTH_OBSTRUCTION_RE = /\b(?:raises?\s+(?:the\s+)?(?:wine\s+)?glass\s+to\s+(?:her|his)\s+lips|sips?\s+(?:the\s+)?wine|takes?\s+a\s+sip|drinking\s+from\s+(?:the\s+)?(?:wine\s+)?glass)\b/i;
const MOUTH_CLEAR_GUARD_RE = /\b(?:lowered\s+[^.\n]{0,20}chest|mouth\s+(?:stays?\s+)?100%\s+(?:clear|unobstructed)|never\s+raising\s+the\s+glass|after\s+finishing\s+chewing)\b/i;
const CIRCULAR_CHASE_RE = /\b(?:loops?\s+around\s+(?:the\s+)?(?:sofa|couch|table|furniture)|chases?\s+(?:in\s+circles|around\s+the\s+(?:sofa|couch|table))|circles?\s+around\s+the\s+(?:sofa|couch|table))\b/i;
const STATE_MUTATION_RE = /\b(?:pops?\s+(?:the\s+)?clear\s+plastic\s+lid|opens?\s+(?:the\s+)?(?:lid|tray)|pouring\s+[^.\n]{0,40}into\s+(?:the\s+)?(?:previously\s+)?empty)\b/i;
const EXHALE_ENDING_RE = /\b(?:exhale|weary\s+sigh|lets?\s+out\s+a\s+(?:quiet\s+)?(?:flat\s+)?(?:sigh|exhale))\b/i;

/**
 * Audits a multi-step pet-dialogue / live-action narrative recipe against all 7 empirical v6 rules.
 */
export function auditFoyegeDialoguePromptGuardrails(input: {
  steps: readonly FoyegeAuditStepInput[];
  noBgm?: boolean;
  koDialogueLines?: readonly string[];
}): FoyegeGuardrailViolation[] {
  const violations: FoyegeGuardrailViolation[] = [];
  const noBgm = input.noBgm !== false;

  for (let idx = 0; idx < input.steps.length; idx += 1) {
    const step = input.steps[idx]!;
    const shots = step.prompt.split(TIMESTAMP_SHOT_SPLIT_RE).filter((s) => s.trim().length > 0);
    const hasMultiShotTimeline = shots.length >= 3;

    // Rule 1, 2, 3 — Per-shot speech isolation, collarbone-down lap crop, unobstructed owner mouth
    for (const shot of shots) {
      const hasOwnerLine = OWNER_SPEECH_LINE_RE.test(shot);
      const hasPetVoLine = PET_VO_SPEECH_LINE_RE.test(shot);

      if (hasOwnerLine && hasPetVoLine) {
        violations.push({
          ruleId: 'hard_one_shot_one_speaker',
          stepId: step.id,
          detail: `[${step.id}] Owner speech and Pet_VO appear in the same shot; isolate every Pet_VO into a dedicated tight solo pet close-up.`,
        });
      } else if (hasPetVoLine && TWO_SHOT_RE.test(shot)) {
        violations.push({
          ruleId: 'hard_one_shot_one_speaker',
          stepId: step.id,
          detail: `[${step.id}] Pet_VO line placed inside a TWO-SHOT; move Pet_VO to a solo pet close-up with 0% human face/lips in frame.`,
        });
      }

      if (hasPetVoLine && LAP_OR_HUG_RE.test(shot) && !COLLARBONE_CROP_RE.test(shot)) {
        violations.push({
          ruleId: 'collarbone_down_macro_crop',
          stepId: step.id,
          detail: `[${step.id}] Held/lap Pet_VO close-up is missing the collarbone-down crop lock ("below collarbone", 0% human neck/chin/lips).`,
        });
      }

      if (hasOwnerLine && MOUTH_OBSTRUCTION_RE.test(shot) && !MOUTH_CLEAR_GUARD_RE.test(shot)) {
        violations.push({
          ruleId: 'unobstructed_owner_mouth_speech',
          stepId: step.id,
          detail: `[${step.id}] Owner speech overlaps glass-sipping/drinking; keep the glass lowered at chest height while speaking.`,
        });
      }
    }

    // Rule 4 — 12-18s multi-cut clip cap & single-direction linear chase
    if (step.durationSec > 18 && (hasMultiShotTimeline || OWNER_SPEECH_LINE_RE.test(step.prompt) || PET_VO_SPEECH_LINE_RE.test(step.prompt))) {
      violations.push({
        ruleId: 'clip_duration_12_18s_linear_path',
        stepId: step.id,
        detail: `[${step.id}] Duration ${step.durationSec}s exceeds the 12–18s multi-cut dialogue/comedy cap (risk of entity duplication or dropped beats).`,
      });
    }
    if (CIRCULAR_CHASE_RE.test(step.prompt)) {
      violations.push({
        ruleId: 'clip_duration_12_18s_linear_path',
        stepId: step.id,
        detail: `[${step.id}] Circular furniture chase detected; use a simple front-open single-direction linear path.`,
      });
    }

    // Rule 5 — Prop noun hygiene (dog glass / pet wine glass)
    if (
      PROP_NOUN_DOG_GLASS_RE.test(step.prompt) ||
      PROP_NOUN_DOG_GLASS_SHORT_RE.test(step.prompt) ||
      PROP_NOUN_CAT_CUP_RE.test(step.prompt)
    ) {
      violations.push({
        ruleId: 'dual_scene_plate_and_prop_noun_hygiene',
        stepId: step.id,
        detail: `[${step.id}] Animal-modified glassware noun ("dog glass" / "cat cup") triggers hallucinated animal figurines; use neutral nouns ("tiny empty clear shot glass").`,
      });
    }
    PROP_NOUN_DOG_GLASS_RE.lastIndex = 0;
    PROP_NOUN_DOG_GLASS_SHORT_RE.lastIndex = 0;
    PROP_NOUN_CAT_CUP_RE.lastIndex = 0;

    // Rule 6 — Swallow-whole horror frame & cross-clip boundary exhale repeat
    if (SWALLOW_WHOLE_RE.test(step.prompt)) {
      violations.push({
        ruleId: 'no_swallow_whole_or_boundary_repeat',
        stepId: step.id,
        detail: `[${step.id}] "swallows whole" causes gaping canine jaw artifacts; use two polite closed-lip chews + brief pink tongue nose-lick.`,
      });
    }
    SWALLOW_WHOLE_RE.lastIndex = 0;

    if (idx > 0) {
      const prevStep = input.steps[idx - 1]!;
      const prevTail = prevStep.prompt.slice(-360);
      const currHead = step.prompt.slice(0, 420);
      if (EXHALE_ENDING_RE.test(prevTail) && EXHALE_ENDING_RE.test(currHead)) {
        violations.push({
          ruleId: 'no_swallow_whole_or_boundary_repeat',
          stepId: step.id,
          detail: `[${step.id}] Repeats a sigh/exhale at clip start right after [${prevStep.id}]'s ending exhale; start directly on the next beat.`,
        });
      }
    }

    // Rule 7 — Genre headers under 0% BGM
    if (noBgm && (/\bCOMEDIC\s+SMASH\b/.test(step.prompt) || /\bSITCOM\b/.test(step.prompt))) {
      violations.push({
        ruleId: 'zero_bgm_neutral_headers_and_ko_natural_tone',
        stepId: step.id,
        detail: `[${step.id}] Uppercase "COMEDIC SMASH" / "SITCOM" header under No-BGM triggers 0.8–1.5s pizzicato musical stings; use neutral live-action camera labels.`,
      });
    }
  }

  // Rule 5b — Dual Scene Plate check when Step 1 mutates props (opening lid / pouring empty glass)
  if (input.steps.length >= 2) {
    const first = input.steps[0]!;
    const second = input.steps[1]!;
    if (
      STATE_MUTATION_RE.test(first.prompt) &&
      first.sceneSlot &&
      second.sceneSlot &&
      first.sceneSlot === second.sceneSlot
    ) {
      violations.push({
        ruleId: 'dual_scene_plate_and_prop_noun_hygiene',
        stepId: first.id,
        detail: `[${first.id}] Mutates tabletop props (lid/pour) while sharing scene plate "${first.sceneSlot}" with [${second.id}]; split into Dual Scene Plates (scene_init vs scene_active).`,
      });
    }
  }

  // Rule 7b — Korean translationese check across dialogue lines & prompts
  const koTexts = [
    ...(input.koDialogueLines ?? []),
    ...input.steps.map((s) => s.prompt),
  ];
  const seenLabels = new Set<string>();
  for (const text of koTexts) {
    for (const { pattern, label } of KO_TRANSLATIONESE_PATTERNS) {
      if (pattern.test(text) && !seenLabels.has(label)) {
        seenLabels.add(label);
        violations.push({
          ruleId: 'zero_bgm_neutral_headers_and_ko_natural_tone',
          detail: `Korean translationese phrase "${label}" detected; rewrite in natural colloquial Seoul Korean.`,
        });
      }
    }
  }

  return violations;
}
