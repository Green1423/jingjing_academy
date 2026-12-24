import type {
  CanvasDocument,
  SessionStageData,
  SessionViewState,
  StudySession,
} from '@/types/models';
import { slideReadiness } from '../utils/slideReadiness.ts';
import { supportsStepMode } from '../utils/stepFlow.ts';
import { isStepBranchSession } from '../utils/sessionBranches.ts';
import type { AcademyStore } from './types';

/**
 * Capture the currently displayed per-session view state (step explanation,
 * focus bubble/pose, handover prompt, pending approval/question) before the
 * user navigates to another session.
 */
export function captureSessionViewState(
  s: Pick<
    AcademyStore,
    | 'stepMode'
    | 'activeStepIndex'
    | 'focusTargetCardId'
    | 'focusPose'
    | 'focusBubble'
    | 'lessonCompleted'
    | 'lessonNextSuggestions'
    | 'handoverActive'
    | 'handoverTitle'
    | 'handoverQuestions'
    | 'socraticModalOpen'
    | 'pendingApproval'
    | 'pendingQuestion'
  >,
): SessionViewState {
  return {
    stepMode: s.stepMode,
    activeStepIndex: s.activeStepIndex,
    focusTargetCardId: s.focusTargetCardId,
    focusPose: s.focusPose,
    focusBubble: s.focusBubble,
    lessonCompleted: s.lessonCompleted,
    lessonNextSuggestions: s.lessonNextSuggestions,
    handoverActive: s.handoverActive,
    handoverTitle: s.handoverTitle,
    handoverQuestions: s.handoverQuestions,
    socraticModalOpen: s.socraticModalOpen,
    pendingApproval: s.pendingApproval,
    pendingQuestion: s.pendingQuestion,
  };
}

/**
 * Default view state for a session: persisted `viewState` wins, otherwise
 * derive a sensible state from its latest Step snapshot so old/reopened
 * sessions still land on the last explanation instead of an empty canvas.
 */
export function deriveSessionViewState(
  sess: Pick<StudySession, 'viewState' | 'stageData' | 'activeStage'>,
  stageData?: SessionStageData | null,
): SessionViewState {
  const stage = stageData ?? sess.stageData ?? null;
  const lastSnap = stage && stage.steps.length > 0 ? stage.steps[stage.steps.length - 1] : null;
  const fallback: SessionViewState = {
    stepMode: Boolean(lastSnap),
    activeStepIndex: lastSnap?.stepIndex ?? stage?.steps.length ?? 0,
    focusTargetCardId: lastSnap?.focus.targetCardId ?? stage?.cards[0]?.id ?? null,
    focusPose: lastSnap?.focus.pose ?? 'idle',
    focusBubble: lastSnap?.focus.bubble ?? lastSnap?.summary ?? null,
    lessonCompleted: Boolean(lastSnap?.isFinal),
    lessonNextSuggestions: lastSnap?.nextSuggestions ?? [],
    handoverActive: false,
    handoverTitle: null,
    handoverQuestions: [],
    socraticModalOpen: false,
    pendingApproval: null,
    pendingQuestion: null,
  };
  return sess.viewState ? { ...fallback, ...sess.viewState } : fallback;
}

/**
 * Resolve the state to apply when opening a session. If newer Step snapshots
 * arrived while the user was away (e.g. a background turn committed a step),
 * advance to that latest snapshot; otherwise restore the saved view verbatim.
 */
