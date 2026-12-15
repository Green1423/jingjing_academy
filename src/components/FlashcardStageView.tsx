import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Eye,
  Flame,
  Image as ImageIcon,
  Keyboard,
  Layers,
  PartyPopper,
  Plus,
  RotateCcw,
  RotateCw,
  Scissors,
  Sparkles,
  Trash2,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { sanitizeSvgIllustration } from '@/utils/svgSanitize';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import type { FlashcardDeck, FlashcardItem } from '@/types/models';

type StudySubMode = 'meaning-quiz' | 'spelling' | 'flip' | 'plan';

/** Pure SM-2 spaced repetition updater */
function applySm2(card: FlashcardItem, quality: 1 | 3 | 5): FlashcardItem {
  let { repetitions, intervalDays, easeFactor } = card;
  if (quality < 3) {
    repetitions = 0;
    intervalDays = 0.5;
  } else {
    repetitions += 1;
    if (repetitions === 1) intervalDays = 1;
    else if (repetitions === 2) intervalDays = 6;
    else intervalDays = Math.round(intervalDays * easeFactor * 10) / 10;
  }
  easeFactor = Math.max(
    1.3,
    Math.round((easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))) * 100) / 100,
  );
  const nextMs = Date.now() + Math.max(0.25, intervalDays) * 24 * 3600 * 1000;
  const mastery =
    quality === 5 && repetitions >= 2
      ? 'mastered'
      : quality < 3
        ? 'learning'
        : 'review';
  return {
    ...card,
    repetitions,
    intervalDays,
    easeFactor,
    mastery,
    nextReviewAt: new Date(nextMs).toISOString(),
  };
}

