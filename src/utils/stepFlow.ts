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

/** Notes, flashcards and exams have no Step timeline. */
export function supportsStepMode(stage: StageKind): boolean {
  return stage === 'slide' || isGraphStepStage(stage);
}

/** Just-in-time nudge only: the pinned direction, mode skill, context and tools
 * already tell the model how to advance. Never restate tool workflow here. */
export function buildMathNextStepPrompt(
  doc: Pick<CanvasDocument, 'title' | 'steps' | 'mathBoard'>,
): string {
  return doc.steps.length === 0 ? '开始讲解。' : '继续下一步。';
}

/** Single-step prompt shared by the manual 「下一步」 button and auto-advance / auto-complete. */
export function buildNextStepPrompt(doc: Pick<CanvasDocument, 'title' | 'steps'>): string {
  return doc.steps.length === 0 ? '开始讲解。' : '继续下一步。';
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
