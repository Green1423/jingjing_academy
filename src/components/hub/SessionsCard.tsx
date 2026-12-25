import { Check, MessageSquare, Pencil, Trash2, X } from 'lucide-react';
import type { StudySession } from '@/types/models';
import { sessionPreview } from '@/utils/sessionPreview';
import { formatShortTime } from '@/utils/format';
import { stageBadge } from './helpers';
import { InlineMath } from '@/components/MathMarkdown';

interface SessionsCardProps {
  notebookId: string;
  sessions: StudySession[];
  runningTurns: Record<string, boolean>;
  renamingSessionId: string | null;
  sessionTitleDraft: string;
  onDraftChange: (value: string) => void;
  onStartRename: (session: StudySession) => void;
  onCancelRename: () => void;
  onCommitRename: (sessionId: string) => void;
  onOpenSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
}

/** "学习会话" card: session rows, inline rename, background-run badge, delete. */
export function SessionsCard({
  notebookId,
  sessions,
  runningTurns,
  renamingSessionId,
  sessionTitleDraft,
  onDraftChange,
  onStartRename,
  onCancelRename,
  onCommitRename,
  onOpenSession,
  onDeleteSession,
}: SessionsCardProps) {
  return (
    <div className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
          <h2 className="text-sm font-semibold">学习会话</h2>
          <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
            {sessions.length}
          </span>
        </div>
        <span className="text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
          由教务处派发
        </span>
      </div>

      {sessions.length === 0 ? (
        <div className="py-8 text-center text-xs text-[var(--md-sys-color-on-surface-variant)] space-y-1">
          <p>当前笔记本还没有学习会话</p>
          <p className="opacity-75">在下方「教务处」输入框布置讲解/转化任务，或点击左侧重点课程开启</p>
        </div>
      ) : (
        <div className="ui-stagger space-y-2 max-h-[420px] overflow-y-auto pr-0.5">
          {sessions.map((sess) => {
            const badge = stageBadge(sess.activeStage);
            const lastMsg = sessionPreview(sess.messages, badge?.label) || '暂无对话内容';
            const isBgRunning = Boolean(runningTurns[`session:${notebookId}:${sess.id}`]);
            return (
              <div
                key={sess.id}
                data-ctx-session-id={sess.id}
                onClick={() => onOpenSession(sess.id)}
                className="jj-deferred-item jj-card-lift group p-3 rounded-2xl bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] border border-transparent hover:border-[var(--md-sys-color-primary)]/35 cursor-pointer space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  {renamingSessionId === sess.id ? (
                    <form
                      onClick={(e) => e.stopPropagation()}
                      onSubmit={(e) => {
                        e.preventDefault();
                        onCommitRename(sess.id);
                      }}
                      className="flex-1 flex items-center gap-1 min-w-0"
                    >
                      <input
                        type="text"
                        value={sessionTitleDraft}
                        onChange={(e) => onDraftChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') onCancelRename();
                        }}
                        autoFocus
                        className="flex-1 min-w-0 px-2 py-0.5 rounded-lg text-jj-12-5 bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-primary)] outline-none"
                      />
                      <button
                        type="submit"
                        className="p-1 rounded-full text-[var(--md-sys-color-mastery)] hover:bg-[var(--md-sys-color-mastery-container)]"
                        title="保存"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={onCancelRename}
                        className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)]"
                        title="取消"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isBgRunning && (
                          <span
                            className="w-2 h-2 rounded-full bg-[var(--md-sys-color-mastery)] jj-live-pulse shrink-0"
                            title="正在后台运行中"
                          />
                        )}
                        <span className="text-jj-13 font-medium leading-snug line-clamp-1">
                          <InlineMath text={sess.title} />
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onStartRename(sess);
                          }}
                          className="p-1 rounded-full opacity-60 hover:opacity-100 hover:bg-[var(--md-sys-color-surface-container-highest)] transition"
                          title="修改会话名称"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSession(sess.id);
                          }}
                          className="p-1 rounded-full opacity-50 hover:opacity-100 hover:bg-[var(--md-sys-color-error-container)] hover:text-[var(--md-sys-color-error)] transition"
                          title="删除会话"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {lastMsg && (
                  <p className="text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] truncate leading-relaxed">
                    <InlineMath text={lastMsg} />
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {isBgRunning && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-mastery)] jj-live-pulse" />
                        <span>后台进行中</span>
                      </span>
                    )}
                    {badge ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium">
                        {badge.icon}
                        <span>已拉起 {badge.label}</span>
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container-low)]">
                        对话中
                      </span>
                    )}
                  </div>
                  <span className="tabular-nums">{formatShortTime(sess.updatedAt)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
