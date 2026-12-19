import React, { useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { RotateCw, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { usePresence } from '@/utils/motion';

/**
 * Global retry bar: rendered in normal layout flow at the bottom of the main column,
 * so it never covers the composer. Hidden while a turn/speech is busy via disabled buttons.
 */
export const RetryBanner: React.FC = () => {
  const { retryPrompt,
    retryBusy,
    isRunning,
    conciergeRunning,
    isTtsSpeaking,
    retryLastAction,
    clearRetry, } = useAcademyStore(
    useShallow((s) => ({ retryPrompt: s.retryPrompt, retryBusy: s.retryBusy, isRunning: s.isRunning, conciergeRunning: s.conciergeRunning, isTtsSpeaking: s.isTtsSpeaking, retryLastAction: s.retryLastAction, clearRetry: s.clearRetry })),
  );
  const bannerPresence = usePresence(Boolean(retryPrompt), 160);
  const lastPromptRef = useRef(retryPrompt);
  if (retryPrompt) lastPromptRef.current = retryPrompt;
  const prompt = retryPrompt ?? lastPromptRef.current;

  if (!bannerPresence.mounted || !prompt) return null;
  const disabled = retryBusy || isRunning || conciergeRunning || isTtsSpeaking;

  return (
    <div data-state={bannerPresence.state} className="jj-collapse-banner no-print shrink-0 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)]">
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2.5 px-3 md:px-5 py-2"
    >
      <span
        className="min-w-0 flex-1 truncate text-xs font-medium"
        title={disabled ? '当前有任务进行中，完成后再试' : prompt.label}
      >
        重试：{prompt.label}
      </span>
      <button
        type="button"
        onClick={() => void retryLastAction()}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 shrink-0 px-3 py-1.5 rounded-full text-jj-11-5 font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 transition-opacity disabled:opacity-45 disabled:cursor-not-allowed"
      >
        <RotateCw className={`w-3.5 h-3.5 ${retryBusy ? 'animate-spin' : ''}`} />
        <span>{retryBusy ? '重试中…' : '重试'}</span>
      </button>
      <button
        type="button"
        onClick={clearRetry}
        disabled={retryBusy}
        className="p-1.5 rounded-full shrink-0 text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-40 disabled:cursor-not-allowed"
        title="关闭重试提示"
        aria-label="关闭重试提示"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
    </div>
  );
};
