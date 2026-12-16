/**
 * Parameterized multilingual + pet-profile (name & gender) + wardrobe recipe compiler (Recipe v3 / v6 FOYEGE).
 *
 * Pure, browser- and server-safe (zero Node/DB imports):
 *  - Deterministic Korean Hangul final-consonant (받침) particle resolver
 *  - Region/locale default dialogue language selector (KR->ko, JP->ja, FR->fr, else en)
 *  - FOYEGE live-action vocal restraint (zero cartoon/dubbing modifiers) + `{...}` prosody helper
 *  - `ownerGender` x `petGender` automatic vocal-tract separation & `offLipPetVoMode: 'post_stem'`
 *    hybrid extraction (silent solo pet close-up in video prompt + deterministic TTS `voiceOverlays`)
 *  - Literal split/join substitution so `$` sequences in pet names never behave as regex backrefs
 */

export const DIALOGUE_LANGUAGES = ['ko', 'en', 'ja', 'fr'] as const;
export type DialogueLanguage = (typeof DIALOGUE_LANGUAGES)[number];

export type DialoguePetGender = 'male' | 'female';
export type DialogueOwnerGender = 'female' | 'male';
export type OffLipPetVoMode = 'native' | 'post_stem' | 'auto';

export interface DialoguePetVoWindowSpec {
  id: string;
  /** Dialogue token name (e.g. `c1_pet_one`, `line_dog`) whose compiled line moves to TTS post-processing. */
  token: string;
  startSec: number;
  endSec: number;
  voiceModel?: 'elevenlabs-tts' | 'minimax-tts';
  voiceName?: string;
  eqPreset?: 'warm_close_mic' | 'flat';
  replaceWithRoomBed?: boolean;
}

export interface CompiledVoiceOverlayItem {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  voiceModel: 'elevenlabs-tts' | 'minimax-tts';
  voiceName: string;
  eqPreset: 'warm_close_mic' | 'flat';
  replaceWithRoomBed: boolean;
}

export const DIALOGUE_LANGUAGE_LABELS: Readonly<Record<DialogueLanguage, { ko: string; en: string; native: string }>> = {
  ko: { ko: '한국어', en: 'Korean', native: '한국어' },
  en: { ko: '영어', en: 'English', native: 'English' },
  ja: { ko: '일본어', en: 'Japanese', native: '日本語' },
  fr: { ko: '프랑스어', en: 'French', native: 'Français' },
};

export const REGION_DEFAULT_DIALOGUE_LANGUAGE: Readonly<Record<string, DialogueLanguage>> = {
  KR: 'ko',
  JP: 'ja',
  FR: 'fr',
  US: 'en',
  GB: 'en',
  CA: 'en',
  AU: 'en',
};

export const BUILTIN_DIALOGUE_TOKENS = [
  'pet_name',
  'pet_name_vocative',
  'pet_name_friendly',
  'pet_name_topic',
  'pet_name_subject',
  'pet_name_object',
  'pet_gender',
  'language_name_en',
  'owner_voice',
  'woman_voice',
  'pet_voice',
  'dog_voice',
  'pet_vo_short',
  'dog_vo_short',
  'voice_separation_rule',
  'wardrobe_description',
] as const;

export const BUILTIN_DIALOGUE_TOKEN_SET: ReadonlySet<string> = new Set(BUILTIN_DIALOGUE_TOKENS);

export const SILENT_PET_SOLO_SHOT_CUE = '<quiet apartment room tone, pet mouth strictly closed>' as const;

export const FOYEGE_ACTING_VOICE_LAW =
  'FOYEGE ACTING & ANTI-DUBBING LAW — Understated live-action physical restraint: relaxed upper eyelids (no wide startled white sclera above iris, no circular O-mouths, no toothy commercial grins; cap amusement at 1–2mm closed-lip corner pull), simultaneous action-speech at 60% everyday home volume with natural falling sentence endings, and strictly ZERO cartoon or dubbing inflections.' as const;

export const VOICE_SEPARATION_RULE =
  "VOICE SEPARATION RULE (HARD 1-SHOT = 1-SPEAKER) — Never place SPEAKER A onscreen human speech and SPEAKER B off-lip pet inner-thought VO in the same camera shot. Every SPEAKER B line plays ONLY inside a dedicated tight solo pet close-up with ZERO human face, chin, neck, or lips anywhere in frame (collarbone-down crop if held) while Image 2's mouth stays strictly sealed shut (zero talking-animal mouth movement). Every SPEAKER A line plays with Image 1's mouth 100% unobstructed." as const;

