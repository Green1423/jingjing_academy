import { getActiveStage } from '@/utils/stepFlow';
import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Database, Gauge } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { EFFORT_FULL_LABELS } from '@/components/ReasoningEffortSlider';
import { formatTokens } from '@/utils/format';

/**
 * Slim bottom telemetry status strip faithfully reproducing `dsh` telemetry bar:
 * `1 轮 1 步 · 165 tok/s | 12.6K tok · 缓存命中 86% | ◔ 1% | DeepSeek-V4.1-Flash Max | 100%`
 */
export const TelemetryBar: React.FC = () => {
  const { telemetry, zoomPct, models } = useAcademyStore(
    useShallow((s) => {
      const stage = s.viewMode === 'session' && !s.mainlineHallOpen
        ? getActiveStage(s.doc, s.activeSessionId)
        : 'none';
      return { telemetry: s.telemetry, zoomPct: stage === 'canvas' || stage === 'mindmap' ? s.zoomPct : null, models: s.models };
    }),
  );
  const modelName =
    models.find((m) => m.provider === telemetry.provider && m.id === telemetry.model)?.name ??
    telemetry.model;
  const effortLabel =
    EFFORT_FULL_LABELS[telemetry.reasoningEffort] ??
    telemetry.reasoningEffort.charAt(0).toUpperCase() + telemetry.reasoningEffort.slice(1);

  const pct = Math.max(0, Math.min(100, telemetry.contextUsagePct));
  const r = 5.5;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - pct / 100);

  return (
    <footer data-testid="telemetry-bar" className="jj-telemetry-bar no-print hidden md:flex h-7 px-3.5 items-center justify-between text-jj-11 tabular-nums bg-[var(--md-sys-color-surface-container-lowest)] text-[var(--md-sys-color-on-surface-variant)] border-t border-[var(--md-sys-color-outline-variant)] shrink-0 select-none">
      <div className="flex items-center gap-4 overflow-x-auto no-scrollbar whitespace-nowrap">
        <span className="inline-flex items-center gap-1.5">
          <Gauge className="w-3.5 h-3.5 opacity-80" />
          <span>
            {telemetry.turnCount} 轮 {telemetry.stepCount} 步 ·{' '}
            {Math.round(telemetry.tokensPerSec)} tok/s
          </span>
        </span>

        <span className="inline-flex items-center gap-1.5">
          <Database className="w-3.5 h-3.5 opacity-80" />
          <span>
            {formatTokens(telemetry.totalTokens)} tok · 缓存命中{' '}
            {Math.round(telemetry.cacheHitPct)}%
          </span>
        </span>

        <span className="inline-flex items-center gap-1.5" title="上下文窗口使用占比">
          <svg className="w-3.5 h-3.5 -rotate-90" viewBox="0 0 16 16">
            <circle
              cx="8"
              cy="8"
              r={r}
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.22"
              strokeWidth="2"
            />
            <circle
              cx="8"
              cy="8"
              r={r}
              fill="none"
              stroke="var(--md-sys-color-primary)"
              strokeWidth="2"
              strokeDasharray={circ}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
            />
          </svg>
          <span>{pct < 1 && pct > 0 ? '<1%' : `${Math.round(pct)}%`}</span>
        </span>
      </div>

      <div className="hidden sm:flex items-center gap-3 whitespace-nowrap">
        <span>
          <span className="text-[var(--md-sys-color-on-surface)]/85">{modelName}</span>{' '}
          <span className="opacity-70">{effortLabel}</span>
        </span>
        {zoomPct !== null && (
          <>
            <span className="opacity-35">|</span>
            <span aria-label="视图缩放">{zoomPct}%</span>
          </>
        )}
      </div>
    </footer>
  );
};
