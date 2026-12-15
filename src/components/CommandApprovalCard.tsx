import React, { useState } from 'react';
import { AlertTriangle, Check, ShieldAlert, ShieldCheck, Terminal, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { CommandRisk } from '@/types/models';

const RISK_META: Record<
  CommandRisk,
  { label: string; badgeClass: string; borderClass: string }
> = {
  destructive: {
    label: '高危破坏性操作',
    badgeClass: 'bg-red-500/20 text-red-300 border-red-500/40',
    borderClass: 'border-red-500/45',
  },
  'outside-or-network': {
    label: '越界或网络访问',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    borderClass: 'border-amber-500/45',
  },
  'workspace-mutation': {
    label: '工作区命令执行',
    badgeClass: 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/40',
    borderClass: 'border-[var(--md-sys-color-primary)]/45',
  },
  'safe-read-only': {
    label: '只读查询',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    borderClass: 'border-emerald-500/40',
  },
};

/**
 * DSH-style interactive command approval banner (`dsh-user-approval` semantics).
 * Shown above the composer whenever the permission interceptor halts a local shell command.
 */
export const CommandApprovalCard: React.FC = () => {
  const { pendingApproval, respondCommandApproval } = useAcademyStore();
  const [rejectReason, setRejectReason] = useState('');

  if (!pendingApproval) return null;

  const meta = RISK_META[pendingApproval.risk] ?? RISK_META['workspace-mutation'];
  const allowSessionAllowed = pendingApproval.risk !== 'destructive';

  return (
    <div
      className={`rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border ${meta.borderClass} p-3.5 shadow-2xl space-y-2.5 text-xs`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          {pendingApproval.risk === 'destructive' ? (
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          )}
          <span className="font-semibold text-[13px] text-[var(--md-sys-color-on-surface)]">
            命令执行权限审批
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[10.5px] border ${meta.badgeClass}`}>
            {meta.label}
          </span>
        </div>
        <span className="font-mono text-[10.5px] text-[var(--md-sys-color-on-surface-variant)]">
          规则：{pendingApproval.matchedRule}
        </span>
      </div>

      <p className="text-[11.5px] text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
        {pendingApproval.reason}
      </p>

      <div className="rounded-xl bg-black/35 border border-white/10 p-2.5 space-y-1">
        <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--md-sys-color-on-surface-variant)]">
          <Terminal className="w-3 h-3 shrink-0" />
          <span className="truncate font-mono" title={pendingApproval.cwd}>
            {pendingApproval.cwd}
          </span>
        </div>
        <pre className="font-mono text-[12px] text-[var(--md-sys-color-on-surface)] whitespace-pre-wrap break-all select-text">
          {pendingApproval.command}
        </pre>
      </div>

      <div className="flex items-center gap-2 flex-wrap pt-0.5">
        <button
          type="button"
          onClick={() => void respondCommandApproval({ outcome: 'allowed-once' })}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
        >
          <Check className="w-3.5 h-3.5" />
          <span>允许本次执行</span>
        </button>

        {allowSessionAllowed && pendingApproval.prefixKey && (
          <button
            type="button"
            onClick={() => void respondCommandApproval({ outcome: 'allowed-session' })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90"
            title={`本会话自动放行前缀为 ${pendingApproval.prefixKey} 的非破坏性命令`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>本会话记住 `{pendingApproval.prefixKey}`</span>
          </button>
        )}

        <div className="flex items-center gap-1.5 ml-auto flex-1 sm:flex-initial justify-end min-w-[160px]">
          <input
            type="text"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="拒绝原因（可选）"
            className="w-28 sm:w-36 px-2.5 py-1.5 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
          />
          <button
            type="button"
            onClick={() => {
              const r = rejectReason.trim();
              setRejectReason('');
              void respondCommandApproval({
                outcome: 'rejected',
                reason: r || null,
              });
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-red-500/35 text-red-300 hover:bg-red-500/15 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>拒绝</span>
          </button>
        </div>
      </div>
    </div>
  );
};
