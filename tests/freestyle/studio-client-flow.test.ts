import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FreestyleRunView } from '@/lib/freestyle/contracts';
import { mergePolledRuns, observeFreestyleRuns, type RunPollAnswer } from '@/lib/freestyle/observe-runs';
import { createSessionGate } from '@/lib/freestyle/session-gate';

const run = (id: string, status: FreestyleRunView['status'], extra: Partial<FreestyleRunView> = {}): FreestyleRunView =>
  ({ id, status, outputUrl: null, errorCode: null, ...extra }) as FreestyleRunView;

/** A hand-cranked clock and a poll whose answers the test releases one by one. */
function harness() {
  const timers: Array<{ id: number; callback: () => void; ms: number }> = [];
  const requests: Array<{ runId: string; signal: AbortSignal; answer: (value: RunPollAnswer | null) => void; fail: () => void }> = [];
  let nextTimer = 0;
  return {
    timers,
    requests,
    env: {
      poll: (runId: string, signal: AbortSignal) =>
        new Promise<RunPollAnswer | null>((resolve, reject) => {
          requests.push({ runId, signal, answer: resolve, fail: () => reject(new Error('network')) });
        }),
      setTimeout: (callback: () => void, ms: number) => {
        const id = ++nextTimer;
        timers.push({ id, callback, ms });
        return id;
      },
      clearTimeout: (id: number) => {
        const at = timers.findIndex((timer) => timer.id === id);
        if (at >= 0) timers.splice(at, 1);
      },
    },
    /** Fires the single pending timer. */
    tick() {
      expect(timers).toHaveLength(1);
      timers.shift()!.callback();
    },
    flush: () => new Promise((resolve) => setTimeout(resolve, 0)),
  };
}

describe('Twing Studio run polling', () => {
  it('never starts a round while the previous one is still unanswered', async () => {
    const h = harness();
    const seen: string[][] = [];
    observeFreestyleRuns(h.env, ['a', 'b'], ({ runs }) => seen.push(runs.map((r) => `${r.id}:${r.status}`)));

    expect(h.timers.map((timer) => timer.ms)).toEqual([2_500]);
    h.tick();
    expect(h.requests.map((request) => request.runId)).toEqual(['a', 'b']);
    // The slow poll (the server is downloading the result) is still open: nothing else is scheduled.
    h.requests[0]!.answer({ ok: true, run: run('a', 'running') });
    await h.flush();
    expect(h.timers).toHaveLength(0);
    expect(h.requests).toHaveLength(2);

    h.requests[1]!.answer({ ok: true, run: run('b', 'succeeded', { outputUrl: '/b.png' }) });
    await h.flush();
    expect(seen).toEqual([['a:running', 'b:succeeded']]);

    // The next round waits a full interval after the answer and no longer asks about the finished run.
    expect(h.timers.map((timer) => timer.ms)).toEqual([2_500]);
    h.tick();
    expect(h.requests.slice(2).map((request) => request.runId)).toEqual(['a']);
  });

  it('stops by itself once every run is final, and reports the balance that came with the answer', async () => {
    const h = harness();
    const balances: unknown[] = [];
    observeFreestyleRuns(h.env, ['a'], ({ balance }) => balances.push(balance));
    h.tick();
    h.requests[0]!.answer({ ok: true, run: run('a', 'failed', { errorCode: 'provider_rejected' }), balance: { packAvailable: 42 } as never });
    await h.flush();
    expect(balances).toEqual([{ packAvailable: 42 }]);
    expect(h.timers).toHaveLength(0);
  });

  it('treats a failed poll as no news for that run only and keeps polling', async () => {
    const h = harness();
    const seen: string[][] = [];
    observeFreestyleRuns(h.env, ['a', 'b'], ({ runs }) => seen.push(runs.map((r) => `${r.id}:${r.status}`)));
    h.tick();
    h.requests[0]!.fail();
    h.requests[1]!.answer({ ok: true, run: run('b', 'running') });
    await h.flush();
    expect(seen).toEqual([['b:running']]);
    h.tick();
    expect(h.requests.slice(2).map((request) => request.runId)).toEqual(['a', 'b']);
  });

  it('disposing cancels the timer, aborts the open polls and drops a late answer', async () => {
    const h = harness();
    const seen: unknown[] = [];
    const dispose = observeFreestyleRuns(h.env, ['a'], (update) => seen.push(update));
    h.tick();
    dispose();
    expect(h.requests[0]!.signal.aborted).toBe(true);
    h.requests[0]!.answer({ ok: true, run: run('a', 'succeeded') });
    await h.flush();
    expect(seen).toEqual([]);
    expect(h.timers).toHaveLength(0);

    const idle = harness();
    const stop = observeFreestyleRuns(idle.env, ['a'], () => undefined);
    stop();
    expect(idle.timers).toHaveLength(0);
  });

  it('keeps the same runs array when a round brought nothing new, so the studio does not re-render', () => {
    const current = [run('a', 'running'), run('b', 'running')];
    expect(mergePolledRuns(current, [])).toBe(current);
    expect(mergePolledRuns(current, [run('a', 'running')])).toBe(current);
    const next = mergePolledRuns(current, [run('a', 'succeeded', { outputUrl: '/a.png' })]);
    expect(next).not.toBe(current);
    expect(next.map((r) => r.status)).toEqual(['succeeded', 'running']);
    expect(next[1]).toBe(current[1]);
  });
});

