import { Layers, Sparkles } from 'lucide-react';

interface FlashcardEmptyStateProps {
  newTerm: string;
  isRunning: boolean;
  onNewTermChange: (value: string) => void;
  onAddSingleWordWithAi: () => void;
  onGenerateDeck: () => void;
}

/** Empty flashcard stage: single-word quick add plus the AI deck generation entry. */
export function FlashcardEmptyState({
  newTerm,
  isRunning,
  onNewTermChange,
  onAddSingleWordWithAi,
  onGenerateDeck,
}: FlashcardEmptyStateProps) {
  return (
    <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-4 bg-[var(--md-sys-color-surface)]">
      <div className="w-14 h-14 rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-primary)] flex items-center justify-center shadow-lg">
        <Layers className="w-7 h-7" />
      </div>
      <div className="space-y-1 max-w-md">
        <h2 className="text-lg font-semibold">百词斩风格 · 知识小卡 / 词卡模式</h2>
        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
          支持只添加单个单词或批量生成配图词卡；先考释义（只重练错项）→ 自动进拼写默写 → 通关后自动制定 SM-2 复习计划。
        </p>
      </div>

      {/* Direct Single-Word Quick Add right on empty state! */}
      <div className="w-full max-w-md flex items-center gap-2">
        <input
          type="text"
          value={newTerm}
          onChange={(e) => onNewTermChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && newTerm.trim()) {
              onAddSingleWordWithAi();
            }
          }}
          placeholder="只输入一个单词或术语（如 eigenvalue），回车 AI 自动建卡..."
          className="flex-1 min-w-0 px-4 py-2.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
        />
        <button
          type="button"
          disabled={!newTerm.trim() || isRunning}
          onClick={onAddSingleWordWithAi}
          className="px-4 py-2.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-40 shrink-0"
        >
          + 加这 1 个词
        </button>
      </div>

      <button
        type="button"
        disabled={isRunning}
        onClick={onGenerateDeck}
        className="inline-flex items-center gap-2 px-5 py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] disabled:opacity-45"
      >
        <Sparkles className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
        <span>{isRunning ? '正在生成配图词卡...' : '或让 AI 批量生成一套词卡'}</span>
      </button>
    </div>
  );
}
