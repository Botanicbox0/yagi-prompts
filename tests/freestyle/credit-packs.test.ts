import { describe, expect, it } from 'vitest';
import {
  FREESTYLE_CREDIT_PACKS,
  FREESTYLE_CREDIT_PACK_UNIT_CREDITS,
  FREESTYLE_CREDIT_PACK_UNIT_KRW,
  buildFreestyleCreditPack,
  getFreestyleCreditPack,
  isFreestyleCreditPackId,
  parseFreestyleCreditPackSelection,
  quoteFreestyleCompareCredits,
  quoteFreestyleImageCredits,
  quoteFreestyleVideoCredits,
} from '@/lib/freestyle/credit-packs';
import {
  FREESTYLE_IMAGE_MODEL_IDS,
  FREESTYLE_VIDEO_MODEL_ID,
  freestyleModelLabel,
  pickAutoImageModels,
  secondaryImageModelFor,
} from '@/lib/freestyle/models';

describe('Freestyle Studio credit packs & model pricing', () => {
  it('supports flexible 1,000-credit increments (pack_1k..pack_100k) at 11,500 KRW per 1,000 cr and 4 UI presets', () => {
    expect(FREESTYLE_CREDIT_PACK_UNIT_CREDITS).toBe(1_000);
    expect(FREESTYLE_CREDIT_PACK_UNIT_KRW).toBe(11_500);
    expect(FREESTYLE_CREDIT_PACKS.map((p) => [p.id, p.units, p.amountKrw, p.credits])).toEqual([
      ['pack_1k', 1, 11_500, 1_000],
      ['pack_3k', 3, 34_500, 3_000],
      ['pack_5k', 5, 57_500, 5_000],
      ['pack_10k', 10, 115_000, 10_000],
    ]);

    expect(buildFreestyleCreditPack(7)).toEqual({
      id: 'pack_7k',
      units: 7,
      amountKrw: 80_500,
      credits: 7_000,
      badge: null,
    });
    expect(buildFreestyleCreditPack(100)?.credits).toBe(100_000);
    expect(buildFreestyleCreditPack(0)).toBeNull();
    expect(buildFreestyleCreditPack(101)).toBeNull();
    expect(buildFreestyleCreditPack(1.5)).toBeNull();

    expect(getFreestyleCreditPack('pack_12k')?.credits).toBe(12_000);
    expect(getFreestyleCreditPack('pack_12k')?.amountKrw).toBe(138_000);
    expect(isFreestyleCreditPackId('pack_3k')).toBe(true);
    expect(isFreestyleCreditPackId('pack_100k')).toBe(true);
    expect(isFreestyleCreditPackId('pack_0k')).toBe(false);
    expect(isFreestyleCreditPackId('pack_101k')).toBe(false);
    expect(isFreestyleCreditPackId('invalid')).toBe(false);

    expect(parseFreestyleCreditPackSelection({ units: 4 })?.id).toBe('pack_4k');
    expect(parseFreestyleCreditPackSelection({ units: 4, packId: 'pack_4k' })?.credits).toBe(4_000);
    expect(parseFreestyleCreditPackSelection({ units: 4, packId: 'pack_5k' })).toBeNull();
  });

  it('quotes Seedance 2.5 video credits with 480p Draft < 720p < 1080p and direct reference surcharge', () => {
    const draft = quoteFreestyleVideoCredits({
      resolution: '480p',
      seconds: 5,
      videoMode: 'blueprint',
    });
    const hd720 = quoteFreestyleVideoCredits({
      resolution: '720p',
      seconds: 5,
      videoMode: 'blueprint',
    });
    const full1080 = quoteFreestyleVideoCredits({
      resolution: '1080p',
      seconds: 5,
      videoMode: 'blueprint',
    });
    const directRefDraft = quoteFreestyleVideoCredits({
      resolution: '480p',
      seconds: 5,
      videoMode: 'direct_reference',
      referenceVideoSeconds: 10,
    });
    const finalizeDirect = quoteFreestyleVideoCredits({
      resolution: '480p',
      seconds: 5,
      videoMode: 'finalize',
      referenceVideoSeconds: 10,
      finalizeFromDirectReference: true,
    });

    expect(draft).toBeGreaterThan(0);
    expect(draft).toBeLessThan(hd720);
    expect(hd720).toBeLessThan(full1080);
    expect(directRefDraft).toBeGreaterThan(draft);
    expect(finalizeDirect).toBeGreaterThan(full1080);
  });

  it('quotes single & Compare-2 image credits and picks distinct models deterministically', () => {
    const single = quoteFreestyleImageCredits({
      modelId: 'seedream-5.5',
      resolution: '2K',
      references: 2,
      aspect: '9:16',
    });
    const compare = quoteFreestyleCompareCredits(
      { modelId: 'seedream-5.5', resolution: '2K', references: 2, aspect: '9:16' },
      { modelId: 'nano-banana-2.1', resolution: '2K', references: 2, aspect: '9:16' },
    );

    expect(single).toBeGreaterThan(0);
    expect(compare.primaryCredits).toBe(single);
    expect(compare.totalCredits).toBe(compare.primaryCredits + compare.secondaryCredits);

    const portrait = pickAutoImageModels({
      intent: '내 얼굴 화보 룩북',
      hasPerson: true,
      referenceCount: 1,
    });
    expect(portrait.primary).toBe('seedream-5.5');
    expect(portrait.secondary).toBe('nano-banana-2.1');

    const poster = pickAutoImageModels({
      intent: '매거진 커버 포스터 타이포 디자인',
      hasPerson: false,
      referenceCount: 1,
    });
    expect(poster.primary).toBe('gpt-image-2.6-sunburst');

    const multiRef = pickAutoImageModels({
      intent: 'Combine outfit and room lighting',
      hasPerson: false,
      referenceCount: 4,
    });
    expect(multiRef.primary).toBe('nano-banana-2.1');

    for (const id of FREESTYLE_IMAGE_MODEL_IDS) {
      expect(secondaryImageModelFor(id)).not.toBe(id);
      expect(freestyleModelLabel(id).length).toBeGreaterThan(0);
    }
    expect(FREESTYLE_VIDEO_MODEL_ID).toBe('seedance-2.5');
    expect(freestyleModelLabel(FREESTYLE_VIDEO_MODEL_ID)).toBe('Seedance 2.5');
  });
});
