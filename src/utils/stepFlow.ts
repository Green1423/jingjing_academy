import type { CanvasDocument, StageKind } from '@/types/models';

/** Shared helpers for the step flow (manual Next button + headless auto controllers). */

export function getActiveStage(
  doc: Pick<CanvasDocument, 'sessions'>,
  activeSessionId: string | null,
): StageKind {
  return (doc.sessions ?? []).find((session) => session.id === activeSessionId)?.activeStage ?? 'none';
}

/** Canvas / mindmap are the graph stages that follow the strict single-increment rhythm. */
export function isGraphStepStage(stage: StageKind): boolean {
  return stage === 'canvas' || stage === 'mindmap';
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
