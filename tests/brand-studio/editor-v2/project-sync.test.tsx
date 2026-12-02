import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorApi } from '@/components/brand-studio/editor-v2/use-editor';
import { emptyComposerProject } from '@/lib/brand-studio/compose/timeline';
import { studioEditorKo } from '@/messages/studio-editor';
import { mountDom, type MountedDom } from '@/tests/brands/_dom-harness';

const ORG = '00000000-0000-4000-8000-0000000000aa';

let dom: MountedDom | null = null;

afterEach(async () => {
  await dom?.unmount();
  dom = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('editor-v2 server persistence & clean exit UX (serverSync: true)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('hydrates project from GET on mount, debounces PATCH on rename/edit, creates new project on POST, and guards beforeunload only while dirty', async () => {
    const calls: Array<{ url: string; method: string; body?: Record<string, unknown>; keepalive?: boolean }> = [];
    const serverProj = {
      id: 'proj-1',
      organizationId: ORG,
      title: '브랜드 티저 v1',
      aspect: '9:16' as const,
      status: 'active' as const,
      revision: 3,
      clipCount: 0,
      durationSec: 0,
      thumbUrl: null,
      completedAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      timeline: emptyComposerProject('9:16'),
    };
    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ url, method, body, keepalive: init?.keepalive });
      if (method === 'GET') {
        const requestedId = new URL(url, 'https://brand.twings.app').searchParams.get('projectId');
        const active = requestedId === 'proj-2' ? { ...serverProj, id: 'proj-2', title: '두 번째 영상', revision: 1 } : serverProj;
        return new Response(
          JSON.stringify({ ok: true, projects: [serverProj, { ...serverProj, id: 'proj-2', title: '두 번째 영상', revision: 1 }], project: active }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (method === 'POST' && body?.op === 'create') {
        const created = { ...serverProj, id: 'proj-2', title: String(body.title ?? '새 영상'), revision: 1 };
        return new Response(JSON.stringify({ ok: true, project: created }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          project: { ...serverProj, title: String(body?.title ?? serverProj.title), revision: serverProj.revision + 1 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchSpy);

    dom = await mountDom(null);
    const listeners: Record<string, Array<(ev: unknown) => void>> = {};
    const origAdd = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: unknown, opts?: unknown) => {
      (listeners[type] ??= []).push(fn as (ev: unknown) => void);
      return origAdd(type, fn as EventListenerOrEventListenerObject, opts as AddEventListenerOptions);
    });

    const { useEditor } = await import('@/components/brand-studio/editor-v2/use-editor');
    let latestApi: EditorApi | null = null;
    function Probe() {
      latestApi = useEditor(studioEditorKo, {
        real: {
          organizationId: ORG,
          organizationName: 'Sample Brand',
          canEdit: true,
          sources: [],
          sampleBase: null,
          serverSync: true,
        },
        initialWorkspace: 'cut',
      });
      return null;
    }

    const { act } = await import('react');
    await dom.rerender(h(Probe));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });

    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url).toContain(`/api/brand-studio/video-projects?organizationId=${ORG}`);
    expect(latestApi!.activeProjectId).toBe('proj-1');
    expect(latestApi!.activeProjectTitle).toBe('브랜드 티저 v1');
    expect(latestApi!.saveState).toBe('saved');

    // Clean state: beforeunload must NOT warn the user
    const cleanEv = { defaultPrevented: false, returnValue: undefined as unknown, preventDefault() { this.defaultPrevented = true; } };
    for (const fn of listeners.beforeunload ?? []) fn(cleanEv);
    expect(cleanEv.defaultPrevented).toBe(false);

    // Rename marks dirty -> beforeunload DOES warn -> 600ms debounce saves cleanly via POST save op
    await act(async () => {
      latestApi!.renameFilm('런칭 본편');
    });
    expect(latestApi!.activeProjectTitle).toBe('런칭 본편');
    expect(latestApi!.saveState).toBe('dirty');
    const dirtyEv = { defaultPrevented: false, returnValue: undefined as unknown, preventDefault() { this.defaultPrevented = true; } };
    for (const fn of listeners.beforeunload ?? []) fn(dirtyEv);
    expect(dirtyEv.defaultPrevented).toBe(true);

    // Pagehide while dirty flushes immediately with keepalive: true
    await act(async () => {
      for (const fn of listeners.pagehide ?? []) fn({});
    });
    expect(calls.some((c) => c.method === 'POST' && c.body?.op === 'save' && c.keepalive === true)).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(calls.some((c) => c.method === 'POST' && c.body?.op === 'save' && c.body?.title === '런칭 본편')).toBe(true);
    expect(latestApi!.saveState).toBe('saved');

    // Create new film
    await act(async () => {
      await latestApi!.createNewFilm('두 번째 영상');
    });
    expect(calls.some((c) => c.method === 'POST' && c.body?.op === 'create' && c.body?.title === '두 번째 영상')).toBe(true);
    expect(latestApi!.activeProjectId).toBe('proj-2');
    expect(latestApi!.serverProjects.map((p) => p.id)).toContain('proj-2');

    // Switch back to proj-1 via selectServerProject
    await act(async () => {
      await latestApi!.selectServerProject('proj-1');
    });
    expect(latestApi!.activeProjectId).toBe('proj-1');
    expect(latestApi!.activeProjectTitle).toBe('브랜드 티저 v1');
  });
});
