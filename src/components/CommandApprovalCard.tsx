import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { AlertTriangle, Check, Info, ShieldAlert, Terminal, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { ApprovalDecision, CommandRisk } from '@/types/models';
import { commandApprovalExpiresAt, isCommandApprovalExpired } from '@/utils/approvalExpiry';

interface CommandApprovalCardProps {
  /** `bubble` embeds the approval directly in Whale-chan's narration surface. */
  variant?: 'composer' | 'bubble';
}

const RISK_META: Record<
  CommandRisk,
  { label: string; badgeClass: string; borderClass: string }
> = {
  destructive: {
    label: '高危破坏性操作',
    badgeClass: 'bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-error)] border-[var(--md-sys-color-error)]/40',
    borderClass: 'border-[var(--md-sys-color-error)]/45',
  },
  'outside-or-network': {
    label: '越界或网络访问',
    badgeClass: 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] border-[var(--md-sys-color-tertiary)]/40',
    borderClass: 'border-[var(--md-sys-color-tertiary)]/45',
  },
  'workspace-mutation': {
    label: '工作区命令执行',
    badgeClass: 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/40',
    borderClass: 'border-[var(--md-sys-color-primary)]/45',
  },
  'safe-read-only': {
    label: '只读查询',
    badgeClass: 'bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] border-[var(--md-sys-color-mastery)]/40',
    borderClass: 'border-[var(--md-sys-color-mastery)]/40',
  },
};

/**
 * 命令审批窗口：默认保留给没有鲸鱼气泡的输入区作兜底；bubble 变体嵌在
 * 小鲸鱼讲稿气泡里，用户可直接批准本次或带原因拒绝。判定只基于命令字符串
 * （不是 OS 沙箱）；一次批准只对当前请求生效，回传失败时窗口保留可重试。
 */
