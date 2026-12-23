import type { FormEvent } from 'react';
import { Volume2 } from 'lucide-react';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import type { AcademyStore } from '@/store/types';
import type { FlashcardItem } from '@/types/models';
import type { SpellingCheckState } from './flashcardLogic';
import { FlashcardVisual } from './FlashcardVisual';

interface SpellingQuizViewProps {
  activeCard: FlashcardItem;
  spellingQueueLength: number;
  missedIds: string[];
  spellInput: string;
  spellChecked: SpellingCheckState;
  revealChars: number;
  speakText: AcademyStore['speakText'];
  onSpellInputChange: (value: string) => void;
  onRevealMore: () => void;
  onCheckSpelling: (e: FormEvent) => void;
}

/** Stage 2: spelling dictation (no phonetic shown; only mistakes repeat). */
export function SpellingQuizView({
  activeCard,
  spellingQueueLength,
  missedIds,
  spellInput,
  spellChecked,
  revealChars,
  speakText,
  onSpellInputChange,
  onRevealMore,
  onCheckSpelling,
}: SpellingQuizViewProps) {
  return (
    <div className="max-w-xl mx-auto space-y-4 sm:space-y-5 pb-14">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--md-sys-color-on-surface-variant)]">
        <span>
          阶段 2/2 · 拼写默写（剩余 {spellingQueueLength} 词 · 答对即过，仅错词重练）
        </span>
        {missedIds.includes(activeCard.id) && (
          <span className="px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] font-medium">
            强化重练
          </span>
        )}
      </div>

      <div
        data-ctx-flashcard-id={activeCard.id}
        className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-4 sm:p-6 space-y-3.5 sm:space-y-4 text-center shadow-lg"
      >
        <div className="aspect-[16/10] max-h-[156px] w-full max-w-[260px] mx-auto rounded-2xl overflow-hidden border border-[var(--md-sys-color-outline-variant)]/60">
          <FlashcardVisual card={activeCard} />
        </div>
        <div className="space-y-1">
          <div className="text-lg font-semibold text-[var(--md-sys-color-on-surface)]">
            <InlineMath text={activeCard.meaning} />
          </div>
          {activeCard.partOfSpeech && (
            <div className="text-jj-11 font-mono text-[var(--md-sys-color-on-surface-variant)]">
              {activeCard.partOfSpeech}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => void speakText(activeCard.term)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>听发音拼写</span>
          </button>
          <button
            type="button"
            onClick={onRevealMore}
            className="px-3 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)]"
          >
            提示字母 ({revealChars}/{activeCard.term.length})
          </button>
        </div>

        {revealChars > 0 && spellChecked === 'idle' && (
          <div className="font-mono text-sm tracking-[0.22em] text-[var(--md-sys-color-tertiary)]">
            {activeCard.term.slice(0, revealChars)}
            {'_'.repeat(Math.max(0, activeCard.term.length - revealChars))}
          </div>
        )}

        <form onSubmit={onCheckSpelling} className="space-y-3 pt-1">
          <input
            type="text"
            value={spellInput}
            onChange={(e) => onSpellInputChange(e.target.value)}
            placeholder="根据释义与配图输入完整拼写..."
            autoFocus
            className="w-full px-4 py-3 rounded-2xl text-center text-base font-mono tracking-wider bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] focus:border-[var(--md-sys-color-primary)] outline-none"
          />
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="submit"
              className="px-6 py-2 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
            >
              {spellChecked === 'idle'
                ? '核对拼写 (Enter)'
                : spellingQueueLength <= 1 && spellChecked === 'correct'
                  ? '完成本轮通关 🎉'
                  : '下一张 →'}
            </button>
          </div>
        </form>

        {spellChecked !== 'idle' && (
          <div
            className={`p-3.5 rounded-2xl text-xs space-y-1.5 ${
              spellChecked === 'correct'
                ? 'bg-[var(--md-sys-color-mastery-container)] border border-[var(--md-sys-color-mastery)]/40 text-[var(--md-sys-color-mastery)] animate-jj-correct-pop'
                : 'bg-[var(--md-sys-color-error-container)] border border-[var(--md-sys-color-error)]/40 text-[var(--md-sys-color-error)] animate-jj-shake'
            }`}
          >
            <div className="font-semibold">
              {spellChecked === 'correct'
                ? '拼写完全正确！本词已通关'
                : `已加入队尾重练 · 正确拼写：${activeCard.term}`}
            </div>
            {spellChecked === 'wrong' && (
              <div className="font-mono text-sm tracking-widest">
                {activeCard.term.split('').map((ch, idx) => {
                  const match =
                    (spellInput[idx] ?? '').toLowerCase() === ch.toLowerCase();
                  return (
                    <span
                      key={idx}
                      style={{ animationDelay: `${idx * 20}ms` }}
                      className={`inline-block animate-jj-text-in ${match ? 'text-[var(--md-sys-color-mastery)]' : 'text-[var(--md-sys-color-error)] underline'}`}
                    >
                      {ch}
                    </span>
                  );
                })}
              </div>
            )}
            {activeCard.explanation && (
              <div className="text-[var(--md-sys-color-on-surface)] text-left pt-1">
                <MathMarkdown content={activeCard.explanation} />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
