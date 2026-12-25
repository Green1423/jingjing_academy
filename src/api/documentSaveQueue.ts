/**
 * Latest-wins whole-document save queue.
 *
 * A running stream can mutate the document dozens of times per second. Earlier
 * snapshots must not each reach the filesystem: while one write is in flight,
 * every newer snapshot replaces the pending one, and all callers settle with
 * the result of the snapshot that actually captured their latest state.
 */
export interface LatestSaveQueue<T> {
  enqueue(value: T): Promise<boolean>;
  flush(): Promise<void>;
}

type SaveJob<T> = { value: T; result: Promise<boolean>; resolve: (ok: boolean) => void };

export function createLatestSaveQueue<T>(options: {
  write: (value: T) => Promise<void>;
  delayMs: number;
  onError: (error: unknown, value: T) => void;
  /** Automatic retries for transient filesystem failures (0 keeps fail-fast). */
  maxRetries?: number;
  retryDelayMs?: number;
}): LatestSaveQueue<T> {
  let pending: SaveJob<T> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;

  const schedule = (delay: number) => {
    if (timer !== null || inFlight) return;
    timer = setTimeout(() => {
      timer = null;
      void runNext();
    }, Math.max(0, delay));
  };

  const runNext = (): Promise<void> => {
    if (inFlight) return inFlight;
    const job = pending;
    if (!job) return Promise.resolve();
    pending = null;
    inFlight = (async () => {
      let ok = false;
      const maxRetries = Math.max(0, options.maxRetries ?? 0);
      const retryDelay = Math.max(0, options.retryDelayMs ?? 80);
      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        try {
          await options.write(job.value);
          ok = true;
          break;
        } catch (error) {
          if (attempt < maxRetries) {
            await new Promise<void>((resolve) =>
              setTimeout(resolve, retryDelay * 2 ** attempt),
            );
            continue;
          }
          try {
            options.onError(error, job.value);
          } catch (listenerError) {
            console.error('保存失败，错误通知也未能送达', error, listenerError);
          }
        }
      }
      job.resolve(ok);
    })().finally(() => {
      inFlight = null;
      if (pending) schedule(0);
    });
    return inFlight;
  };

  return {
    enqueue(value) {
      if (pending) {
        pending.value = value;
        return pending.result;
      }
      let resolve!: (ok: boolean) => void;
      const result = new Promise<boolean>((done) => { resolve = done; });
      pending = { value, result, resolve };
      schedule(options.delayMs);
      return result;
    },
    async flush() {
      while (inFlight || pending) {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        if (inFlight) await inFlight;
        else await runNext();
      }
    },
  };
}
