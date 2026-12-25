import { MathText } from '@/components/DeferredInlineMath';
import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { RotateCw, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { usePanelContent } from '@/utils/motion';

export const RetryBanner: React.FC = () => {
  const {
    retryPrompt,
    retryBusy,
    isRunning,
    conciergeRunning,
    isTtsSpeaking,
    retryLastAction,
    clearRetry,
  } = useAcademyStore(useShallow((s) => ({
    retryPrompt: s.retryPrompt,
    retryBusy: s.retryBusy,
    isRunning: s.isRunning,
    conciergeRunning: s.conciergeRunning,
    isTtsSpeaking: s.isTtsSpeaking,
    retryLastAction: s.retryLastAction,
    clearRetry: s.clearRetry,
  })));
  const { mounted, props, content: prompt } = usePanelContent(retryPrompt);

  if (!mounted || !prompt) return null;
  const disabled = retryBusy || isRunning || conciergeRunning || isTtsSpeaking;

  return (
    <div
      {...props}
      data-panel="top"
      className="jj-retry pointer-events-auto flex min-w-0 items-center gap-1.5 rounded-jj-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] py-1 pl-4 pr-1 text-[var(--md-sys-color-on-surface)]"
    >
      <span
        id="jj-retry-label"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="min-w-0 flex-1 line-clamp-2 wrap-anywhere text-sm font-medium"
        title={disabled ? '当前有任务进行中，完成后再试' : prompt.label}
      >
        <MathText text={prompt.label} />
      </span>
      <button
        type="button"
        aria-describedby="jj-retry-label"
        onClick={() => void retryLastAction(prompt.id)}
        disabled={disabled}
        className="jj-btn-sm jj-touch-button jj-state-layer inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--md-sys-color-primary)] px-2.5 text-xs font-semibold text-[var(--md-sys-color-on-primary)] disabled:opacity-45 disabled:cursor-not-allowed"
      >
        <RotateCw aria-hidden="true" className="size-3.5" />
        <span>重试</span>
      </button>
      <button
        type="button"
        onClick={clearRetry}
        disabled={retryBusy}
        className="jj-state-layer grid size-10 shrink-0 place-items-center rounded-full text-[var(--md-sys-color-on-surface-variant)] pointer-coarse:size-12 disabled:opacity-40 disabled:cursor-not-allowed"
        title="关闭重试提示"
        aria-label="关闭重试提示"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
};
