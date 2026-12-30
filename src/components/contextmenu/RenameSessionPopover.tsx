import type { Dispatch, SetStateAction } from 'react';
import { X } from 'lucide-react';
import type { RenamingSessionState } from './types';

interface RenameSessionPopoverProps {
  session: RenamingSessionState;
  setSession: Dispatch<SetStateAction<RenamingSessionState | null>>;
  onRename: (sessionId: string, newTitle: string) => void;
  heading?: string;
  inputLabel?: string;
}

export function RenameSessionPopover({
  session,
  setSession,
  onRename,
  heading = '重命名学习会话',
  inputLabel = '学习会话名称',
}: RenameSessionPopoverProps) {
  return (
    <form
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        e.stopPropagation();
        setSession(null);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (session.draft.trim()) {
          onRename(session.id, session.draft);
        }
        setSession(null);
      }}
      style={{ left: session.x, top: session.y }}
      className="no-print ui-motion-pop fixed z-[95] w-[280px] max-w-[calc(100vw-1.5rem)] p-3 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-primary)]/45 shadow-2xl space-y-2.5"
    >
      <div className="flex items-center justify-between text-xs font-semibold">
        <span>{heading}</span>
        <button
          type="button"
          aria-label="关闭重命名"
          onClick={() => setSession(null)}
          className="p-0.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-lowest)]/10"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <input
        type="text"
        aria-label={inputLabel}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        value={session.draft}
        onChange={(e) =>
          setSession((prev) => (prev ? { ...prev, draft: e.target.value } : null))
        }
        className="w-full px-3 py-1.5 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
      />
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={() => setSession(null)}
          className="jj-btn-sm px-3 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)]"
        >
          取消
        </button>
        <button
          type="submit"
          disabled={!session.draft.trim()}
          className="jj-btn-sm px-3.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-45"
        >
          保存
        </button>
      </div>
    </form>
  );
}
