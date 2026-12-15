/**
 * Parameterized multilingual + pet-profile (name & gender) + wardrobe recipe compiler (Recipe v3).
 *
 * Pure, browser- and server-safe (zero Node/DB imports):
 *  - Deterministic Korean Hangul final-consonant (받침) particle resolver
 *  - Region/locale default dialogue language selector (KR->ko, JP->ja, FR->fr, else en)
 *  - Same-gender two-speaker pitch/timbre separation (SPEAKER A human onscreen lip-sync vs
 *    SPEAKER B pet off-lip inner-thought VO with mouth strictly closed)
 *  - Literal split/join substitution so `$` sequences in pet names never behave as regex backrefs
 */

export const DIALOGUE_LANGUAGES = ['ko', 'en', 'ja', 'fr'] as const;
export type DialogueLanguage = (typeof DIALOGUE_LANGUAGES)[number];

export type DialoguePetGender = 'male' | 'female';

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
  'woman_voice',
  'pet_voice',
  'dog_voice',
  'pet_vo_short',
  'dog_vo_short',
  'voice_separation_rule',
  'wardrobe_description',
] as const;

export const BUILTIN_DIALOGUE_TOKEN_SET: ReadonlySet<string> = new Set(BUILTIN_DIALOGUE_TOKENS);

export function isDialogueLanguage(value: unknown): value is DialogueLanguage {
  return typeof value === 'string' && (DIALOGUE_LANGUAGES as readonly string[]).includes(value);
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
  womanVoice: string;
  petVoice: string;
  petVoShort: string;
  voiceSeparationRule: string;
}

export const VOICE_SEPARATION_RULE =
  "VOICE SEPARATION RULE — Whenever SPEAKER B (the pet's inner-thought voiceover) speaks, Image 1's lips stay closed (listening/reacting silently) AND Image 2's mouth stays naturally closed (never animated like a cartoon talking animal). Only SPEAKER A (Image 1) speaks with onscreen human lip-sync.";

/**
 * Language- and pet-gender-aware two-speaker voice casting.
 * Explicitly separates vocal register, brightness, and cadence when both owner and pet are female.
 */
