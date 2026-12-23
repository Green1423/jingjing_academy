import { shouldIgnoreStageShortcut } from '@/utils/stageShortcuts';
import { usePanelPresence } from '@/utils/motion';
import React, { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { FlashcardDeck } from '@/types/models';
import { FlashcardAddDrawer } from './flashcard/FlashcardAddDrawer';
import { FlashcardEmptyState } from './flashcard/FlashcardEmptyState';
import { FlashcardHeader } from './flashcard/FlashcardHeader';
import { FlipCardsView } from './flashcard/FlipCardsView';
import { MeaningQuizView } from './flashcard/MeaningQuizView';
import { ReviewPlanView } from './flashcard/ReviewPlanView';
import { RoundCompleteView } from './flashcard/RoundCompleteView';
import { SpellingQuizView } from './flashcard/SpellingQuizView';
import { useFlashcardStudy } from './flashcard/useFlashcardStudy';
import { useQuickAddCard } from './flashcard/useQuickAddCard';
import { onStageMenuAction } from '@/components/contextmenu/stageMenuBus';

/**
 * Baicizhan-inspired Knowledge & Vocabulary Flashcard Studio:
 * - Finite non-looping guided flow: Meaning Quiz (re-queues ONLY mistakes) -> auto-advances
 *   to Spelling Quiz (NO phonetic shown, re-queues ONLY mistakes) -> Congratulations + Auto Review Plan!
 * - Single-word quick add (just type a word, optionally auto-enrich with AI).
 * - Flip & Manage deck + SM-2 7-day Review Plan synced to Study Concierge.
 */
export const FlashcardStageView: React.FC = () => {
  const {
    flashcardDeck,
    schedules,
    docTitle,
    activeSessionId,
    mutateDocument,
    sendPrompt,
    isRunning,
    speakText,
    addStudySchedule,
    triggerSystemConciergeSync,
    showToast,
  } = useAcademyStore(
    useShallow((s) => ({
      flashcardDeck: s.doc.flashcardDeck,
      schedules: s.doc.schedules,
      docTitle: s.doc.title,
      activeSessionId: s.activeSessionId,
      mutateDocument: s.mutateDocument,
      sendPrompt: s.sendPrompt,
      isRunning: s.isRunning,
      speakText: s.speakText,
      addStudySchedule: s.addStudySchedule,
      triggerSystemConciergeSync: s.triggerSystemConciergeSync,
      showToast: s.showToast,
    })),
  );

  const deck = flashcardDeck ?? null;
  const cards = deck?.cards ?? [];

  const updateDeck = (fn: (d: FlashcardDeck) => FlashcardDeck) => {
    mutateDocument((prev) =>
      prev.flashcardDeck ? { ...prev, flashcardDeck: fn(prev.flashcardDeck) } : prev,
    );
  };

  const {
    subMode,
    setSubMode,
    meaningQueue,
    spellingQueue,
    meaningDoneIds,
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
  } = useFlashcardStudy({
    deck,
    cards,
    schedules,
    updateDeck,
    addStudySchedule,
    triggerSystemConciergeSync,
    sourceSessionId: activeSessionId,
    showToast,
  });

  const { addingCard, setAddingCard, form, handleAddSingleWord } = useQuickAddCard({
    deck,
    updateDeck,
    mutateDocument,
    isRunning,
    sendPrompt,
    showToast,
    appendToMeaningQueue,
  });

  const addDrawer = usePanelPresence(addingCard);
  const imgUploadRef = useRef<HTMLInputElement>(null);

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

  const handleRequestImageUpload = () => {
    imgUploadRef.current?.click();
  };

  useEffect(() => {
    return onStageMenuAction((action) => {
      switch (action.type) {
        case 'flashcard:toggle-add':
          setAddingCard((v) => !v);
          return;
        case 'flashcard:set-mode':
          handleSelectSubMode(action.mode);
          return;
        case 'flashcard:restart':
          handleRestartRound();
          return;
        default:
          return;
      }
    });
  }, [setAddingCard, handleSelectSubMode, handleRestartRound]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreStageShortcut(e)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const lower = e.key.toLowerCase();
      if (lower === 'a') {
        e.preventDefault();
        setAddingCard((v) => !v);
      } else if (lower === 'r' && activeCard) {
        e.preventDefault();
        void speakText(activeCard.term);
      } else if (lower === 'h' && subMode === 'meaning-quiz') {
        e.preventDefault();
        setShowQuizHint((v) => !v);
      } else if (subMode === 'flip') {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          handleToggleFlip();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          handlePrevCard();
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          handleNextCard();
        }
      } else if (subMode === 'meaning-quiz' && ['1', '2', '3', '4'].includes(e.key)) {
        const option = quizChoices[Number(e.key) - 1];
        if (option !== undefined && pickedOption === null) {
          e.preventDefault();
          handlePickMeaning(option);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeCard,
    subMode,
    quizChoices,
    pickedOption,
    setAddingCard,
    speakText,
    setShowQuizHint,
    handleToggleFlip,
    handlePrevCard,
    handleNextCard,
    handlePickMeaning,
  ]);

  if (!deck) {
    return (
      <FlashcardEmptyState
        newTerm={form.newTerm}
        isRunning={isRunning}
        onNewTermChange={form.setNewTerm}
        onAddSingleWordWithAi={() => void handleAddSingleWord(true)}
        onGenerateDeck={() => {
          void sendPrompt(
            `请围绕《${docTitle}》调用 flashcard_create_deck 生成 8 张百词斩风格知识小卡（含音标、精美 SVG 场景配图、核心释义、深度记忆解析、例句、3 个干扰释义，并制定每日复习计划）。`,
            false,
            null,
          );
        }}
      />
    );
  }

  return (
    <div className="w-full h-full flex flex-col bg-[var(--md-sys-color-surface)] overflow-hidden">
      <input
        ref={imgUploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleUploadCardImage}
      />

      {/* Top Mode Bar + Quick "+ 加一个词" Button */}
      <FlashcardHeader
        deck={deck}
        masteredCount={stats.mastered}
        cardCount={cards.length}
        streak={streak}
        subMode={subMode}
        onToggleAddCard={() => setAddingCard((v) => !v)}
        onSelectSubMode={handleSelectSubMode}
      />

      {/* Quick Single-Word Add Drawer */}
      {addDrawer.mounted && (
        <FlashcardAddDrawer
          presence={addDrawer.props}
          form={form}
          isRunning={isRunning}
          onClose={() => setAddingCard(false)}
          onAddPlain={() => void handleAddSingleWord(false)}
          onAddWithAi={() => void handleAddSingleWord(true)}
        />
      )}

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-4 md:p-7">
        {/* Congratulations Screen when ALL Meaning & Spelling items are finished! */}
        {roundComplete && (subMode === 'meaning-quiz' || subMode === 'spelling') ? (
          <RoundCompleteView
            deck={deck}
            cardCount={cards.length}
            slashedCount={slashedIds.length}
            missedCount={missedIds.length}
            onOpenPlan={() => setSubMode('plan')}
            onRestart={handleRestartRound}
          />
        ) : subMode === 'meaning-quiz' && activeCard ? (
          <MeaningQuizView
            activeCard={activeCard}
            meaningQueueLength={meaningQueue.length}
            meaningDoneCount={meaningDoneIds.length}
            cardCount={cards.length}
            missedIds={missedIds}
            quizChoices={quizChoices}
            pickedOption={pickedOption}
            showQuizHint={showQuizHint}
            speakText={speakText}
            onToggleHint={() => setShowQuizHint((v) => !v)}
            onSlashMaster={handleSlashMaster}
            onPickMeaning={handlePickMeaning}
            onNextAfterMeaning={handleNextAfterMeaning}
          />
        ) : subMode === 'spelling' && activeCard ? (
          <SpellingQuizView
            activeCard={activeCard}
            spellingQueueLength={spellingQueue.length}
            missedIds={missedIds}
            spellInput={spellInput}
            spellChecked={spellChecked}
            revealChars={revealChars}
            speakText={speakText}
            onSpellInputChange={handleSpellInputChange}
            onRevealMore={handleRevealMore}
            onCheckSpelling={handleCheckSpelling}
          />
        ) : subMode === 'flip' ? (
          <FlipCardsView
            cards={cards}
            activeCard={activeCard}
            flipIdx={flipIdx}
            flipped={flipped}
            speakText={speakText}
            onToggleFlip={handleToggleFlip}
            onPrevCard={handlePrevCard}
            onNextCard={handleNextCard}
            onSelectCard={handleSelectCard}
            onDeleteCard={handleDeleteCard}
            onRequestImageUpload={handleRequestImageUpload}
            onRestartRound={handleRestartRound}
          />
        ) : (
          <ReviewPlanView
            deck={deck}
            stats={stats}
            updateDeck={updateDeck}
            addStudySchedule={addStudySchedule}
          />
        )}
      </div>
    </div>
  );
};
