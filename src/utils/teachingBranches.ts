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
      branchTargetStage: payload.targetStage,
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

/**
 * Reset ONE teaching-task branch to a pristine queued production. The original
 * delegation (task, arrangement, initial prompt, skills and target stage) is
 * retained, while all branch messages and generated artifacts are discarded.
 */
export function buildResetTeachingBranch(
  branch: StudySession,
  parent: StudySession | undefined,
  nowIso = new Date().toISOString(),
): StudySession {
  const view = branch.viewState ?? defaultSessionViewState();
  const linked = parent?.viewState?.teachingBranchLinks;
  const linkTarget = linked
    ? Object.values(linked).flat().find((item) => item.sessionId === branch.id)?.targetStage
    : undefined;
  const targetStage = view.branchTargetStage ?? linkTarget ?? branch.activeStage ?? 'canvas';
  return {
    ...branch,
    activeStage: targetStage,
    messages: [],
    stageData: createEmptySessionStageData(branch.id, branch.title),
    viewState: {
      ...defaultSessionViewState(),
      branchKind: 'teaching-task',
      branchParentSessionId: view.branchParentSessionId,
      branchParentMessageId: view.branchParentMessageId,
      branchTitle: view.branchTitle,
      branchTask: view.branchTask,
      branchCourseArrangement: view.branchCourseArrangement,
      branchInitialPrompt: view.branchInitialPrompt,
      branchSkills: [...(view.branchSkills ?? [])],
      branchTargetStage: targetStage,
      branchProduction: 'queued',
    },
    updatedAt: nowIso,
  };
}

/**
 * Rebuild one Step follow-up branch from the mainline Step it forked at.
 * Returns null when the parent/mainline snapshot no longer exists.
 */
export function buildResetStepBranch(
  branch: StudySession,
  parent: StudySession | undefined,
  nowIso = new Date().toISOString(),
): StudySession | null {
  const parentId = branch.viewState?.branchParentSessionId;
  const stepIndex = branch.viewState?.branchParentStepIndex ?? 0;
  if (!parent || !parentId || stepIndex <= 0) return null;
  const originalStage = branch.viewState?.branchOriginStage ?? parent.activeStage;
  const originalMode =
    branch.viewState?.branchOriginTeachingMode ?? parent.teachingMode;
  const source = JSON.parse(
    JSON.stringify(parent.stageData ?? createEmptySessionStageData(parent.id, parent.title)),
  ) as SessionStageData;
  source.steps = (source.steps ?? []).filter((step) => step.stepIndex <= stepIndex);
  const snapshot = [...source.steps].reverse().find((step) => step.stepIndex === stepIndex);
  if (snapshot) {
    source.cards = [...snapshot.cards];
    source.edges = [...snapshot.edges];
    if (snapshot.mathBoard) source.mathBoard = snapshot.mathBoard;
    if (snapshot.mindmap) source.mindmap = snapshot.mindmap;
  }
  return {
    ...branch,
    teachingMode: originalMode,
    activeStage: originalStage,
    messages: [],
    stageData: { ...source, steps: source.steps },
    viewState: {
      ...defaultSessionViewState(),
      stepMode: Boolean(snapshot),
      activeStepIndex: snapshot ? stepIndex : 0,
      focusTargetCardId: snapshot?.focus.targetCardId ?? null,
      focusPose: snapshot?.focus.pose ?? 'idle',
      focusBubble: snapshot?.focus.bubble ?? null,
      lessonCompleted: Boolean(snapshot?.isFinal),
      lessonNextSuggestions: [...(snapshot?.nextSuggestions ?? [])],
      branchKind: 'step-followup',
      branchParentSessionId: parentId,
      branchParentStepIndex: stepIndex,
      branchOriginStage: originalStage,
      branchOriginTeachingMode: originalMode,
      branchTitle: branch.viewState?.branchTitle ?? null,
    },
    updatedAt: nowIso,
  };
}
