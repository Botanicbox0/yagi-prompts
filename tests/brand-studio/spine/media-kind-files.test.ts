import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSpineProbe } from '@/lib/brand-studio/brand-projects';
import { emptyComposerProject } from '@/lib/brand-studio/compose/timeline';
import { BRAND_PROJECT_LIMITS, type StudioBrandProjectCreated, type StudioBrandProjectFiles } from '@/lib/brand-studio/contracts';
import { studioEnv } from '@/lib/brand-studio/env';
import { runStudioOperation } from '@/lib/brand-studio/service';
import { runVideoProjectOperation } from '@/lib/brand-studio/video-projects/service';
import { seedOutput } from '../review/fixtures';
import { requestId, seedImageAsset, seedVideoAsset, studioDeps, studioFixture, viewerOf, type StudioFixture } from '../server/helpers';

let f: StudioFixture;
let deps: ReturnType<typeof studioDeps>;

beforeEach(async () => {
  resetSpineProbe();
  f = await studioFixture();
  deps = studioDeps(f.sql, {
    env: studioEnv({
      BRAND_STUDIO_PROVIDER: 'fake',
      BRAND_STUDIO_DEFAULT_LANE: 'sunra_api',
      BRAND_SOUND_STUDIO: 'on',
      BRAND_STUDIO_MUSIC_GENERATION: 'on',
    }),
  });
});

afterEach(async () => {
  vi.unstubAllEnvs();
  resetSpineProbe();
  await f.db.close();
});

const openSpine = () => {
  vi.stubEnv('BRAND_PROJECT_SPINE', 'on');
  vi.stubEnv('BRAND_PROJECT_SPINE_ORGS', f.orgId);
};

const owner = () => viewerOf(f.ids.owner);

async function seedMusicRun(orgId: string, by: string, projectId: string | null) {
  const { key } = await deps.media.put(new Uint8Array([73, 68, 51, 3, 0]), 'audio/mpeg');
  const jobId = (
    await f.sql.query<{ id: string }>(
      `insert into brand_studio_jobs (organization_id, created_by, request_id, kind, status, model, prompt, finished_at, brand_project_id)
       values ($1, $2, $3, 'music', 'succeeded', 'minimax-music-2.0', 'warm acoustic loop', now(), $4)
       returning id`,
      [orgId, by, requestId(), projectId],
    )
  ).rows[0]!.id;
  await f.sql.query(
    `insert into brand_studio_outputs (job_id, organization_id, idx, kind, status, storage_key, duration_ms)
     values ($1, $2, 0, 'audio', 'ready', $3, 12000)`,
    [jobId, orgId, key],
  );
  return jobId;
}

async function seedAudioUpload(orgId: string, by: string, projectId: string | null, name = 'sfx.mp3') {
  const { key } = await deps.media.put(new Uint8Array([73, 68, 51, 3, 1]), 'audio/mpeg');
  return (
    await f.sql.query<{ id: string }>(
      `insert into brand_studio_assets
         (organization_id, kind, name, mime, size_bytes, duration_ms, storage_key, source, status, created_by, brand_project_id)
       values ($1, 'audio', $2, 'audio/mpeg', 12, 5000, $3, 'upload', 'ready', $4, $5)
       returning id`,
      [orgId, name, key, by, projectId],
    )
  ).rows[0]!.id;
}

async function createOwnProject(title: string) {
  const created = (await runStudioOperation(deps, owner(), 'project.create', {
    organizationId: f.orgId,
    requestId: requestId(),
    title,
  })) as StudioBrandProjectCreated;
  expect(created.ok).toBe(true);
  return created.project.id;
}

