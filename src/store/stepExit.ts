import { mainlineHasThreeTierBranches } from '@/utils/mainlineBranchPolicy';
import { normalizeMathBoard } from '@/utils/mathboard/spec';
import { getActiveStage } from '@/utils/stepFlow';
import { syncWorkingStageIntoSession } from './documentHelpers';
import { patchSessionViewState } from './sessionViewState';
import type { AcademyStore } from './types';

/** Leave the explanation on the latest classroom snapshot, including when returning from a fork. */
export function stepExitPatch(
  state: Pick<AcademyStore, 'doc' | 'activeSessionId' | 'activeStepIndex' | 'stepExitVersion'>,
) {
  const { activeSessionId } = state;
  let { doc } = state;
  let latest = doc.steps[0];
  for (const step of doc.steps) {
    if (!latest || step.stepIndex > latest.stepIndex) latest = step;
  }
  // jumpToStep replaces the working graph. Restore it only when viewing an older snapshot.
  if (latest && state.activeStepIndex < latest.stepIndex &&
      !mainlineHasThreeTierBranches(doc, activeSessionId) && getActiveStage(doc, activeSessionId) !== 'slide') {
    doc = {
      ...doc,
      cards: latest.cards,
      edges: latest.edges,
      ...(latest.mindmap ? { mindmap: latest.mindmap } : {}),
      ...(latest.mathBoard ? { mathBoard: normalizeMathBoard(latest.mathBoard, doc.title) } : {}),
    };
    if (activeSessionId) doc = syncWorkingStageIntoSession(doc, activeSessionId);
  }
  const view = {
    stepMode: false,
    activeStepIndex: latest?.stepIndex ?? state.activeStepIndex,
    focusTargetCardId: null,
    focusPose: 'idle' as const,
    focusBubble: null,
    handoverActive: false,
    handoverTitle: null,
    handoverQuestions: [],
    socraticModalOpen: false,
    lessonCompleted: false,
    lessonNextSuggestions: [],
  };
  return {
    ...view,
    stepExitVersion: state.stepExitVersion + 1,
    sidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
    activeBranchStep: null,
    focusBeats: [],
    autoCompleteSteps: false,
    autoAdvanceStep: false,
    autoAdvanceCountdownSec: null,
    lessonNarrationPending: false,
    docUndoStack: [],
    docRedoStack: [],
    doc: activeSessionId ? patchSessionViewState(doc, activeSessionId, view) : doc,
  };
}
