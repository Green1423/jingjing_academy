export interface ProgressTopicLike {
  completed: number;
  total: number;
  status: 'strong' | 'needs-work' | 'not-started';
}

export interface ProgressSummary {
  total: number;
  completed: number;
  strong: number;
  needsWork: number;
  notStarted: number;
  pct: number;
}

/**
 * Pure, deterministic Hub progress. The headline percentage is completed /
 * total work, regardless of whether the learner is strong or needs work.
 * Previously only `strong` completions counted, so a notebook with real
 * completed pages marked `needs-work` displayed 0% beside non-zero bars.
 */
export function summarizeProgress(topics: readonly ProgressTopicLike[] | undefined): ProgressSummary {
  let total = 0;
  let completed = 0;
  let strong = 0;
  let needsWork = 0;
  for (const topic of topics ?? []) {
    const size = Number.isFinite(topic.total) ? Math.max(0, Math.floor(topic.total)) : 0;
    const done = Number.isFinite(topic.completed)
      ? Math.min(size, Math.max(0, Math.floor(topic.completed)))
      : 0;
    total += size;
    completed += done;
    if (topic.status === 'strong') strong += done;
    else if (topic.status === 'needs-work') needsWork += done;
  }
  return {
    total,
    completed,
    strong,
    needsWork,
    notStarted: Math.max(0, total - completed),
    pct: total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0,
  };
}
