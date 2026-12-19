import type { CanvasDocument, StudySession } from '@/types/models';

/** The mainline session id when `session` is a Step follow-up fork, else null. */
export function sessionBranchParentId(
  session: Pick<StudySession, 'viewState'> | null | undefined,
): string | null {
  const parent = session?.viewState?.branchParentSessionId;
  return typeof parent === 'string' && parent.length > 0 ? parent : null;
}

export type SessionBranchKind = 'step-followup' | 'teaching-task';

/**
 * Any branch lives beside its mainline session in `doc.sessions`; it is reached
 * through the mainline UI rather than listed as an independent study session.
 */
export function isBranchSession(
  session: Pick<StudySession, 'viewState'> | null | undefined,
): boolean {
  return sessionBranchParentId(session) !== null;
}

/** Legacy forks (before alpha.6 had no explicit kind) are Step follow-ups. */
export function sessionBranchKind(
  session: Pick<StudySession, 'viewState'> | null | undefined,
): SessionBranchKind | null {
  if (!isBranchSession(session)) return null;
  return session?.viewState?.branchKind === 'teaching-task'
    ? 'teaching-task'
    : 'step-followup';
}

/** Hidden Step follow-up forks remain scoped to Step behaviour guards. */
export function isStepBranchSession(
  session: Pick<StudySession, 'viewState'> | null | undefined,
): boolean {
  return sessionBranchKind(session) === 'step-followup';
}

/** A branch spawned by the mainline to produce one concrete teaching task. */
export function isTeachingBranchSession(
  session: Pick<StudySession, 'viewState'> | null | undefined,
): boolean {
  return sessionBranchKind(session) === 'teaching-task';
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