/** Deterministic fallback SVG illustration when a card doesn't supply custom image/SVG */
function renderCardVisual(card: FlashcardItem): React.ReactNode {
  if (card.imageUrl) {
    return (
      <img
        src={card.imageUrl}
        alt={card.term}
        className="w-full h-full object-cover rounded-2xl"
        draggable={false}
      />
    );
  }
  if (card.illustrationSvg) {
    const safeSvg = sanitizeSvgIllustration(card.illustrationSvg);
    if (safeSvg) {
      return (
        <div
          className="w-full h-full flex items-center justify-center rounded-2xl overflow-hidden bg-gradient-to-br from-[#1d2842] to-[#121722] p-2 [&>svg]:w-full [&>svg]:h-full [&>svg]:max-h-[170px]"
          dangerouslySetInnerHTML={{ __html: safeSvg }}
        />
      );
    }
  }
  const hue =
    Math.abs(
      card.term.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7),
    ) % 360;
  const initials = card.term.slice(0, 2).toUpperCase();
  return (
    <svg
      viewBox="0 0 240 140"
      className="w-full h-full rounded-2xl"
      role="img"
      aria-label={card.term}
    >
      <defs>
        <linearGradient id={`fcg-${card.id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={`hsl(${hue}, 52%, 28%)`} />
          <stop offset="100%" stopColor={`hsl(${(hue + 45) % 360}, 48%, 16%)`} />
        </linearGradient>
      </defs>
      <rect width="240" height="140" rx="16" fill={`url(#fcg-${card.id})`} />
      <circle cx="198" cy="28" r="42" fill="rgba(255,255,255,0.06)" />
      <circle cx="38" cy="118" r="34" fill="rgba(255,255,255,0.05)" />
      <text
        x="120"
        y="68"
        textAnchor="middle"
        fill="rgba(255,255,255,0.92)"
        fontSize="36"
        fontWeight="700"
        fontFamily="system-ui, sans-serif"
      >
        {initials}
      </text>
      <text
        x="120"
        y="102"
        textAnchor="middle"
        fill="rgba(255,255,255,0.72)"
        fontSize="12"
        fontFamily="system-ui, sans-serif"
      >
        {card.partOfSpeech ?? (card.tags[0] || '知识小卡')}
      </text>
    </svg>
  );
}

/**
 * Baicizhan-inspired Knowledge & Vocabulary Flashcard Studio:
 * - Finite non-looping guided flow: Meaning Quiz (re-queues ONLY mistakes) -> auto-advances
 *   to Spelling Quiz (NO phonetic shown, re-queues ONLY mistakes) -> Congratulations + Auto Review Plan!
 * - Single-word quick add (just type a word, optionally auto-enrich with AI).
 * - Flip & Manage deck + SM-2 7-day Review Plan synced to Study Concierge.
 */
export const FlashcardStageView: React.FC = () => {
  const {
    doc,
    mutateDocument,
    sendPrompt,
    isRunning,
    speakText,
    addStudySchedule,
    triggerSystemConciergeSync,
    showToast,
  } = useAcademyStore();

  const deck = doc.flashcardDeck ?? null;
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
  const [spellChecked, setSpellChecked] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [revealChars, setRevealChars] = useState(0);

  // Single-word / Quick Add Card drawer
  const [addingCard, setAddingCard] = useState(false);
  const [newTerm, setNewTerm] = useState('');
  const [newPhonetic, setNewPhonetic] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [newExplanation, setNewExplanation] = useState('');
  const [newExample, setNewExample] = useState('');
  const imgUploadRef = useRef<HTMLInputElement>(null);

  const cards = deck?.cards ?? [];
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

  const updateDeck = (fn: (d: FlashcardDeck) => FlashcardDeck) => {
    mutateDocument((prev) =>
      prev.flashcardDeck ? { ...prev, flashcardDeck: fn(prev.flashcardDeck) } : prev,
    );
  };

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
  const quizChoices = useMemo(() => {
    if (!activeCard || !deck) return [];
    const pool: string[] = [];
    for (const d of activeCard.distractors ?? []) {
      if (d.trim() && d.trim() !== activeCard.meaning.trim() && !pool.includes(d.trim())) {
        pool.push(d.trim());
      }
    }
    for (const other of deck.cards) {
      if (pool.length >= 3) break;
      if (
        other.id !== activeCard.id &&
        other.meaning.trim() !== activeCard.meaning.trim() &&
        !pool.includes(other.meaning.trim())
      ) {
        pool.push(other.meaning.trim());
      }
    }
    while (pool.length < 3) {
      pool.push(`干扰项 ${pool.length + 1}（非当前词条释义）`);
    }
    const items = [activeCard.meaning.trim(), ...pool.slice(0, 3)];
    const seed = activeCard.id.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    return items
      .map((label, i) => ({ label, sortKey: ((seed + i * 37) * 2654435761) % 1000 }))
      .sort((a, b) => a.sortKey - b.sortKey)
      .map((x) => x.label);
  }, [activeCard?.id, deck?.cards.length]);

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
    const alreadyScheduled = (doc.schedules ?? []).some((s) => s.title === scheduleTitle);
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
      });
    }

    void triggerSystemConciergeSync(
      `学习者刚刚通关了知识小卡《${deck.title}》的释义与拼写双阶段测试（共 ${total} 词，错词重练 ${finalMissedCount} 词，已自动生成复习计划）。请同步更新首页掌握度！`,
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

  const handleCheckSpelling = (e: React.FormEvent) => {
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

  const handleUploadCardImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeCard) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      updateDeck((d) => ({
        ...d,
        cards: d.cards.map((c) => (c.id === activeCard.id ? { ...c, imageUrl: dataUrl } : c)),
      }));
      showToast(`已为「${activeCard.term}」替换配图`);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  /** Supports adding JUST a single word (only `term` required!), with optional AI auto-enrichment! */
  const handleAddSingleWord = async (autoEnrichWithAi: boolean) => {
    const term = newTerm.trim();
    if (!term) return;

    const meaningText = newMeaning.trim() || '（待补充释义 · 可点 AI 自动补全）';
    const item: FlashcardItem = {
      id: `card-${Date.now().toString(36)}`,
      term,
      phonetic: newPhonetic.trim() || null,
      partOfSpeech: null,
      meaning: meaningText,
      explanation: newExplanation.trim() || (newMeaning.trim() ? newMeaning.trim() : ''),
      example: newExample.trim() || null,
      exampleTranslation: null,
      distractors: [],
      imageUrl: null,
      illustrationSvg: null,
      tags: [],
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
      nextReviewAt: new Date().toISOString(),
      mastery: 'new',
    };

    if (!deck) {
      mutateDocument((prev) => ({
        ...prev,
        flashcardDeck: {
          id: `fc-${Date.now().toString(36)}`,
          title: `${prev.title} · 个人生词本`,
          description: '自由添加单词与知识点，自动安排背诵与复习计划',
          cards: [item],
          reviewPlan: {
            dailyNewLimit: 10,
            dailyReviewLimit: 20,
            reminderTime: '20:30',
            streakDays: 0,
            strategyNote: '支持随时单条加词，考释义 → 考拼写 → 自动安排复习计划',
          },
        },
      }));
    } else {
      updateDeck((d) => ({ ...d, cards: [...d.cards, item] }));
      setMeaningQueue((q) => (q.includes(item.id) ? q : [...q, item.id]));
      if (roundComplete) setRoundComplete(false);
    }

    setNewTerm('');
    setNewPhonetic('');
    setNewMeaning('');
    setNewExplanation('');
    setNewExample('');
    setAddingCard(false);
    showToast(`已添加词条「${term}」`);

    if (autoEnrichWithAi && !isRunning) {
      await sendPrompt(
        `请调用 \`flashcard_upsert_card\`（使用 id: "${item.id}"）为单词/概念「${term}」自动补全国际音标、词性、精准中文释义、深度记忆解析、例句、3 个干扰释义和一张精致的 SVG 场景配图。`,
        false,
        null,
      );
    }
  };

  // Review statistics for Plan tab
  const stats = useMemo(() => {
    const now = Date.now();
    let mastered = 0;
    let learning = 0;
    let dueToday = 0;
    const forecast = Array.from({ length: 7 }, (_, day) => ({ day, count: 0 }));
    for (const c of cards) {
      if (c.mastery === 'mastered') mastered += 1;
      else if (c.mastery === 'learning') learning += 1;
      const dueMs = c.nextReviewAt ? new Date(c.nextReviewAt).getTime() : now;
      const deltaDays = Math.floor((dueMs - now) / (24 * 3600 * 1000));
      if (deltaDays <= 0) {
        dueToday += 1;
        forecast[0].count += 1;
      } else if (deltaDays < 7) {
        forecast[deltaDays].count += 1;
      }
    }
    return { mastered, learning, dueToday, forecast };
  }, [cards]);

  if (!deck) {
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
            onChange={(e) => setNewTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newTerm.trim()) {
                void handleAddSingleWord(true);
              }
            }}
            placeholder="只输入一个单词或术语（如 eigenvalue），回车 AI 自动建卡..."
            className="flex-1 min-w-0 px-4 py-2.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
          />
          <button
            type="button"
            disabled={!newTerm.trim() || isRunning}
            onClick={() => void handleAddSingleWord(true)}
            className="px-4 py-2.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-40 shrink-0"
          >
            + 加这 1 个词
          </button>
        </div>

        <button
          type="button"
          disabled={isRunning}
          onClick={() =>
            void sendPrompt(
              `请围绕《${doc.title}》调用 flashcard_create_deck 生成 8 张百词斩风格知识小卡（含音标、精美 SVG 场景配图、核心释义、深度记忆解析、例句、3 个干扰释义，并制定每日复习计划）。`,
              false,
              null,
            )
          }
          className="inline-flex items-center gap-2 px-5 py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] disabled:opacity-45"
        >
          <Sparkles className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
          <span>{isRunning ? '正在生成配图词卡...' : '或让 AI 批量生成一套词卡'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col bg-[var(--md-sys-color-surface)] overflow-hidden animate-fade-in-up">
      <input
        ref={imgUploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleUploadCardImage}
      />

      {/* Top Mode Bar + Quick "+ 加一个词" Button */}
      <div className="px-4 py-2.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
          <h2 className="text-sm font-semibold truncate">{deck.title}</h2>
          <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
            {stats.mastered}/{cards.length} 已掌握
          </span>
          {streak > 1 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] bg-amber-500/20 text-amber-300 font-semibold">
              <Flame className="w-3 h-3" />
              连对 {streak}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setAddingCard((v) => !v)}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90"
            title="支持只填一个单词快速加卡"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>加单词</span>
          </button>

          <div className="flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-xs">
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
                onClick={() => {
                  setSubMode(m.id);
                  setPickedOption(null);
                  setSpellChecked('idle');
                  setFlipped(false);
                  if (m.id === 'spelling' && spellingQueue.length === 0 && !roundComplete) {
                    setSpellingQueue(cards.map((c) => c.id));
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full transition-colors ${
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

      {/* Quick Single-Word Add Drawer */}
      {addingCard && (
        <div className="px-4 py-3 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/90 animate-fade-in-up">
          <div className="max-w-2xl mx-auto space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold">快速添加一个单词 / 术语（仅填词条即可，其余可选或交给 AI 自动补全）</span>
              <button
                type="button"
                onClick={() => setAddingCard(false)}
                className="p-1 rounded-full hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={newTerm}
                onChange={(e) => setNewTerm(e.target.value)}
                placeholder="单词 / 术语 *（必填，如 retrieval practice）"
                autoFocus
                className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
              />
              <input
                type="text"
                value={newMeaning}
                onChange={(e) => setNewMeaning(e.target.value)}
                placeholder="核心释义（可选，留空可由 AI 自动补全）"
                className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
              />
              <input
                type="text"
                value={newPhonetic}
                onChange={(e) => setNewPhonetic(e.target.value)}
                placeholder="音标（可选）"
                className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
              />
              <input
                type="text"
                value={newExample}
                onChange={(e) => setNewExample(e.target.value)}
                placeholder="例句（可选）"
                className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={!newTerm.trim()}
                onClick={() => void handleAddSingleWord(false)}
                className="px-3.5 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-40"
              >
                仅添加词条
              </button>
              <button
                type="button"
                disabled={!newTerm.trim() || isRunning}
                onClick={() => void handleAddSingleWord(true)}
                className="inline-flex items-center gap-1 px-4 py-1.5 rounded-full font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-40"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>添加并由 AI 自动补全配图/音标/释义</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-4 md:p-7">
        {/* Congratulations Screen when ALL Meaning & Spelling items are finished! */}
        {roundComplete && (subMode === 'meaning-quiz' || subMode === 'spelling') ? (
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
                {deck.reviewPlan.strategyNote ||
                  '系统已根据你的作答表现自动生成 SM-2 间隔复习计划并同步到学习管家定时抽查！'}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 text-left">
              <div className="p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
                <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">本轮完成</div>
                <div className="text-xl font-bold text-[var(--md-sys-color-primary)] mt-0.5 tabular-nums">
                  {cards.length} 词
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
                <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">斩词秒过</div>
                <div className="text-xl font-bold text-emerald-400 mt-0.5 tabular-nums">
                  {slashedIds.length} 词
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
                <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">错词攻克</div>
                <div className="text-xl font-bold text-amber-400 mt-0.5 tabular-nums">
                  {missedIds.length} 词
                </div>
              </div>
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSubMode('plan')}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 shadow-lg"
              >
                <CalendarCheck2 className="w-4 h-4" />
                <span>查看已制定的复习计划</span>
              </button>
              <button
                type="button"
                onClick={handleRestartRound}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>再练一轮</span>
              </button>
            </div>
          </div>
        ) : subMode === 'meaning-quiz' && activeCard ? (
          /* 1. Baicizhan Meaning Quiz Mode (finite queue, only wrong items repeat) */
          <div className="max-w-2xl mx-auto space-y-5 pb-14">
            <div className="flex items-center justify-between text-xs text-[var(--md-sys-color-on-surface-variant)]">
              <div className="flex items-center gap-2">
                <span>
                  阶段 1/2 · 考释义（已过 {meaningDoneIds.length} / {cards.length} · 本阶段剩余 {meaningQueue.length}）
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuizHint((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{showQuizHint ? '隐藏提示' : '提示例句'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSlashMaster}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/30 font-semibold"
                  title="已经彻底记住？一键斩掉，跳过后续拼写！"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>斩！已掌握</span>
                </button>
              </div>
            </div>

            {/* Hero Term + Illustration Card */}
            <div className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-5 md:p-6 grid grid-cols-1 sm:grid-cols-[1fr_210px] gap-5 items-center shadow-lg">
              <div className="space-y-2.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {activeCard.partOfSpeech && (
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                      {activeCard.partOfSpeech}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
                    {activeCard.mastery === 'mastered'
                      ? '已掌握'
                      : activeCard.mastery === 'review'
                        ? '复习中'
                        : '新学'}
                  </span>
                  {missedIds.includes(activeCard.id) && (
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-amber-500/20 text-amber-300 font-medium">
                      错词重练
                    </span>
                  )}
                </div>
                <h1 className="text-2xl md:text-3xl font-bold tracking-tight break-words">
                  {activeCard.term}
                </h1>
                <div className="flex items-center gap-2">
                  {activeCard.phonetic && (
                    <span className="text-sm font-mono text-[var(--md-sys-color-primary)]">
                      {activeCard.phonetic}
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
                    例：{activeCard.example}
                  </p>
                )}
              </div>

              <div className="h-[138px] w-full rounded-2xl overflow-hidden border border-[var(--md-sys-color-outline-variant)]/60">
                {renderCardVisual(activeCard)}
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
                    onClick={() => handlePickMeaning(choice)}
                    className={`text-left p-4 rounded-2xl border transition-all flex items-start gap-3 ${
                      pickedOption !== null && isAnswer
                        ? 'border-emerald-500 bg-emerald-500/15 shadow-md'
                        : pickedOption !== null && isPicked && !isAnswer
                          ? 'border-red-500 bg-red-500/15'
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
              <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-2.5 animate-fade-in-up">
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
                          已加入错词队尾重练 · 正确释义：{activeCard.meaning}
                        </span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleNextAfterMeaning}
                    className="px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
                  >
                    {meaningQueue.length <= 1 && pickedOption.trim() === activeCard.meaning.trim()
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
                    <div>例句：{activeCard.example}</div>
                    {activeCard.exampleTranslation && <div>译文：{activeCard.exampleTranslation}</div>}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : subMode === 'spelling' && activeCard ? (
          /* 2. Spelling Test Mode (NO phonetic shown! Only mistakes repeat!) */
          <div className="max-w-xl mx-auto space-y-5 pb-14">
            <div className="flex items-center justify-between text-xs text-[var(--md-sys-color-on-surface-variant)]">
              <span>
                阶段 2/2 · 拼写默写（剩余 {spellingQueue.length} 词 · 答对即过，仅错词重练）
              </span>
              {missedIds.includes(activeCard.id) && (
                <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-amber-500/20 text-amber-300 font-medium">
                  强化重练
                </span>
              )}
            </div>

            <div className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-6 space-y-4 text-center shadow-lg">
              <div className="h-[150px] max-w-[260px] mx-auto rounded-2xl overflow-hidden border border-[var(--md-sys-color-outline-variant)]/60">
                {renderCardVisual(activeCard)}
              </div>
              <div className="space-y-1">
                <div className="text-lg font-semibold text-[var(--md-sys-color-on-surface)]">
                  <InlineMath text={activeCard.meaning} />
                </div>
                {activeCard.partOfSpeech && (
                  <div className="text-[11px] font-mono text-[var(--md-sys-color-on-surface-variant)]">
                    {activeCard.partOfSpeech}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-center gap-2">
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
                  onClick={() => setRevealChars((n) => Math.min(activeCard.term.length, n + 1))}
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

              <form onSubmit={handleCheckSpelling} className="space-y-3 pt-1">
                <input
                  type="text"
                  value={spellInput}
                  onChange={(e) => {
                    setSpellInput(e.target.value);
                    if (spellChecked !== 'idle') setSpellChecked('idle');
                  }}
                  placeholder="根据释义与配图输入完整拼写..."
                  autoFocus
                  className="w-full px-4 py-3 rounded-2xl text-center text-base font-mono tracking-wider bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] focus:border-[var(--md-sys-color-primary)] outline-none"
                />
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="submit"
                    className="px-6 py-2 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
                  >
                    {spellChecked === 'idle'
                      ? '核对拼写 (Enter)'
                      : spellingQueue.length <= 1 && spellChecked === 'correct'
                        ? '完成本轮通关 🎉'
                        : '下一张 →'}
                  </button>
                </div>
              </form>

              {spellChecked !== 'idle' && (
                <div
                  className={`p-3.5 rounded-2xl text-xs space-y-1.5 ${
                    spellChecked === 'correct'
                      ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
                      : 'bg-red-500/15 border border-red-500/40 text-red-300'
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
                            className={match ? 'text-emerald-300' : 'text-red-300 underline'}
                          >
                            {ch}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {activeCard.explanation && (
                    <div className="text-[var(--md-sys-color-on-surface)] text-left pt-1">
                      {activeCard.explanation}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : subMode === 'flip' ? (
          /* 3. Flip Card & Card Deck Manager */
          <div className="max-w-3xl mx-auto space-y-5 pb-14">
            {activeCard && (
              <div
                onClick={() => setFlipped((v) => !v)}
                className="cursor-pointer rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)]/50 p-6 min-h-[280px] flex flex-col justify-between transition-all shadow-xl"
              >
                <div className="flex items-center justify-between text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                  <span>
                    {flipped ? '背面 · 深度释义与助记' : '正面 · 点击卡片翻转查看解析'}
                  </span>
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => imgUploadRef.current?.click()}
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

                {!flipped ? (
                  <div className="py-4 grid grid-cols-1 sm:grid-cols-[1fr_220px] gap-5 items-center">
                    <div className="space-y-2">
                      <div className="text-3xl font-bold">{activeCard.term}</div>
                      {activeCard.phonetic && (
                        <div className="text-sm font-mono text-[var(--md-sys-color-primary)]">
                          {activeCard.phonetic}
                        </div>
                      )}
                      {activeCard.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {activeCard.tags.map((t) => (
                            <span
                              key={t}
                              className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--md-sys-color-surface-container)]"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="h-[148px] rounded-2xl overflow-hidden border border-[var(--md-sys-color-outline-variant)]/60">
                      {renderCardVisual(activeCard)}
                    </div>
                  </div>
                ) : (
                  <div className="py-3 space-y-3 text-sm">
                    <div className="text-lg font-semibold text-[var(--md-sys-color-primary)]">
                      <InlineMath text={activeCard.meaning} />
                    </div>
                    <div className="text-xs leading-relaxed">
                      <MathMarkdown content={activeCard.explanation} />
                    </div>
                    {activeCard.example && (
                      <div className="p-3 rounded-2xl bg-[var(--md-sys-color-surface-container)] text-xs space-y-1">
                        <div className="font-medium">{activeCard.example}</div>
                        {activeCard.exampleTranslation && (
                          <div className="text-[var(--md-sys-color-on-surface-variant)]">
                            {activeCard.exampleTranslation}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div
                  onClick={(e) => e.stopPropagation()}
                  className="flex items-center justify-between pt-3 border-t border-[var(--md-sys-color-outline-variant)]/50"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setFlipped(false);
                      setFlipIdx((i) => (i - 1 + cards.length) % Math.max(1, cards.length));
                    }}
                    className="px-3 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)]"
                  >
                    ← 上一张
                  </button>
                  <span className="text-xs font-mono text-[var(--md-sys-color-on-surface-variant)]">
                    {flipIdx + 1} / {cards.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFlipped(false);
                      setFlipIdx((i) => (i + 1) % Math.max(1, cards.length));
                    }}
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
                  onClick={handleRestartRound}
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
                    onClick={() => {
                      setFlipIdx(idx);
                      setFlipped(false);
                    }}
                    className={`p-3 rounded-2xl border cursor-pointer flex items-center justify-between gap-2 transition-all ${
                      idx === flipIdx
                        ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/30'
                        : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">
                        {c.term}{' '}
                        {c.phonetic && (
                          <span className="font-mono font-normal opacity-70">{c.phonetic}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] truncate">
                        {c.meaning}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateDeck((d) => ({
                          ...d,
                          cards: d.cards.filter((x) => x.id !== c.id),
                        }));
                        setMeaningQueue((q) => q.filter((x) => x !== c.id));
                        setSpellingQueue((q) => q.filter((x) => x !== c.id));
                      }}
                      className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-red-400 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* 4. Spaced Repetition Review Plan */
          <div className="max-w-2xl mx-auto space-y-5 pb-14">
            <div className="grid grid-cols-3 gap-3">
              <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
                <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">今日待复习</div>
                <div className="text-2xl font-bold text-[var(--md-sys-color-primary)] mt-1 tabular-nums">
                  {stats.dueToday}
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
                <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">已彻底掌握</div>
                <div className="text-2xl font-bold text-emerald-400 mt-1 tabular-nums">
                  {stats.mastered}
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
                <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">强化巩固中</div>
                <div className="text-2xl font-bold text-amber-400 mt-1 tabular-nums">
                  {stats.learning}
                </div>
              </div>
            </div>

            {/* 7-Day Forecast Bar Chart */}
            <div className="p-5 rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-3">
              <div className="text-xs font-semibold">未来 7 天艾宾浩斯 / SM-2 复习负荷预测</div>
              <div className="grid grid-cols-7 gap-2 items-end h-28 pt-2">
                {stats.forecast.map((f) => {
                  const maxVal = Math.max(...stats.forecast.map((x) => x.count), 1);
                  const hPct = Math.max(8, Math.round((f.count / maxVal) * 100));
                  return (
                    <div key={f.day} className="flex flex-col items-center gap-1 h-full justify-end">
                      <span className="text-[10px] font-mono text-[var(--md-sys-color-on-surface-variant)]">
                        {f.count}
                      </span>
                      <div
                        style={{ height: `${hPct}%` }}
                        className={`w-full rounded-t-lg transition-all ${
                          f.day === 0
                            ? 'bg-[var(--md-sys-color-primary)]'
                            : 'bg-[var(--md-sys-color-primary)]/45'
                        }`}
                      />
                      <span className="text-[10px] text-[var(--md-sys-color-on-surface-variant)]">
                        {f.day === 0 ? '今天' : `+${f.day}天`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Editable Daily Plan + Sync to Study Concierge Schedule */}
            <div className="p-5 rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-4 text-xs">
              <div className="font-semibold text-sm">每日复习目标配置</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                    每日新学卡片数
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={deck.reviewPlan.dailyNewLimit}
                    onChange={(e) =>
                      updateDeck((d) => ({
                        ...d,
                        reviewPlan: {
                          ...d.reviewPlan,
                          dailyNewLimit: Math.max(1, Number(e.target.value) || 10),
                        },
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                    每日复习上限
                  </span>
                  <input
                    type="number"
                    min={5}
                    max={400}
                    value={deck.reviewPlan.dailyReviewLimit}
                    onChange={(e) =>
                      updateDeck((d) => ({
                        ...d,
                        reviewPlan: {
                          ...d.reviewPlan,
                          dailyReviewLimit: Math.max(5, Number(e.target.value) || 20),
                        },
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                    每日提醒时间
                  </span>
                  <input
                    type="time"
                    value={deck.reviewPlan.reminderTime ?? '20:30'}
                    onChange={(e) =>
                      updateDeck((d) => ({
                        ...d,
                        reviewPlan: { ...d.reviewPlan, reminderTime: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
                  />
                </label>
              </div>
              {deck.reviewPlan.strategyNote && (
                <p className="text-[11.5px] text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                  复习策略：{deck.reviewPlan.strategyNote}
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  addStudySchedule({
                    title: `${deck.title} · 每日词卡复习`,
                    topic: deck.title,
                    prompt: `请打开知识小卡模式带我复习《${deck.title}》，重点考我薄弱词条的释义和拼写！`,
                    kind: 'flashcard-review',
                    scheduleLabel: `每天 ${deck.reviewPlan.reminderTime ?? '20:30'} 复习`,
                    intervalMinutes: 1440,
                    nextRunAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
                    enabled: true,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
              >
                <Check className="w-3.5 h-3.5" />
                <span>同步到学习管家定时抽查</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
