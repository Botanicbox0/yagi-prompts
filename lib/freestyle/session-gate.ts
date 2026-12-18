/**
 * One project per studio, however many handlers ask for it.
 *
 * The studio creates its project lazily, on the first action that needs one. Every handler used to
 * decide "is there a project?" from the `activeSession` it closed over at render time, so one click
 * that awaited the creation and then called a second handler (generate -> confirm cost) saw `null`
 * twice and created two projects: an empty one left in the list, and the one that got the work. A
 * second click during the first request did the same.
 *
 * The gate holds the answer outside any render: the known session, or the request that is creating
 * it (shared by everyone who asks meanwhile), or a new request.
 */
export interface SessionGate<T> {
  /** Mirror of the studio's own state; the component keeps it current (including back to `null`). */
  set(session: T | null): void;
  /** The session the studio has open right now, for a late answer to check it still applies. */
  peek(): T | null;
  /** The known session, the one being created, or a new one from `create` (`null` when that fails). */
  ensure(create: () => Promise<T | null>): Promise<T | null>;
}

export function createSessionGate<T>(): SessionGate<T> {
  let current: T | null = null;
  let pending: { epoch: number; promise: Promise<T | null> } | null = null;
  let epoch = 0;
  return {
    set(session) {
      epoch += 1;
      current = session;
      pending = null;
    },
    peek() {
      return current;
    },
    ensure(create) {
      if (current) return Promise.resolve(current);
      if (pending && pending.epoch === epoch) return pending.promise;
      const startedEpoch = epoch;
      let createdPromise: Promise<T | null>;
      try {
        createdPromise = create();
      } catch (err) {
        return Promise.reject(err);
      }
      const request: Promise<T | null> = createdPromise
        .then((session) => {
          if (epoch !== startedEpoch) return null;
          if (session) current = session;
          return session;
        })
        .finally(() => {
          if (pending?.promise === request) pending = null;
        });
      pending = { epoch: startedEpoch, promise: request };
      return request;
    },
  };
}
