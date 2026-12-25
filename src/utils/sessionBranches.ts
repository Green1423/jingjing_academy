import type { CanvasDocument, SessionStageData, StudySession } from '@/types/models';

/** Immediate parent of either a teaching task or a Step follow-up. */
export function sessionBranchParentId(
  session: Pick<StudySession, 'viewState'> | null | undefined,
): string | null {
  const parent = session?.viewState?.branchParentSessionId;
  return typeof parent === 'string' && parent.length > 0 ? parent : null;
}

/** Include every descendant once, even in unordered legacy session lists. */
export function sessionSubtreeIds(
  sessions: readonly Pick<StudySession, 'id' | 'viewState'>[],
  root: string,
): Set<string> {
  const children = new Map<string, string[]>();
  for (const session of sessions) {
    const parent = sessionBranchParentId(session);
    if (!parent) continue;
    const ids = children.get(parent) ?? [];
    ids.push(session.id);
    children.set(parent, ids);
  }
  const ids = new Set([root]);
  // Set iteration visits newly added children and terminates on cycles.
  for (const id of ids) {
    for (const child of children.get(id) ?? []) ids.add(child);
  }
  return ids;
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

/** The last viewed Step stays bookmarked after exit, but chat then belongs to the classroom. */
export function stepChatIndex(
  view: { stepMode: boolean; activeStepIndex: number },
  hall = false,
): number {
  return !hall && view.stepMode && view.activeStepIndex > 0 ? view.activeStepIndex : 0;
}

/**
 * Step mode is a follow-up surface, not a second copy of the classroom chat.
 * Both mainline and delegated teaching-task lessons are classrooms; until a
 * Step follow-up fork is actually active, their lesson transcript must not be
 * rendered in the Step drawer/inline chat. (A teaching-task outside Step mode
 * remains a normal classroom conversation.)
 */
export function stepFollowupSurfaceIsEmpty(
  session: Pick<StudySession, 'viewState'> | null | undefined,
  inStepMode: boolean,
): boolean {
  return inStepMode && !isStepBranchSession(session);
}

/** Whether a teaching branch has produced any real, readable learning artifact. */
export function hasProducedTeachingWork(
  stageData: Pick<
    SessionStageData,
    | 'cards'
    | 'edges'
    | 'inkStrokes'
    | 'steps'
    | 'mindmap'
    | 'mathBoard'
    | 'slideDeck'
    | 'flashcardDeck'
    | 'notes'
    | 'stageFiles'
  > | null | undefined,
): boolean {
  if (!stageData) return false;
  if (
    (stageData.cards?.length ?? 0) > 0 ||
    (stageData.edges?.length ?? 0) > 0 ||
    (stageData.inkStrokes?.length ?? 0) > 0 ||
    (stageData.steps?.length ?? 0) > 0 ||
    (stageData.notes?.length ?? 0) > 0
  ) {
    return true;
  }
  const root = stageData.mindmap?.root;
  if (
    root &&
    (root.children.length > 0 ||
      Boolean(root.imageUrl) ||
      Boolean(root.note && root.note !== '核心主题根节点'))
  ) {
    return true;
  }
  if ((stageData.mathBoard?.objects?.length ?? 0) > 0) return true;
  if ((stageData.flashcardDeck?.cards?.length ?? 0) > 0) return true;
  if (
    stageData.slideDeck?.frames?.some((frame) =>
      frame.blocks.some(
        (block) =>
          block.content.kind !== 'text' ||
          !block.content.markdown.includes('等待 AI 分步生成本页内容'),
      ),
    )
  ) {
    return true;
  }
  return (stageData.stageFiles ?? []).some(
    (file) =>
      (file.cards?.length ?? 0) > 0 ||
      (file.steps?.length ?? 0) > 0 ||
      Boolean(file.mindmap?.root?.children?.length) ||
      Boolean(file.mathBoard?.objects?.length) ||
      Boolean(file.flashcardDeck?.cards?.length) ||
      Boolean(file.slideDeck?.frames?.length),
  );
}

/** Display only. A hidden branch lights its ancestors in the session lists
 * without reserving a foreground turn on any of them. */
export function runningIndicatorKeys(
  sessions: readonly Pick<StudySession, 'id' | 'viewState'>[],
  notebookId: string,
  runningTurns: Readonly<Record<string, boolean>>,
  prefillTurnKey?: string,
): ReadonlySet<string> {
  const keys = new Set(Object.keys(runningTurns).filter(key => runningTurns[key]));
  if (prefillTurnKey) keys.add(prefillTurnKey);
  const prefix = `session:${notebookId}:`;
  // Follow just the live paths. Set iteration also visits added parents once,
  // even for unordered sessions, shared ancestors or malformed legacy cycles.
  for (const key of keys) {
    if (!key.startsWith(prefix)) continue;
    const id = key.slice(prefix.length);
    const parent = sessionBranchParentId(sessions.find(session => session.id === id));
    if (parent) keys.add(prefix + parent);
  }
  return keys;
}

/** A live prefill has a crash-safe partial reply, but still owns an active job.
 * Keep it out of runningTurns so Next can join it and chat stays available. */
export function isBranchProducing(
  session: Pick<StudySession, 'viewState'> | undefined,
  turnKey: string,
  runningTurns: Record<string, boolean>,
  prefillTurnKey?: string,
) {
  return Boolean(runningTurns[turnKey]) ||
    (turnKey === prefillTurnKey && isTeachingBranchSession(session));
}

/**
 * Real status shown for a teaching branch, reconciled with what the branch
 * actually did. The persisted flag alone can be stale: a first production run
 * can fail after writing a complete lesson, then later learner/automatic
 * continuations succeed without updating that old flag. Conversely a branch
 * marked done whose latest assistant turn ended with a warning/error must not
 * keep claiming completion. `running` is handled by isBranchProducing in UI;
 * a persisted `running` with no live turn is an interrupted run and heals here.
 */
export function effectiveTeachingBranchProduction(
  session: Pick<StudySession, 'messages' | 'stageData' | 'viewState'> | null | undefined,
): 'queued' | 'running' | 'done' | 'error' {
  const stored = session?.viewState?.branchProduction;
  if (!session) return 'queued';
  if (!stored) return 'queued';
  if (stored === 'queued') return 'queued';
  const replies = (session.messages ?? []).filter((message) => message.role === 'assistant');
  const last = replies[replies.length - 1];
  if (!last) return stored === 'running' ? 'error' : stored;
  const latestFailed =
    Boolean(last.isError) || (last.text ?? '').trimStart().startsWith('⚠️');
  if (latestFailed) return 'error';
  const hasWork = hasProducedTeachingWork(session.stageData);
  // A later successful turn with real deliverables repaired an earlier
  // failure/interruption. A partial first attempt with no artifact stays error.
  if ((stored === 'error' || stored === 'running') && hasWork) return 'done';
  if (stored === 'running') return 'error';
  return stored;
}

/**
 * The classroom owning the current Step conversation. A Step follow-up
 * returns its immediate owner (mainline or delegated teaching-task lesson);
 * a classroom itself returns its own id so it can own several follow-ups.
 */
export function classroomSessionIdOf(
  session: Pick<StudySession, 'id' | 'viewState'> | null | undefined,
): string | null {
  if (!session) return null;
  return isStepBranchSession(session) ? (sessionBranchParentId(session) ?? session.id) : session.id;
}

/** All follow-up forks anchored to one classroom Step, in creation order. */
export function stepBranchesFor(
  doc: Pick<CanvasDocument, 'sessions'>,
  parentSessionId: string | null,
  stepIndex: number | null,
): StudySession[] {
  if (!parentSessionId || !stepIndex) return [];
  return (doc.sessions ?? []).filter(
    (session) =>
      isStepBranchSession(session) &&
      sessionBranchParentId(session) === parentSessionId &&
      session.viewState?.branchParentStepIndex === stepIndex,
  );
}

/**
 * A Step follow-up drawer owns only messages authored in that follow-up turn.
 * Those items (user bubble, streamed assistant and its persisted replacement)
 * are explicitly stamped `Step N.1` by sendPrompt. Inherited mainline messages
 * are unlabelled, and legacy forks may have copied them with fresh ids, so an
 * id-diff against the parent is NOT sufficient. Whitelist the ownership stamp
 * instead and drop everything else from the display projection. The private
 * forked model history and the parent transcript are never modified.
 */
export function withoutInheritedStepBranchMessages<
  T extends { id: string; branchLabel?: string | null },
>(
  branch: Pick<StudySession, 'viewState'> | null | undefined,
  items: readonly T[],
  _parentMessages?: readonly { id: string }[] | null,
): readonly T[] {
  if (!isStepBranchSession(branch)) return items;
  const visible = items.filter(
    (item) => typeof item.branchLabel === 'string' && /^Step \d+\.1$/.test(item.branchLabel.trim()),
  );
  return visible.length === items.length ? items : visible;
}
