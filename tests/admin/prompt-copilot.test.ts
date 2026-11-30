import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SEEDANCE_25_PROMPT_CHARS } from '@/lib/engines/prompt-limits';
import { normalizeCopilotSlug, validateCopilotDraft } from '@/lib/admin/template-copilot-contract';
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
});
