import type { FormEvent } from 'react';
import { Loader2, Send, X } from 'lucide-react';
import type { AcademyStore } from '@/store/useAcademyStore';

interface TextAskPopoverProps {
  pendingTextAsk: NonNullable<AcademyStore['pendingTextAsk']>;
  question: string;
  submitting: boolean;
  onQuestionChange: (question: string) => void;
  onSubmit: (e: FormEvent) => Promise<void>;
  onClose: () => void;
}

export function TextAskPopover({
  pendingTextAsk,
  question,
  submitting,
  onQuestionChange,
  onSubmit,
  onClose,
}: TextAskPopoverProps) {
  return (
    <form
      onSubmit={(e) => void onSubmit(e)}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      style={{ left: pendingTextAsk.screenX, top: pendingTextAsk.screenY }}
      className="no-print ui-motion-pop fixed z-[95] w-[min(350px,calc(100vw-24px))] rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-primary)]/45 shadow-2xl overflow-hidden"
    >
      <div className="px-3.5 py-2.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <img src="/sprites/curious.webp" alt="whale" className="w-5 h-5 object-contain" />
          <span className="text-xs font-semibold">针对选中文字提问 · 发送到当前会话</span>
        </div>
        <button
          type="button"
          aria-label="关闭选中文字提问"
          onClick={onClose}
          className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="p-3 space-y-2.5">
        <div className="px-2.5 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container)] text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] max-h-[84px] overflow-y-auto">
          “{pendingTextAsk.selectedText}”
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            autoFocus
            value={question}
            onChange={(e) => onQuestionChange(e.target.value)}
            placeholder="输入你对这段文字的疑问..."
            className="min-w-0 flex-1 px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
          />
          <button
            type="submit"
            disabled={!question.trim() || submitting}
            className="p-2 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-45"
            title="发送提问"
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
        <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
          主讲台当前 Step 会进入追问分支；普通会话发到主对话；主页默认发到教务处。
        </p>
      </div>
    </form>
  );
}