describe('Twing Studio project gate', () => {
  it('creates one project for every caller that asks while it is being created', async () => {
    const gate = createSessionGate<{ id: string }>();
    let created = 0;
    let release!: (value: { id: string } | null) => void;
    const create = () => {
      created += 1;
      return new Promise<{ id: string } | null>((resolve) => { release = resolve; });
    };
    // generate -> confirm cost -> generate: three handlers of one click, plus a second click.
    const asks = [gate.ensure(create), gate.ensure(create), gate.ensure(create)];
    expect(created).toBe(1);
    release({ id: 's1' });
    expect(await Promise.all(asks)).toEqual([{ id: 's1' }, { id: 's1' }, { id: 's1' }]);
    // Later handlers, whatever render they closed over, get the same project without a request.
    expect(await gate.ensure(create)).toEqual({ id: 's1' });
    expect(created).toBe(1);
  });

  it('follows the studio back to "no project" and retries after a failed creation', async () => {
    const gate = createSessionGate<{ id: string }>();
    let created = 0;
    const fail = async () => { created += 1; return null; };
    expect(await gate.ensure(fail)).toBeNull();
    expect(await gate.ensure(fail)).toBeNull();
    expect(created).toBe(2);

    gate.set({ id: 'open' });
    expect(await gate.ensure(fail)).toEqual({ id: 'open' });
    expect(gate.peek()).toEqual({ id: 'open' });
    gate.set(null);
    expect(gate.peek()).toBeNull();
    expect(await gate.ensure(async () => ({ id: 'fresh' }))).toEqual({ id: 'fresh' });
    expect(gate.peek()).toEqual({ id: 'fresh' });

    const boom = createSessionGate<{ id: string }>();
    await expect(boom.ensure(async () => { throw new Error('offline'); })).rejects.toThrow('offline');
    expect(await boom.ensure(async () => ({ id: 'after' }))).toEqual({ id: 'after' });
  });

  it('never lets a stale in-flight ensure overwrite a session chosen via set()', async () => {
    const gate = createSessionGate<{ id: string }>();
    let release!: (value: { id: string } | null) => void;
    const stale = gate.ensure(
      () => new Promise<{ id: string } | null>((resolve) => { release = resolve; }),
    );
    // User switches to another project while creation is still in flight.
    gate.set({ id: 'other' });
    release({ id: 'stale-created' });
    expect(await stale).toBeNull();
    expect(gate.peek()).toEqual({ id: 'other' });

    // Same when leaving to a preset/recreate draft (set(null)).
    const gate2 = createSessionGate<{ id: string }>();
    let release2!: (value: { id: string } | null) => void;
    const stale2 = gate2.ensure(
      () => new Promise<{ id: string } | null>((resolve) => { release2 = resolve; }),
    );
    gate2.set(null);
    release2({ id: 'stale-2' });
    expect(await stale2).toBeNull();
    expect(gate2.peek()).toBeNull();
  });
});

describe('Twing Studio island wiring', () => {
  const source = readFileSync(join(process.cwd(), 'components', 'freestyle', 'freestyle-studio.tsx'), 'utf8');

  it('polls through the non-overlapping observer and never through a fixed interval', () => {
    expect(source).toContain('observeFreestyleRuns(');
    expect(source).not.toContain('setInterval(');
  });

  it('asks the gate for the project instead of the session a handler closed over', () => {
    expect(source).toContain('sessionGate.ensure(');
    expect(source).not.toContain('if (activeSession) return activeSession;');
  });

  it('re-reads one project after a change to it and keeps the bootstrap for first paint and switching', () => {
    // Mount (two branches), switching projects, and loading a preset: nothing else needs the whole bootstrap.
    expect(source.match(/loadBootstrap\(\{/g)).toHaveLength(4);
    expect(source).toContain('await loadBootstrap({ sessionId: id });');
    expect(source).toContain('void loadBootstrap({ presetSlug: item.presetSlug });');
    // Uploads, saved selfie/pet, asset edits, mask, delete, generate, pick, refine, image-to-video.
    expect(source.match(/await reloadSession\(/g)).toHaveLength(10);
    expect(source).toContain('fetch(`/api/freestyle/sessions/${sessionId}`');
    // Dropping late reloadSession responses must also cover open === null (preset/recreate draft).
    expect(source).toContain('if (open?.id !== session.id) return;');
    expect(source).not.toContain('if (open && open.id !== session.id) return;');
  });

  it('holds a synchronous lock across a generate request, set before its first await', () => {
    const handler = source.slice(source.indexOf('async function handleRequestGeneration()'), source.indexOf('const assets = useMemo('));
    expect(handler.indexOf('requestLockRef.current = true')).toBeGreaterThan(0);
    expect(handler.indexOf('requestLockRef.current = true')).toBeLessThan(handler.indexOf('await '));
    const execute = source.slice(source.indexOf('async function executeGeneration('), source.indexOf('async function handleSelectWinner('));
    expect(execute).toContain('generatingRef.current');
  });
});
