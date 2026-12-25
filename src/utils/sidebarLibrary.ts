import type { CanvasDocument, StudySession } from '@/types/models';
import { isBranchSession } from './sessionBranches';

type Input = {
  docId: string;
  allSessions: CanvasDocument['sessions'];
  examPapers: CanvasDocument['examPapers'];
};

// Streaming replaces the active session every frame. Sidebar rows read only
// title and id, and only the first eight mainline sessions are displayed.
export function createSidebarLibrarySelector() {
  let previous: Input['allSessions'] | undefined;
  let rows: Pick<StudySession, 'id' | 'title'>[] = [];
  return ({ docId, allSessions, examPapers }: Input) => {
    if (allSessions !== previous) {
      previous = allSessions;
      const next: typeof rows = [];
      for (const session of allSessions ?? []) {
        if (isBranchSession(session)) continue;
        const row = rows[next.length];
        next.push(row?.id === session.id && row.title === session.title
          ? row : { id: session.id, title: session.title });
        if (next.length === 8) break;
      }
      if (next.length !== rows.length || next.some((row, i) => row !== rows[i])) rows = next;
    }
    return { docId, sessions: rows, examPapers };
  };
}
