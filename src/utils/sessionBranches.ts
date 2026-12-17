import type { CanvasDocument, StudySession } from '@/types/models';

/** The mainline session id when `session` is a Step follow-up fork, else null. */
export function sessionBranchParentId(
  session: Pick<StudySession, 'viewState'> | null | undefined,
): string | null {
  const parent = session?.viewState?.branchParentSessionId;
  return typeof parent === 'string' && parent.length > 0 ? parent : null;
}

/** Hidden follow-up forks live beside their mainline session in `doc.sessions`. */
export function isStepBranchSession(
  session: Pick<StudySession, 'viewState'> | null | undefined,
): boolean {
  return sessionBranchParentId(session) !== null;
}

export function mainlineSessionIdOf(
  session: Pick<StudySession, 'id' | 'viewState'> | null | undefined,
): string | null {
  if (!session) return null;
  return sessionBranchParentId(session) ?? session.id;
}

/** All follow-up forks anchored to one mainline Step, in creation order. */
export function stepBranchesFor(
  doc: Pick<CanvasDocument, 'sessions'>,
  parentSessionId: string | null,
  stepIndex: number | null,
): StudySession[] {
  if (!parentSessionId || !stepIndex) return [];
  return (doc.sessions ?? []).filter(
    (session) =>
      sessionBranchParentId(session) === parentSessionId &&
      session.viewState?.branchParentStepIndex === stepIndex,
  );
}
