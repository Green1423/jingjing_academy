import React from 'react';
import { ArrowRight, Check, CircleAlert, GitBranch, Loader2, Play } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { sessionTurnKey } from '@/store/documentHelpers';
import { effectiveTeachingBranchProduction, isBranchProducing } from '@/utils/sessionBranches';
import type { TeachingBranchLink } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';

/**
 * Mainline-only buttons rendered directly after the assistant message that
 * delegated each concrete teaching task to a branch session.
 */
export const TeachingBranchLinks: React.FC<{ links?: TeachingBranchLink[] }> = ({ links }) => {
  const sessions = useAcademyStore((state) => state.doc.sessions);
  const docId = useAcademyStore((state) => state.doc.id);
  const runningTurns = useAcademyStore((state) => state.runningTurns);
  const prefillTurnKey = useAcademyStore((state) => state.prefillChat?.job.turnKey);
  const enterTeachingBranch = useAcademyStore((state) => state.enterTeachingBranch);
  const startTeachingBranchInBackground = useAcademyStore(
    (state) => state.startTeachingBranchInBackground,
  );
  if (!links || links.length === 0) return null;

  return (
    <div
      data-testid="teaching-branch-links"
      role="group"
      aria-label="主线分派的支线教学任务"
      className="space-y-1.5 pt-0.5"
    >
      {links.map((link) => {
        const branch = (sessions ?? []).find((session) => session.id === link.sessionId);
        const running = isBranchProducing(branch, sessionTurnKey(docId, link.sessionId), runningTurns, prefillTurnKey);
        const production = running
          ? 'running'
          : branch?.viewState?.branchKind === 'teaching-task'
            ? effectiveTeachingBranchProduction(branch)
            : branch?.viewState?.branchProduction ?? 'queued';
        const statusLabel =
          production === 'running'
            ? '支线制作中…'
            : production === 'done'
              ? '支线已完成'
              : production === 'error'
                ? '支线制作中断'
                : '支线待制作';
        const statusTone =
          production === 'done'
            ? 'text-[var(--md-sys-color-mastery)]'
            : production === 'error'
              ? 'text-[var(--md-sys-color-error)]'
              : 'text-[var(--md-sys-color-primary)]';
        return (
          <div
            key={link.sessionId}
            data-testid="teaching-branch-link"
            data-branch-session-id={link.sessionId}
            data-branch-status={production}
            className="flex items-center gap-2.5 rounded-2xl border border-[var(--md-sys-color-tertiary)]/35 bg-[var(--md-sys-color-surface-container-low)] px-3 py-2.5"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]">
              <GitBranch className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-jj-12-5 font-semibold text-[var(--md-sys-color-on-surface)]">
                  <InlineMath text={link.title} />
                </span>
                <span
                  data-testid="teaching-branch-status"
                  className={`inline-flex shrink-0 items-center gap-1 text-jj-9-5 font-medium ${statusTone}`}
                >
                  {production === 'running' && (
                    <span
                      data-testid="teaching-branch-running-dot"
                      className="h-1.5 w-1.5 shrink-0 jj-live-pulse rounded-full bg-[var(--md-sys-color-mastery)]"
                      aria-hidden="true"
                    />
                  )}
                  {production === 'running' ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : production === 'done' ? (
                    <Check className="h-3 w-3" aria-hidden="true" />
                  ) : production === 'error' ? (
                    <CircleAlert className="h-3 w-3" aria-hidden="true" />
                  ) : null}
                  {statusLabel}
                </span>
              </div>
              <p
                className="line-clamp-2 text-jj-10-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]"
                title={link.task}
              >
                <InlineMath text={link.task} />
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {production === 'queued' && branch && (
                <button
                  type="button"
                  data-testid="teaching-branch-start-bg"
                  data-branch-session-id={link.sessionId}
                  onClick={() => startTeachingBranchInBackground(link.sessionId)}
                  aria-label={`后台制作：${link.title}`}
                  title="在后台并行启动该支线制作（无需跳转离开主线）"
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--md-sys-color-secondary-container)] px-2.5 py-1.5 text-jj-11 font-medium text-[var(--md-sys-color-on-secondary-container)] transition-colors hover:opacity-90"
                >
                  <Play className="h-3 w-3" aria-hidden="true" />
                  <span>后台制作</span>
                </button>
              )}
              <button
                type="button"
                data-testid="teaching-branch-enter"
                data-branch-session-id={link.sessionId}
                disabled={!branch}
                onClick={() => void enterTeachingBranch(link.sessionId)}
                aria-label={`进入此分支：${link.title}`}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--md-sys-color-primary-container)] px-3 py-1.5 text-jj-11 font-medium text-[var(--md-sys-color-on-primary-container)] transition-colors hover:bg-[var(--md-sys-color-primary)] hover:text-[var(--md-sys-color-on-primary)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span>进入此分支</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