describe('project.files mediaKind filtering', () => {
  it('filters both generated runs and uploaded assets by image, video, and audio (excluding films and other kinds)', async () => {
    openSpine();
    const projectId = await createOwnProject('Autumn Lookbook');

    const imgOutId = await seedOutput(deps, f.orgId, f.ids.owner, 'image');
    const imgJobId = (await f.sql.query<{ job_id: string }>('select job_id from brand_studio_outputs where id = $1', [imgOutId])).rows[0]!.job_id;
    await f.sql.query('update brand_studio_jobs set brand_project_id = $1 where id = $2', [projectId, imgJobId]);

    const vidOutId = await seedOutput(deps, f.orgId, f.ids.owner, 'video');
    const vidJobId = (await f.sql.query<{ job_id: string }>('select job_id from brand_studio_outputs where id = $1', [vidOutId])).rows[0]!.job_id;
    await f.sql.query('update brand_studio_jobs set brand_project_id = $1 where id = $2', [projectId, vidJobId]);

    const musJobId = await seedMusicRun(f.orgId, f.ids.owner, projectId);

    const imgAssetId = await seedImageAsset(deps, f.orgId, f.ids.owner);
    const vidAssetId = await seedVideoAsset(deps, f.orgId, f.ids.owner, 6);
    const audAssetId = await seedAudioUpload(f.orgId, f.ids.owner, projectId);
    for (const assetId of [imgAssetId, vidAssetId]) {
      await f.sql.query('update brand_studio_assets set brand_project_id = $1 where id = $2', [projectId, assetId]);
    }

    const filmRes = await runVideoProjectOperation({ sql: f.sql, media: deps.media }, owner(), 'create', {
      organizationId: f.orgId,
      requestId: `vp_${randomUUID().replace(/-/g, '')}`,
      title: 'Sequence Cut',
      timeline: emptyComposerProject('9:16'),
    });
    expect(filmRes.ok).toBe(true);
    if (!filmRes.ok || !filmRes.project) throw new Error('expected film');
    await f.sql.query('update brand_studio_video_projects set brand_project_id = $1 where id = $2', [projectId, filmRes.project.id]);

    const scope = { kind: 'project' as const, brandProjectId: projectId };
    const imgs = (await runStudioOperation(deps, owner(), 'project.files', { organizationId: f.orgId, scope, mediaKind: 'image' })) as StudioBrandProjectFiles;
    const vids = (await runStudioOperation(deps, owner(), 'project.files', { organizationId: f.orgId, scope, mediaKind: 'video' })) as StudioBrandProjectFiles;
    const auds = (await runStudioOperation(deps, owner(), 'project.files', { organizationId: f.orgId, scope, mediaKind: 'audio' })) as StudioBrandProjectFiles;

    expect(imgs.ok).toBe(true);
    expect(imgs.items.map((i) => `${i.type}:${i.id}`).sort()).toEqual([`job:${imgJobId}`, `asset:${imgAssetId}`].sort());
    expect(imgs.films).toEqual([]);

    expect(vids.ok).toBe(true);
    expect(vids.items.map((i) => `${i.type}:${i.id}`).sort()).toEqual([`job:${vidJobId}`, `asset:${vidAssetId}`].sort());
    expect(vids.films).toEqual([]);

    expect(auds.ok).toBe(true);
    expect(auds.items.map((i) => `${i.type}:${i.id}`).sort()).toEqual([`job:${musJobId}`, `asset:${audAssetId}`].sort());
    expect(auds.films).toEqual([]);

    // Unfiled scope + brand_materials scope honor mediaKind cleanly as well.
    const unfiledAudioId = await seedAudioUpload(f.orgId, f.ids.owner, null, 'loose-bgm.mp3');
    const unfiledImgId = await seedImageAsset(deps, f.orgId, f.ids.owner);
    const brandLogoId = await seedImageAsset(deps, f.orgId, f.ids.owner, { role: 'logo' });
    const unfiledAuds = (await runStudioOperation(deps, owner(), 'project.files', {
      organizationId: f.orgId,
      scope: { kind: 'unfiled' },
      mediaKind: 'audio',
    })) as StudioBrandProjectFiles;
    expect(unfiledAuds.items.map((i) => `${i.type}:${i.id}`)).toEqual([`asset:${unfiledAudioId}`]);
    expect(unfiledAuds.items.map((i) => i.id)).not.toContain(unfiledImgId);

    const matImgs = (await runStudioOperation(deps, owner(), 'project.files', {
      organizationId: f.orgId,
      scope: { kind: 'brand_materials' },
      mediaKind: 'image',
    })) as StudioBrandProjectFiles;
    expect(matImgs.items.map((i) => i.id)).toContain(brandLogoId);
    const matAuds = (await runStudioOperation(deps, owner(), 'project.files', {
      organizationId: f.orgId,
      scope: { kind: 'brand_materials' },
      mediaKind: 'audio',
    })) as StudioBrandProjectFiles;
    expect(matAuds.items).toEqual([]);
  });

  it('paginates mediaKind queries consistently with keyset cursors without duplicates or gaps', async () => {
    openSpine();
    const projectId = await createOwnProject('Paged Assets');
    const totalImages = BRAND_PROJECT_LIMITS.filesPage + 3;
    const expectedIds = new Set<string>();
    for (let i = 0; i < totalImages; i += 1) {
      const { key } = await deps.media.put(new Uint8Array([137, 80, 78, 71, i]), 'image/png');
      const inserted = await f.sql.query<{ id: string }>(
        `insert into brand_studio_assets
           (organization_id, kind, name, mime, size_bytes, width, height, storage_key, source, status, created_by, brand_project_id, created_at)
         values ($1, 'image', $2, 'image/png', 4, 512, 512, $3, 'upload', 'ready', $4, $5, $6)
         returning id`,
        [f.orgId, `frame-${i}.png`, key, f.ids.owner, projectId, new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString()],
      );
      expectedIds.add(inserted.rows[0]!.id);
    }
    // Non-matching video must not appear or shift cursor.
    const extraVid = await seedVideoAsset(deps, f.orgId, f.ids.owner, 4);
    await f.sql.query('update brand_studio_assets set brand_project_id = $1 where id = $2', [projectId, extraVid]);

    const page1 = (await runStudioOperation(deps, owner(), 'project.files', {
      organizationId: f.orgId,
      scope: { kind: 'project', brandProjectId: projectId },
      mediaKind: 'image',
    })) as StudioBrandProjectFiles;
    expect(page1.ok).toBe(true);
    expect(page1.items).toHaveLength(BRAND_PROJECT_LIMITS.filesPage);
    expect(page1.next).toBeTruthy();

    const page2 = (await runStudioOperation(deps, owner(), 'project.files', {
      organizationId: f.orgId,
      scope: { kind: 'project', brandProjectId: projectId },
      mediaKind: 'image',
      cursor: page1.next ?? undefined,
    })) as StudioBrandProjectFiles;
    expect(page2.ok).toBe(true);
    expect(page2.items).toHaveLength(3);
    expect(page2.next).toBeNull();

    const combined = [...page1.items, ...page2.items].map((item) => item.id);
    expect(new Set(combined).size).toBe(totalImages);
    expect(new Set(combined)).toEqual(expectedIds);
    expect(combined).not.toContain(extraVid);
  });

  it('rejects combining kind + mediaKind as invalid and stays closed when the spine switch is off', async () => {
    openSpine();
    const projectId = await createOwnProject('Guard Project');
    const both = await runStudioOperation(deps, owner(), 'project.files', {
      organizationId: f.orgId,
      scope: { kind: 'project', brandProjectId: projectId },
      kind: 'image',
      mediaKind: 'image',
    });
    expect(both).toEqual({ ok: false, code: 'invalid' });

    vi.unstubAllEnvs();
    resetSpineProbe();
    const closed = await runStudioOperation(deps, owner(), 'project.files', {
      organizationId: f.orgId,
      scope: { kind: 'unfiled' },
      mediaKind: 'image',
    });
    expect(closed).toEqual({ ok: false, code: 'invalid' });
  });
});
