import type { FlashcardDeck, FlashcardItem } from '@/types/models';

export type StudySubMode = 'meaning-quiz' | 'spelling' | 'flip' | 'plan';

export type SpellingCheckState = 'idle' | 'correct' | 'wrong';

export type FlashcardDeckUpdater = (fn: (deck: FlashcardDeck) => FlashcardDeck) => void;

/** Pure SM-2 spaced repetition updater */
export function applySm2(card: FlashcardItem, quality: 1 | 3 | 5): FlashcardItem {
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

/** Build deterministic 4-choice options for Baicizhan meaning quiz */
export function buildQuizChoices(
  activeCard: FlashcardItem | null,
  deck: FlashcardDeck | null,
): string[] {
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
}

export interface FlashcardReviewStats {
  mastered: number;
  learning: number;
  dueToday: number;
  forecast: { day: number; count: number }[];
}

/** Review statistics for Plan tab */
export function computeReviewStats(cards: FlashcardItem[]): FlashcardReviewStats {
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
}