export function defaultVoiceCasting(lang: DialogueLanguage, petGender: DialoguePetGender): DefaultVoiceCasting {
  if (lang === 'ko') {
    if (petGender === 'female') {
      return {
        languageNameEn: 'natural conversational Korean (Seoul standard)',
        womanVoice:
          'SPEAKER A (Human woman Image 1, onscreen lip-sync): warm, grounded, slightly low-mid register natural young Korean woman voice',
        petVoice:
          "SPEAKER B (Female pet Image 2 inner-thought VO, off-lip while pet's mouth stays strictly shut): distinctly brighter, higher-pitched, cheeky, sassy young-girl Korean feminine voiceover—clearly different in pitch, brightness, and cadence from Speaker A so both female speakers are effortlessly distinguishable",
        petVoShort: 'bright, higher-pitched cheeky female inner-thought voiceover (mouth closed)',
        voiceSeparationRule: VOICE_SEPARATION_RULE,
      };
    }
    return {
      languageNameEn: 'natural conversational Korean (Seoul standard)',
      womanVoice: 'SPEAKER A (Human woman Image 1, onscreen lip-sync): warm, slightly teasing natural young Korean woman voice',
      petVoice:
        "SPEAKER B (Male pet Image 2 inner-thought VO, off-lip while pet's mouth stays strictly shut): dry, deadpan, sly young Korean male inner-thought voiceover",
      petVoShort: 'dry, deadpan young male inner-thought voiceover (mouth closed)',
      voiceSeparationRule: VOICE_SEPARATION_RULE,
    };
  }

  if (lang === 'ja') {
    if (petGender === 'female') {
      return {
        languageNameEn: 'natural conversational Japanese (Tokyo standard)',
        womanVoice: 'SPEAKER A (Human woman Image 1, onscreen lip-sync): warm calm mid-low young Japanese woman voice',
        petVoice:
          "SPEAKER B (Female pet Image 2 inner-thought VO, mouth closed): distinctly brighter, higher-pitched cheeky young-girl Japanese feminine voiceover (using 'あたし') clearly separated in pitch from Speaker A",
        petVoShort: 'bright higher-pitched cheeky female inner-thought voiceover (mouth closed)',
        voiceSeparationRule: VOICE_SEPARATION_RULE,
      };
    }
    return {
      languageNameEn: 'natural conversational Japanese (Tokyo standard)',
      womanVoice: 'SPEAKER A (Human woman Image 1, onscreen lip-sync): warm playfully teasing young Japanese woman voice',
      petVoice:
        "SPEAKER B (Male pet Image 2 inner-thought VO, mouth closed): dry deadpan sly young Japanese male inner-thought voiceover (using '僕')",
      petVoShort: 'dry deadpan young male inner-thought voiceover (mouth closed)',
      voiceSeparationRule: VOICE_SEPARATION_RULE,
    };
  }

  if (lang === 'fr') {
    if (petGender === 'female') {
      return {
        languageNameEn: 'natural conversational French (Parisian standard)',
        womanVoice: 'SPEAKER A (Human woman Image 1, onscreen lip-sync): warm mid-low young French woman voice',
        petVoice:
          'SPEAKER B (Female pet Image 2 inner-thought VO, mouth closed): distinctly brighter, higher-pitched sassy young-girl French feminine voiceover clearly separated in pitch from Speaker A',
        petVoShort: 'bright higher-pitched cheeky female inner-thought voiceover (mouth closed)',
        voiceSeparationRule: VOICE_SEPARATION_RULE,
      };
    }
    return {
      languageNameEn: 'natural conversational French (Parisian standard)',
      womanVoice: 'SPEAKER A (Human woman Image 1, onscreen lip-sync): warm playfully dry young French woman voice',
      petVoice: 'SPEAKER B (Male pet Image 2 inner-thought VO, mouth closed): dry deadpan sly young French male inner-thought voiceover',
      petVoShort: 'dry deadpan young male inner-thought voiceover (mouth closed)',
      voiceSeparationRule: VOICE_SEPARATION_RULE,
    };
  }

  if (petGender === 'female') {
    return {
      languageNameEn: 'natural conversational American English',
      womanVoice:
        'SPEAKER A (Human woman Image 1, onscreen lip-sync): warm, grounded, natural mid-low register young adult woman speaking conversational English',
      petVoice:
        "SPEAKER B (Female pet Image 2 inner-thought VO, off-lip while pet's mouth stays strictly shut): distinctly brighter, higher-pitched, cheeky, sassy young-girl English feminine voiceover—clearly separated in pitch and playful attitude from Speaker A so both female speakers sound unmistakable",
      petVoShort: 'bright, higher-pitched sassy female inner-thought voiceover (mouth closed)',
      voiceSeparationRule: VOICE_SEPARATION_RULE,
    };
  }
  return {
    languageNameEn: 'natural conversational American English',
    womanVoice: 'SPEAKER A (Human woman Image 1, onscreen lip-sync): warm, playfully dry young adult woman voice',
    petVoice:
      "SPEAKER B (Male pet Image 2 inner-thought VO, off-lip while pet's mouth stays strictly shut): dry, deadpan, sly young male inner-thought voiceover in English",
    petVoShort: 'dry, deadpan young male inner-thought voiceover (mouth closed)',
    voiceSeparationRule: VOICE_SEPARATION_RULE,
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

/**
 * Compiles dialogue lines, Hangul batchim particles, two-speaker voice casting, and wardrobe
 * descriptions into a final step prompt. Safe against `$` regex traps via literal split/join.
 */
export function compileRecipeStepDialogue(input: RecipeDialogueCompileInput): string {
  const lang = isDialogueLanguage(input.language) &&
    (!input.options?.language?.choices?.length || input.options.language.choices.includes(input.language))
    ? input.language
    : resolveDefaultDialogueLanguage({
        region: input.region,
        locale: input.locale,
        choices: input.options?.language?.choices,
        fallback: input.options?.language?.defaultLanguage ?? null,
      });

  const gender: DialoguePetGender = input.petGender === 'male' ? 'male' : 'female';
  const resolvedPetName = input.petName?.trim() || defaultPreviewPetName(lang, gender);
  const particles = koPetParticles(resolvedPetName);
  const casting = defaultVoiceCasting(lang, gender);

  const wardrobeChoices = input.options?.wardrobe?.choices ?? [];
  const chosenWardrobe =
    wardrobeChoices.find((c) => c.id === input.wardrobeId) ??
    wardrobeChoices.find((c) => c.id === input.options?.wardrobe?.defaultId) ??
    wardrobeChoices[0];
  const wardrobeDescription = chosenWardrobe?.description?.trim() || chosenWardrobe?.labelEn?.trim() || '';

  const baseTokens: Record<string, string> = {
    pet_name: particles.base,
    pet_name_vocative: particles.vocative,
    pet_name_friendly: particles.friendly,
    pet_name_topic: particles.topic,
    pet_name_subject: particles.subject,
    pet_name_object: particles.object,
    pet_gender: gender,
    language_name_en: casting.languageNameEn,
    woman_voice: casting.womanVoice,
    pet_voice: casting.petVoice,
    dog_voice: casting.petVoice,
    pet_vo_short: casting.petVoShort,
    dog_vo_short: casting.petVoShort,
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

  let compiled = replaceTokenMap(input.prompt, combinedTokens);

  if (
    input.hasDialogue &&
    input.isVideoStep !== false &&
    !/VOICE SEPARATION RULE/i.test(compiled)
  ) {
    compiled = `${compiled}\n\n${casting.voiceSeparationRule}`;
  }

  return compiled;
}
