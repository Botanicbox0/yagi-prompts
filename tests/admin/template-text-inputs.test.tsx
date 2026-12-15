import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prerender } from 'react-dom/static';
import { loadPromptById, loadPromptBySlug, promptTextInputsSchemaReady } from '@/lib/prompts/repo';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { ADMIN_VIEWER, adminHarness, expectOk, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

const mocks = vi.hoisted(() => ({
  sql: vi.fn(),
  viewer: vi.fn(),
  locale: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/admin/prompts',
  useRouter: () => ({ refresh: () => {} }),
}));
vi.mock('@/lib/auth/viewer', () => ({
  requireAdmin: async () => mocks.viewer(),
}));
vi.mock('@/lib/db/connect', () => ({
  getSqlRunner: async () => mocks.sql(),
}));
vi.mock('@/lib/i18n/server', () => ({
  getLocaleFromHeaders: async () => mocks.locale(),
}));
vi.mock('@/lib/routing/request-surface', () => ({
  requestSurface: async () => ({ admin: true, origin: 'https://admin.twings.app' }),
  publicHref: (path: string) => `https://twings.app${path}`,
}));

import AdminPromptNewPage from '@/app/(admin)/admin/prompts/new/page';
import AdminPromptItemPage from '@/app/(admin)/admin/prompts/[id]/page';
import InspectPromptPage from '@/app/(admin)/admin/prompts/[id]/inspect/page';

const SAMPLE_SLOTS = [
  {
    key: 'custom_name',
    token: '[CUSTOM_NAME]',
    labelKo: '영문 이름',
    labelEn: 'Name (English)',
    placeholderKo: '예: MINJI',
    placeholderEn: 'e.g. MINJI',
    maxLength: 24,
    pattern: 'latin_name',
    required: true,
    defaultValue: 'QUEEN',
  },
];

describe('Admin prompt text_inputs persistence, validation, and SSR UI', () => {
  let harness: AdminHarness;

  beforeEach(async () => {
    harness = await adminHarness();
    const sql = runner(harness.db);
    mocks.sql.mockResolvedValue(sql);
    mocks.viewer.mockResolvedValue(ADMIN_VIEWER);
    mocks.locale.mockResolvedValue('ko');

    await sql.query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [
      ADMIN_VIEWER.userId,
    ]);
    await sql.query(
      `insert into profiles (id, email, locale, is_admin) values ($1, $2, 'ko', true) on conflict (id) do nothing`,
      [ADMIN_VIEWER.userId, ADMIN_VIEWER.email],
    );
  });

  afterEach(async () => {
    await harness.close();
  });

  it('persists, updates, preserves when omitted, clears via [], and validates text_inputs in prompt.create & prompt.update', async () => {
    const sql = runner(harness.db);
    expect(await promptTextInputsSchemaReady(sql)).toBe(true);

    const createRes = await harness.run('prompt.create', {
      saveMode: 'draft',
      title: 'Prom Queen Sash',
      titleKo: '프롬 퀸 티아라',
      promptText: `@Image1 wears a golden tiara and satin sash reading "[CUSTOM_NAME]".\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      textInputsJson: JSON.stringify(SAMPLE_SLOTS),
    });
    expectOk(createRes);
    const createdSlug = (createRes as { ok: true; detail?: string }).detail!;
    const createdRow = (await loadPromptBySlug(sql, createdSlug))!;
    expect(createdRow.textInputs).toEqual(SAMPLE_SLOTS);

    // Omitting textInputsJson preserves existing slots.
    const preserveRes = await harness.run('prompt.update', {
      saveMode: 'draft',
      id: createdRow.id,
      slug: createdRow.slug,
      title: 'Prom Queen Sash Updated',
      titleKo: '프롬 퀸 티아라',
      promptText: createdRow.promptText,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
    });
    expectOk(preserveRes);
    expect((await loadPromptById(sql, createdRow.id))!.textInputs).toEqual(SAMPLE_SLOTS);

    // Invalid JSON / duplicate keys / invalid defaultValue are refused cleanly.
    const badJson = await harness.run('prompt.update', {
      saveMode: 'draft',
      id: createdRow.id,
      slug: createdRow.slug,
      title: 'Prom Queen Sash Updated',
      titleKo: '프롬 퀸 티아라',
      promptText: createdRow.promptText,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      textInputsJson: '{bad',
    });
    expect(badJson).toMatchObject({ ok: false, code: 'invalid' });

    const badDup = await harness.run('prompt.update', {
      saveMode: 'draft',
      id: createdRow.id,
      slug: createdRow.slug,
      title: 'Prom Queen Sash Updated',
      titleKo: '프롬 퀸 티아라',
      promptText: createdRow.promptText,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      textInputsJson: JSON.stringify([SAMPLE_SLOTS[0], SAMPLE_SLOTS[0]]),
    });
    expect(badDup).toMatchObject({ ok: false, code: 'invalid' });

    const badDefault = await harness.run('prompt.update', {
      saveMode: 'draft',
      id: createdRow.id,
      slug: createdRow.slug,
      title: 'Prom Queen Sash Updated',
      titleKo: '프롬 퀸 티아라',
      promptText: createdRow.promptText,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      textInputsJson: JSON.stringify([{ ...SAMPLE_SLOTS[0], defaultValue: '민지' }]),
    });
    expect(badDefault).toMatchObject({ ok: false, code: 'invalid' });

    // Explicit update persists modified values.
    const updatedSlots = [
      {
        key: 'custom_name',
        token: '[CUSTOM_NAME]',
        labelKo: '영문 이름',
        labelEn: 'English Name',
        maxLength: 20,
        pattern: 'latin_name',
        required: true,
      },
    ];
    const updateRes = await harness.run('prompt.update', {
      saveMode: 'draft',
      id: createdRow.id,
      slug: createdRow.slug,
      title: 'Prom Queen Sash Updated',
      titleKo: '프롬 퀸 티아라',
      promptText: createdRow.promptText,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      textInputsJson: JSON.stringify(updatedSlots),
    });
    expectOk(updateRes);
    expect((await loadPromptById(sql, createdRow.id))!.textInputs).toEqual(updatedSlots);

    // SSR checks: /admin/prompts/[id], /admin/prompts/new, /admin/prompts/[id]/inspect
    const editHtml = await new Response(
      (
        await prerender(
          await AdminPromptItemPage({
            params: Promise.resolve({ id: createdRow.id }),
            searchParams: Promise.resolve({}),
          }),
        )
      ).prelude,
    ).text();
    expect(editHtml).toContain('data-template-text-inputs-editor');
    expect(editHtml).toContain('data-text-input-slot="0"');
    expect(editHtml).toContain('custom_name');
    expect(editHtml).toContain('[CUSTOM_NAME]');
    expect(editHtml).not.toContain('#FF58AE');

    const newHtml = await new Response(
      (await prerender(await AdminPromptNewPage({ searchParams: Promise.resolve({}) }))).prelude,
    ).text();
    expect(newHtml).toContain('data-template-text-inputs-editor');
    expect(newHtml).toContain('data-add-text-input-preset="latin_name"');
    expect(newHtml).toContain('data-add-text-input-preset="ambient_language"');
    expect(newHtml).not.toContain('#FF58AE');

    const inspectHtml = await new Response(
      (
        await prerender(
          await InspectPromptPage({
            params: Promise.resolve({ id: createdRow.id }),
            searchParams: Promise.resolve({}),
          }),
        )
      ).prelude,
    ).text();
    expect(inspectHtml).toContain('data-inspect-text-inputs');
    expect(inspectHtml).toContain('data-inspect-text-input="custom_name"');
    expect(inspectHtml).toContain('[CUSTOM_NAME]');
    expect(inspectHtml).not.toContain('#FF58AE');

    // Explicit '[]' clears text_inputs cleanly.
    const clearRes = await harness.run('prompt.update', {
      saveMode: 'draft',
      id: createdRow.id,
      slug: createdRow.slug,
      title: 'Prom Queen Sash Updated',
      titleKo: '프롬 퀸 티아라',
      promptText: createdRow.promptText,
      useCase: ['brand-ad'],
      medium: 'video',
      engine: 'seedance-2.5',
      runtimeSeconds: '5',
      aspectDefault: '9:16',
      textVisibility: 'pro',
      models: ['seedance-2.5'],
      textInputsJson: '[]',
    });
    expectOk(clearRes);
    expect((await loadPromptById(sql, createdRow.id))!.textInputs).toEqual([]);
  });
});
