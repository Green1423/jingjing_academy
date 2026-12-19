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
      branchInitialPrompt: payload.initialPrompt,
      branchSkills: [...(payload.skills ?? [])],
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

/**
 * Prompt persisted with a delegated task, used when production is started by
 * the learner's explicit entry (possibly much later or after an app restart).
 * Older queued branches created before branchInitialPrompt was stored still
 * have everything needed to compose an equivalent full-arrangement prompt.
 */
export function teachingBranchInitialPrompt(
  branch: Pick<StudySession, 'title' | 'viewState'> | null | undefined,
): string | null {
  if (!branch || branch.viewState?.branchKind !== 'teaching-task') return null;
  const saved = branch.viewState?.branchInitialPrompt?.trim();
  if (saved) return saved;
  const title = branch.viewState?.branchTitle?.trim() || branch.title.trim() || '教学支线';
  const task = branch.viewState?.branchTask?.trim();
  const arrangement = branch.viewState?.branchCourseArrangement?.trim();
  if (!task || !arrangement) return null;
  return [
    `【主线的支线教学任务】${title}`,
    '',
    '【课程安排】',
    arrangement,
    '',
    '【本次具体教学任务（只做这一项）】',
    task,
    '',
    '请直接完成这一项具体教学任务，不要再次委派，也不要把工作推回主线。',
  ].join('\n');
}

/** Mainline links attached to one assistant message, in delegation order. */
export function teachingBranchLinksFor(
  session: Pick<StudySession, 'viewState'> | null | undefined,
  messageId: string,
): TeachingBranchLink[] {
  return session?.viewState?.teachingBranchLinks?.[messageId] ?? [];
}
