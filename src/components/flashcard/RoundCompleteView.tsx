import { CalendarCheck2, PartyPopper, RotateCcw } from 'lucide-react';
import type { FlashcardDeck } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';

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
  return (
    <div className="max-w-xl mx-auto py-8 text-center space-y-5 animate-fade-in-up">
      <div className="relative inline-flex flex-col items-center">
        <img
          src="/sprites/celebrating.png"
          alt="Congratulations"
          className="w-24 h-24 object-contain animate-companion-float drop-shadow-xl"
          draggable={false}
        />
        <span className="mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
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
            '系统已根据你的作答表现自动生成 SM-2 间隔复习计划并同步到学习管家定时抽查！'
          )}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3 text-left">
        <div className="p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
          <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">本轮完成</div>
          <div className="text-xl font-bold text-[var(--md-sys-color-primary)] mt-0.5 tabular-nums">
            {cardCount} 词
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
          <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">斩词秒过</div>
          <div className="text-xl font-bold text-emerald-400 mt-0.5 tabular-nums">
            {slashedCount} 词
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
          <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">错词攻克</div>
          <div className="text-xl font-bold text-amber-400 mt-0.5 tabular-nums">
            {missedCount} 词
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
