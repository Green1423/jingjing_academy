import {
  BookOpen,
  CalendarCheck2,
  Flame,
  Keyboard,
  Layers,
  Plus,
  RotateCw,
} from 'lucide-react';
import type { FlashcardDeck } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';
import type { StudySubMode } from './flashcardLogic';

interface FlashcardHeaderProps {
  deck: FlashcardDeck;
  masteredCount: number;
  cardCount: number;
  streak: number;
  subMode: StudySubMode;
  onToggleAddCard: () => void;
  onSelectSubMode: (mode: StudySubMode) => void;
}

/** Top bar: deck title/mastery summary, quick-add toggle and study-mode tabs. */
export function FlashcardHeader({
  deck,
  masteredCount,
  cardCount,
  streak,
  subMode,
  onToggleAddCard,
  onSelectSubMode,
}: FlashcardHeaderProps) {
  return (
    <div className="px-4 py-2.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-between gap-2 flex-wrap shrink-0 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto]">
      <div className="flex items-center gap-2 min-w-0">
        <Layers className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
          <h2 className="text-sm font-semibold truncate">
            <InlineMath text={deck.title} />
          </h2>
        <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
          {masteredCount}/{cardCount} 已掌握
        </span>
        {streak > 1 && (
          <span className="inline-flex items-center gap-1 shrink-0 whitespace-nowrap px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] font-semibold">
            <Flame className="w-3 h-3" />
            连对 {streak}
          </span>
        )}
      </div>

      <div className="flex min-w-0 items-center gap-2 flex-wrap max-sm:contents">
        <button
          type="button"
          onClick={onToggleAddCard}
          className="jj-btn-sm inline-flex items-center gap-1 px-3 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90"
          title="支持只填一个单词快速加卡"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>加单词</span>
        </button>

        <div className="flex min-w-0 max-sm:col-span-2 max-sm:w-full items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-xs">
          {(
            [
              { id: 'meaning-quiz', label: '考释义', icon: <BookOpen className="w-3.5 h-3.5" /> },
              { id: 'spelling', label: '考拼写', icon: <Keyboard className="w-3.5 h-3.5" /> },
              { id: 'flip', label: '词卡库', icon: <RotateCw className="w-3.5 h-3.5" /> },
              { id: 'plan', label: '复习计划', icon: <CalendarCheck2 className="w-3.5 h-3.5" /> },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelectSubMode(m.id)}
              className={`jj-btn-sm inline-flex items-center justify-center whitespace-nowrap gap-1.5 px-3 rounded-full transition-colors max-sm:flex-1 max-sm:px-1 max-sm:[&>svg]:hidden ${
                subMode === m.id
                  ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-medium'
                  : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
              }`}
            >
              {m.icon}
              <span>{m.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
