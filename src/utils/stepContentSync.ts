import type { CanvasDocument, StepSnapshot } from '@/types/models';

export interface StepEditContext {
  stepMode: boolean;
  activeStepIndex: number;
}

/**
 * User edits affect exactly one recorded picture:
 * - in Step mode, the picture being viewed (fallback to the latest if a
 *   transient index is not an actual snapshot);
 * - outside Step mode, the current last Step.
 * Focus, narration, summary and final/suggestion metadata stay untouched.
 */
export function stepContentTarget(steps: StepSnapshot[], context: StepEditContext): number | null {
  if (steps.length === 0) return null;
  const active = steps.find((step) => step.stepIndex === context.activeStepIndex);
  if (context.stepMode && active) return active.stepIndex;
  return steps.reduce((latest, step) => (step.stepIndex > latest ? step.stepIndex : latest), steps[0].stepIndex);
}

/**
 * Mirror manual working-document picture edits into the addressed Step
 * snapshot. Only fields changed by the user are copied; AI/Step bookkeeping
 * and other snapshots remain byte-for-byte untouched.
 */
export function syncUserPictureEditToSteps(
  before: Pick<CanvasDocument, 'cards' | 'edges' | 'mathBoard' | 'mindmap'>,
  after: Pick<CanvasDocument, 'cards' | 'edges' | 'mathBoard' | 'mindmap'>,
  steps: StepSnapshot[],
  context: StepEditContext,
): StepSnapshot[] {
  const cardsChanged = before.cards !== after.cards;
  const edgesChanged = before.edges !== after.edges;
  const mathChanged = before.mathBoard !== after.mathBoard;
  const mindmapChanged = before.mindmap !== after.mindmap;
  if (!cardsChanged && !edgesChanged && !mathChanged && !mindmapChanged) return steps;
  const target = stepContentTarget(steps, context);
  if (target === null) return steps;
  return steps.map((step) => {
    if (step.stepIndex !== target) return step;
    return {
      ...step,
      ...(cardsChanged ? { cards: structuredClone(after.cards ?? []) } : {}),
      ...(edgesChanged ? { edges: structuredClone(after.edges ?? []) } : {}),
      ...(mathChanged && after.mathBoard ? { mathBoard: structuredClone(after.mathBoard) } : {}),
      ...(mindmapChanged && after.mindmap ? { mindmap: structuredClone(after.mindmap) } : {}),
    };
  });
}
