import { describe, expect, it } from 'vitest';
import {
  PreserveChangeMatrixSchema,
  SKIN_VIDEO_CONTRACT_SEEDANCE,
  SKIN_VIDEO_CONTRACT_SEEDANCE_DAYLIGHT,
  ShotSpecSchema,
  VIDEO_REVERSE_PRESETS,
  compilePrompt,
  compileVideoReverseAdaptation,
} from '@/lib/brands/briefs';
import { markConfirmedBrandIdentity, twingsDefaultIdentity } from '@/lib/brands/identity/schema';
import { planUniversalSeedanceProductionGuard } from '@/lib/brands/production-pipeline/video-creator-techniques';
import {
  buildSeedanceDirectorSystemInstruction,
  composeDirectorFallbackPrompt,
} from '@/lib/brand-studio/director';
import {
  SEEDANCE_PROFILE_V2,
  SEEDANCE_PROFILE_V3,
  seedanceProfile,
} from '@/lib/brand-studio/enhancer/profiles/seedance';

const IDENTITY = markConfirmedBrandIdentity(twingsDefaultIdentity());

describe('Universal Seedance 2.5 Video Quality Laws (Light-Adaptive Skin, Shader Hygiene, Causal Acting, Act Segmentation)', () => {
  it('Law 1: switches sunlit high-key outdoor video specs to daylight matte-satin skin formula while preserving low-key formula for indoor/moody specs', () => {
    expect(SKIN_VIDEO_CONTRACT_SEEDANCE_DAYLIGHT).toBeDefined();
    expect(SKIN_VIDEO_CONTRACT_SEEDANCE_DAYLIGHT).not.toContain('#14171C');
    expect(SKIN_VIDEO_CONTRACT_SEEDANCE_DAYLIGHT).not.toContain('a stop under');
    expect(SKIN_VIDEO_CONTRACT_SEEDANCE_DAYLIGHT).toContain('matte-satin');
    expect(SKIN_VIDEO_CONTRACT_SEEDANCE_DAYLIGHT).toContain('highlight roll-off');

    const baseAdapted = compileVideoReverseAdaptation({
      analysis: VIDEO_REVERSE_PRESETS.runway_flash_15s!,
      matrix: PreserveChangeMatrixSchema.parse({}),
      identity: IDENTITY,
    });

    // Low-key / balanced default keeps canonical underexposed 35mm formula
    const lowKeyCompiled = compilePrompt(baseAdapted.spec, IDENTITY, undefined, {
      target: 'seedance-2.5',
      stage: 'draft',
    });
    expect(lowKeyCompiled.prompt).toContain(SKIN_VIDEO_CONTRACT_SEEDANCE);
    expect(lowKeyCompiled.prompt).not.toContain(SKIN_VIDEO_CONTRACT_SEEDANCE_DAYLIGHT);

    // Sunlit high-key outdoor scene switches to daylight formula without #14171C clash
    const sunlitSpec = ShotSpecSchema.parse({
      ...baseAdapted.spec,
      tone: {
        ...baseAdapted.spec.tone,
        key_classification: 'bright editorial lifted',
        shadow_share_pct: 12,
      },
      light: {
        ...baseAdapted.spec.light,
        colour_k: 5600,
      },
    });
    const sunlitCompiled = compilePrompt(sunlitSpec, IDENTITY, undefined, {
      target: 'seedance-2.5',
      stage: 'draft',
    });
    expect(sunlitCompiled.lint).toEqual([]);
    expect(sunlitCompiled.prompt).toContain(SKIN_VIDEO_CONTRACT_SEEDANCE_DAYLIGHT);
    expect(sunlitCompiled.prompt).not.toContain(SKIN_VIDEO_CONTRACT_SEEDANCE);
  });

  it('Law 2: strips studio-flash specular glare and flat-vector shader bleed on product references in compiled Seedance prompts and V2 fallback', () => {
    const adapted = compileVideoReverseAdaptation({
      analysis: VIDEO_REVERSE_PRESETS.runway_flash_15s!,
      matrix: PreserveChangeMatrixSchema.parse({}),
      identity: IDENTITY,
    });
    const productRef = adapted.spec.references.find((r) => r.role === 'product');
    expect(productRef?.ignore).toEqual(
      expect.arrayContaining(['studio-flash-specular-glare', 'showroom-reflection', 'flat-vector-shader']),
    );

    const compiled = compilePrompt(adapted.spec, IDENTITY, undefined, {
      target: 'seedance-2.5',
      stage: 'draft',
    });
    expect(compiled.lint).toEqual([]);
    expect(compiled.prompt).toContain('ignore background-clutter, studio-flash-specular-glare, showroom-reflection, flat-vector-shader');

    const v2Fallback = composeDirectorFallbackPrompt(
      {
        kind: 'video',
        profile: 'seedance',
        model: 'seedance-2.5',
        locale: 'en',
        prompt: 'A driver sits in a parked SUV on the Golden Gate Bridge while @Image 1 vehicle and @Image 2 badge are referenced.',
        references: [
          { index: 1, kind: 'image', label: 'Image 1', role: 'product', use: 'matte crimson SUV' },
          { index: 2, kind: 'image', label: 'Image 2', role: 'logo', use: 'front hood emblem' },
        ],
        brand: null,
        video: { seconds: 10, aspect: '16:9', audio: 'ambient' },
      },
      { env: { BRAND_SEEDANCE_RULES_V2: 'on' } },
    );
    expect(v2Fallback.prompt).toMatch(/ignore studio flash glare and showroom reflections/i);
    expect(v2Fallback.prompt).toMatch(/flat vector shader bleed/i);
  });

  it('Law 3: eliminates per-shot 1-2mm parted-lips boilerplate flooding on narrative reverse adaptations and enables causal acting', () => {
    const narrativeAnalysis = {
      ...VIDEO_REVERSE_PRESETS.runway_flash_15s!,
      title: {
        ko: '골든게이트 정체 도로 깜짝 세차 코미디',
        en: 'Golden Gate Traffic Jam Surprise Carwash Comedy',
      },
      shots: VIDEO_REVERSE_PRESETS.runway_flash_15s!.shots.map((s, idx) =>
        idx === 0
          ? { ...s, action_mechanism: 'Driver sits in dusty SUV and flinches in surprise as water splashes across the windshield' }
          : s,
      ),
    };

    const adapted = compileVideoReverseAdaptation({
      analysis: narrativeAnalysis,
      matrix: PreserveChangeMatrixSchema.parse({
        change: {
          brandProductName: 'Matte Crimson Crossover',
          brandProductGeometryLock: 'compact matte crimson SUV silhouette with black grille',
          subjectMode: 'consented_cast',
          consentedCastAssetId: 'cast_yagi_01',
          wardrobeDescription: 'charcoal crewneck t-shirt inside cabin',
          environmentSurface: 'Golden Gate Bridge daytime traffic jam',
          enforceBrandColourWorld: false,
          enforceAntiPlasticAndAntiComposite: true,
          enforceStrictNoBgm: true,
        },
      }),
      identity: IDENTITY,
      customBrief: 'Golden Gate Bridge comedy surprise carwash with humble thank-you ending',
    });

    const timeline = adapted.spec.timeline ?? [];
    expect(timeline.length).toBeGreaterThanOrEqual(4);
    // Zero per-shot "Continuity lock: 1-2mm parted lips" flooding on subsequent shots
    for (const shot of timeline) {
      expect(shot.action).not.toContain('Continuity lock: 1-2mm parted lips');
      expect(shot.action).not.toContain('softly closed lips (1-2mm part)');
    }
    expect(timeline[0]!.action).toMatch(/causal human expression|no cartoon O-mouth/i);
  });

  it('Law 4 & 5: plans Act-based segmentation (1 clip <=15s, 2-3 Act clips for 16-30s multi-stage), rejects flat vector logo R2V cards, and locks steady camera + forward travel vectors', () => {
    // <= 15s single-space scene -> 1 coherent clip (no micro-splitting)
    const shortPlan = planUniversalSeedanceProductionGuard({
      totalDurationSec: 12,
      physicalStateTransitionCount: 2,
      singlePhysicalSpace: true,
      hasLiveActionHuman: true,
      hasFastMultiLimbSubjectAction: false,
      attachedReferences: [{ slot: '@Image 1', kind: 'person_bustup_3x4' }],
    });
    expect(shortPlan.segmentationMode).toBe('single_coherent_clip');
    expect(shortPlan.recommendedClipCount).toBe(1);
    expect(shortPlan.recommendedActDurationsSec).toEqual([12]);

    // 27s multi-stage physical comedy (5 state transitions + flat vector logo card + showroom car) -> 3 Act clips (8-12s each)
    const octopusPlan = planUniversalSeedanceProductionGuard({
      totalDurationSec: 27,
      physicalStateTransitionCount: 5,
      singlePhysicalSpace: true,
      hasLiveActionHuman: true,
      hasFastMultiLimbSubjectAction: true,
      vehicleTravelDirection: 'frame-left',
      attachedReferences: [
        { slot: '@Image 1', kind: 'person_bustup_3x4' },
        { slot: '@Image 2', kind: 'showroom_product_or_vehicle' },
        { slot: '@Image 3', kind: 'flat_vector_logo_card' },
      ],
    });
    expect(octopusPlan.segmentationMode).toBe('act_based_2_to_3_clips');
    expect(octopusPlan.recommendedClipCount).toBe(3);
    expect(octopusPlan.recommendedActDurationsSec.every((d) => d >= 7 && d <= 12)).toBe(true);
    expect(octopusPlan.recommendedActDurationsSec.reduce((a, b) => a + b, 0)).toBe(27);
    expect(octopusPlan.rejectedLiveActionSlots).toContain('@Image 3');
    expect(octopusPlan.deglareRequiredSlots).toContain('@Image 2');
    expect(octopusPlan.cameraRestraintDirectiveEn).toMatch(/hold the camera steady|one single connected body/i);
    expect(octopusPlan.spatialVectorDirectiveEn).toContain('faces frame-left and moves forward toward frame-left');

    // SEEDANCE_PROFILE_V3 & Director V3 system instructions carry single-body, camera restraint, and shader hygiene rules while keeping V2 frozen digest intact
    expect(seedanceProfile({ BRAND_SEEDANCE_RULES_V2: 'on' })).toBe(SEEDANCE_PROFILE_V2);
    expect(seedanceProfile({ BRAND_SEEDANCE_RULES_V3: 'on' })).toBe(SEEDANCE_PROFILE_V3);
    expect(SEEDANCE_PROFILE_V3).toMatch(/one connected body trajectory/i);
    expect(SEEDANCE_PROFILE_V3).toMatch(/showroom flash glare|flat graphic shader/i);
    const dirSys = buildSeedanceDirectorSystemInstruction({
      intent: 'expand',
      seconds: 10,
      blueprint: false,
      audioMode: 'on',
      explicitMusic: false,
      hasImageRefs: true,
      hasVideoRef: false,
      rulesV2: true,
      rulesV3: true,
      hasPerson: true,
      personTokens: ['@Image 1'],
    });
    expect(dirSys).toMatch(/one connected body trajectory/i);
    expect(dirSys).toMatch(/showroom flash glare|flat graphic shader/i);
  });
});