export const CommandApprovalCard: React.FC<CommandApprovalCardProps> = ({
  variant = 'composer',
}) => {
  const { pendingApproval, respondCommandApproval, expireCommandApproval } = useAcademyStore(
    useShallow((s) => ({ pendingApproval: s.pendingApproval, respondCommandApproval: s.respondCommandApproval, expireCommandApproval: s.expireCommandApproval })),
  );
  const [rejectReason, setRejectReason] = useState('');
  const [responding, setResponding] = useState(false);
  const requestId = pendingApproval?.requestId;
  const expiresAt = pendingApproval ? commandApprovalExpiresAt(pendingApproval) : 0;
  const [, setCountdownTick] = useState(0);

  useEffect(() => {
    if (!requestId) return;
    const updateCountdown = () => setCountdownTick((tick) => tick + 1);
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [requestId, expiresAt]);
  const remainingSeconds = requestId
    ? Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))
    : 0;

  useEffect(() => {
    // A click already submitted before the deadline is authoritative: let the
    // backend accept/reject it. If that IPC fails transiently, responding flips
    // back to false and an already-past deadline dismisses on the next effect.
    if (!requestId || responding) return;
    const delay = Math.max(0, expiresAt - Date.now());
    const timer = window.setTimeout(() => expireCommandApproval(requestId), delay);
    return () => window.clearTimeout(timer);
  }, [requestId, expiresAt, responding, expireCommandApproval]);

  if (!pendingApproval || isCommandApprovalExpired(pendingApproval)) return null;

  const meta = RISK_META[pendingApproval.risk] ?? RISK_META['workspace-mutation'];
  const isBubble = variant === 'bubble';
  const decide = async (decision: ApprovalDecision) => {
    if (responding) return;
    setResponding(true);
    try {
      await respondCommandApproval(decision);
      if (decision.outcome === 'rejected') setRejectReason('');
    } finally {
      setResponding(false);
    }
  };

  return (
    <div
      data-testid="command-approval-window"
      data-variant={variant}
      data-request-id={pendingApproval.requestId}
      role="alertdialog"
      aria-label="批准执行小鲸鱼的命令"
      className={
        isBubble
          ? `w-full rounded-2xl border ${meta.borderClass} bg-[var(--md-sys-color-surface-container-low)]/95 p-3.5 shadow-xl space-y-2.5 text-xs`
          : `rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border ${meta.borderClass} p-3.5 shadow-2xl space-y-2.5 text-xs`
      }
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          {pendingApproval.risk === 'destructive' ? (
            <ShieldAlert className="w-4 h-4 text-[var(--md-sys-color-error)] shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-[var(--md-sys-color-tertiary)] shrink-0" />
          )}
          <span className="font-semibold text-jj-13 text-[var(--md-sys-color-on-surface)]">
            {isBubble ? '小鲸鱼申请执行命令' : '命令执行权限审批'}
          </span>
          <span className={`px-2 py-0.5 rounded-full text-jj-10-5 border ${meta.badgeClass}`}>
            {meta.label}
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
          <span data-testid="approval-countdown" aria-label={`距离超时约 ${remainingSeconds} 秒`} className="tabular-nums">
            {remainingSeconds > 0 ? `约 ${remainingSeconds} 秒后超时` : '即将超时'}
          </span>
          {pendingApproval.matchedRule?.trim() && (
            <>
              <span aria-hidden="true">·</span>
              <span>规则：{pendingApproval.matchedRule}</span>
            </>
          )}
        </div>
      </div>

      <p className="text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
        {pendingApproval.reason}
      </p>

      <div className={`${isBubble ? 'bg-[var(--md-sys-color-surface-container-lowest)]' : 'bg-[var(--md-sys-color-scrim)]/35'} rounded-xl border border-[var(--md-sys-color-outline-variant)] p-2.5 space-y-1`}>
        <div className="flex items-center gap-1.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
          <Terminal className="w-3 h-3 shrink-0" />
          <span className="truncate font-mono" title={pendingApproval.cwd}>
            {pendingApproval.cwd}
          </span>
        </div>
        <pre className="font-mono text-jj-12 text-[var(--md-sys-color-on-surface)] whitespace-pre-wrap break-all select-text max-h-72 overflow-auto">
          {pendingApproval.command}
        </pre>
      </div>

      <p className="flex items-start gap-1.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
        <Info className="w-3.5 h-3.5 shrink-0 mt-px opacity-80" />
        <span>
          仅对本次请求生效，超时自动收起。只读判定基于命令字符串，不代表安全隔离；批准后命令以当前用户权限执行。
        </span>
      </p>

      <div className="flex items-center gap-2 flex-wrap pt-0.5">
        <button
          type="button"
          data-testid="approval-allow-once"
          disabled={responding}
          onClick={() => void decide({ outcome: 'allowed-once' })}
          className="jj-btn-sm inline-flex items-center gap-1.5 px-3.5 rounded-full font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 disabled:opacity-50"
        >
          <Check className="w-3.5 h-3.5" />
          <span>{responding ? '正在提交…' : '允许本次执行'}</span>
        </button>

        <div className="flex items-center gap-1.5 ml-auto flex-1 sm:flex-initial justify-end min-w-[160px]">
          <input
            type="text"
            value={rejectReason}
            disabled={responding}
            onChange={(e) => setRejectReason(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                e.preventDefault();
                void decide({
                  outcome: 'rejected',
                  reason: rejectReason.trim() || null,
                });
              }
            }}
            placeholder="拒绝原因（可选）"
            aria-label="拒绝原因（可选）"
            data-testid="approval-reject-reason"
            className="w-28 sm:w-36 px-2.5 py-1.5 rounded-full text-jj-11 bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
          />
          <button
            type="button"
            data-testid="approval-reject"
            disabled={responding}
            onClick={() => {
              void decide({
                outcome: 'rejected',
                reason: rejectReason.trim() || null,
              });
            }}
            className="jj-btn-sm inline-flex items-center gap-1 px-3 rounded-full border border-[var(--md-sys-color-error)]/35 text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)] disabled:opacity-50 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>拒绝</span>
          </button>
        </div>
      </div>
    </div>
  );
};