export function isDialogueLanguage(value: unknown): value is DialogueLanguage {
  return typeof value === 'string' && (DIALOGUE_LANGUAGES as readonly string[]).includes(value);
}

/**
 * Formats a single spoken dialogue line using FOYEGE curly-brace prosody syntax:
 * `Speaker (Korean, grounded low-mid chest voice ~190Hz): {보리야, 네 거 아니야.}`
 */
export function formatProsodyDialogueLine(
  speaker: string,
  langLabel: string,
  physicalCue: string,
  line: string,
): string {
  const cleanSpeaker = speaker.trim() || 'SPEAKER A';
  const cleanLang = langLabel.trim() || 'English';
  const cleanCue = physicalCue.trim();
  let cleanLine = line.trim();
  if (
    (cleanLine.startsWith('{') && cleanLine.endsWith('}')) ||
    (cleanLine.startsWith('"') && cleanLine.endsWith('"')) ||
    (cleanLine.startsWith('“') && cleanLine.endsWith('”'))
  ) {
    cleanLine = cleanLine.slice(1, -1).trim();
  }
  const meta = cleanCue ? `${cleanLang}, ${cleanCue}` : cleanLang;
  return `${cleanSpeaker} (${meta}): {${cleanLine}}`;
}

/**
 * Resolves the default dialogue language for a viewer from subscriber `region`/country or `locale`,
 * constrained to the template's supported `choices`.
 */
export function resolveDefaultDialogueLanguage(input: {
  region?: string | null;
  countryCode?: string | null;
  locale?: string | null;
  choices?: readonly DialogueLanguage[] | null;
  fallback?: DialogueLanguage | null;
}): DialogueLanguage {
  const allowed = input.choices && input.choices.length > 0 ? input.choices : DIALOGUE_LANGUAGES;
  const pick = (candidate: DialogueLanguage | null | undefined): DialogueLanguage | null =>
    candidate && allowed.includes(candidate) ? candidate : null;

  const country = (input.region ?? input.countryCode ?? '').trim().toUpperCase();
  if (country && Object.hasOwn(REGION_DEFAULT_DIALOGUE_LANGUAGE, country)) {
    const mapped = pick(REGION_DEFAULT_DIALOGUE_LANGUAGE[country]);
    if (mapped) return mapped;
  }

  const localeBase = (input.locale ?? '').trim().toLowerCase().split(/[-_]/)[0];
  if (isDialogueLanguage(localeBase)) {
    const mapped = pick(localeBase);
    if (mapped) return mapped;
  }

  return pick(input.fallback) ?? pick('en') ?? allowed[0] ?? 'en';
}

/** Returns true if the last Hangul syllable in `text` carries a final consonant (받침). */
export function hasHangulBatchim(text: string): boolean {
  const cleaned = text.trim();
  for (let i = cleaned.length - 1; i >= 0; i -= 1) {
    const code = cleaned.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      return (code - 0xac00) % 28 !== 0;
    }
  }
  return false;
}

export interface KoreanPetParticles {
  base: string;
  /** 보리 -> 보리야, 몽실 -> 몽실아 */
  vocative: string;
  /** 보리 -> 보리, 몽실 -> 몽실이 */
  friendly: string;
  /** 보리 -> 보리는, 몽실 -> 몽실이는 */
  topic: string;
  /** 보리 -> 보리가, 몽실 -> 몽실이가 */
  subject: string;
  /** 보리 -> 보리를, 몽실 -> 몽실이를 */
  object: string;
}

/** Deterministic Korean pet-name particles handling final consonants (받침) accurately. */
export function koPetParticles(name: string): KoreanPetParticles {
  const clean = name.trim();
  const batchim = hasHangulBatchim(clean);
  return {
    base: clean,
    vocative: batchim ? `${clean}아` : `${clean}야`,
    friendly: batchim ? `${clean}이` : clean,
    topic: batchim ? `${clean}이는` : `${clean}는`,
    subject: batchim ? `${clean}이가` : `${clean}가`,
    object: batchim ? `${clean}이를` : `${clean}를`,
  };
}

