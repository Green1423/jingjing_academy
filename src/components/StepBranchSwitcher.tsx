import { MathText } from '@/components/DeferredInlineMath';
import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { GitBranch, Plus } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { sessionTurnKey } from '@/store/documentHelpers';
import { classroomSessionIdOf, isStepBranchSession, stepBranchesFor } from '@/utils/sessionBranches';

/**
 * Step-mode drawer header: only follow-up forks are listed. Each fork owns a
 * hidden session with its own stage/document snapshot and conversation; the
 * mainline session is never edited by these chat turns.
 */
export const StepBranchSwitcher: React.FC = () => {
  const { sessions,
    docId,
    activeSessionId,
    activeStepIndex,
    isRunning,
    isThinking,
    createStepBranch,
    switchStepBranch,
    runningTurns, } = useAcademyStore(
    useShallow((s) => ({ sessions: s.doc.sessions, docId: s.doc.id, activeSessionId: s.activeSessionId, activeStepIndex: s.activeStepIndex, isRunning: s.isRunning, isThinking: s.isThinking, createStepBranch: s.createStepBranch, switchStepBranch: s.switchStepBranch, runningTurns: s.runningTurns })),
  );
  const activeSession = (sessions ?? []).find((session) => session.id === activeSessionId);
  if (!activeSession) return null;
  // Mainline and delegated teaching-task lessons are both real classrooms;
  // follow-ups opened from either one are listed and can be added here.
  const parentId = classroomSessionIdOf(activeSession);
  if (!parentId) return null;
  const branchParentStep =
    isStepBranchSession(activeSession)
      ? activeSession.viewState?.branchParentStepIndex ?? activeStepIndex
      : activeStepIndex;
  const branches = stepBranchesFor({ sessions }, parentId, branchParentStep);
  const activeBranchId = isStepBranchSession(activeSession) ? activeSession.id : null;
  const busy = isRunning || isThinking;

  return (
    <div
      className="px-3.5 py-2 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]/60 space-y-1.5"
      data-testid="step-branch-switcher"
    >
      <div className="flex items-center justify-between gap-2 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
        <span className="inline-flex items-center gap-1">
          <GitBranch className="w-3 h-3" />
          Step {Math.max(1, activeStepIndex)} · 追问分支
        </span>
        <span className="opacity-80">画布与对话互相隔离</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {branches.map((branch, index) => {
          const isActive = branch.id === activeBranchId;
          const isBranchRunning = Boolean(runningTurns[sessionTurnKey(docId, branch.id)]);
          return (
            <button
              key={branch.id}
              type="button"
              disabled={busy && !isActive}
              onClick={() => void switchStepBranch(branch.id)}
              title={
                isBranchRunning
                  ? `${isActive ? '当前追问分支' : `切换到 ${branch.title}`} · 正在运行`
                  : isActive
                    ? '当前追问分支'
                    : `切换到 ${branch.title}`
              }
              data-testid={`step-branch-chip-${index + 1}`}
              className={`max-w-full truncate px-2.5 py-1 rounded-full text-jj-10-5 border transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                isActive
                  ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] border-[var(--md-sys-color-tertiary)]/50 font-medium'
                  : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-highest)]'
              }`}
            >
              {isBranchRunning && (
                <span
                  data-testid={`step-branch-running-dot-${index + 1}`}
                  className="mr-1.5 inline-block h-1.5 w-1.5 shrink-0 jj-live-pulse rounded-full bg-[var(--md-sys-color-mastery)] align-middle"
                  aria-label="正在运行"
                />
              )}
              <MathText text={branch.title} />
            </button>
          );
        })}
        <button
          type="button"
          disabled={busy}
          onClick={() => void createStepBranch()}
          data-testid="step-branch-new"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-10-5 border border-dashed border-[var(--md-sys-color-primary)]/55 text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]/50 disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Plus className="w-3 h-3" />
          <span>新分支</span>
        </button>
      </div>
    </div>
  );
};
