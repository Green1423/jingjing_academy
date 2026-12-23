import { useRef } from 'react';
import { Image as ImageIcon, RotateCcw, Trash2, Volume2 } from 'lucide-react';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import type { AcademyStore } from '@/store/types';
import type { FlashcardItem } from '@/types/models';
import { FlashcardVisual } from './FlashcardVisual';

interface FlipCardsViewProps {
  cards: FlashcardItem[];
  activeCard: FlashcardItem | null;
  flipIdx: number;
  flipped: boolean;
  speakText: AcademyStore['speakText'];
  onToggleFlip: () => void;
  onPrevCard: () => void;
  onNextCard: () => void;
  onSelectCard: (index: number) => void;
  onDeleteCard: (cardId: string) => void;
  onRequestImageUpload: () => void;
  onRestartRound: () => void;
}

/** Flip-card browser plus the deck card manager (image swap, delete, restart). */
export function FlipCardsView({
  cards,
  activeCard,
  flipIdx,
  flipped,
  speakText,
  onToggleFlip,
  onPrevCard,
  onNextCard,
  onSelectCard,
  onDeleteCard,
  onRequestImageUpload,
  onRestartRound,
}: FlipCardsViewProps) {
  const previousIdxRef = useRef(flipIdx);
  const directionRef = useRef<'next' | 'prev'>('next');
  if (flipIdx !== previousIdxRef.current) {
    directionRef.current = flipIdx > previousIdxRef.current ? 'next' : 'prev';
    previousIdxRef.current = flipIdx;
  }
  const direction = directionRef.current;
  return (
    <div className="max-w-3xl mx-auto space-y-4 sm:space-y-5 pb-14">
      {activeCard && (
        <div
          key={activeCard.id}
          data-ctx-flashcard-id={activeCard.id}
          onClick={onToggleFlip}
          className={`cursor-pointer rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)]/50 p-4 sm:p-6 min-h-[200px] sm:min-h-[260px] flex flex-col justify-between shadow-xl ${direction === 'next' ? 'animate-jj-page-next' : 'animate-jj-page-prev'}`}
        >
          <div className="flex items-center justify-between text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
            <span>
              {flipped ? '背面 · 深度释义与助记' : '正面 · 点击卡片翻转查看解析'}
            </span>
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-1.5"
            >
              <button
                type="button"
                onClick={onRequestImageUpload}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
              >
                <ImageIcon className="w-3 h-3" />
                <span>换配图</span>
              </button>
              <button
                type="button"
                onClick={() => void speakText(activeCard.term)}
                className="p-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)]"
                title="朗读"
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="perspective-[1200px] py-4">
            <div
              data-flipped={flipped ? 'true' : 'false'}
              className={`grid transform-3d transition-transform duration-[480ms] ease-jj-decel ${flipped ? 'rotate-y-180' : ''}`}
            >
              <div
                aria-hidden={flipped}
                inert={flipped || undefined}
                className={`[grid-area:1/1] backface-hidden grid grid-cols-1 sm:grid-cols-[1fr_200px] gap-4 sm:gap-5 items-center ${flipped ? 'pointer-events-none' : ''}`}
              >
                <div className="space-y-2 min-w-0">
                  <div className="text-2xl sm:text-3xl font-bold break-words">
                    <InlineMath text={activeCard.term} />
                  </div>
                  {activeCard.phonetic && (
                    <div className="text-sm font-mono text-[var(--md-sys-color-primary)]">
                      <InlineMath text={activeCard.phonetic} />
                    </div>
                  )}
                  {activeCard.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {activeCard.tags.map((t) => (
                        <span
                          key={t}
                          className="px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-surface-container)]"
                        >
                          #<InlineMath text={t} />
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="aspect-[16/10] max-h-[160px] w-full sm:aspect-auto sm:h-[148px] rounded-2xl overflow-hidden border border-[var(--md-sys-color-outline-variant)]/60">
                  <FlashcardVisual card={activeCard} />
                </div>
              </div>
              <div
                aria-hidden={!flipped}
                inert={!flipped || undefined}
                className={`[grid-area:1/1] backface-hidden rotate-y-180 space-y-3 text-sm py-2 ${!flipped ? 'pointer-events-none' : ''}`}
              >
                <div className="text-lg font-semibold text-[var(--md-sys-color-primary)]">
                  <InlineMath text={activeCard.meaning} />
                </div>
                <div className="text-xs leading-relaxed">
                  <MathMarkdown content={activeCard.explanation} />
                </div>
                {activeCard.example && (
                  <div className="p-3 rounded-2xl bg-[var(--md-sys-color-surface-container)] text-xs space-y-1">
                    <div className="font-medium"><InlineMath text={activeCard.example} /></div>
                    {activeCard.exampleTranslation && (
                      <div className="text-[var(--md-sys-color-on-surface-variant)]">
                        <InlineMath text={activeCard.exampleTranslation} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between pt-3 border-t border-[var(--md-sys-color-outline-variant)]/50"
          >
            <button
              type="button"
              onClick={onPrevCard}
              className="px-3 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)]"
            >
              ← 上一张
            </button>
            <span className="text-xs font-mono text-[var(--md-sys-color-on-surface-variant)]">
              {flipIdx + 1} / {cards.length}
            </span>
            <button
              type="button"
              onClick={onNextCard}
              className="px-3 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)]"
            >
              下一张 →
            </button>
          </div>
        </div>
      )}

      {/* Deck Card List */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold">全部词卡 ({cards.length})</span>
          <button
            type="button"
            onClick={onRestartRound}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
          >
            <RotateCcw className="w-3 h-3" />
            <span>开始新一轮闯关</span>
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {cards.map((c, idx) => (
            <div
              key={c.id}
              data-ctx-flashcard-id={c.id}
              onClick={() => onSelectCard(idx)}
              className={`p-3 rounded-2xl border cursor-pointer flex items-center justify-between gap-2 transition ${
                idx === flipIdx
                  ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/30'
                  : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)]'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">
                  <InlineMath text={c.term} />{' '}
                  {c.phonetic && (
                    <span className="font-mono font-normal opacity-70">
                      <InlineMath text={c.phonetic} />
                    </span>
                  )}
                </div>
                <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] truncate">
                  <InlineMath text={c.meaning} />
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteCard(c.id);
                }}
                className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-error)] shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