export interface DefaultVoiceCasting {
  languageNameEn: string;
  /** Canonical owner voice casting (SPEAKER A, onscreen lip-sync). */
  ownerVoice: string;
  /** Legacy alias for `ownerVoice` (`{{woman_voice}}`). */
  womanVoice: string;
  petVoice: string;
  petVoShort: string;
  voiceSeparationRule: string;
  isSameGenderPair: boolean;
  recommendedOffLipMode: 'native' | 'post_stem';
  defaultPetTtsVoice: { voiceModel: 'elevenlabs-tts'; voiceName: string };
}

const LANGUAGE_LOCALE_META: Readonly<
  Record<
    DialogueLanguage,
    {
      languageNameEn: string;
      nationality: string;
      femalePronounHint: string;
      malePronounHint: string;
    }
  >
> = {
  ko: {
    languageNameEn: 'everyday colloquial Korean (Seoul standard)',
    nationality: 'Korean',
    femalePronounHint: '',
    malePronounHint: '',
  },
  en: {
    languageNameEn: 'casual everyday conversational American English',
    nationality: 'American',
    femalePronounHint: '',
    malePronounHint: '',
  },
  ja: {
    languageNameEn: 'everyday colloquial Japanese (Tokyo standard)',
    nationality: 'Japanese',
    femalePronounHint: " (using 'あたし')",
    malePronounHint: " (using '僕')",
  },
  fr: {
    languageNameEn: 'everyday colloquial French (Parisian standard)',
    nationality: 'French',
    femalePronounHint: '',
    malePronounHint: '',
  },
};

/**
 * Empirical v6 FOYEGE vocal-tract & mic-proximity two-speaker casting (`ownerGender` x `petGender`).
 *
 * Strips all dubbing/cartoon adjectives (`cheeky`, `sassy`, `higher-pitched`, `sly`, `playfully teasing`)
 * across ko/en/ja/fr and flags same-gender pairs (`ownerGender === petGender`) for deterministic
 * post-process TTS stem overlay (`recommendedOffLipMode: 'post_stem'`).
 */
