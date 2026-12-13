import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { prerender } from 'react-dom/static';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplatePublicExamples } from '@/components/prompts/template-public-examples';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { promoteQcRunToPublicExample, upsertQcSubject } from '@/lib/prompts/auto-qc';
import { loadPublicTemplateExamples } from '@/lib/prompts/public-examples';
import { insertPrompt } from '@/lib/prompts/repo';
import { createLocalRenderStore, type RenderStore } from '@/lib/renders/store';
import { ADMIN_VIEWER, adminHarness, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

describe('template_public_examples privacy boundary & consumer strip', () => {
  let harness: AdminHarness;
  let store: RenderStore;
  let pngBytes: Uint8Array;
  const sql = () => runner(harness.db);

  beforeEach(async () => {
    vi.stubEnv('PLAYBOOK_MODE', 'cloud');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('PUBLIC_MEDIA_BASE_URL', '');

    pngBytes = new Uint8Array(
      await sharp({
        create: { width: 64, height: 64, channels: 3, background: { r: 205, g: 185, b: 175 } },
      })
        .png()
        .toBuffer(),
    );
    harness = await adminHarness();
    store = createLocalRenderStore(harness.root);
    await sql().query(`insert into auth.users (id) values ($1) on conflict (id) do nothing`, [ADMIN_VIEWER.userId]);
    await sql().query(
      `insert into profiles (id, email, display_name, locale, is_admin)
       values ($1, $2, 'Byeongsam Yun', 'ko', true) on conflict (id) do nothing`,
      [ADMIN_VIEWER.userId, ADMIN_VIEWER.email],
    );
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await harness.close();
  });

  it('serves only visible approved public examples for published public templates without leaking keys or restricted subjects', async () => {
    const allowedSub = await upsertQcSubject(sql(), store, harness.storage, {
      slug: 'female-kr',
      label: 'Female KR',
      labelKo: '여성 기본',
      look: 'female',
      bytes: pngBytes,
      isDefault: true,
      allowPublicExample: true,
    });
    const privateSub = await upsertQcSubject(sql(), store, harness.storage, {
      slug: 'private-staff',
      label: 'Private Staff',
      labelKo: '비공개 스태프',
      look: 'male',
      bytes: pngBytes,
      isDefault: true,
      allowPublicExample: false,
    });
    if (!allowedSub.ok || !privateSub.ok) throw new Error('expected subjects seeded');

    const promptId = randomUUID();
    await insertPrompt(sql(), {
      id: promptId,
      slug: 'public-example-template',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['gpt-image-2'],
      title: 'Public Example Look',
      titleKo: '공개 예시 룩',
      promptText: 'Editorial studio shot of @Image1.',
      textVisibility: 'pro',
      media: null,
      useCase: ['lifestyle'],
      featured: false,
      medium: 'image',
      engine: 'gpt-image-2',
      aspectDefault: '3:4',
      runtimeSeconds: null,
      priceCents: 200,
      priceKrw: 2900,
    });

    const visRenderId = randomUUID();
    const hiddenRenderId = randomUUID();
    await store.put(`${visRenderId}/result.jpg`, pngBytes, 'image/jpeg');
    await store.put(`${hiddenRenderId}/result.jpg`, pngBytes, 'image/jpeg');
    await sql().query(
      `insert into render_jobs (
         id, user_id, template_id, template_slug, medium, engine, aspect, locale,
         status, input_key, input_mime, result_key, result_mime, result_bytes,
         share_token, share_expires_at, finished_at, is_internal_test
       )
       values
         ($1, $2, $3, 'public-example-template', 'image', 'gpt-image-2', '3:4', 'ko',
          'succeeded', 'r1/in.jpg', 'image/jpeg', $4, 'image/jpeg', 128, 'tok-v-1', now() + interval '1 day', now(), true),
         ($5, $2, $3, 'public-example-template', 'image', 'gpt-image-2', '3:4', 'ko',
          'succeeded', 'r2/in.jpg', 'image/jpeg', $6, 'image/jpeg', 128, 'tok-h-1', now() + interval '1 day', now(), true)`,
      [
        visRenderId,
        ADMIN_VIEWER.userId,
        promptId,
        `${visRenderId}/result.jpg`,
        hiddenRenderId,
        `${hiddenRenderId}/result.jpg`,
      ],
    );

    const p1 = await promoteQcRunToPublicExample(
      { sql: sql(), store, storage: harness.storage },
      { promptId, renderId: visRenderId, subjectId: allowedSub.subject.id, visible: true },
    );
    expect(p1).toMatchObject({ ok: true, isVisible: true });

    const p2 = await promoteQcRunToPublicExample(
      { sql: sql(), store, storage: harness.storage },
      { promptId, renderId: hiddenRenderId, subjectId: allowedSub.subject.id, visible: false },
    );
    expect(p2).toMatchObject({ ok: true, isVisible: false });

    const disallowed = await promoteQcRunToPublicExample(
      { sql: sql(), store, storage: harness.storage },
      { promptId, renderId: hiddenRenderId, subjectId: privateSub.subject.id, visible: true },
    );
    expect(disallowed).toEqual({ ok: false, code: 'subject_disallowed' });

    // Null subject_id or mismatched version_number rows must never leak onto the public page.
    await sql().query(
      `insert into template_public_examples (
         prompt_id, subject_id, version_number, medium,
         input_published_key, result_published_key, is_visible
       ) values
         ($1, null, 1, 'image', 'public/qc-subjects/anon.webp', 'public/examples/no-subj.jpg', true),
         ($1, $2, 2, 'image', 'public/qc-subjects/v2.webp', 'public/examples/v2.jpg', true)`,
      [promptId, allowedSub.subject.id],
    );

    const loaded = await loadPublicTemplateExamples(sql(), promptId);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.resultUrl).toContain('https://example.supabase.co/storage/v1/object/public/public-content/');
    expect(loaded[0]!.inputThumbUrl).toContain('.webp');
    expect(JSON.stringify(loaded)).not.toContain(visRenderId);
    expect(JSON.stringify(loaded)).not.toContain('female-kr');
    expect(JSON.stringify(loaded)).not.toContain('no-subj.jpg');
    expect(JSON.stringify(loaded)).not.toContain('v2.jpg');

    const dictKo = getDictionary('ko');
    const html = await new Response(
      (
        await prerender(
          <TemplatePublicExamples examples={loaded} copy={dictKo.templates.publicExamples} />,
        )
      ).prelude,
    ).text();
    expect(html).toContain('data-template-public-examples');
    expect(html).toContain(dictKo.templates.publicExamples.heading);
    expect(html).not.toContain('data-template-video-compare');
    expect(html).not.toContain('#FF58AE');
    expect(html).not.toContain('Hydrogen');
    expect(html).not.toContain('QC');

    const videoCompareHtml = await new Response(
      (
        await prerender(
          <TemplatePublicExamples
            examples={[
              {
                id: 'vid-ex-1',
                medium: 'video',
                aspect: '9:16',
                resultUrl: 'https://example.supabase.co/storage/v1/object/public/public-content/ex1.mp4',
                posterUrl: 'https://example.supabase.co/storage/v1/object/public/public-content/ex1.jpg',
                inputThumbUrl: 'https://example.supabase.co/storage/v1/object/public/public-content/face1.webp',
              },
            ]}
            mainShowcase={{
              medium: 'video',
              videoUrl: 'https://example.supabase.co/storage/v1/object/public/public-content/main.mp4',
              posterUrl: 'https://example.supabase.co/storage/v1/object/public/public-content/main.jpg',
              aspect: '9:16',
            }}
            copy={dictKo.templates.publicExamples}
          />,
        )
      ).prelude,
    ).text();
    expect(videoCompareHtml).toContain('data-template-video-compare');
    expect(videoCompareHtml).toContain('main.mp4');
    expect(videoCompareHtml).toContain('ex1.mp4');
    expect(videoCompareHtml).not.toContain('#FF58AE');
    expect(videoCompareHtml).not.toContain('Hydrogen');
    expect(videoCompareHtml).not.toContain('QC');

    // Non-published prompt returns 0 examples.
    await sql().query(`update prompt_items set status = 'pending' where id = $1`, [promptId]);
    expect(await loadPublicTemplateExamples(sql(), promptId)).toEqual([]);
  });
});
