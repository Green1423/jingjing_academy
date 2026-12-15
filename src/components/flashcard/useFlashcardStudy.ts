import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { AcademyStore } from '@/store/types';
import type { FlashcardDeck, FlashcardItem, StudySchedule } from '@/types/models';
import {
  applySm2,
  buildQuizChoices,
  computeReviewStats,
  type FlashcardDeckUpdater,
  type SpellingCheckState,
  type StudySubMode,
} from './flashcardLogic';

interface UseFlashcardStudyOptions {
  deck: FlashcardDeck | null;
  cards: FlashcardItem[];
  schedules: StudySchedule[] | undefined;
  updateDeck: FlashcardDeckUpdater;
  addStudySchedule: AcademyStore['addStudySchedule'];
  triggerSystemConciergeSync: AcademyStore['triggerSystemConciergeSync'];
  sourceSessionId?: string | null;
  showToast: AcademyStore['showToast'];
}

/**
 * Owns the finite meaning → spelling study flow and the flip/plan state:
 * queue transitions, SM-2 rating, round completion, review-plan generation
 * and Study Concierge schedule synchronization.
 */
export function useFlashcardStudy({
  deck,
  cards,
  schedules,
  updateDeck,
  addStudySchedule,
  triggerSystemConciergeSync,
  sourceSessionId,
  showToast,
}: UseFlashcardStudyOptions) {
  const [subMode, setSubMode] = useState<StudySubMode>('meaning-quiz');

  // Non-looping guided queues: only wrong items are re-queued!
  const [meaningQueue, setMeaningQueue] = useState<string[]>([]);
  const [spellingQueue, setSpellingQueue] = useState<string[]>([]);
  const [meaningDoneIds, setMeaningDoneIds] = useState<string[]>([]);
  const [spellingDoneIds, setSpellingDoneIds] = useState<string[]>([]);
  const [missedIds, setMissedIds] = useState<string[]>([]);
  const [slashedIds, setSlashedIds] = useState<string[]>([]);
  const [roundComplete, setRoundComplete] = useState(false);

  // Flip mode index
  const [flipIdx, setFlipIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);

  // Meaning Quiz state
  const [pickedOption, setPickedOption] = useState<string | null>(null);
  const [showQuizHint, setShowQuizHint] = useState(false);
  const [streak, setStreak] = useState(0);

  // Spelling Quiz state
  const [spellInput, setSpellInput] = useState('');
  const [spellChecked, setSpellChecked] = useState<SpellingCheckState>('idle');
  const [revealChars, setRevealChars] = useState(0);

  const cardById = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);

  // Initialize finite study queues whenever deck ID changes (or when brand new cards are added)
  const deckIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!deck) return;
    if (deckIdRef.current !== deck.id) {
      deckIdRef.current = deck.id;
      const allIds = deck.cards.map((c) => c.id);
      setMeaningQueue(allIds);
      setSpellingQueue([]);
      setMeaningDoneIds([]);
      setSpellingDoneIds([]);
      setMissedIds([]);
      setSlashedIds([]);
      setRoundComplete(false);
      setPickedOption(null);
      setSpellChecked('idle');
      setSpellInput('');
      setSubMode('meaning-quiz');
    } else {
      // Append newly added cards to meaning queue if not already tracked
      const known = new Set([
        ...meaningQueue,
        ...spellingQueue,
        ...meaningDoneIds,
        ...spellingDoneIds,
        ...slashedIds,
      ]);
      const brandNew = deck.cards.map((c) => c.id).filter((id) => !known.has(id));
      if (brandNew.length > 0) {
        setMeaningQueue((q) => [...q, ...brandNew]);
        if (roundComplete) setRoundComplete(false);
      }
    }
  }, [deck?.id, cards.length]);

  // Determine active card depending on current subMode
  const activeCard: FlashcardItem | null = useMemo(() => {
    if (subMode === 'meaning-quiz') {
      const id = meaningQueue[0];
      return id ? cardById.get(id) ?? null : null;
    }
    if (subMode === 'spelling') {
      const id = spellingQueue[0];
      return id ? cardById.get(id) ?? null : null;
    }
    return cards[Math.min(flipIdx, Math.max(0, cards.length - 1))] ?? null;
  }, [subMode, meaningQueue, spellingQueue, cardById, cards, flipIdx]);

  // Build deterministic 4-choice options for Baicizhan meaning quiz
  const quizChoices = useMemo(
    () => buildQuizChoices(activeCard, deck),
    [activeCard?.id, deck?.cards.length],
  );

  // Review statistics for Plan tab
  const stats = useMemo(() => computeReviewStats(cards), [cards]);

  const rateCard = (cardId: string, quality: 1 | 3 | 5) => {
    updateDeck((d) => ({
      ...d,
      cards: d.cards.map((c) => (c.id === cardId ? applySm2(c, quality) : c)),
    }));
  };

  /** Finalizes the completed study round, auto-builds review plan & schedules review! */
  const finishEntireRound = (finalMissedCount: number, finalSlashedCount: number) => {
    setRoundComplete(true);
    if (!deck) return;

    const total = cards.length;
    const hardRatio = total > 0 ? finalMissedCount / total : 0;
    const recDailyNew = Math.max(5, Math.min(30, total));
    const recDailyReview = Math.max(10, Math.round(total * (hardRatio > 0.3 ? 2.5 : 1.5)));
    const nextReviewHours = finalMissedCount > 0 ? 12 : 24;
    const strategy =
      finalMissedCount > 0
        ? `本轮共攻克 ${total} 词（其中 ${finalMissedCount} 个错词已标记强化）。建议 ${nextReviewHours} 小时后优先复测错词，按艾宾浩斯 1/2/6/14 天节奏巩固。`
        : `太棒了！本轮 ${total} 词全对通关（含斩词 ${finalSlashedCount} 个）。系统已按 SM-2 曲线将下次复习安排在 24 小时后。`;

    updateDeck((d) => ({
      ...d,
      reviewPlan: {
        ...d.reviewPlan,
        dailyNewLimit: recDailyNew,
        dailyReviewLimit: recDailyReview,
        streakDays: (d.reviewPlan.streakDays || 0) + 1,
        strategyNote: strategy,
      },
    }));

    // Auto-create a Study Schedule for this deck if not already scheduled
    const scheduleTitle = `${deck.title} · 间隔复习`;
    const alreadyScheduled = (schedules ?? []).some((s) => s.title === scheduleTitle);
    if (!alreadyScheduled) {
      addStudySchedule({
        title: scheduleTitle,
        topic: deck.title,
        prompt: `请打开词卡模式带我复习《${deck.title}》，重点抽查本轮错词的释义和拼写！`,
        kind: 'flashcard-review',
        scheduleLabel: finalMissedCount > 0 ? '12 小时后强化复测 · 每日循环' : '24 小时后复习 · 每日循环',
        intervalMinutes: finalMissedCount > 0 ? 720 : 1440,
        nextRunAt: new Date(Date.now() + nextReviewHours * 3600 * 1000).toISOString(),
        enabled: true,
        sourceSessionId: sourceSessionId ?? null,
      });
    }

    void triggerSystemConciergeSync(
      `学习者刚刚通关了知识小卡《${deck.title}》的释义与拼写双阶段测试（共 ${total} 词，错词重练 ${finalMissedCount} 词，已自动生成复习计划）。请同步更新首页掌握度！`,
      { sourceSessionId: sourceSessionId ?? null },
    );
  };

  /** Transitions from Meaning stage -> Spelling stage (or directly to Congratulations if all slashed!) */
  const transitionAfterMeaning = (nextMeaningQueue: string[], nextMeaningDone: string[], nextSlashed: string[]) => {
    setPickedOption(null);
    setShowQuizHint(false);
    setMeaningQueue(nextMeaningQueue);
    setMeaningDoneIds(nextMeaningDone);
    setSlashedIds(nextSlashed);

    if (nextMeaningQueue.length === 0) {
      // All meanings resolved! Build Spelling queue from non-slashed completed cards
      const slashedSet = new Set(nextSlashed);
      const toSpell = cards
        .map((c) => c.id)
        .filter((id) => !slashedSet.has(id));
      if (toSpell.length === 0) {
        finishEntireRound(missedIds.length, nextSlashed.length);
      } else {
        setSpellingQueue(toSpell);
        setSpellInput('');
        setSpellChecked('idle');
        setRevealChars(0);
        setSubMode('spelling');
        showToast(`释义测试全部通过！自动进入拼写默写模式（共 ${toSpell.length} 词）`);
      }
    }
  };

  const handlePickMeaning = (choice: string) => {
    if (!activeCard || pickedOption !== null) return;
    setPickedOption(choice);
    const ok = choice.trim() === activeCard.meaning.trim();
    if (ok) {
      setStreak((s) => s + 1);
      rateCard(activeCard.id, 3);
    } else {
      setStreak(0);
      rateCard(activeCard.id, 1);
      if (!missedIds.includes(activeCard.id)) {
        setMissedIds((prev) => [...prev, activeCard.id]);
      }
    }
  };

  const handleNextAfterMeaning = () => {
    if (!activeCard || pickedOption === null) return;
    const ok = pickedOption.trim() === activeCard.meaning.trim();
    const rest = meaningQueue.slice(1);
    if (ok) {
      const nextDone = meaningDoneIds.includes(activeCard.id)
        ? meaningDoneIds
        : [...meaningDoneIds, activeCard.id];
      transitionAfterMeaning(rest, nextDone, slashedIds);
    } else {
      // Wrong: re-queue ONLY this wrong card at the end of the queue!
      transitionAfterMeaning([...rest, activeCard.id], meaningDoneIds, slashedIds);
    }
  };

  const handleSlashMaster = () => {
    if (!activeCard) return;
    rateCard(activeCard.id, 5);
    setStreak((s) => s + 1);
    showToast(`斩！「${activeCard.term}」已标记熟练掌握，本轮不再重复`);
    const nextSlashed = slashedIds.includes(activeCard.id)
      ? slashedIds
      : [...slashedIds, activeCard.id];
    const nextDone = meaningDoneIds.includes(activeCard.id)
      ? meaningDoneIds
      : [...meaningDoneIds, activeCard.id];
    if (subMode === 'meaning-quiz') {
      transitionAfterMeaning(meaningQueue.slice(1), nextDone, nextSlashed);
    } else if (subMode === 'spelling') {
      const rest = spellingQueue.slice(1);
      setSpellingQueue(rest);
      setSlashedIds(nextSlashed);
      setSpellInput('');
      setSpellChecked('idle');
      setRevealChars(0);
      if (rest.length === 0) {
        finishEntireRound(missedIds.length, nextSlashed.length);
      }
    }
  };

  const handleCheckSpelling = (e: FormEvent) => {
    e.preventDefault();
    if (!activeCard) return;
    if (spellChecked !== 'idle') {
      const wasCorrect = spellChecked === 'correct';
      const rest = spellingQueue.slice(1);
      setSpellInput('');
      setSpellChecked('idle');
      setRevealChars(0);
      if (wasCorrect) {
        const nextDone = spellingDoneIds.includes(activeCard.id)
          ? spellingDoneIds
          : [...spellingDoneIds, activeCard.id];
        setSpellingDoneIds(nextDone);
        setSpellingQueue(rest);
        if (rest.length === 0) {
          finishEntireRound(missedIds.length, slashedIds.length);
        }
      } else {
        // Wrong spelling: re-queue ONLY this wrong item!
        setSpellingQueue([...rest, activeCard.id]);
      }
      return;
    }
    const cleanUser = spellInput.trim().toLowerCase();
    const cleanTarget = activeCard.term.trim().toLowerCase();
    if (cleanUser === cleanTarget) {
      setSpellChecked('correct');
      setStreak((s) => s + 1);
      rateCard(activeCard.id, 5);
    } else {
      setSpellChecked('wrong');
      setStreak(0);
      rateCard(activeCard.id, 1);
      if (!missedIds.includes(activeCard.id)) {
        setMissedIds((prev) => [...prev, activeCard.id]);
      }
    }
  };

  const handleRestartRound = () => {
    const allIds = cards.map((c) => c.id);
    setMeaningQueue(allIds);
    setSpellingQueue([]);
    setMeaningDoneIds([]);
    setSpellingDoneIds([]);
    setMissedIds([]);
    setSlashedIds([]);
    setRoundComplete(false);
    setPickedOption(null);
    setSpellChecked('idle');
    setSpellInput('');
    setSubMode('meaning-quiz');
  };

  /** Top tab switch (resets per-stage answer UI; bootstraps spelling queue if needed). */
  const handleSelectSubMode = (mode: StudySubMode) => {
    setSubMode(mode);
    setPickedOption(null);
    setSpellChecked('idle');
    setFlipped(false);
    if (mode === 'spelling' && spellingQueue.length === 0 && !roundComplete) {
      setSpellingQueue(cards.map((c) => c.id));
    }
  };

  /** Spelling input change also dismisses the previous correct/wrong feedback. */
  const handleSpellInputChange = (value: string) => {
    setSpellInput(value);
    if (spellChecked !== 'idle') setSpellChecked('idle');
  };

  /** Reveals one more letter of the current spelling target. */
  const handleRevealMore = () => {
    if (!activeCard) return;
    setRevealChars((n) => Math.min(activeCard.term.length, n + 1));
  };

  /** Flip-card navigation. */
  const handleToggleFlip = () => setFlipped((v) => !v);

  const handlePrevCard = () => {
    setFlipped(false);
    setFlipIdx((i) => (i - 1 + cards.length) % Math.max(1, cards.length));
  };

  const handleNextCard = () => {
    setFlipped(false);
    setFlipIdx((i) => (i + 1) % Math.max(1, cards.length));
  };

  const handleSelectCard = (index: number) => {
    setFlipIdx(index);
    setFlipped(false);
  };

  /** Removes a card from the deck and from both pending queues. */
  const handleDeleteCard = (cardId: string) => {
    updateDeck((d) => ({
      ...d,
      cards: d.cards.filter((x) => x.id !== cardId),
    }));
    setMeaningQueue((q) => q.filter((x) => x !== cardId));
    setSpellingQueue((q) => q.filter((x) => x !== cardId));
  };

  /**
   * Registers a freshly quick-added card in the meaning queue. (Newly created
   * decks are initialized by the queue effect above instead.)
   */
  const appendToMeaningQueue = (cardId: string) => {
    setMeaningQueue((q) => (q.includes(cardId) ? q : [...q, cardId]));
    if (roundComplete) setRoundComplete(false);
  };

  return {
    subMode,
    setSubMode,
    meaningQueue,
    spellingQueue,
    meaningDoneIds,
    spellingDoneIds,
    missedIds,
    slashedIds,
    roundComplete,
    flipIdx,
    flipped,
    pickedOption,
    showQuizHint,
    setShowQuizHint,
    streak,
    spellInput,
    spellChecked,
    revealChars,
    activeCard,
    quizChoices,
    stats,
    handlePickMeaning,
    handleNextAfterMeaning,
    handleSlashMaster,
    handleCheckSpelling,
    handleRestartRound,
    handleSelectSubMode,
    handleSpellInputChange,
    handleRevealMore,
    handleToggleFlip,
    handlePrevCard,
    handleNextCard,
    handleSelectCard,
    handleDeleteCard,
    appendToMeaningQueue,
  };
}