export function defaultVoiceCasting(
  lang: DialogueLanguage,
  petGender: DialoguePetGender,
  ownerGender: DialogueOwnerGender = 'female',
): DefaultVoiceCasting {
  const meta = LANGUAGE_LOCALE_META[lang];
  const isSameGenderPair = ownerGender === petGender;
  const recommendedOffLipMode: 'native' | 'post_stem' = isSameGenderPair ? 'post_stem' : 'native';
  const defaultPetTtsVoice: { voiceModel: 'elevenlabs-tts'; voiceName: string } =
    petGender === 'female'
      ? { voiceModel: 'elevenlabs-tts', voiceName: 'Sarah' }
      : { voiceModel: 'elevenlabs-tts', voiceName: 'Charlie' };

  const ownerVoice =
    ownerGender === 'male'
      ? `SPEAKER A (Human man Image 1 / Adult_Man, onscreen lip-sync, 1.2m room-mic with soft room air): grounded late-20s ${meta.nationality} man with a warm low-mid baritone chest voice (~115–135 Hz), 60% relaxed home volume, slack jaw, soft falling sentence endings—zero announcer or dubbing cadence`
      : `SPEAKER A (Human woman Image 1 / Adult_Woman, onscreen lip-sync, 1.2m room-mic with soft room air): grounded late-20s ${meta.nationality} woman with a warm low-mid contralto chest voice (~180–200 Hz), 60% relaxed home volume, slack jaw, subtle breathy fry, soft falling sentence endings—zero theatrical projection or dubbing cadence`;

  let petVoice: string;
  let petVoShort: string;

  if (petGender === 'female') {
    if (isSameGenderPair) {
      petVoice = `SPEAKER B (Female pet Image 2 / Little_Girl_VO inner-thought VO, off-lip while pet's mouth stays strictly shut, 10cm ultra-dry close-mic right beside the ear, zero room reverb): 8–10-year-old ${meta.nationality} little girl child vocal-tract timbre (~280–300 Hz, distinct younger child formants separated from Speaker A's adult chest voice)${meta.femalePronounHint}, spoken completely deadpan, flat, low-energy, and unbothered like a blunt sleepy little sister muttering—strictly zero cute caricature, zero giggles, zero cartoon acting`;
      petVoShort =
        'deadpan 8–10-year-old child inner-thought voiceover (~290Hz, 10cm ultra-dry close-mic, flat unbothered murmur, mouth strictly closed)';
    } else {
      petVoice = `SPEAKER B (Female pet Image 2 / Young_Woman_VO inner-thought VO, off-lip while pet's mouth stays strictly shut, 10cm ultra-dry close-mic right beside the ear, zero room reverb): clear mid-20s ${meta.nationality} young woman voice (~235–260 Hz)${meta.femalePronounHint}, spoken completely deadpan, flat, low-effort, and unbothered—zero theatrical cadence`;
      petVoShort =
        'deadpan mid-20s young woman inner-thought voiceover (~245Hz, 10cm ultra-dry close-mic, flat everyday murmur, mouth strictly closed)';
    }
  } else if (isSameGenderPair) {
    petVoice = `SPEAKER B (Male pet Image 2 / Little_Boy_VO inner-thought VO, off-lip while pet's mouth stays strictly shut, 10cm ultra-dry close-mic right beside the ear, zero room reverb): 9–11-year-old ${meta.nationality} boy child vocal-tract timbre (~245–270 Hz, distinct younger child formants separated from Speaker A's adult baritone)${meta.malePronounHint}, spoken completely deadpan, flat, low-energy, and unbothered—strictly zero cartoon acting`;
    petVoShort =
      'deadpan 9–11-year-old boy inner-thought voiceover (~255Hz, 10cm ultra-dry close-mic, flat unbothered murmur, mouth strictly closed)';
  } else {
    petVoice = `SPEAKER B (Male pet Image 2 / Young_Man_VO inner-thought VO, off-lip while pet's mouth stays strictly shut, 10cm ultra-dry close-mic right beside the ear, zero room reverb): laid-back mid-20s ${meta.nationality} young man baritone/tenor (~115–135 Hz)${meta.malePronounHint}, completely deadpan flat low-effort everyday murmur—zero announcer tone`;
    petVoShort =
      'deadpan mid-20s young man inner-thought voiceover (~125Hz, 10cm ultra-dry close-mic, flat low-effort murmur, mouth strictly closed)';
  }

  return {
    languageNameEn: meta.languageNameEn,
    ownerVoice,
    womanVoice: ownerVoice,
    petVoice,
    petVoShort,
    voiceSeparationRule: VOICE_SEPARATION_RULE,
    isSameGenderPair,
    recommendedOffLipMode,
    defaultPetTtsVoice,
  };
}

export interface RecipeDialogueCompileInput {
  prompt: string;
  hasDialogue?: boolean;
  isVideoStep?: boolean;
  language?: DialogueLanguage | null;
  region?: string | null;
  locale?: string | null;
  petName?: string | null;
  petGender?: DialoguePetGender | null;
  ownerGender?: DialogueOwnerGender | null;
  /**
   * Controls off-lip pet voiceover compilation:
   *  - `'native'` (default when omitted without `petVoWindows`): keeps pet VO lines inside video prompt
   *  - `'post_stem'`: compiles solo pet VO lines to silent `<quiet apartment room tone, pet mouth strictly closed>`
   *    and outputs deterministic TTS `voiceOverlays`
   *  - `'auto'`: uses `'post_stem'` when `ownerGender === petGender` (same-gender collapse guard) and `'native'` for cross-gender pairs
   */
  offLipPetVoMode?: OffLipPetVoMode | null;
  /** Optional solo-pet time windows binding dialogue tokens to deterministic `PostProcessSpec.voiceOverlays`. */
  petVoWindows?: readonly DialoguePetVoWindowSpec[] | null;
  wardrobeId?: string | null;
  options?: {
    language?: {
      choices?: readonly DialogueLanguage[];
      defaultLanguage?: DialogueLanguage;
    };
    wardrobe?: {
      defaultId?: string;
      choices?: ReadonlyArray<{ id: string; description?: string; labelEn?: string }>;
    };
  };
  dialogue?: Partial<Record<DialogueLanguage, { male: Record<string, string>; female: Record<string, string> }>>;
}

export interface RecipeDialogueCompileOutput {
  prompt: string;
  offLipModeUsed: 'native' | 'post_stem';
  voiceOverlays: CompiledVoiceOverlayItem[];
}

