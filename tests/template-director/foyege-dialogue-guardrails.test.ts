import { describe, expect, it } from 'vitest';
import {
  COLLARBONE_DOWN_PET_CROP_LOCK_EN,
  FOYEGE_PET_DIALOGUE_PRODUCTION_LAWS,
  auditFoyegeDialoguePromptGuardrails,
  sanitizeFoyegePetDialoguePrompt,
} from '@/lib/template-director/foyege-dialogue-guardrails';
import { enforcePersonalMorphicGuardrails } from '@/lib/template-director/morphic-production-playbook';
import {
  buildDualStateScenePlatePrompts,
  buildStationaryPropsScenePlatePrompt,
} from '@/lib/recipes/scene-plate-helper';
import { importVideoCreatorManifest } from '@/lib/recipes/manifest-import';

describe('FOYEGE v6 template-director & recipe 7 empirical guardrails', () => {
  it('defines all 7 empirical pet-dialogue production laws', () => {
    expect(FOYEGE_PET_DIALOGUE_PRODUCTION_LAWS).toHaveLength(7);
    expect(FOYEGE_PET_DIALOGUE_PRODUCTION_LAWS.map((l) => l.id)).toEqual([
      'hard_one_shot_one_speaker',
      'collarbone_down_macro_crop',
      'unobstructed_owner_mouth_speech',
      'clip_duration_12_18s_linear_path',
      'dual_scene_plate_and_prop_noun_hygiene',
      'no_swallow_whole_or_boundary_repeat',
      'zero_bgm_neutral_headers_and_ko_natural_tone',
    ]);
  });

  it('deterministically sanitizes prop nouns, swallow-whole frames, and COMEDIC/SITCOM headers', () => {
    const dirty = [
      'TIMELINE (CLIP 1 — SITCOM OPENER)',
      '0.00-2.00 | COMEDIC SMASH',
      'A tiny miniature dog glass sits on the oak table while the dog swallows it whole.',
    ].join('\n');

    const clean = sanitizeFoyegePetDialoguePrompt(dirty, { noBgm: true });
    expect(clean).toContain('tiny empty clear shot glass');
    expect(clean).not.toMatch(/dog glass/i);
    expect(clean).toContain('two polite closed-lip chews');
    expect(clean).not.toMatch(/swallows it whole/i);
    expect(clean).toContain('HARD CUT');
    expect(clean).toContain('LIVE-ACTION VIGNETTE');
    expect(clean).not.toContain('COMEDIC SMASH');
    expect(clean).not.toContain('SITCOM');

    // Also applies automatically through enforcePersonalMorphicGuardrails when audio is not locked
    const guarded = enforcePersonalMorphicGuardrails(dirty, {
      hasPersonSlot: true,
      cast: 'pet',
      audioMode: 'ambient',
    });
    expect(guarded).toContain('tiny empty clear shot glass');
    expect(guarded).not.toContain('COMEDIC SMASH');
  });

  it('catches all 7 empirical guardrail violations and passes cleanly on a compliant v6 4-clip sequence', () => {
    const badAudit = auditFoyegeDialoguePromptGuardrails({
      steps: [
        {
          id: 'clip1',
          durationSec: 25,
          sceneSlot: 'scene',
          prompt: [
            'TIMELINE (CLIP 1 — SITCOM)',
            '0.00-4.00 | COMEDIC SMASH TWO-SHOT',
            'She pops the clear plastic lid off the sushi tray and raises the wine glass to her lips while speaking:',
            'Adult_Woman (Korean): {어머나, 잠깐만.}',
            'Little_Girl_VO (Korean): {후훗, 내가 먹을게.}',
            '4.00-10.00 | CHASE',
            'The dog chases around the sofa, holds a tiny miniature dog glass, and swallows whole. She lets out a quiet flat exhale.',
            '10.00-14.00 | HUG',
            'Close-up of the dog held in her lap while she strokes its fur:',
            'Little_Girl_VO (Korean): {이 조그만 거짓말쟁이!}',
          ].join('\n'),
        },
        {
          id: 'clip2',
          durationSec: 14,
          sceneSlot: 'scene',
          prompt: '0.00-3.00 | AFTERMATH\nShe lets out a weary sigh on the sofa.',
        },
      ],
      noBgm: true,
      koDialogueLines: ['꿈에도 하지 마.'],
    });

    const ids = new Set(badAudit.map((v) => v.ruleId));
    expect(ids.has('hard_one_shot_one_speaker')).toBe(true);
    expect(ids.has('collarbone_down_macro_crop')).toBe(true);
    expect(ids.has('unobstructed_owner_mouth_speech')).toBe(true);
    expect(ids.has('clip_duration_12_18s_linear_path')).toBe(true);
    expect(ids.has('dual_scene_plate_and_prop_noun_hygiene')).toBe(true);
    expect(ids.has('no_swallow_whole_or_boundary_repeat')).toBe(true);
    expect(ids.has('zero_bgm_neutral_headers_and_ko_natural_tone')).toBe(true);

    // Compliant v6 4-clip sequence (18s/14s/13s/18s, Dual Scene Plate, Hard 1-Shot = 1-Speaker, Collarbone-Down)
    const cleanAudit = auditFoyegeDialoguePromptGuardrails({
      steps: [
        {
          id: 'clip1',
          durationSec: 18,
          sceneSlot: 'scene_init',
          prompt: [
            '2.20-6.20 | UNBOXING (MID-WIDE — ONLY Adult_Woman SPEAKS)',
            'She pops the clear plastic lid off the sushi tray beside a tiny empty clear shot glass:',
            'Adult_Woman (Korean, 1.2m room-mic): {보리야, 그렇게 쳐다봐도 소용없어.}',
            '12.30-14.30 | FIRST PLEA (TIGHT SOLO DOG CLOSE-UP)',
            'Little_Girl_VO (Korean, 10cm dry close-mic): {언니... 딱 한 입만. 응?}',
            '14.30-16.10 | FLAT REFUSAL (SOLO WOMAN)',
            'She holds her wine glass lowered calmly at chest height so her mouth stays 100% clear:',
            'Adult_Woman (Korean, 1.2m room-mic): {너 아까 밥 먹었잖아.}',
          ].join('\n'),
        },
        {
          id: 'clip2',
          durationSec: 14,
          sceneSlot: 'scene_active',
          prompt: [
            '0.90-2.80 | SOY SAUCE OBSERVATION (TIGHT SOLO DOG CLOSE-UP)',
            'Little_Girl_VO (Korean, 10cm dry close-mic): {잠깐. 간장 안 가져왔잖아.}',
            '2.80-7.20 | REALIZATION (30° DIAGONAL)',
            'Adult_Woman (Korean, 1.2m room-mic): {아 맞다, 간장.}',
          ].join('\n'),
        },
        {
          id: 'clip3',
          durationSec: 13,
          sceneSlot: 'scene_active',
          prompt: [
            '2.60-9.20 | LINEAR ONE-WAY TROT',
            'The Pomeranian trots in one straight line across the floor.',
            'Adult_Woman (Korean, 1.2m room-mic): {야 보리!! 너 그거 안 뱉어?!}',
            '9.20-13.00 | CLOSED-MOUTH CHEW & NOSE-LICK',
            'Its cheeks give two polite closed-lip chews followed by one neat pink tongue nose-lick.',
          ].join('\n'),
        },
        {
          id: 'clip4',
          durationSec: 18,
          sceneSlot: 'scene_active',
          prompt: [
            '14.70-16.60 | FOURTH-WALL PUNCHLINE (COLLARBONE-DOWN MACRO DOG CLOSE-UP)',
            `The dog rests tucked against her chest fabric. ${COLLARBONE_DOWN_PET_CROP_LOCK_EN}`,
            'Little_Girl_VO (Korean, 10cm dry close-mic): {거 봐. 이건 백 프로지.}',
          ].join('\n'),
        },
      ],
      noBgm: true,
      koDialogueLines: ['보리야, 그렇게 쳐다봐도 소용없어.', '내가 설마 그러겠어.'],
    });

    expect(cleanAudit).toEqual([]);
  });

  it('builds sanitized Dual Scene Plate prompts and imports per-act scene_plate mappings cleanly', () => {
    const singleSanitized = buildStationaryPropsScenePlatePrompt({
      roomDescription: 'retro apartment living room',
      stationaryProps: ['closed sushi tray', 'miniature dog glass'],
    });
    expect(singleSanitized).toContain('tiny empty clear shot glass');
    expect(singleSanitized).not.toMatch(/dog glass/i);

    const dual = buildDualStateScenePlatePrompts({
      roomDescription: 'retro apartment living room',
      initialProps: ['closed sushi tray', 'EMPTY wine glass', 'tiny miniature dog glass'],
      activeProps: ['opened sushi tray', 'half-filled red wine glass', 'tiny empty clear shot glass'],
    });
    expect(dual.sceneInitPrompt).toContain('STATE PLATE ROLE (scene_init)');
    expect(dual.sceneInitPrompt).toContain('tiny empty clear shot glass');
    expect(dual.sceneActivePrompt).toContain('STATE PLATE ROLE (scene_active)');
    expect(dual.sceneActivePrompt).toContain('half-filled red wine glass');

    const imported = importVideoCreatorManifest({
      template_slug: 'pet-sitcom-v6-4clip',
      cast_kind: 'pet',
      has_dialogue: true,
      video_engine: 'happywan',
      required_user_slots: {
        selfie: { role: 'person', required: true },
        pet: { role: 'pet', required: true },
      },
      selectable_options: {
        language: { choices: ['ko', 'en'] },
        wardrobe: {
          neck_down_guard: true,
          selected_for_test: 'hi_tee',
          choices: {
            hi_tee: { label_ko: '화이트 Hi 티셔츠', asset: 'inputs/wardrobe.png' },
          },
        },
      },
      acts: [
        { id: 'clip1', duration: 18, scene_plate: 'inputs/living_room_wide_act1_init_2k.png', prompt: 'Act 1 @image1 @image2 @image3 @image4' },
        { id: 'clip2', duration: 14, scene_plate: 'inputs/living_room_wide_props_2k.png', prompt: 'Act 2 @image1 @image2 @image3 @image4' },
        { id: 'clip3', duration: 13, scene_plate: 'inputs/living_room_wide_props_2k.png', prompt: 'Act 3 @image1 @image2 @image3 @image4' },
        { id: 'clip4', duration: 18, scene_plate: 'inputs/living_room_wide_props_2k.png', prompt: 'Act 4 @image1 @image2 @image3 @image4' },
      ],
    });

    expect(imported.ok).toBe(true);
    if (!imported.ok) throw new Error(imported.error);
    expect(imported.recipe.slots.scene_init?.role).toBe('scene');
    expect(imported.recipe.slots.scene_active?.role).toBe('scene');
    expect(imported.recipe.steps[0]!.inputs).toEqual(['selfie', 'pet', 'wardrobe', 'scene_init']);
    expect(imported.recipe.steps[1]!.inputs).toEqual(['selfie', 'pet', 'wardrobe', 'scene_active']);
    expect(imported.recipe.steps[0]!.prompt).toContain('{{scene_init}}');
    expect(imported.recipe.steps[1]!.prompt).toContain('{{scene_active}}');
    expect(imported.warnings).toEqual([]);
  });
});
