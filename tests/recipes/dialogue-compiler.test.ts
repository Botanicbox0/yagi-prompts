import { describe, expect, it } from 'vitest';
import {
  DIALOGUE_LANGUAGES,
  FOYEGE_ACTING_VOICE_LAW,
  SILENT_PET_SOLO_SHOT_CUE,
  compileRecipeStepDialogue,
  compileRecipeStepDialogueWithOverlays,
  defaultVoiceCasting,
  formatProsodyDialogueLine,
} from '@/lib/recipes/dialogue-compiler';

const BANNED_DUBBING_RE = /\b(?:cheeky|sassy|higher-pitched|sly|playfully teasing|anime|aegyo)\b/i;

describe('FOYEGE v6 dialogue compiler — anti-dubbing casting, {…} prosody & post_stem extraction', () => {
  it('strips all cartoon/dubbing adjectives across every language x ownerGender x petGender pair', () => {
    for (const lang of DIALOGUE_LANGUAGES) {
      for (const ownerGender of ['female', 'male'] as const) {
        for (const petGender of ['female', 'male'] as const) {
          const casting = defaultVoiceCasting(lang, petGender, ownerGender);
          const combined = [
            casting.languageNameEn,
            casting.ownerVoice,
            casting.womanVoice,
            casting.petVoice,
            casting.petVoShort,
            casting.voiceSeparationRule,
          ].join('\n');

          expect(combined).not.toMatch(BANNED_DUBBING_RE);
          expect(casting.ownerVoice).toContain('SPEAKER A');
          expect(casting.petVoice).toContain(petGender === 'female' ? 'SPEAKER B (Female pet' : 'SPEAKER B (Male pet');
          expect(casting.isSameGenderPair).toBe(ownerGender === petGender);
          expect(casting.recommendedOffLipMode).toBe(ownerGender === petGender ? 'post_stem' : 'native');
          expect(casting.defaultPetTtsVoice).toEqual({
            voiceModel: 'elevenlabs-tts',
            voiceName: petGender === 'female' ? 'Sarah' : 'Charlie',
          });
        }
      }
    }
  });

  it('formats curly-brace FOYEGE prosody lines cleanly', () => {
    expect(
      formatProsodyDialogueLine('Adult_Woman', 'Korean', 'grounded low-mid chest voice ~190Hz', '"보리야, 네 거 아니야."'),
    ).toBe('Adult_Woman (Korean, grounded low-mid chest voice ~190Hz): {보리야, 네 거 아니야.}');

    expect(
      formatProsodyDialogueLine('Little_Girl_VO', 'English', '', '{Just one piece... come on.}'),
    ).toBe('Little_Girl_VO (English): {Just one piece... come on.}');
  });

  it('appends both FOYEGE acting law and HARD 1-SHOT = 1-SPEAKER rule on video dialogue steps', () => {
    const out = compileRecipeStepDialogue({
      prompt: 'Shot 1 with {{woman_voice}} and {{pet_voice}}.',
      hasDialogue: true,
      isVideoStep: true,
      language: 'ko',
      petName: '보리',
      petGender: 'female',
    });

    expect(out).toContain(FOYEGE_ACTING_VOICE_LAW);
    expect(out).toContain('VOICE SEPARATION RULE');
    expect(out).toContain('1-SHOT = 1-SPEAKER');
    expect(out).not.toMatch(BANNED_DUBBING_RE);
  });

  it('automatically switches same-gender pairs to post_stem mode and keeps cross-gender pairs native in auto mode', () => {
    const dialogue = {
      ko: {
        female: {
          c1_not_yours: '{{pet_name_vocative}}, 그렇게 쳐다봐도 소용없어.',
          c1_pet_one: '언니... 딱 한 입만. 응?',
          c1_pet_room: '배는 원래 따로거든...',
        },
        male: {
          c1_not_yours: '{{pet_name_vocative}}, 그렇게 쳐다봐도 소용없어.',
          c1_pet_one: '누나... 딱 한 입만. 응?',
          c1_pet_room: '배는 원래 따로거든...',
        },
      },
    };
    const prompt = [
      '2.20-6.20 | SOLO WOMAN',
      'Adult_Woman (Korean, 1.2m room-mic): {{{c1_not_yours}}}',
      '12.30-14.30 | TIGHT SOLO DOG CLOSE-UP',
      'Little_Girl_VO (Korean, 10cm dry close-mic): {{{c1_pet_one}}}',
      '16.10-18.00 | TIGHT SOLO DOG CLOSE-UP',
      'Little_Girl_VO (Korean, 10cm dry close-mic): {{{c1_pet_room}}}',
    ].join('\n');

    const petVoWindows = [
      { id: 'ko_pv_1', token: 'c1_pet_one', startSec: 12.375, endSec: 14.333 },
      { id: 'ko_pv_2', token: 'c1_pet_room', startSec: 16.167, endSec: 18.042 },
    ];

    // Same-gender (female owner + female pet) -> deterministic post_stem extraction
    const sameGender = compileRecipeStepDialogueWithOverlays({
      prompt,
      hasDialogue: true,
      isVideoStep: true,
      language: 'ko',
      ownerGender: 'female',
      petName: '보리',
      petGender: 'female',
      offLipPetVoMode: 'auto',
      petVoWindows,
      dialogue,
    });

    expect(sameGender.offLipModeUsed).toBe('post_stem');
    expect(sameGender.prompt).toContain('보리야, 그렇게 쳐다봐도 소용없어.');
    expect(sameGender.prompt).not.toContain('언니... 딱 한 입만. 응?');
    expect(sameGender.prompt).not.toContain('배는 원래 따로거든...');
    expect(sameGender.prompt).toContain(SILENT_PET_SOLO_SHOT_CUE);
    expect(sameGender.voiceOverlays).toEqual([
      {
        id: 'ko_pv_1',
        startSec: 12.375,
        endSec: 14.333,
        text: '언니... 딱 한 입만. 응?',
        voiceModel: 'elevenlabs-tts',
        voiceName: 'Sarah',
        eqPreset: 'warm_close_mic',
        replaceWithRoomBed: true,
      },
      {
        id: 'ko_pv_2',
        startSec: 16.167,
        endSec: 18.042,
        text: '배는 원래 따로거든...',
        voiceModel: 'elevenlabs-tts',
        voiceName: 'Sarah',
        eqPreset: 'warm_close_mic',
        replaceWithRoomBed: true,
      },
    ]);

    // Cross-gender (female owner + male pet) -> keeps native vocal-tract separation
    const crossGender = compileRecipeStepDialogueWithOverlays({
      prompt,
      hasDialogue: true,
      isVideoStep: true,
      language: 'ko',
      ownerGender: 'female',
      petName: '몽실',
      petGender: 'male',
      offLipPetVoMode: 'auto',
      petVoWindows,
      dialogue,
    });

    expect(crossGender.offLipModeUsed).toBe('native');
    expect(crossGender.voiceOverlays).toEqual([]);
    expect(crossGender.prompt).toContain('몽실아, 그렇게 쳐다봐도 소용없어.');
    expect(crossGender.prompt).toContain('누나... 딱 한 입만. 응?');
  });
});
