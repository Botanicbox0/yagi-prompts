import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import {
  compileRecipeStepDialogue,
  hasHangulBatchim,
  koPetParticles,
  resolveDefaultDialogueLanguage,
} from '@/lib/recipes/dialogue-compiler';
import { displayStepPrompt, parseRecipe } from '@/lib/recipes/schema';
import { quoteRecipe } from '@/lib/recipes/pricing';
import { importVideoCreatorManifest } from '@/lib/recipes/manifest-import';
import {
  buildStationaryPropsActLockLine,
  buildStationaryPropsScenePlatePrompt,
} from '@/lib/recipes/scene-plate-helper';
import { cropNeckDownOutfitReference } from '@/lib/renders/outfit-mask';
import { sunraVideoEndpoint } from '@/lib/sunra/client';

describe('Recipe v3 multilingual pet sitcom compiler, wardrobe neck-down guard & manifest import', () => {
  it('computes Korean Hangul batchim (받침) particles deterministically', () => {
    expect(hasHangulBatchim('보리')).toBe(false);
    expect(hasHangulBatchim('몽실')).toBe(true);
    expect(koPetParticles('보리')).toEqual({
      base: '보리',
      vocative: '보리야',
      friendly: '보리',
      topic: '보리는',
      subject: '보리가',
      object: '보리를',
    });
    expect(koPetParticles('몽실')).toEqual({
      base: '몽실',
      vocative: '몽실아',
      friendly: '몽실이',
      topic: '몽실이는',
      subject: '몽실이가',
      object: '몽실이를',
    });
    expect(koPetParticles('코코').vocative).toBe('코코야');
    expect(koPetParticles('콩').vocative).toBe('콩아');
    expect(koPetParticles('콩').subject).toBe('콩이가');
  });

  it('defaults dialogue language by subscriber region/locale cleanly', () => {
    expect(resolveDefaultDialogueLanguage({ region: 'KR', choices: ['ko', 'en', 'ja', 'fr'] })).toBe('ko');
    expect(resolveDefaultDialogueLanguage({ region: 'JP', choices: ['ko', 'en', 'ja', 'fr'] })).toBe('ja');
    expect(resolveDefaultDialogueLanguage({ region: 'FR', choices: ['ko', 'en', 'ja', 'fr'] })).toBe('fr');
    expect(resolveDefaultDialogueLanguage({ region: 'US', choices: ['ko', 'en', 'ja', 'fr'] })).toBe('en');
    expect(resolveDefaultDialogueLanguage({ region: 'DE', locale: 'ko', choices: ['ko', 'en'] })).toBe('ko');
  });

  it('compiles 4-language x gender dialogue + female two-speaker voice separation rule without raw tokens', () => {
    const dialogue = {
      ko: {
        female: {
          line_warn: '{{pet_name_vocative}}, 너무 기대하지 마. 네 거 아니거든.',
          line_dog: '언니, 딱 한 입만 주라. 응?',
          line_praise: '어머, 맞다! 우리 {{pet_name_friendly}} 웬일이야, 착한 딸이네.',
        },
        male: {
          line_warn: '{{pet_name_vocative}}, 너무 기대하지 마. 네 거 아니거든.',
          line_dog: '누나, 딱 한 입만? 응?',
          line_praise: '어머, 맞다! 우리 {{pet_name_friendly}} 웬일이야, 착한 아들이네.',
        },
      },
      en: {
        female: {
          line_warn: "{{pet_name}}, don't get too excited—it's not for you.",
          line_dog: 'Just one bite? Pretty please?',
          line_praise: 'Oh, good catch, {{pet_name}}! Look at you being such a smart girl.',
        },
        male: {
          line_warn: "{{pet_name}}, don't get too excited—it's not for you.",
          line_dog: 'Just one? Please?',
          line_praise: 'Oh, good catch, {{pet_name}}! Look at you being such a smart boy.',
        },
      },
      ja: {
        female: {
          line_warn: '{{pet_name}}ちゃん、期待しないでね。',
          line_dog: 'だってあたし、いつでもお腹すいてるんだもん。',
          line_praise: '{{pet_name}}ちゃん、お姫様いい子ね。',
        },
        male: {
          line_warn: '{{pet_name}}くん、期待しないでね。',
          line_dog: 'でも僕、いつでもお腹すいてるんだよ。',
          line_praise: '{{pet_name}}くん、えらいね。',
        },
      },
      fr: {
        female: {
          line_warn: "{{pet_name}}, petite menteuse !",
          line_dog: "Juste un petit bout ? S'il te plaît ?",
          line_praise: 'Comme tu es attentive, ma belle {{pet_name}}.',
        },
        male: {
          line_warn: '{{pet_name}}, petit menteur !',
          line_dog: "Juste un ? S'il te plaît ?",
          line_praise: 'Comme tu es attentif, mon grand {{pet_name}}.',
        },
      },
    };

    const template =
      'Voices: {{woman_voice}} | {{pet_voice}} | Wardrobe: {{wardrobe_description}} | "{{line_warn}}" "{{line_dog}}" "{{line_praise}}"';

    const koFemale = compileRecipeStepDialogue({
      prompt: template,
      hasDialogue: true,
      isVideoStep: true,
      language: 'ko',
      petName: '보리',
      petGender: 'female',
      wardrobeId: 'hi_pink_lounge',
      options: {
        wardrobe: {
          choices: [{ id: 'hi_pink_lounge', description: 'pink striped Hi graphic tee and grey dolphin shorts' }],
        },
      },
      dialogue,
    });
    expect(koFemale).toContain('보리야, 너무 기대하지 마');
    expect(koFemale).toContain('언니, 딱 한 입만 주라');
    expect(koFemale).toContain('우리 보리 웬일이야, 착한 딸이네');
    expect(koFemale).toContain('SPEAKER A');
    expect(koFemale).toContain('SPEAKER B (Female pet');
    expect(koFemale).toContain('VOICE SEPARATION RULE');
    expect(koFemale).toContain('pink striped Hi graphic tee');
    expect(koFemale).not.toContain('{{');

    const koMale = compileRecipeStepDialogue({
      prompt: template,
      hasDialogue: true,
      isVideoStep: true,
      language: 'ko',
      petName: '몽실',
      petGender: 'male',
      dialogue,
    });
    expect(koMale).toContain('몽실아, 너무 기대하지 마');
    expect(koMale).toContain('누나, 딱 한 입만?');
    expect(koMale).toContain('우리 몽실이 웬일이야, 착한 아들이네');

    const enFemale = compileRecipeStepDialogue({
      prompt: template,
      hasDialogue: true,
      isVideoStep: true,
      language: 'en',
      petName: 'Coco',
      petGender: 'female',
      dialogue,
    });
    expect(enFemale).toContain("Coco, don't get too excited");
    expect(enFemale).toContain('smart girl');
    expect(enFemale).toContain('10cm ultra-dry close-mic');
    expect(enFemale).not.toMatch(/cheeky|sassy|higher-pitched/i);

    const frFemale = compileRecipeStepDialogue({
      prompt: template,
      hasDialogue: true,
      isVideoStep: true,
      language: 'fr',
      petName: 'Coco',
      petGender: 'female',
      dialogue,
    });
    expect(frFemale).toContain('petite menteuse');
    expect(frFemale).toContain('attentive, ma belle');
  });

  it('parses and quotes a 3-Act 75s happywan stitched pet sitcom recipe (28s + 25s + 22s)', () => {
    expect(sunraVideoEndpoint('happywan')).toBe('alibaba/happywan/generate');
    const astWardrobe = `ast_${'1'.repeat(32)}`;
    const astScene = `ast_${'2'.repeat(32)}`;
    const body11k = 'Retro 35mm night living room comedy beat with warm tungsten lamps. '.repeat(140); // ~9,100 chars
    const raw = {
      version: 3,
      hasDialogue: true,
      slots: {
        selfie: { kind: 'image', source: 'user', required: true, role: 'person' },
        pet: { kind: 'image', source: 'user', required: true, role: 'pet' },
        wardrobe: { kind: 'image', source: 'creator', asset: astWardrobe, role: 'look' },
        scene: { kind: 'image', source: 'creator', asset: astScene, role: 'scene' },
      },
      options: {
        language: { defaultStrategy: 'subscriber_region', choices: ['ko', 'en', 'ja', 'fr'] },
        wardrobe: {
          slot: 'wardrobe',
          neckDownGuard: true,
          defaultId: 'hi_pink_lounge',
          choices: [
            { id: 'hi_pink_lounge', labelKo: '핑크 Hi 티셔츠', labelEn: 'Pink Hi Tee', asset: astWardrobe },
          ],
        },
      },
      dialogue: {
        ko: {
          female: { line_open: '{{pet_name_vocative}}, 기대하지 마.' },
          male: { line_open: '{{pet_name_vocative}}, 기대하지 마.' },
        },
      },
      steps: [
        {
          id: 'act1',
          kind: 'video',
          engine: 'happywan',
          inputs: ['selfie', 'pet', 'wardrobe', 'scene'],
          prompt: `Act 1 starring {{selfie}} and {{pet}} in {{wardrobe}} inside {{scene}}. "${'{{line_open}}'}" ${body11k}`,
          params: { aspect: '16:9', duration: 28, resolution: '720p' },
        },
        {
          id: 'act2',
          kind: 'video',
          engine: 'happywan',
          inputs: ['selfie', 'pet', 'wardrobe', 'scene'],
          prompt: `Act 2 chase starring {{selfie}} and {{pet}} in {{wardrobe}} inside {{scene}}. ${body11k}`,
          params: { aspect: '16:9', duration: 25, resolution: '720p' },
        },
        {
          id: 'act3',
          kind: 'video',
          engine: 'happywan',
          inputs: ['selfie', 'pet', 'wardrobe', 'scene'],
          prompt: `Act 3 finale starring {{selfie}} and {{pet}} in {{wardrobe}} inside {{scene}}. ${body11k}`,
          params: { aspect: '16:9', duration: 22, resolution: '720p' },
        },
      ],
      output: {
        segments: [{ from: 'act1' }, { from: 'act2' }, { from: 'act3' }],
        lutPreset: 'vintage_35mm_warm',
      },
    };

    const checked = parseRecipe(raw);
    expect(checked.ok).toBe(true);
    if (!checked.ok) throw new Error(JSON.stringify(checked.issues));

    // Display prompt strips raw braces so customer UI never sees internal tokens.
    const shown = displayStepPrompt(checked.recipe, checked.recipe.steps[0]!, {
      selfie: '내 사진',
      reference: '참조 {n}',
      step: '{n}단계',
      pet: '반려동물',
    });
    expect(shown).not.toContain('{{');
    expect(shown).toContain('[맞춤 대사]');

    // Quote sums all 3 Acts (28 + 25 + 22 = 75 seconds) at HappyWan 720p ($0.10/s * 1.05 topup = $7.875).
    const q720 = quoteRecipe(checked.recipe, 0, '720p');
    expect(q720.steps).toHaveLength(3);
    expect(q720.providerUsd).toBeCloseTo(7.875, 2);
    expect(q720.floorKrw).toBeGreaterThan(0);

    // 480p draft quotes at half the 720p rate ($0.05/s * 75 * 1.05 = $3.9375).
    const q480 = quoteRecipe(checked.recipe, 0, '480p');
    expect(q480.providerUsd).toBeCloseTo(3.9375, 2);
  });

  it('crops full-body outfit model photos strictly below the neck (Mode B neck_down_crop)', async () => {
    const tallModel = new Uint8Array(
      await sharp({ create: { width: 400, height: 800, channels: 3, background: { r: 220, g: 200, b: 190 } } })
        .png()
        .toBuffer(),
    );

    // 1. Gemini detects face box yMax=220 (22% down) -> crops below ~25% (~200px), leaving 600px garment.
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      hasFace: true,
                      boxes: [{ xMin: 350, yMin: 50, xMax: 650, yMax: 220 }],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const cropped = await cropNeckDownOutfitReference(
      { bytes: tallModel, mime: 'image/png' },
      { env: { GEMINI_API_KEY: 'test-key' }, fetch: fakeFetch as unknown as typeof fetch },
    );
    expect(cropped.masked).toBe(true);
    expect(cropped.mode).toBe('neck_down_crop');
    expect(cropped.width).toBe(400);
    expect(cropped.height).toBeLessThan(620);
    expect(cropped.height).toBeGreaterThan(560);

    // 2. Fail-safe when Gemini is offline -> band_neck_down_crop trims top 24% (~192px).
    const fallback = await cropNeckDownOutfitReference(
      { bytes: tallModel, mime: 'image/png' },
      { env: {} },
    );
    expect(fallback.masked).toBe(true);
    expect(fallback.mode).toBe('band_neck_down_crop');
    expect(fallback.height).toBe(608);
  });

  it('imports a Video-Creator template_manifest.json into a valid 3-Act TWINGS Recipe v3 and builds baked-props set prompts', () => {
    const manifest = {
      template_slug: 'pet-sushi-sitcom-3act',
      cast_kind: 'pet',
      has_dialogue: true,
      required_user_slots: {
        selfie: { role: 'person', required: true, binding: '@image1' },
        pet: { role: 'pet', required: true, binding: '@image2' },
      },
      selectable_options: {
        language: { default_strategy: 'subscriber_region', choices: ['ko', 'en', 'ja', 'fr'] },
        wardrobe: {
          binding: '@image3',
          neck_down_guard: true,
          selected_for_test: 'hi_pink_lounge',
          choices: {
            hi_pink_lounge: {
              label_ko: "핑크 'Hi' 반팔티 & 그레이 돌핀 쇼츠",
              label_en: "Pink 'Hi' Graphic Tee & Grey Dolphin Shorts",
              asset: 'inputs/wardrobe_hi_tee_shorts_neckdown.png',
            },
          },
        },
      },
      fixed_studio_slots: {
        scene: {
          role: 'scene',
          aspect_ratio: '16:9',
          stationary_props_baked: true,
          path: 'inputs/living_room_wide_props_2k.png',
        },
      },
      video_engine: 'happywan',
      acts: [
        { id: 'act1', duration: 28, title: 'Sushi Negotiation' },
        { id: 'act2', duration: 25, title: 'Heist Chase' },
        { id: 'act3', duration: 22, title: 'Works Every Time' },
      ],
    };

    const imported = importVideoCreatorManifest(manifest);
    expect(imported.ok).toBe(true);
    if (!imported.ok) throw new Error(imported.error);
    expect(imported.recipe.version).toBe(3);
    expect(imported.recipe.hasDialogue).toBe(true);
    expect(imported.recipe.steps).toHaveLength(3);
    expect(imported.recipe.options?.language?.choices).toEqual(['ko', 'en', 'ja', 'fr']);
    expect(imported.recipe.options?.wardrobe?.neckDownGuard).toBe(true);
    expect(imported.missingAssets.length).toBe(2);

    const setPrompt = buildStationaryPropsScenePlatePrompt({
      roomDescription: 'retro apartment living room with rust terracotta sofa',
      stationaryProps: ['sushi tray', 'red wine bottle', 'stemmed wine glass', 'tiny empty clear shot glass'],
    });
    expect(setPrompt).toContain('person-free and pet-free');
    expect(setPrompt).toContain('STATIONARY HERO PROPS BAKED-IN RULE');
    expect(setPrompt).toContain('sushi tray');

    const lockLine = buildStationaryPropsActLockLine('{{scene}}', ['sushi tray', 'wine bottle']);
    expect(lockLine).toContain('Never clear or make the tabletop props vanish');
  });
});
