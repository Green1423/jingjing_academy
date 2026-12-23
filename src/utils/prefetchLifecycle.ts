import type { RuntimeConfig } from '@/types/models';
import type { PrefetchRecord, PrefetchUpdate } from '@/types/prefetch';

/** Mirror runtime_affects_prefetch. TTS preparation has its own model. */
export function teachingConfigKey(config: RuntimeConfig): string {
  const { ttsScriptProvider, ttsScriptModel, ttsScriptReasoningEffort, ...teaching } = config;
  return JSON.stringify(teaching, Object.keys(teaching).sort());
}

export function prefetchBlocked(retries: number, waiting: boolean, maxRetries: number): boolean {
  return waiting || retries > maxRetries;
}

type Scope = {
  notebookId: string;
  sessionId: string;
  turnKey: string;
  revision: number;
  stepCount: number;
  prompt: string;
};

const rank = { queued: 1, ready: 2, consumed: 3, discarded: 3, failed: 3 } as const;

/** Tauri events and command replies travel independently. Buffer only the
 * highest phase per job until the registration identifies this request. */
export function createPrefetchTracker(scope: Scope, apply: (update: PrefetchUpdate) => void) {
  let jobId: number | undefined;
  let phase = 0;
  const early = new Map<number, PrefetchRecord>();
  const matches = (event: PrefetchRecord) =>
    event.turnKey === scope.turnKey && event.notebookId === scope.notebookId &&
    event.sessionId === scope.sessionId && event.baseCanvasRev === scope.revision &&
    event.nextStepNumber === scope.stepCount + 1 && Number.isSafeInteger(event.jobId) &&
    event.jobId > 0 && Object.hasOwn(rank, event.state);

  const receive = (event: PrefetchRecord) => {
    if (!matches(event)) return;
    if (jobId === undefined) {
      const prior = early.get(event.jobId);
      if (!prior || rank[event.state] > rank[prior.state]) early.set(event.jobId, event);
      return;
    }
    if (event.jobId !== jobId || rank[event.state] <= phase) return;
    phase = rank[event.state];
    apply({ ...event, prompt: scope.prompt });
  };
  return {
    receive,
    acknowledge(record: PrefetchRecord | null) {
      if (!record || !matches(record) || jobId !== undefined) return false;
      jobId = record.jobId;
      const prior = early.get(jobId);
      early.clear();
      receive(prior && rank[prior.state] > rank[record.state] ? prior : record);
      return true;
    },
  };
}
