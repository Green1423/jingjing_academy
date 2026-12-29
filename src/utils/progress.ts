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
export interface TopicPromptSource {
  title: string;
  teachingRequirements?: string | null;
}

/**
 * Build the auto-generated learning prompt when a learner clicks a Hub progress
 * topic, appending any notebook-wide and per-topic teaching requirements set by
 * 教务处 via `notebook_update_overview`.
 */
export function buildTopicLaunchPrompt(
  topic: TopicPromptSource,
  notebookTeachingRequirements?: string | null,
): string {
  const base = `请带我学习「${topic.title}」，帮我掌握核心内容并检验我是否真正理解。`;
  const requirements = [
    notebookTeachingRequirements?.trim(),
    topic.teachingRequirements?.trim(),
  ].filter(
    (value, index, list): value is string =>
      Boolean(value) && list.indexOf(value) === index,
  );
  if (requirements.length === 0) return base;
  return `${base}\n\n【教务处教学需求】\n${requirements.join('\n')}`;
}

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
