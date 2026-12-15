import { useState } from 'react';
import type { AcademyStore } from '@/store/types';
import type { FlashcardDeck, FlashcardItem } from '@/types/models';
import type { FlashcardDeckUpdater } from './flashcardLogic';

/** Field values + setters shared by the empty state and the quick-add drawer. */
export interface QuickAddFormState {
  newTerm: string;
  newPhonetic: string;
  newMeaning: string;
  newExample: string;
  setNewTerm: (value: string) => void;
  setNewPhonetic: (value: string) => void;
  setNewMeaning: (value: string) => void;
  setNewExample: (value: string) => void;
}

interface UseQuickAddCardOptions {
  deck: FlashcardDeck | null;
  updateDeck: FlashcardDeckUpdater;
  mutateDocument: AcademyStore['mutateDocument'];
  isRunning: boolean;
  sendPrompt: AcademyStore['sendPrompt'];
  showToast: AcademyStore['showToast'];
  appendToMeaningQueue: (cardId: string) => void;
}

/** Single-word quick add: creates the card locally, then optionally asks AI to enrich it. */
export function useQuickAddCard({
  deck,
  updateDeck,
  mutateDocument,
  isRunning,
  sendPrompt,
  showToast,
  appendToMeaningQueue,
}: UseQuickAddCardOptions) {
  // Single-word / Quick Add Card drawer
  const [addingCard, setAddingCard] = useState(false);
  const [newTerm, setNewTerm] = useState('');
  const [newPhonetic, setNewPhonetic] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [newExplanation, setNewExplanation] = useState('');
  const [newExample, setNewExample] = useState('');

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
      appendToMeaningQueue(item.id);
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

  const form: QuickAddFormState = {
    newTerm,
    newPhonetic,
    newMeaning,
    newExample,
    setNewTerm,
    setNewPhonetic,
    setNewMeaning,
    setNewExample,
  };

  return { addingCard, setAddingCard, form, handleAddSingleWord };
}
