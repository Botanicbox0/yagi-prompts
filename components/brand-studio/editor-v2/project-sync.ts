'use client';

/**
 * Client-side API wrapper for server-persisted Video Studio projects
 * (`/api/brand-studio/video-projects`), isolated here for static network scanning
 * (tests/brand-studio/editor-v2/flag-gate.test.ts).
 */
import type { ComposeAspect, ComposerProject } from '@/lib/brand-studio/compose/timeline';
import type {
  VideoProjectDetail,
  VideoProjectListResult,
  VideoProjectMutationResult,
  VideoProjectSummary,
} from '@/lib/brand-studio/video-projects/contracts';

const ENDPOINT = '/api/brand-studio/video-projects';

export type ServerProjectListOutcome =
  | { ok: true; projects: VideoProjectSummary[]; project: VideoProjectDetail | null; canCreate: boolean }
  | { ok: false; status: number; code: string };

export type ServerProjectSaveOutcome =
  | { ok: true; project: VideoProjectDetail; created?: boolean }
  | { ok: false; status: number; code: string; currentRevision?: number };

export async function listServerProjects(
  organizationId: string,
  projectId?: string | null,
  signal?: AbortSignal,
): Promise<ServerProjectListOutcome> {
  try {
    const query = new URLSearchParams({ organizationId });
    if (projectId) query.set('projectId', projectId);
    const res = await fetch(`${ENDPOINT}?${query.toString()}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
      signal,
    });
    const body = (await res.json().catch(() => null)) as VideoProjectListResult | null;
    if (!res.ok || !body || !body.ok) {
      return { ok: false, status: res.status, code: body && !body.ok ? body.code : 'failed' };
    }
    return {
      ok: true,
      projects: body.projects,
      project: body.project,
      canCreate: body.canCreate,
    };
  } catch (error) {
    return { ok: false, status: 0, code: error instanceof DOMException && error.name === 'AbortError' ? 'aborted' : 'network' };
  }
}

export async function createServerProject(
  organizationId: string,
  input: {
    requestId: string;
    title?: string;
    aspect: ComposeAspect;
    timeline: ComposerProject;
    brandProjectId?: string | null;
    locale?: 'ko' | 'en';
  },
): Promise<ServerProjectSaveOutcome> {
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        op: 'create',
        organizationId,
        requestId: input.requestId,
        ...(input.title ? { title: input.title } : {}),
        aspect: input.aspect,
        timeline: input.timeline,
        ...(input.brandProjectId ? { brandProjectId: input.brandProjectId } : {}),
        ...(input.locale ? { locale: input.locale } : {}),
      }),
    });
    const body = (await res.json().catch(() => null)) as VideoProjectMutationResult | null;
    if (!res.ok || !body || !body.ok || !body.project) {
      return {
        ok: false,
        status: res.status,
        code: body && !body.ok ? body.code : 'failed',
        ...(body && !body.ok && body.currentRevision !== undefined ? { currentRevision: body.currentRevision } : {}),
      };
    }
    return { ok: true, project: body.project, created: body.created };
  } catch {
    return { ok: false, status: 0, code: 'network' };
  }
}

export async function saveServerProject(
  organizationId: string,
  input: {
    projectId: string;
    aspect: ComposeAspect;
    timeline: ComposerProject;
    title?: string;
    expectedRevision?: number;
  },
  options?: { keepalive?: boolean; signal?: AbortSignal },
): Promise<ServerProjectSaveOutcome> {
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      keepalive: Boolean(options?.keepalive),
      signal: options?.signal,
      body: JSON.stringify({
        op: 'save',
        organizationId,
        projectId: input.projectId,
        aspect: input.aspect,
        timeline: input.timeline,
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.expectedRevision !== undefined ? { expectedRevision: input.expectedRevision } : {}),
      }),
    });
    const body = (await res.json().catch(() => null)) as VideoProjectMutationResult | null;
    if (!res.ok || !body || !body.ok || !body.project) {
      return {
        ok: false,
        status: res.status,
        code: body && !body.ok ? body.code : 'failed',
        ...(body && !body.ok && body.currentRevision !== undefined ? { currentRevision: body.currentRevision } : {}),
      };
    }
    return { ok: true, project: body.project };
  } catch {
    return { ok: false, status: 0, code: 'network' };
  }
}
