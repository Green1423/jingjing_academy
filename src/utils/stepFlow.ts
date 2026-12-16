import type { CanvasDocument, StageKind } from '@/types/models';
import { summarizeMathBoard } from '@/utils/mathboard/spec';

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
 * Math-board aware next-step prompt: each Step only adds ONE small
 * construction / annotation to the board, explains it, then commits.
 */
export function buildMathNextStepPrompt(
  doc: Pick<CanvasDocument, 'title' | 'steps' | 'mathBoard'>,
): string {
  const board = doc.mathBoard;
  const boardTitle = board?.title?.trim() || doc.title;
  const objectCount = board?.objects?.length ?? 0;
  const brief = board ? summarizeMathBoard(board).slice(0, 1200) : '（画板为空）';
  const phase = doc.steps.length === 0 ? '开始 Step 1' : '继续下一步（Step 推演）';
  return [
    `请围绕数学画板《${boardTitle}》${phase}。`,
    '先用 mathboard_read 读取当前画板（对象、引用、滑动条取值与视口），确认已有构造与依赖，避免重复或引用不存在的对象。',
    '本轮只推进一个最小认知增量：用 mathboard_upsert 在画板上只做一处小构造或标注（例如加一个点/线段/圆/函数/滑动条/度量，或调整一个已有对象），不要一次重画整块画板。',
    `随后调用 stage_point_and_say 指向这处变化并用一两句话讲解，然后立刻调用 commit_step 提交本步快照并暂停，把控制权交给学习者。当前位置：画板共 ${objectCount} 个对象，当前摘要：${brief}`,
  ].join('\n');
}

/** Single-step prompt shared by the manual 「下一步」 button and auto-advance / auto-complete. */
export function buildNextStepPrompt(doc: Pick<CanvasDocument, 'title' | 'steps'>): string {
  return doc.steps.length === 0
    ? `请围绕当前笔记本《${doc.title}》开始真实单步讲解 Step 1：只推进一个最小认知增量（调用画布/导图工具并调用 stage_point_and_say），然后立刻调用 commit_step 结束本轮把控制权交给我。`
    : '继续下一步（Step 推演）：只推进一个最小认知增量并调用 commit_step 暂停。';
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
