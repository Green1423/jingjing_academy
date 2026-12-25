export type PrefetchRecordState = 'queued' | 'ready' | 'discarded' | 'consumed' | 'failed';

/**
 * Metadata for the Step bar. The classroom reads its own chat separately.
 * Stage events are replayed only when Next consumes the prepared step.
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

export interface PrefetchChatProjection {
  pairId?: string;
  /** A detached job can finish while the drawer is closed. */
  replace?: boolean;
  saveFailed?: boolean;
  entries: import('@/types/models').MessageTimelineEntry[];
  cursor: number;
  ready: boolean;
  thinkingDurationSec?: number;
}
