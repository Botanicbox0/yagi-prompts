import type { FreestyleCreditBalanceView, FreestyleRunView } from './contracts';

export const FREESTYLE_RUN_POLL_MS = 2_500;

/** What `POST /api/freestyle/runs/[runId]/poll` answers. */
export interface RunPollAnswer {
  ok?: boolean;
  run?: FreestyleRunView;
  balance?: FreestyleCreditBalanceView | null;
}

export interface RunPollUpdate {
  runs: FreestyleRunView[];
  balance: FreestyleCreditBalanceView | null;
}

interface RunPollEnvironment<Timer> {
  /** One poll of one run. A rejection or `null` means "no news this round". */
  poll: (runId: string, signal: AbortSignal) => Promise<RunPollAnswer | null>;
  setTimeout: (callback: () => void, ms: number) => Timer;
  clearTimeout: (timer: Timer) => void;
}

function isLive(run: FreestyleRunView): boolean {
  return run.status === 'queued' || run.status === 'running';
}

/**
 * Polls the given queued/running runs until each has reached a final state.
 *
 * One round at a time: the next round is scheduled only after every poll of the previous one has
 * answered. The poll that finds a finished job is the slow one (the server downloads the result
 * and stores it), and a fixed interval fired again into exactly that request, so two or three
 * invocations repeated the download and each left its own copy in storage. A failed poll is "no
 * news" for that run only; it no longer discards the round's other answers.
 *
 * Environment-injected like `observeCreatorSession`, so the cadence is testable without a DOM.
 */
export function observeFreestyleRuns<Timer>(
  env: RunPollEnvironment<Timer>,
  runIds: readonly string[],
  changed: (update: RunPollUpdate) => void,
  intervalMs: number = FREESTYLE_RUN_POLL_MS,
): () => void {
  const pending = new Set(runIds);
  const controller = new AbortController();
  let disposed = false;
  let timer: { handle: Timer } | null = null;

  const schedule = () => {
    if (disposed || pending.size === 0) return;
    timer = { handle: env.setTimeout(() => void round(), intervalMs) };
  };

  const round = async () => {
    timer = null;
    const answers = await Promise.all(
      [...pending].map((runId) => env.poll(runId, controller.signal).catch(() => null)),
    );
    if (disposed) return;
    const runs: FreestyleRunView[] = [];
    let balance: FreestyleCreditBalanceView | null = null;
    for (const answer of answers) {
      if (answer?.ok && answer.run) {
        runs.push(answer.run);
        if (!isLive(answer.run)) pending.delete(answer.run.id);
      }
      if (answer?.balance) balance = answer.balance;
    }
    if (runs.length > 0 || balance) changed({ runs, balance });
    schedule();
  };

  schedule();
  return () => {
    disposed = true;
    if (timer) env.clearTimeout(timer.handle);
    timer = null;
    controller.abort();
  };
}

/**
 * Applies a round's answers to the session's runs. Returns the SAME array when nothing changed, so
 * a round with no news does not re-render the studio.
 */
export function mergePolledRuns(
  current: readonly FreestyleRunView[],
  polled: readonly FreestyleRunView[],
): readonly FreestyleRunView[] {
  if (polled.length === 0) return current;
  const byId = new Map(polled.map((run) => [run.id, run]));
  let changed = false;
  const next = current.map((run) => {
    const update = byId.get(run.id);
    if (!update || JSON.stringify(update) === JSON.stringify(run)) return run;
    changed = true;
    return update;
  });
  return changed ? next : current;
}
