import { createPortal } from 'react-dom';
import { CircleAlert } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { usePanelContent } from '@/utils/motion';
import { RetryBanner } from './RetryBanner';

// showToast carries plain text. A pending retry may belong to an earlier
// operation, so it must not turn a later success message into an alert.
const failureText = /失败|错误|出错|无法|超时|异常|不支持|未完成|未能|不可用|可点「重试」|\b(?:error|failed|failure|timeout)\b/i;

export function NotificationHost() {
  const message = useAcademyStore((s) => s.toastMessage);
  const toast = usePanelContent(message || null);
  const failed = Boolean(toast.content && failureText.test(toast.content));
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
        {toast.content}
      </span>
    </div>
  );

  // Keep the controls stationary when the shorter-lived message expires.
  return createPortal(
    <div className="jj-toast-host no-print fixed z-[110] pointer-events-none flex flex-col">
      <RetryBanner />
      <div role="alert" aria-atomic="true">{failed && card}</div>
      <div role="status" aria-live="polite" aria-atomic="true">{!failed && card}</div>
    </div>,
    document.body,
  );
}