function defaultPreviewPetName(lang: DialogueLanguage, gender: DialoguePetGender): string {
  if (lang === 'ko') return gender === 'female' ? '보리' : '몽실';
  if (lang === 'ja') return gender === 'female' ? 'モモ' : 'レオ';
  if (lang === 'fr') return gender === 'female' ? 'Coco' : 'Léo';
  return gender === 'female' ? 'Coco' : 'Leo';
}

function replaceTokenMap(template: string, map: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(map)) {
    const exact = `{{${key}}}`;
    if (out.includes(exact)) {
      out = out.split(exact).join(value);
    }
  }
  return out;
}

const PET_VO_TOKEN_RE = /^(?:pet_|dog_|line_pet|line_dog|c\d+_pet_)/i;

function collapseSilentPetSpeakerLines(prompt: string): string {
  const escapedCue = SILENT_PET_SOLO_SHOT_CUE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const speakerCueLine = new RegExp(
    `^[ \\t]*(?:Little_Girl_VO|Little_Boy_VO|Young_Man_VO|Young_Woman_VO|Pet_VO|SPEAKER\\s*B)\\s*\\([^\\n]*?\\)\\s*:\\s*(?:\\{${escapedCue}\\}|"${escapedCue}"|${escapedCue})[ \\t]*$`,
    'gim',
  );
  return prompt
    .replace(speakerCueLine, SILENT_PET_SOLO_SHOT_CUE)
    .replaceAll(`{${SILENT_PET_SOLO_SHOT_CUE}}`, SILENT_PET_SOLO_SHOT_CUE)
    .replaceAll(`"${SILENT_PET_SOLO_SHOT_CUE}"`, SILENT_PET_SOLO_SHOT_CUE);
}

/**
 * Compiles dialogue lines, Hangul batchim particles, two-speaker FOYEGE voice casting, wardrobe
 * descriptions, and optional deterministic `post_stem` `voiceOverlays` for same-gender or multi-clip
 * off-lip pet voiceover consistency.
 */
