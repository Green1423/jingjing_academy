import type { CanvasDocument, StageKind } from '@/types/models';
/** Shared helpers for the step flow (manual Next button + headless auto controllers). */

export function getActiveStage(
  doc: Pick<CanvasDocument, 'sessions'>,
  activeSessionId: string | null,
): StageKind {
  return (doc.sessions ?? []).find((session) => session.id === activeSessionId)?.activeStage ?? 'none';
}

/** Canvas / mindmap / math are the graph stages that follow the strict single-increment rhythm. */
export function isGraphStepStage(stage: StageKind): boolean {
  return stage === 'canvas' || stage === 'mindmap' || stage === 'math';
}

/**
 * Short just-in-time instruction for the next math-board Step.
 *
 * The live board is deliberately NOT serialized here: `mathboard_read` is the
 * single authoritative snapshot, and the runtime already injects current mode
 * and file context. Putting a full object directory into this user message
 * duplicated both, became hundreds of lines on a 15-object board, and went
 * stale as soon as a slider moved.
 */
export function buildMathNextStepPrompt(
  doc: Pick<CanvasDocument, 'title' | 'steps' | 'mathBoard'>,
): string {
  const board = doc.mathBoard;
  const boardTitle = board?.title?.trim() || doc.title;
  const stepNo = doc.steps.length + 1;
  const phase = stepNo === 1 ? '开始 Step 1' : `继续 Step ${stepNo}`;
  return [
    `请围绕数学画板《${boardTitle}》${phase}。`,
    '先调用 `mathboard_read` 获取当前对象、引用、滑动条与视口；以返回结果为准，不要凭记忆引用 id。',
    '本步只做一个小增量：用 `mathboard_upsert` 新增或调整 1~2 个对象/标注，不整板重画；需要时可用 `mathboard_remove` 收尾。',
    '再用 `stage_point_and_say` 指向这处变化，以 120~260 字纯教学口播讲清直觉或因果，最后调用一次 `commit_step` 暂停并把控制权交给学习者。',
  ].join('\n');
}

/** Single-step prompt shared by the manual 「下一步」 button and auto-advance / auto-complete. */
export function buildNextStepPrompt(doc: Pick<CanvasDocument, 'title' | 'steps'>): string {
  return doc.steps.length === 0
    ? `请围绕《${doc.title}》开始 Step 1：按当前模式一次只推进一个最小认知增量，用 stage_point_and_say 讲解后 commit_step 一次。`
    : '继续下一步：仍按当前模式的一次最小增量推进，讲解后 commit_step 一次并暂停。';
}

/** Mirrors the existing UI completion check (final snapshot or completed lesson at the tail). */
export function isStepCompletedNow(
  doc: Pick<CanvasDocument, 'steps'>,
  activeStepIndex: number,
  lessonCompleted: boolean,
): boolean {
  const currentSnap = doc.steps.find((step) => step.stepIndex === activeStepIndex);
  return Boolean(currentSnap?.isFinal) || (lessonCompleted && activeStepIndex >= doc.steps.length);
}
