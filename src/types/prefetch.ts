export type PrefetchRecordState = 'queued' | 'ready' | 'discarded' | 'consumed' | 'failed';

/**
 * Minimal lifecycle signal for a completed speculative next Step. Findings,
 * reasoning, tool transcripts and half-generated prose never cross this boundary:
 * the frontend only learns which Step is ready (and, after Next, that it was
 * consumed). The full turn is replayed only when the user chooses to enter it.
 */
export interface PrefetchUpdate {
  jobId: number;
  turnKey: string;
  notebookId: string;
  sessionId: string | null;
  baseCanvasRev: number;
  nextStepNumber: number;
  state: PrefetchRecordState;
  /** Bound locally to the acknowledged job. Never sent on the global event bus. */
  prompt: string;
  /** Short diagnostic metadata for discarded/failed states (never draft content). */
  reason?: string;
}

export interface StepCandidate extends PrefetchUpdate {
  receivedAt: number;
}

export type PrefetchRecord = Omit<PrefetchUpdate, 'prompt'>;

export interface PrefetchRegistration {
  status: 'started' | 'reused' | `skipped:${string}`;
  record: PrefetchRecord | null;
}
