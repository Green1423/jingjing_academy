import { CalendarCheck2, PartyPopper, RotateCcw } from 'lucide-react';
import type { FlashcardDeck } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';
import { useCountUp } from '@/utils/motion';

interface RoundCompleteViewProps {
  deck: FlashcardDeck;
  cardCount: number;
  slashedCount: number;
  missedCount: number;
  onOpenPlan: () => void;
  onRestart: () => void;
}

/** Congratulations screen shown when every meaning & spelling item is finished. */
export function RoundCompleteView({
  deck,
  cardCount,
  slashedCount,
  missedCount,
  onOpenPlan,
  onRestart,
}: RoundCompleteViewProps) {
  const shownCardCount = Math.round(useCountUp(cardCount, 600));
  const shownSlashed = Math.round(useCountUp(slashedCount, 600));
  const shownMissed = Math.round(useCountUp(missedCount, 600));
  const confettiColors = [
    'var(--md-sys-color-primary)',
    'var(--md-sys-color-tertiary)',
    'var(--md-sys-color-mastery)',
    'var(--md-sys-color-on-primary-container)',
  ];
  return (
    <div className="max-w-xl mx-auto py-8 text-center space-y-5 animate-jj-text-in relative">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {Array.from({ length: 24 }, (_, index) => (
          <span
            key={index}
            className="jj-confetti-piece"
            style={{
              left: `${(index * 37) % 100}%`,
              animationDelay: `${(index % 8) * 55}ms`,
              backgroundColor: confettiColors[index % confettiColors.length],
              rotate: `${index * 23}deg`,
            }}
          />
        ))}
      </div>
      <div className="relative inline-flex flex-col items-center">
        <img
          src="/sprites/celebrating.webp"
          alt="Congratulations"
          className="w-24 h-24 object-contain animate-companion-float drop-shadow-xl"
          draggable={false}
        />
        <span className="mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] border border-[var(--md-sys-color-mastery)]/40">
          <PartyPopper className="w-3.5 h-3.5" />
          <span>Congratulations!</span>
        </span>
      </div>

      <div className="space-y-1.5">
        <h2 className="text-2xl font-bold tracking-tight">本轮释义 + 拼写全部通关！</h2>
        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] max-w-md mx-auto leading-relaxed">
          {deck.reviewPlan.strategyNote ? (
            <InlineMath text={deck.reviewPlan.strategyNote} />
          ) : (
            '复习计划已保存到学习管家。'
          )}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3 text-left">
        <div className="p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
          <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">本轮完成</div>
          <div className="text-xl font-bold text-[var(--md-sys-color-primary)] mt-0.5 tabular-nums">
            {shownCardCount} 词
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
          <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">斩词秒过</div>
          <div className="text-xl font-bold text-[var(--md-sys-color-mastery)] mt-0.5 tabular-nums">
            {shownSlashed} 词
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
          <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">错词攻克</div>
          <div className="text-xl font-bold text-[var(--md-sys-color-tertiary)] mt-0.5 tabular-nums">
            {shownMissed} 词
          </div>
        </div>
      </div>

      <div className="flex items-center justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={onOpenPlan}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 shadow-lg"
        >
          <CalendarCheck2 className="w-4 h-4" />
          <span>查看已制定的复习计划</span>
        </button>
        <button
          type="button"
          onClick={onRestart}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>再练一轮</span>
        </button>
      </div>
    </div>
  );
}
