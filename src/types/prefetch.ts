export type PrefetchRecordState = 'queued' | 'ready' | 'discarded' | 'consumed';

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
  prompt: string;
}

export interface StepCandidate extends PrefetchUpdate {
  receivedAt: number;
}
