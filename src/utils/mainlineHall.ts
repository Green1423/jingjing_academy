import type { CanvasDocument, ExamPaper, StudySession } from '@/types/models';
import {
  collectSessionArtifacts,
  type SessionArtifactDescriptor,
} from '@/utils/sessionArtifacts';
import {
  effectiveTeachingBranchProduction,
  hasProducedTeachingWork,
  sessionBranchKind,
  sessionBranchParentId,
} from '@/utils/sessionBranches';
export { mainlineHasBranches as isMainlineWithBranches } from '@/utils/mainlineBranchPolicy';

/** Direct children (teaching tasks and Step follow-ups) of one mainline session, in creation order. */
export function branchesForMainline(
  doc: Pick<CanvasDocument, 'sessions'>,
  mainlineId: string | null | undefined,
): StudySession[] {
  if (!mainlineId) return [];
  return (doc.sessions ?? []).filter((session) => sessionBranchParentId(session) === mainlineId);
}

export interface HallFile extends SessionArtifactDescriptor {
  /** Session that owns the actual bytes/file; clicking opens this owner first. */
  ownerSessionId: string;
  ownerTitle: string;
  fromBranch: boolean;
}

/**
 * All real files in the mainline hall. Mainline files come first, followed by
 * files created inside branches. A legacy Step fork inherits copies of its
 * parent's file ids; deduplicating by real file id keeps one entry for those
 * inherited snapshots while still surfacing genuinely new branch files.
 */
export function collectHallFiles(
  mainline: StudySession,
  branches: StudySession[],
  examPapers?: ExamPaper[] | null,
): HallFile[] {
  const seen = new Set<string>();
  // Legacy Step forks inherit the parent's registered files. Remember those
  // ids from the raw registry too, so an inherited snapshot can never appear
  // as a branch-owned file merely because the mainline currently displays a
  // different stage or a blank file is hidden by the artifact derivation.
  const mainStageData = mainline.stageData;
  const inheritedStageIds = new Set<string>([
    ...Object.values(mainStageData?.stageFileActiveIds ?? {}).filter((value): value is string => Boolean(value)),
    ...(mainStageData?.stageFiles ?? []).map((file) => file.id),
  ]);
  const inheritedNoteIds = new Set((mainStageData?.notes ?? []).map((note) => note.id));
  const inheritedPaperIds = new Set(
    (examPapers ?? []).filter((paper) => paper.sourceSessionId === mainline.id).map((paper) => paper.id),
  );
  const files: HallFile[] = [];
  const owners: Array<{ session: StudySession; fromBranch: boolean }> = [
    { session: mainline, fromBranch: false },
    ...branches.map((session) => ({ session, fromBranch: true })),
  ];
  for (const { session, fromBranch } of owners) {
    // A delegated teaching branch is born with the target stage's blank
    // template and keeps it while queued. Never publish that placeholder as a
    // file, but also never hide real work from an interrupted/partial branch:
    // a stale error flag must not make produced artifacts disappear.
    if (
      fromBranch &&
      sessionBranchKind(session) === 'teaching-task' &&
      effectiveTeachingBranchProduction(session) !== 'done' &&
      !hasProducedTeachingWork(session.stageData)
    ) {
      continue;
    }
    for (const file of collectSessionArtifacts(session, examPapers)) {
      if (
        fromBranch &&
        ((file.stage && file.fileId && inheritedStageIds.has(file.fileId)) ||
          (file.kind === 'note' && file.noteId && inheritedNoteIds.has(file.noteId)) ||
          (file.kind === 'exam' && file.paperId && inheritedPaperIds.has(file.paperId)))
      ) {
        continue;
      }
      const identity =
        file.kind === 'exam'
          ? `exam:${file.paperId ?? file.key}`
          : file.kind === 'note'
            ? `note:${file.noteId ?? file.key}`
            : `stage:${file.fileId ?? `${session.id}:${file.key}`}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      files.push({
        ...file,
        ownerSessionId: session.id,
        ownerTitle: session.viewState?.branchTitle?.trim() || session.title,
        fromBranch,
      });
    }
  }
  return files;
}
