import type {
  StageKind,
  StepHistories,
  StepHistoryStage,
  StepSnapshot,
} from '@/types/models';

const HISTORY_KEYS: Record<StepHistoryStage, true> = {
  canvas: true,
  mindmap: true,
  slide: true,
  math: true,
  flashcard: true,
  note: true,
};

function stepHistoryKey(stage: StageKind | null | undefined): StepHistoryStage | null {
  if (!stage || !(stage in HISTORY_KEYS)) return null;
  return stage as StepHistoryStage;
}

/**
 * Saves the outgoing file's steps into the archive and restores the incoming
 * file's own history (or an empty list when that file has never had a Step).
 * `steps` is always the active file's history; archived stages are inactive.
 */
export function rotateStepHistories(
  steps: StepSnapshot[],
  histories: StepHistories | null | undefined,
  fromStage: StageKind,
  toStage: StageKind,
  fromFileId?: string | null,
  toFileId?: string | null,
): { steps: StepSnapshot[]; stepHistories: StepHistories } {
  const next: StepHistories = { ...(histories ?? {}) };
  if (fromStage === toStage) return { steps, stepHistories: next };
  const fromKey = stepHistoryKey(fromStage);
  const toKey = stepHistoryKey(toStage);
  const fromStorage = fromFileId?.trim() || fromKey;
  const toStorage = toFileId?.trim() || toKey;
  if (fromKey && fromKey !== fromStorage) delete next[fromKey];
  if (fromStorage) {
    if (steps.length > 0) next[fromStorage] = steps;
    else delete next[fromStorage];
  }
  if (toKey && toKey !== toStorage) delete next[toKey];
  const incoming = toStorage ? next[toStorage] : undefined;
  // File-id keyed archives are canonical for every file, including the one
  // currently mounted. Only the legacy stage-kind alias is consumed.
  if (!toFileId && toKey) delete next[toKey];
  return { steps: incoming ?? [], stepHistories: next };
}

/** Associate a Step list with one concrete file id (never with its session). */
export function bindStepHistory(
  histories: StepHistories | null | undefined,
  fileId: string | null | undefined,
  steps: StepSnapshot[],
): StepHistories {
  const next: StepHistories = { ...(histories ?? {}) };
  const key = fileId?.trim();
  if (!key) return next;
  if (steps.length > 0) next[key] = steps;
  else delete next[key];
  return next;
}

/**
 * One-time migration for documents saved before per-file histories existed.
 * Historically Step snapshots were almost exclusively canvas lessons, and
 * switching files never detached them from a mindmap/math/slide file. Move
 * such untagged legacy steps into the canvas archive so a mindmap does not
 * inherit old canvas bubbles; newly committed steps always follow the active
 * file from here on.
 */
export function migrateLegacyStepHistories(
  steps: StepSnapshot[],
  histories: StepHistories | null | undefined,
  activeStage: StageKind,
): { steps: StepSnapshot[]; stepHistories: StepHistories } {
  if (histories != null) return { steps, stepHistories: histories };
  if (stepHistoryKey(activeStage) === 'canvas') {
    return { steps, stepHistories: {} };
  }
  return { steps: [], stepHistories: steps.length > 0 ? { canvas: steps } : {} };
}
