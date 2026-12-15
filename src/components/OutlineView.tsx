import React from 'react';
import { CheckCircle2, Edit3, Plus, Sparkles } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { MathMarkdown } from '@/components/MathMarkdown';

/**
 * Linear Outline dual-view synchronized with the 2D spatial canvas (防空间熵增机制).
 */
export const OutlineView: React.FC = () => {
  const { doc, setEditingCardId, toggleCardDigestion, addQuickNoteCard } = useAcademyStore();

  return (
    <div className="w-full h-full overflow-y-auto px-3.5 py-4 md:px-6 md:py-8 bg-[var(--md-sys-color-surface)]">
      <div className="max-w-3xl mx-auto space-y-3.5 md:space-y-4">
        <div className="flex items-start sm:items-center justify-between gap-2 pb-2 border-b border-[var(--md-sys-color-outline-variant)]">
          <div className="min-w-0">
            <h2 className="text-lg md:text-xl font-semibold truncate">{doc.title}</h2>
            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
              线性大纲视图 · 共 {doc.cards.length} 张卡片 · 与画布双向同步
            </p>
          </div>
          <button
            type="button"
            onClick={addQuickNoteCard}
            className="shrink-0 flex items-center gap-1.5 px-3 md:px-3.5 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新增笔记卡</span>
          </button>
        </div>

        {doc.cards.map((card, i) => (
          <article
            key={card.id}
            className="relative pl-5 pr-5 py-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-2"
          >
            <div
              className={`absolute left-0 top-4 bottom-4 w-1 rounded-r-full ${
                card.digestion === 'internalized'
                  ? 'bg-[var(--md-sys-color-mastery)]'
                  : 'bg-[var(--md-sys-color-tertiary)]'
              }`}
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-[var(--md-sys-color-on-surface-variant)]">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3 className="text-[15.5px] font-semibold">{card.title}</h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleCardDigestion(card.id)}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium flex items-center gap-1 ${
                    card.digestion === 'internalized'
                      ? 'bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)]'
                      : 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]'
                  }`}
                >
                  {card.digestion === 'internalized' ? (
                    <CheckCircle2 className="w-3 h-3" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  <span>{card.digestion === 'internalized' ? '已内化' : 'AI 初稿'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCardId(card.id)}
                  className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                  title="编辑卡片"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <MathMarkdown content={card.markdown} />
          </article>
        ))}
      </div>
    </div>
  );
};
