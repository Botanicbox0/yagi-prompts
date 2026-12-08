import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SEEDANCE_25_PROMPT_CHARS } from '@/lib/engines/prompt-limits';
import {
  buildAdminRecipeSlotMap,
  compileAdminWorkflowToRecipe,
  normalizeCopilotSlug,
  recipeToWorkflowSteps,
  validateCopilotDraft,
} from '@/lib/admin/template-copilot-contract';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';

const requireAdminMock = vi.fn();

vi.mock('@/lib/auth/viewer', () => ({
  requireAdmin: () => requireAdminMock(),
}));

import { POST } from '@/app/api/admin/prompt-copilot/route';

describe('Admin Template Copilot contract & endpoint', () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it('enforces Seedance 2.5 15,000-char cap, styling/lock header syntax, fixed reference tokens, and slug normalization', () => {
    expect(normalizeCopilotSlug(undefined, 'Neon Alley Perfume Walk')).toBe('neon-alley-perfume-walk');
    expect(normalizeCopilotSlug('  ', '네온 골목')).toBe('template');

    const tooLong = validateCopilotDraft({
      draft: {
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText: `${TEMPLATE_STYLING_DEFAULT_BLOCK}\n` + 'a'.repeat(SEEDANCE_25_PROMPT_CHARS),
      },
    });
    expect(tooLong.ok).toBe(false);
    expect(tooLong.errors.some((e) => e.includes('15,000'))).toBe(true);

    const badLock = validateCopilotDraft({
      draft: {
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText: `${TEMPLATE_STYLING_DEFAULT_BLOCK}\nTemplate locks:\n- keep the nonexistent part\nA sleek commercial walk.`,
      },
    });
    expect(badLock.ok).toBe(false);
    expect(badLock.errors.some((e) => e.includes('Template locks'))).toBe(true);

    const missingStylingWarning = validateCopilotDraft({
      draft: {
        medium: 'video',
        cast: 'solo',
        engine: 'seedance-2.5',
        promptText: '@Image1 walks naturally past @Image2 with clean ambient motion.',
        fixedReferenceIds: [`ast_${'a'.repeat(32)}`],
      },
      attachedReferences: [
        {
          assetId: `ast_${'a'.repeat(32)}`,
          kind: 'image',
          role: 'product',
          label: 'Bottle',
        },
      ],
    });
    expect(missingStylingWarning.ok).toBe(true);
    expect(missingStylingWarning.warnings.some((w) => w.includes('Template styling:'))).toBe(true);
  });

  it('returns 404 when unauthenticated/non-admin and validates authorized requests', async () => {
    requireAdminMock.mockRejectedValueOnce(new Error('not_admin'));
    const unauthReq = new NextRequest('https://admin.twings.app/api/admin/prompt-copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Help draft a template' }] }),
    });
    const unauthRes = await POST(unauthReq);
    expect(unauthRes.status).toBe(404);

    requireAdminMock.mockResolvedValue({
      userId: '11111111-1111-4111-8111-111111111111',
      email: 'admin@yagi.kr',
      isAdmin: true,
    });
    const badReq = new NextRequest('https://admin.twings.app/api/admin/prompt-copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [] }),
    });
    const badRes = await POST(badReq);
    expect(badRes.status).toBe(400);

    vi.stubEnv('GEMINI_API_KEY', '');
    const noKeyReq = new NextRequest('https://admin.twings.app/api/admin/prompt-copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: '향수 9:16 템플릿 초안 만들어줘' }] }),
    });
    const noKeyRes = await POST(noKeyReq);
    expect(noKeyRes.status).toBe(200);
    const noKeyJson = await noKeyRes.json();
    expect(noKeyJson).toMatchObject({ ok: false, code: 'api_key_missing' });
  });

  it('compiles multi-clip workflowSteps with trims + BGM, preserves slot order, and round-trips via recipeToWorkflowSteps', () => {
    const unusedImg = `ast_${'0'.repeat(32)}`;
    const productImg = `ast_${'1'.repeat(32)}`;
    const bgmAudio = `ast_${'2'.repeat(32)}`;
    const steps = [
      {
        id: 'shot1',
        kind: 'video' as const,
        engine: 'seedance-2.5',
        aspect: '9:16',
        duration: 5,
        resolution: '720p' as const,
        prompt: `Close-up of @Image1 holding @Image2 in studio lighting.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        inputAssetIds: [productImg],
        trimStartSec: 0.2,
        trimEndSec: 4.5,
      },
      {
        id: 'shot2',
        kind: 'video' as const,
        engine: 'seedance-2.5',
        aspect: '9:16',
        duration: 5,
        resolution: '720p' as const,
        prompt: `Wide tracking shot of {{selfie}} walking outside.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
        inputAssetIds: [],
      },
    ];

    const slotMap = buildAdminRecipeSlotMap(steps);
    // Unused assets in the shared pool do not affect ref_1 numbering.
    expect(slotMap.get(unusedImg)).toBeUndefined();
    expect(slotMap.get(productImg)).toBe('ref_1');

    const compiled = compileAdminWorkflowToRecipe({
      cast: 'solo',
      workflowSteps: steps,
      attachedAssets: [
        { assetId: unusedImg, kind: 'image', role: 'logo', label: 'Logo' },
        { assetId: productImg, kind: 'image', role: 'product', label: 'Perfume' },
        { assetId: bgmAudio, kind: 'audio', role: 'audio', label: 'BGM', durationSeconds: 95 },
      ],
      outputAudioAssetId: bgmAudio,
      outputAudioStartSec: 4,
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) throw new Error(compiled.errors.join('; '));
    expect(compiled.medium).toBe('video');
    expect(compiled.runtimeSeconds).toBe(9);
    expect('segments' in compiled.recipe.output).toBe(true);
    if ('segments' in compiled.recipe.output) {
      expect(compiled.recipe.output.segments).toHaveLength(2);
      expect(compiled.recipe.output.audio).toBe('bgm_audio');
      expect(compiled.recipe.output.audioStartSeconds).toBe(4);
    }
    expect(compiled.recipe.steps[0]!.prompt).toContain('{{selfie}}');
    expect(compiled.recipe.steps[0]!.prompt).toContain('{{ref_1}}');

    const roundTrip = recipeToWorkflowSteps(compiled.recipe);
    expect(roundTrip.steps).toHaveLength(2);
    expect(roundTrip.outputAudioAssetId).toBe(bgmAudio);
    expect(roundTrip.outputAudioStartSec).toBe(4);
    expect(roundTrip.assetIds).toEqual([productImg]);

    const multiValidation = validateCopilotDraft({
      draft: {
        medium: 'video',
        cast: 'solo',
        workflowSteps: steps,
        outputAudioAssetId: bgmAudio,
        postProcessSpec: {
          version: 1,
          enabled: true,
          renderer: 'ffmpeg',
          letterboxBlack: true,
          audioLoudness: 'reels_music_9lufs',
          logo: null,
          audio: {
            assetId: bgmAudio,
            mode: 'replace',
            volume: 1,
            originalVolume: 0.25,
            startSec: 0,
            fadeOutSec: 0.5,
          },
          subtitles: [],
        },
      },
      attachedReferences: [
        { assetId: productImg, kind: 'image', role: 'product', label: 'Perfume' },
        { assetId: bgmAudio, kind: 'audio', role: 'audio', label: 'BGM', durationSeconds: 95 },
      ],
    });
    expect(multiValidation.ok).toBe(true);
    expect(multiValidation.errors).toEqual([]);
  });

  it('deterministically fills/floors suggested prices on /api/admin/prompt-copilot even when LLM omits or zeros them', async () => {
    requireAdminMock.mockResolvedValue({
      userId: '11111111-1111-4111-8111-111111111111',
      email: 'admin@yagi.kr',
      isAdmin: true,
    });
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      assistantMessage: '화이트 뷰티 20초 16:9 워크플로우를 작성했습니다.',
                      warnings: [],
                      draft: {
                        title: 'White Beauty Editorial Film',
                        titleKo: '화이트 뷰티 화보 촬영',
                        medium: 'video',
                        cast: 'solo',
                        engine: 'seedance-2.5',
                        aspectDefault: '16:9',
                        runtimeSeconds: 20,
                        suggestedPriceKrw: 0,
                        suggestedPriceCents: 0,
                        promptText: `${TEMPLATE_STYLING_DEFAULT_BLOCK}\n@Image1 stands in crisp white daylight.`,
                      },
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

    try {
      const req = new NextRequest('https://admin.twings.app/api/admin/prompt-copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: '화이트 뷰티 20초 16:9 만들어줘' }] }),
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.ok).toBe(true);
      expect(data.reply.draft).toMatchObject({
        suggestedPriceKrw: 7900,
        suggestedPriceCents: 565,
        suggestedPrice1080Krw: 19400,
        suggestedPrice1080Cents: 1386,
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('strips LLM-guessed suggested prices when video runtime is missing everywhere', async () => {
    requireAdminMock.mockResolvedValue({
      userId: '11111111-1111-4111-8111-111111111111',
      email: 'admin@yagi.kr',
      isAdmin: true,
    });
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      assistantMessage: '길이를 정해 주세요.',
                      warnings: [],
                      draft: {
                        title: 'Unfinished Film',
                        titleKo: '미정 길이 영상',
                        medium: 'video',
                        cast: 'solo',
                        engine: 'seedance-2.5',
                        aspectDefault: '9:16',
                        runtimeSeconds: null,
                        suggestedPriceKrw: 1200,
                        suggestedPriceCents: 86,
                        suggestedPrice1080Krw: 2400,
                        suggestedPrice1080Cents: 172,
                        promptText: `${TEMPLATE_STYLING_DEFAULT_BLOCK}\n@Image1 walks forward.`,
                      },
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

    try {
      const req = new NextRequest('https://admin.twings.app/api/admin/prompt-copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: '세로 영상 초안만 만들어줘' }],
          currentForm: { medium: 'video', runtimeSeconds: null },
        }),
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.ok).toBe(true);
      expect(data.reply.draft.suggestedPriceKrw).toBeUndefined();
      expect(data.reply.draft.suggestedPriceCents).toBeUndefined();
      expect(data.reply.draft.suggestedPrice1080Krw).toBeUndefined();
      expect(data.reply.draft.suggestedPrice1080Cents).toBeUndefined();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
