import type {
  CanvasDocument,
  SessionStageData,
  SessionViewState,
  StageKind,
  StudySession,
  TeachingBranchLink,
  TeachingMode,
} from '@/types/models';
import { createEmptySessionStageData } from '@/store/documentHelpers';

/** Payload emitted by the Rust `delegate_teaching_task` tool. */
export interface TeachingBranchCreatedPayload {
  sessionId: string;
  title: string;
  task: string;
  courseArrangement: string;
  initialPrompt: string;
  targetStage: StageKind;
  teachingMode: TeachingMode;
  skills: string[];
}

export function defaultSessionViewState(): SessionViewState {
  return {
    stepMode: false,
    activeStepIndex: 0,
    focusTargetCardId: null,
    focusPose: 'idle',
    focusBubble: null,
    lessonCompleted: false,
    lessonNextSuggestions: [],
    handoverActive: false,
    handoverTitle: null,
    handoverQuestions: [],
    socraticModalOpen: false,
    pendingApproval: null,
    pendingQuestion: null,
  };
}

/**
 * Materialize a mainline-delegated teaching task as its own sibling session.
 * Ownership lives in viewState, so the branch stays out of global session lists
 * and is reached from the entry button on its source mainline message.
 */
export function buildTeachingBranchSession(
  payload: TeachingBranchCreatedPayload,
  parentSessionId: string,
  parentMessageId: string,
  nowIso = new Date().toISOString(),
): StudySession {
  const title = payload.title.trim() || '教学支线';
  const stageData: SessionStageData = createEmptySessionStageData(payload.sessionId, title);
  return {
    id: payload.sessionId,
    title,
    teachingMode: payload.teachingMode,
    activeStage: payload.targetStage,
    messages: [],
    stageData,
    viewState: {
      ...defaultSessionViewState(),
      branchKind: 'teaching-task',
      branchParentSessionId: parentSessionId,
      branchParentMessageId: parentMessageId,
      branchTitle: title,
      branchTask: payload.task,
      branchCourseArrangement: payload.courseArrangement,
      branchProduction: 'queued',
    },
    updatedAt: nowIso,
  };
}

/** Append a branch link to the exact mainline assistant message, deduping retries. */
export function appendTeachingBranchLink(
  doc: CanvasDocument,
  parentSessionId: string,
  parentMessageId: string,
  link: TeachingBranchLink,
): CanvasDocument {
  const parent = (doc.sessions ?? []).find((session) => session.id === parentSessionId);
  if (!parent) return doc;
  const view = parent.viewState ?? defaultSessionViewState();
  const existing = view.teachingBranchLinks?.[parentMessageId] ?? [];
  if (existing.some((entry) => entry.sessionId === link.sessionId)) return doc;
  return {
    ...doc,
    sessions: (doc.sessions ?? []).map((session) =>
      session.id !== parentSessionId
        ? session
        : {
            ...session,
            viewState: {
              ...view,
              teachingBranchLinks: {
                ...(view.teachingBranchLinks ?? {}),
                [parentMessageId]: [...existing, link],
              },
            },
            updatedAt: new Date().toISOString(),
          },
    ),
  };
}

/** Patch production state for a branch; used by the background branch runner. */
export function setTeachingBranchProduction(
  doc: CanvasDocument,
  branchId: string,
  production: NonNullable<SessionViewState['branchProduction']>,
): CanvasDocument {
  return {
    ...doc,
    sessions: (doc.sessions ?? []).map((session) =>
      session.id !== branchId || session.viewState?.branchKind !== 'teaching-task'
        ? session
        : {
            ...session,
            viewState: { ...session.viewState, branchProduction: production },
            updatedAt: new Date().toISOString(),
          },
    ),
  };
}

/** Mainline links attached to one assistant message, in delegation order. */
export function teachingBranchLinksFor(
  session: Pick<StudySession, 'viewState'> | null | undefined,
  messageId: string,
): TeachingBranchLink[] {
  return session?.viewState?.teachingBranchLinks?.[messageId] ?? [];
}
