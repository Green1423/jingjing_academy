import { MathText } from '@/components/DeferredInlineMath';
import { createPortal } from 'react-dom';
import { AlarmClock, CircleAlert, Play, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { usePanelContent } from '@/utils/motion';
import { isFailureToast } from '@/utils/retry';
import { RetryBanner } from './RetryBanner';

export function NotificationHost() {
  const message = useAcademyStore((s) => s.toastMessage);
  const dueSchedule = useAcademyStore(s => s.dueSchedule);
  const dismissDueSchedule = useAcademyStore(s => s.dismissDueSchedule);
  const triggerStudyScheduleNow = useAcademyStore(s => s.triggerStudyScheduleNow);
  const toast = usePanelContent(message || null);
  const failed = isFailureToast(toast.content);
  const card = toast.mounted && toast.content && (
    <div
      {...toast.props}
      data-panel="top"
      className={`jj-toast pointer-events-auto mx-auto flex w-fit max-w-full items-start gap-2 rounded-jj-lg px-4 py-2.5 text-sm ${
        failed
          ? 'bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)]'
          : 'bg-[var(--md-sys-color-inverse-surface)] text-[var(--md-sys-color-inverse-on-surface)]'
      }`}
    >
      {failed && <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
      <span className="jj-toast-message min-w-0 line-clamp-3 wrap-anywhere" title={toast.content}>
        <MathText text={toast.content} />
      </span>
    </div>
  );

  // Keep the controls stationary when the shorter-lived message expires.
  return createPortal(
    <div className="jj-toast-host no-print fixed z-[45] pointer-events-none flex flex-col">
      <RetryBanner />
      <div role="alert" aria-atomic="true">{failed && card}</div>
      <div role="status" aria-live="polite" aria-atomic="true">{!failed && card}</div>
      {dueSchedule && (
        <div className="jj-reminder no-print pointer-events-auto mx-auto w-full max-w-sm p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-tertiary)]/55 shadow-2xl space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="w-7 h-7 rounded-xl bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] flex items-center justify-center shrink-0">
                <AlarmClock className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">定时抽查到点啦！</div>
                <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] truncate">
                  <MathText text={dueSchedule.title} />
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissDueSchedule}
              className="jj-btn-sm jj-btn-icon p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-highest)] transition-colors"
              title="15 分钟后再提醒"
              aria-label="15 分钟后再提醒"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={dismissDueSchedule}
              className="jj-btn-sm px-3 rounded-full text-jj-11 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
            >
              稍后提醒
            </button>
            <button
              type="button"
              onClick={() => void triggerStudyScheduleNow(dueSchedule.id)}
              className="jj-btn-sm inline-flex items-center gap-1 px-3.5 rounded-full text-jj-11 font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
            >
              <Play className="w-3 h-3" />
              <span>立即抽查</span>
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
