import { MathText } from '@/components/DeferredInlineMath';
import { usePanelContent } from '@/utils/motion';
import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Network,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { MathMarkdown } from '@/components/MathMarkdown';

/**
 * Live Swarm Subagent Collaboration Panel.
 * Renders whenever the coordinator invokes `swarm_dispatch` to run parallel workers.
 */
export const SwarmPanel: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { activeSwarm: current, dismissSwarm } = useAcademyStore(
    useShallow((s) => ({ activeSwarm: s.activeSwarm, dismissSwarm: s.dismissSwarm })),
  );
  const [expandedWorkerId, setExpandedWorkerId] = useState<string | null>(null);

  const panel = usePanelContent(current);
  const activeSwarm = panel.content;
  if (!panel.mounted || !activeSwarm) return null;

  const doneCount = activeSwarm.workers.filter((w) => w.status === 'done').length;
  const errCount = activeSwarm.workers.filter((w) => w.status === 'error').length;

  return (
    <div
      {...panel.props}
      data-panel="bottom"
      aria-label="Swarm 并行子代理"
      className={`rounded-2xl bg-[var(--md-sys-color-surface-container-low)]/95 border border-[var(--md-sys-color-primary)]/40 shadow-xl overflow-hidden ${
        compact ? 'text-jj-11-5' : 'text-xs'
      }`}
    >
      <div className="px-3.5 py-2.5 bg-[var(--md-sys-color-primary-container)]/35 border-b border-[var(--md-sys-color-outline-variant)]/60 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Network className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
          <div className="min-w-0">
            <div className="font-semibold text-[var(--md-sys-color-on-surface)] truncate flex items-center gap-1.5">
              <span>Swarm 并行子代理</span>
              <span className="px-1.5 py-0.5 rounded-full text-jj-10 font-mono bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-primary)]">
                {doneCount}/{activeSwarm.workers.length}
                {errCount > 0 ? ` · ${errCount} 失败` : ''}
              </span>
            </div>
            <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] truncate">
              {activeSwarm.goal}
            </div>
          </div>
        </div>
        {activeSwarm.finished && (
          <button
            type="button"
            onClick={dismissSwarm}
            className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0"
            title="收起 Swarm 面板"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[280px] overflow-y-auto">
        {activeSwarm.workers.map((w) => {
          const expanded = expandedWorkerId === w.id;
          return (
            <div
              key={w.id}
              className="rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/70 p-2.5 space-y-1.5 transition"
            >
              <button
                type="button"
                onClick={() => setExpandedWorkerId(expanded ? null : w.id)}
                className="w-full text-left flex items-center justify-between gap-1.5"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  {w.status === 'running' ? (
                    <Loader2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] animate-spin shrink-0" />
                  ) : w.status === 'error' ? (
                    <AlertCircle className="w-3.5 h-3.5 text-[var(--md-sys-color-error)] shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)] shrink-0" />
                  )}
                  <span className="font-semibold truncate">{w.role}</span>
                </div>
                <div className="flex items-center gap-1 text-jj-10 text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                  {w.elapsedMs > 0 && <span className="font-mono">{(w.elapsedMs / 1000).toFixed(1)}s</span>}
                  {w.output && (expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />)}
                </div>
              </button>
              <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] line-clamp-2">
                <MathText text={w.status === 'running' ? w.task : w.preview || w.task} />
              </div>
              {expanded && w.output && (
                <div className="pt-1.5 border-t border-[var(--md-sys-color-outline-variant)]/50 max-h-40 overflow-y-auto text-jj-11-5">
                  <MathMarkdown content={w.output} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
