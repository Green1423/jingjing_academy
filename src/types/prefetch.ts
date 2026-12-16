export type PrefetchRecordState = 'running' | 'ready' | 'discarded' | 'consumed';

export interface PrefetchToolRecord {
  id: string;
  name: string;
  content: string;
  isError: boolean;
}

/** Drawer-visible snapshot emitted by the Rust speculative prefetch job. */
export interface PrefetchUpdate {
  jobId: number;
  turnKey: string;
  notebookId: string;
  sessionId: string | null;
  baseCanvasRev: number;
  nextStepNumber: number;
  state: PrefetchRecordState;
  prompt: string;
  reasoning: string;
  text: string;
  tools: PrefetchToolRecord[];
}

export interface PrefetchPreview extends PrefetchUpdate {
  receivedAt: number;
}