export function compileRecipeStepDialogueWithOverlays(
  input: RecipeDialogueCompileInput,
): RecipeDialogueCompileOutput {
  const lang =
    isDialogueLanguage(input.language) &&
    (!input.options?.language?.choices?.length || input.options.language.choices.includes(input.language))
      ? input.language
      : resolveDefaultDialogueLanguage({
          region: input.region,
          locale: input.locale,
          choices: input.options?.language?.choices,
          fallback: input.options?.language?.defaultLanguage ?? null,
        });

  const gender: DialoguePetGender = input.petGender === 'male' ? 'male' : 'female';
  const ownerGender: DialogueOwnerGender = input.ownerGender === 'male' ? 'male' : 'female';
  const resolvedPetName = input.petName?.trim() || defaultPreviewPetName(lang, gender);
  const particles = koPetParticles(resolvedPetName);
  const casting = defaultVoiceCasting(lang, gender, ownerGender);

  const hasWindows = Boolean(input.petVoWindows && input.petVoWindows.length > 0);
  const offLipModeUsed: 'native' | 'post_stem' =
    input.offLipPetVoMode === 'post_stem'
      ? 'post_stem'
      : input.offLipPetVoMode === 'native'
        ? 'native'
        : input.offLipPetVoMode === 'auto'
          ? casting.recommendedOffLipMode
          : hasWindows && casting.isSameGenderPair
            ? 'post_stem'
            : 'native';

  const wardrobeChoices = input.options?.wardrobe?.choices ?? [];
  const chosenWardrobe =
    wardrobeChoices.find((c) => c.id === input.wardrobeId) ??
    wardrobeChoices.find((c) => c.id === input.options?.wardrobe?.defaultId) ??
    wardrobeChoices[0];
  const wardrobeDescription = chosenWardrobe?.description?.trim() || chosenWardrobe?.labelEn?.trim() || '';

  const effectivePetVoice =
    offLipModeUsed === 'post_stem'
      ? `SPEAKER B (${gender === 'female' ? 'Female' : 'Male'} pet Image 2 solo close-up — POST-STEM SILENT MODE): generate ${SILENT_PET_SOLO_SHOT_CUE} with 0% spoken voice during solo pet close-ups; off-lip inner-thought VO (${casting.defaultPetTtsVoice.voiceModel} / ${casting.defaultPetTtsVoice.voiceName}) is composited deterministically in post-processing`
      : casting.petVoice;
  const effectivePetVoShort =
    offLipModeUsed === 'post_stem'
      ? `silent solo pet close-up (${SILENT_PET_SOLO_SHOT_CUE}; off-lip VO overlaid in post)`
      : casting.petVoShort;

  const baseTokens: Record<string, string> = {
    pet_name: particles.base,
    pet_name_vocative: particles.vocative,
    pet_name_friendly: particles.friendly,
    pet_name_topic: particles.topic,
    pet_name_subject: particles.subject,
    pet_name_object: particles.object,
    pet_gender: gender,
    language_name_en: casting.languageNameEn,
    owner_voice: casting.ownerVoice,
    woman_voice: casting.womanVoice,
    pet_voice: effectivePetVoice,
    dog_voice: effectivePetVoice,
    pet_vo_short: effectivePetVoShort,
    dog_vo_short: effectivePetVoShort,
    voice_separation_rule: casting.voiceSeparationRule,
    wardrobe_description: wardrobeDescription,
  };

  const langTable = input.dialogue?.[lang]?.[gender] ?? input.dialogue?.en?.[gender] ?? null;
  const resolvedDialogue: Record<string, string> = {};
  if (langTable) {
    for (const [k, rawLine] of Object.entries(langTable)) {
      resolvedDialogue[k] = replaceTokenMap(rawLine, baseTokens);
    }
  }

  // Dialogue table overrides (e.g. custom woman_voice / dog_voice / line_*) take precedence over defaults.
  const combinedTokens: Record<string, string> = {
    ...baseTokens,
    ...resolvedDialogue,
  };

  const voiceOverlays: CompiledVoiceOverlayItem[] = [];
  if (offLipModeUsed === 'post_stem') {
    if (input.petVoWindows && input.petVoWindows.length > 0) {
      for (const win of input.petVoWindows) {
        const lineText = combinedTokens[win.token]?.trim();
        if (lineText) {
          voiceOverlays.push({
            id: win.id,
            startSec: win.startSec,
            endSec: win.endSec,
            text: lineText.slice(0, 200),
            voiceModel: win.voiceModel ?? casting.defaultPetTtsVoice.voiceModel,
            voiceName: win.voiceName ?? casting.defaultPetTtsVoice.voiceName,
            eqPreset: win.eqPreset ?? 'warm_close_mic',
            replaceWithRoomBed: win.replaceWithRoomBed ?? true,
          });
        }
        combinedTokens[win.token] = SILENT_PET_SOLO_SHOT_CUE;
      }
    } else {
      let autoIdx = 0;
      for (const [key, lineText] of Object.entries(resolvedDialogue)) {
        if (!PET_VO_TOKEN_RE.test(key)) continue;
        const clean = lineText.trim();
        if (clean) {
          const startSec = Number((autoIdx * 2.5).toFixed(2));
          voiceOverlays.push({
            id: `pet_vo_${autoIdx + 1}`,
            startSec,
            endSec: Number((startSec + 2.0).toFixed(2)),
            text: clean.slice(0, 200),
            voiceModel: casting.defaultPetTtsVoice.voiceModel,
            voiceName: casting.defaultPetTtsVoice.voiceName,
            eqPreset: 'warm_close_mic',
            replaceWithRoomBed: true,
          });
          autoIdx += 1;
        }
        combinedTokens[key] = SILENT_PET_SOLO_SHOT_CUE;
      }
    }
  }

  let compiled = replaceTokenMap(input.prompt, combinedTokens);
  if (offLipModeUsed === 'post_stem') {
    compiled = collapseSilentPetSpeakerLines(compiled);
  }

  if (input.hasDialogue && input.isVideoStep !== false) {
    if (!/FOYEGE ACTING/i.test(compiled)) {
      compiled = `${compiled}\n\n${FOYEGE_ACTING_VOICE_LAW}`;
    }
    if (!/VOICE SEPARATION RULE/i.test(compiled)) {
      compiled = `${compiled}\n\n${casting.voiceSeparationRule}`;
    }
  }

  return { prompt: compiled, offLipModeUsed, voiceOverlays };
}

/**
 * Compiles dialogue lines, Hangul batchim particles, two-speaker voice casting, and wardrobe
 * descriptions into a final step prompt. Safe against `$` regex traps via literal split/join.
 */
export function compileRecipeStepDialogue(input: RecipeDialogueCompileInput): string {
  return compileRecipeStepDialogueWithOverlays(input).prompt;
}
