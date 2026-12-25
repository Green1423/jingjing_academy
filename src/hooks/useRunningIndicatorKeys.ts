import { useShallow } from 'zustand/react/shallow';
import { useAcademyStore } from '@/store/useAcademyStore';
import { runningIndicatorKeys } from '@/utils/sessionBranches';

// Keep the same Set while only message text or prefill progress changes.
export function useRunningIndicatorKeys() {
  return useAcademyStore(useShallow(s =>
    runningIndicatorKeys(s.doc.sessions, s.doc.id, s.runningTurns, s.prefillChat?.job.turnKey),
  ));
}
