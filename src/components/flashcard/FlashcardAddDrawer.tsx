import { Sparkles, X } from 'lucide-react';
import type { QuickAddFormState } from './useQuickAddCard';
import type { usePanelPresence } from '@/utils/motion';

interface FlashcardAddDrawerProps {
  presence: ReturnType<typeof usePanelPresence>['props'];
  form: QuickAddFormState;
  isRunning: boolean;
  onClose: () => void;
  onAddPlain: () => void;
  onAddWithAi: () => void;
}

/** Collapsible single-word quick-add drawer below the mode bar. */
export function FlashcardAddDrawer({
  presence,
  form,
  isRunning,
  onClose,
  onAddPlain,
  onAddWithAi,
}: FlashcardAddDrawerProps) {
  return (
    <div
      {...presence}
      data-panel="top"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          onClose();
        }
      }}
      className="max-h-[55dvh] shrink-0 overflow-y-auto overscroll-contain px-4 py-3 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/90"
    >
      <div className="max-w-2xl mx-auto space-y-2.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold">快速添加一个单词 / 术语（仅填词条即可，其余可选或交给 AI 自动补全）</span>
          <button
            type="button"
            aria-label="关闭快速添加"
            onClick={onClose}
            className="p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-lowest)]/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            value={form.newTerm}
            onChange={(e) => form.setNewTerm(e.target.value)}
            placeholder="单词 / 术语 *（必填，如 retrieval practice）"
            autoFocus
            className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
          />
          <input
            type="text"
            value={form.newMeaning}
            onChange={(e) => form.setNewMeaning(e.target.value)}
            placeholder="核心释义（可选，留空可由 AI 自动补全）"
            className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
          />
          <input
            type="text"
            value={form.newPhonetic}
            onChange={(e) => form.setNewPhonetic(e.target.value)}
            placeholder="音标（可选）"
            className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
          />
          <input
            type="text"
            value={form.newExample}
            onChange={(e) => form.setNewExample(e.target.value)}
            placeholder="例句（可选）"
            className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
          />
        </div>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={!form.newTerm.trim()}
            onClick={onAddPlain}
            className="jj-btn-sm px-3.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-40"
          >
            仅添加词条
          </button>
          <button
            type="button"
            disabled={!form.newTerm.trim() || isRunning}
            onClick={onAddWithAi}
            className="jj-btn-sm inline-flex items-center gap-1 px-4 rounded-full font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-40"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>添加并由 AI 自动补全配图/音标/释义</span>
          </button>
        </div>
      </div>
    </div>
  );
}
