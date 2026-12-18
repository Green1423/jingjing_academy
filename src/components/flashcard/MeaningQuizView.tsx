import { CheckCircle2, Eye, Scissors, Volume2, XCircle } from 'lucide-react';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import type { AcademyStore } from '@/store/types';
import type { FlashcardItem } from '@/types/models';
import { FlashcardVisual } from './FlashcardVisual';

interface MeaningQuizViewProps {
  activeCard: FlashcardItem;
  meaningQueueLength: number;
  meaningDoneCount: number;
  cardCount: number;
  missedIds: string[];
  quizChoices: string[];
  pickedOption: string | null;
  showQuizHint: boolean;
  speakText: AcademyStore['speakText'];
  onToggleHint: () => void;
  onSlashMaster: () => void;
  onPickMeaning: (choice: string) => void;
  onNextAfterMeaning: () => void;
}

/** Stage 1: Baicizhan-style meaning quiz (finite queue, only wrong items repeat). */
export function MeaningQuizView({
  activeCard,
  meaningQueueLength,
  meaningDoneCount,
  cardCount,
  missedIds,
  quizChoices,
  pickedOption,
  showQuizHint,
  speakText,
  onToggleHint,
  onSlashMaster,
  onPickMeaning,
  onNextAfterMeaning,
}: MeaningQuizViewProps) {
  return (
    <div className="max-w-2xl mx-auto space-y-5 pb-14">
      <div className="flex items-center justify-between text-xs text-[var(--md-sys-color-on-surface-variant)]">
        <div className="flex items-center gap-2">
          <span>
            阶段 1/2 · 考释义（已过 {meaningDoneCount} / {cardCount} · 本阶段剩余 {meaningQueueLength}）
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleHint}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{showQuizHint ? '隐藏提示' : '提示例句'}</span>
          </button>
          <button
            type="button"
            onClick={onSlashMaster}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/30 font-semibold"
            title="已经彻底记住？一键斩掉，跳过后续拼写！"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>斩！已掌握</span>
          </button>
        </div>
      </div>

      {/* Hero Term + Illustration Card */}
      <div
        data-ctx-flashcard-id={activeCard.id}
        className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-5 md:p-6 grid grid-cols-1 sm:grid-cols-[1fr_210px] gap-5 items-center shadow-lg"
      >
        <div className="space-y-2.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            {activeCard.partOfSpeech && (
              <span className="px-2 py-0.5 rounded-md text-jj-11 font-mono bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                {activeCard.partOfSpeech}
              </span>
            )}
            <span className="px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
              {activeCard.mastery === 'mastered'
                ? '已掌握'
                : activeCard.mastery === 'review'
                  ? '复习中'
                  : '新学'}
            </span>
            {missedIds.includes(activeCard.id) && (
              <span className="px-2 py-0.5 rounded-full text-jj-10-5 bg-amber-500/20 text-amber-300 font-medium">
                错词重练
              </span>
            )}
          </div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight break-words">
            <InlineMath text={activeCard.term} />
          </h1>
          <div className="flex items-center gap-2">
            {activeCard.phonetic && (
              <span className="text-sm font-mono text-[var(--md-sys-color-primary)]">
                <InlineMath text={activeCard.phonetic} />
              </span>
            )}
            <button
              type="button"
              onClick={() => void speakText(activeCard.term)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-surface)] transition-colors"
              title="点击朗读发音"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>发音</span>
            </button>
          </div>
          {showQuizHint && activeCard.example && (
            <p className="text-xs italic text-[var(--md-sys-color-on-surface-variant)] pt-1 border-t border-[var(--md-sys-color-outline-variant)]/50">
              例：<InlineMath text={activeCard.example} />
            </p>
          )}
        </div>

        <div className="h-[138px] w-full rounded-2xl overflow-hidden border border-[var(--md-sys-color-outline-variant)]/60">
          <FlashcardVisual card={activeCard} />
        </div>
      </div>

      {/* 4-Choice Meaning Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {quizChoices.map((choice, idx) => {
          const isAnswer = choice.trim() === activeCard.meaning.trim();
          const isPicked = pickedOption === choice;
          return (
            <button
              key={idx}
              type="button"
              disabled={pickedOption !== null}
              onClick={() => onPickMeaning(choice)}
              className={`text-left p-4 rounded-2xl border transition-[border-color,background-color,box-shadow] flex items-start gap-3 ${
                pickedOption !== null && isAnswer
                  ? 'border-emerald-500 bg-emerald-500/15 shadow-md animate-jj-correct-pop'
                  : pickedOption !== null && isPicked && !isAnswer
                    ? 'border-red-500 bg-red-500/15 animate-jj-shake'
                    : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)] hover:border-[var(--md-sys-color-primary)]/60'
              }`}
            >
              <span className="w-6 h-6 rounded-full bg-[var(--md-sys-color-surface-container-high)] text-xs font-mono flex items-center justify-center shrink-0">
                {String.fromCharCode(65 + idx)}
              </span>
              <span className="text-sm leading-snug">
                <InlineMath text={choice} />
              </span>
            </button>
          );
        })}
      </div>

      {/* Feedback & Next Button */}
      {pickedOption !== null && (
        <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-2.5 animate-jj-text-in">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              {pickedOption.trim() === activeCard.meaning.trim() ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span className="text-emerald-300">答对啦！本词释义已通过</span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-red-400" />
                  <span className="text-red-300">
                    已加入错词队尾重练 · 正确释义：
                    <InlineMath text={activeCard.meaning} />
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={onNextAfterMeaning}
              className="px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
            >
              {meaningQueueLength <= 1 && pickedOption.trim() === activeCard.meaning.trim()
                ? '进入拼写默写 →'
                : '下一张 →'}
            </button>
          </div>
          {activeCard.explanation && (
            <div className="text-xs leading-relaxed text-[var(--md-sys-color-on-surface)]">
              <MathMarkdown content={activeCard.explanation} />
            </div>
          )}
          {activeCard.example && (
            <div className="text-xs text-[var(--md-sys-color-on-surface-variant)] pt-1 border-t border-[var(--md-sys-color-outline-variant)]/50">
              <div>例句：<InlineMath text={activeCard.example} /></div>
              {activeCard.exampleTranslation && (
                <div>译文：<InlineMath text={activeCard.exampleTranslation} /></div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
