import type { CanvasDocument } from '@/types/models';
import { isBranchSession, sessionBranchParentId } from './sessionBranches.ts';

export const MAINLINE_THREE_TIER_LOCK_MESSAGE =
  '主线已形成“主线—教学支线—Step 追问分支”三层结构：主线只读，不能编辑或新建学习文件，也不能进入教学 Step；请到对应支线或 Step 分支操作。';

export const MAINLINE_TEACHING_STAGE_LOCK_MESSAGE =
  '主线不能打开或制作教学画布。请进入对应支线，或委派新的教学任务。';

/** A mainline becomes a coordination surface when any direct branch exists. */
export function mainlineHasBranches(
  doc: Pick<CanvasDocument, 'sessions'>,
  sessionId: string | null | undefined,
): boolean {
  if (!sessionId) return false;
  const sessions = doc.sessions ?? [];
  const mainline = sessions.find((session) => session.id === sessionId);
  if (!mainline || isBranchSession(mainline)) return false;
  return sessions.some((session) => sessionBranchParentId(session) === sessionId);
}

/** The committed three-level delegation tree is what activates the mainline guard. */
export function mainlineHasThreeTierBranches(
  doc: Pick<CanvasDocument, 'sessions'>,
  sessionId: string | null | undefined,
): boolean {
  if (!sessionId) return false;
  const sessions = doc.sessions ?? [];
  const mainline = sessions.find((session) => session.id === sessionId);
  const parentOf = (session: (typeof sessions)[number]) => session.viewState?.branchParentSessionId || null;
  if (!mainline || parentOf(mainline)) return false;
  const hasStepChild = (classroomId: string) =>
    sessions.some(
      (candidate) => {
        const parent = parentOf(candidate);
        return parent === classroomId && candidate.viewState?.branchKind !== 'teaching-task';
      },
    );
  return sessions.some(
    (candidate) =>
      parentOf(candidate) === sessionId &&
      candidate.viewState?.branchKind === 'teaching-task' &&
      hasStepChild(candidate.id),
  );
}

/** All document file payloads are protected; management metadata is not. */
export const PROTECTED_MAINLINE_FILE_FIELDS = [
  'cards',
  'edges',
  'mindmap',
  'slideDeck',
  'examPaper',
  'flashcardDeck',
  'notes',
  'activeNoteId',
  'mathBoard',
  'steps',
  'stepHistories',
  'stageFiles',
  'stageFileActiveIds',
  'stageFileActiveNames',
  'branches',
  'pinTags',
  'inkStrokes',
] as const;

export function mainlineFilePayloadChanged(
  before: CanvasDocument,
  after: CanvasDocument,
): boolean {
  return PROTECTED_MAINLINE_FILE_FIELDS.some((field) => before[field] !== after[field]);
}