export function resolveSessionViewState(
  sess: Pick<StudySession, 'viewState' | 'stageData' | 'activeStage'>,
  stageData: SessionStageData | null | undefined,
  opts: { runningBubble?: string | null; isRunning?: boolean; isThinking?: boolean },
): SessionViewState {
  const view = deriveSessionViewState(sess, stageData);
  const stage = stageData ?? sess.stageData ?? null;
  const latestSnap = stage && stage.steps.length > 0 ? stage.steps[stage.steps.length - 1] : null;
  // An in-progress authoring turn may have published the deck for visual review.
  // A follow-up fork deliberately contains only the prefix through its parent Step.
  if (!supportsStepMode(sess.activeStage) || (sess.activeStage === 'slide' && !isStepBranchSession(sess)
      && (!stage || !slideReadiness(stage).ready || (opts.isRunning && !sess.viewState?.stepMode)))) {
    return { ...view, stepMode: false, activeStepIndex: 0, focusTargetCardId: null,
      focusBubble: null, focusPose: 'idle', lessonCompleted: false, lessonNextSuggestions: [] };
  }
  if (sess.activeStage === 'slide' && stage && !isStepBranchSession(sess)) {
    if (sess.viewState?.stepMode === false) return view;
    const snap = stage.steps.find(s => s.stepIndex === sess.viewState?.activeStepIndex) ?? stage.steps[0];
    return { ...view, stepMode: true, activeStepIndex: snap.stepIndex,
      focusTargetCardId: snap.focus.targetCardId ?? null, focusBubble: snap.focus.bubble ?? null,
      focusPose: snap.focus.pose, lessonCompleted: Boolean(snap.isFinal),
      lessonNextSuggestions: snap.nextSuggestions ?? [] };
  }
  const savedSlide = sess.activeStage === 'slide' && stage?.steps.some(s =>
    s.stepIndex === view.activeStepIndex && s.slideFrameId && s.focus.targetCardId === view.focusTargetCardId);
  if (!savedSlide && latestSnap && latestSnap.stepIndex > view.activeStepIndex) {
    view.stepMode = true;
    view.activeStepIndex = latestSnap.stepIndex;
    view.focusTargetCardId = latestSnap.focus.targetCardId ?? view.focusTargetCardId;
    view.focusPose = latestSnap.isFinal ? 'celebrating' : latestSnap.focus.pose;
    view.focusBubble = latestSnap.focus.bubble ?? latestSnap.summary;
    view.lessonCompleted = Boolean(latestSnap.isFinal);
    view.lessonNextSuggestions = latestSnap.nextSuggestions ?? [];
  }
  if (opts.runningBubble) view.focusBubble = opts.runningBubble;
  if (opts.isRunning) view.focusPose = opts.isThinking ? 'thinking' : 'explaining';
  return view;
}

/** Write a session's view snapshot into its persisted StudySession record. */
export function withSessionViewState(
  doc: CanvasDocument,
  sessionId: string,
  viewState: SessionViewState,
): CanvasDocument {
  return {
    ...doc,
    sessions: (doc.sessions ?? []).map((sess) => {
      if (sess.id !== sessionId) return sess;
      // Branch ownership and mainline message→branch links live in the opaque
      // viewState. Capturing a visual snapshot must never erase them.
      const previous = sess.viewState;
      const branchMeta: Partial<SessionViewState> = {};
      if (previous?.branchParentSessionId || previous?.branchParentStepIndex != null) {
        branchMeta.branchParentSessionId = previous.branchParentSessionId;
        branchMeta.branchParentStepIndex = previous.branchParentStepIndex;
        branchMeta.branchKind = previous.branchKind;
        branchMeta.branchParentMessageId = previous.branchParentMessageId;
        branchMeta.branchTitle = previous.branchTitle;
        branchMeta.branchTask = previous.branchTask;
        branchMeta.branchCourseArrangement = previous.branchCourseArrangement;
        branchMeta.branchInitialPrompt = previous.branchInitialPrompt;
        branchMeta.branchSkills = previous.branchSkills;
        branchMeta.branchTargetStage = previous.branchTargetStage;
        branchMeta.branchOriginStage = previous.branchOriginStage;
        branchMeta.branchOriginTeachingMode = previous.branchOriginTeachingMode;
        branchMeta.branchProduction = previous.branchProduction;
      }
      if (previous?.teachingBranchLinks) {
        branchMeta.teachingBranchLinks = previous.teachingBranchLinks;
      }
      return { ...sess, viewState: { ...viewState, ...branchMeta } };
    }),
  };
}

/** Patch one session's view snapshot from a state updater. */
export function patchSessionViewState(
  doc: CanvasDocument,
  sessionId: string,
  patch: Partial<SessionViewState>,
): CanvasDocument {
  return {
    ...doc,
    sessions: (doc.sessions ?? []).map((sess) => {
      if (sess.id !== sessionId) return sess;
      const base = sess.viewState ?? deriveSessionViewState(sess, sess.stageData);
      return { ...sess, viewState: { ...base, ...patch } };
    }),
  };
}
