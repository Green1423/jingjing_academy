import type { CanvasDocument, StepSnapshot } from '@/types/models';

/**
 * Beta.10 made each teaching-task turn deliver one Step, but models could still
 * mark that very first Step as isFinal/completed and hand the learner a
 * finished-looking single-Step lesson with no Next.
 *
 * The backend now corrects that first commit. Persisted beta.10/beta.11
 * branches are repaired on load with the same rule: keep every card, edge,
 * narration and Step; only reopen the premature first-Step completion.
 */
export function repairEarlyFinalTeachingBranchSteps(
  steps: StepSnapshot[] | null | undefined,
): StepSnapshot[] {
  if (!steps || steps.length !== 1 || !steps[0].isFinal) return steps ?? [];
  const first = steps[0];
  return [
    {
      ...first,
      isFinal: false,
      nextSuggestions: [],
      focus: {
        ...first.focus,
        pose: first.focus.pose === 'celebrating' ? 'explaining' : first.focus.pose,
      },
    },
  ];
}

/** True when loading `doc` needs the one-shot persisted migration above. */
export function hasEarlyFinalTeachingBranchSteps(
  doc: Pick<CanvasDocument, 'sessions'> | null | undefined,
): boolean {
  return (doc?.sessions ?? []).some((session) => {
    const steps = session.stageData?.steps;
    return (
      session.viewState?.branchKind === 'teaching-task' &&
      steps?.length === 1 &&
      steps[0].isFinal === true
    );
  });
}
