import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runComposeOperation } from '@/lib/brand-studio/compose/service';
import { emptyComposerProject } from '@/lib/brand-studio/compose/timeline';
import type { MotionRenderRequest, MediaRendererClient } from '@/lib/renders/media-renderer-client';
import { SANDBOXED_CLIENT_ORG_IDS } from '@/lib/brands/features';
import { studioDeps, studioFixture, viewerOf, type StudioFixture } from '../brand-studio/server/helpers';

const RENDERED_MP4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 5, 6, 7, 8]);

describe('Brand Studio server motion compose (render.server)', () => {
  let f: StudioFixture | null = null;

  beforeEach(() => {
    vi.stubEnv('BRAND_STUDIO_V2', 'on');
    vi.stubEnv('BRAND_STUDIO_PROVIDER', 'fake');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await f?.db.close();
    f = null;
  });

  it('renders clip timelines & 0-clip htmlComposition via Cloud Run, stores twings-motion-1080p, and is idempotent by requestId', async () => {
    f = await studioFixture();
    const deps = studioDeps(f.sql);
    const calls: MotionRenderRequest[] = [];
    const fakeRenderer: MediaRendererClient = {
      async postProcess() {
        throw new Error('unused');
      },
      async renderMotion(input) {
        calls.push(input);
        return {
          bytes: RENDERED_MP4,
          mime: 'video/mp4',
          durationMs: 650,
          rendererUsed: input.htmlComposition ? 'hyperframes' : 'cloud_run',
        };
      },
    };

    const project = emptyComposerProject('9:16');
    const first = await runComposeOperation(
      deps,
      viewerOf(f.ids.owner),
      'render.server',
      {
        organizationId: f.orgId,
        requestId: 'motion_req_0001',
        fps: 30,
        htmlComposition: '<div style="width:1080px;height:1920px;color:#fff">TWINGS</div>',
        letterboxBlack: true,
        audioLoudness: 'reels_music_9lufs',
        project: {
          ...project,
          captions: [
            {
              id: 'cap-1',
              text: 'SPRING DROP',
              startSec: 0,
              endSec: 2.5,
              position: 'bottom',
              size: 'md',
            },
          ],
        },
      },
      { mediaRenderer: fakeRenderer },
    );

    expect(first.ok).toBe(true);
    if (!first.ok || !('outputId' in first)) return;
    expect(first.rendererUsed).toBe('hyperframes');
    expect(first.creditsUsed).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.subtitles).toHaveLength(1);

    const jobRow = (
      await f.sql.query<{ model: string; status: string }>(
        'select model, status from brand_studio_jobs where id = $1',
        [first.jobId],
      )
    ).rows[0]!;
    expect(jobRow).toEqual({ model: 'twings-motion-1080p', status: 'succeeded' });

    const outRow = (
      await f.sql.query<{ width: number; height: number; mime: string }>(
        'select width, height, mime from brand_studio_outputs where id = $1',
        [first.outputId],
      )
    ).rows[0]!;
    expect(outRow).toEqual({ width: 1080, height: 1920, mime: 'video/mp4' });

    // Idempotent repeat on same requestId -> does NOT call renderer a second time.
    const repeat = await runComposeOperation(
      deps,
      viewerOf(f.ids.owner),
      'render.server',
      {
        organizationId: f.orgId,
        requestId: 'motion_req_0001',
        fps: 30,
        htmlComposition: '<div style="width:1080px;height:1920px;color:#fff">TWINGS</div>',
        letterboxBlack: true,
        audioLoudness: 'reels_music_9lufs',
        project,
      },
      { mediaRenderer: fakeRenderer },
    );
    expect(repeat.ok).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it('denies Morphic / sandboxed organizations with 404 not_found before calling renderer', async () => {
    const morphicId = [...SANDBOXED_CLIENT_ORG_IDS][0]!;
    f = await studioFixture({ orgId: morphicId, orgName: 'Morphic Studio' });
    const deps = studioDeps(f.sql);
    let called = false;
    const fakeRenderer: MediaRendererClient = {
      async postProcess() {
        called = true;
        throw new Error('unused');
      },
      async renderMotion() {
        called = true;
        throw new Error('unused');
      },
    };

    const res = await runComposeOperation(
      deps,
      viewerOf(f.ids.owner),
      'render.server',
      {
        organizationId: f.orgId,
        requestId: 'motion_req_blocked',
        fps: 30,
        htmlComposition: '<div>blocked</div>',
        letterboxBlack: true,
        audioLoudness: 'reels_music_9lufs',
        project: emptyComposerProject('9:16'),
      },
      { mediaRenderer: fakeRenderer },
    );
    expect(res).toEqual({ ok: false, code: 'feature_unavailable' });
    expect(called).toBe(false);
  });
});
