import type { StepSnapshot } from '@/types/models';

export interface StepViewFields {
  stepMode: boolean;
  activeStepIndex: number;
  focusTargetCardId: string | null;
  focusPose: StepSnapshot['focus']['pose'];
  focusBubble: string | null;
  lessonCompleted: boolean;
  lessonNextSuggestions: string[];
}

/** Step snapshots are addressed by a dense 1-based stepIndex after every edit. */
export function renumberStepSnapshots(steps: StepSnapshot[]): StepSnapshot[] {
  return steps.map((step, index) =>
    step.stepIndex === index + 1 ? step : { ...step, stepIndex: index + 1 },
  );
}

export function moveStepSnapshot(
  steps: StepSnapshot[],
  stepIndex: number,
  newIndex: number,
): StepSnapshot[] {
  if (stepIndex === newIndex || stepIndex < 1 || stepIndex > steps.length) return steps;
  if (newIndex < 1 || newIndex > steps.length) return steps;
  const next = [...steps];
  const [moved] = next.splice(stepIndex - 1, 1);
  if (!moved) return steps;
  next.splice(newIndex - 1, 0, moved);
  return renumberStepSnapshots(next);
}

export function deleteStepSnapshot(steps: StepSnapshot[], stepIndex: number): StepSnapshot[] {
  if (!steps.some((step) => step.stepIndex === stepIndex)) return steps;
  return renumberStepSnapshots(steps.filter((step) => step.stepIndex !== stepIndex));
}

/**
 * After a Step reorder/delete, follow the same snapshot (createdAt+summary)
 * when it survives; otherwise pick the neighbour that moved into its place.
 * This keeps the displayed bubble/focus aligned with activeStepIndex.
 */
export function reconcileStepEditView(
  before: StepSnapshot[],
  after: StepSnapshot[],
  view: StepViewFields,
): StepViewFields {
  const activeBefore = before.find((step) => step.stepIndex === view.activeStepIndex);
  if (!activeBefore) {
    return { ...view, activeStepIndex: Math.min(view.activeStepIndex, after.length) };
  }
  const same = after.find(
    (step) => step.createdAt === activeBefore.createdAt && step.summary === activeBefore.summary,
  );
  if (!same && after.length === 0) {
    return {
      ...view,
      stepMode: false,
      activeStepIndex: 0,
      focusTargetCardId: null,
      focusBubble: null,
      focusPose: 'idle',
      lessonCompleted: false,
      lessonNextSuggestions: [],
    };
  }
  const activeAfter = same ?? after[Math.min(Math.max(1, view.activeStepIndex), after.length) - 1];
  if (!activeAfter) return view;
  return {
    ...view,
    activeStepIndex: activeAfter.stepIndex,
    focusTargetCardId: activeAfter.focus.targetCardId ?? null,
    focusPose: activeAfter.focus.pose,
    focusBubble: activeAfter.focus.bubble ?? activeAfter.summary,
    lessonCompleted: Boolean(activeAfter.isFinal),
    lessonNextSuggestions: activeAfter.nextSuggestions ?? [],
  };
}
