import type { CanvasCard } from '@/types/models';

/**
 * Per-turn three-way guard for AI canvas mutations.
 *
 * A teaching turn runs against an isolated document snapshot. While the model is
 * thinking/prefetching, the learner may create or edit note cards in the live
 * canvas. Applying the snapshot verbatim would swallow those cards. We track the
 * cards seen at turn start (JSON baseline), accept AI updates for cards the learner
 * did not touch, and keep locally created/edited cards. The AI has no card-delete
 * tool, so a live card missing from an incoming snapshot is always preserved.
 */
export interface TurnCardMergeState {
  baseline: Map<string, string>;
  protectedIds: Set<string>;
}

export function createTurnCardMergeState(cards: readonly CanvasCard[]): TurnCardMergeState {
  return {
    baseline: new Map(cards.map((card) => [card.id, JSON.stringify(card)])),
    protectedIds: new Set(),
  };
}

export function mergeTurnCards(
  incoming: readonly CanvasCard[],
  currentLocal: readonly CanvasCard[],
  state: TurnCardMergeState,
): CanvasCard[] {
  const localById = new Map(currentLocal.map((card) => [card.id, card]));
  const incomingIds = new Set(incoming.map((card) => card.id));
  const merged: CanvasCard[] = [];

  for (const item of incoming) {
    const local = localById.get(item.id);
    if (local) {
      const localJson = JSON.stringify(local);
      const baseline = state.baseline.get(item.id);
      if (state.protectedIds.has(item.id)) {
        merged.push(local);
        continue;
      }
      if (baseline === undefined) {
        // Same id as a card the learner created during this turn: learner owns it.
        state.protectedIds.add(item.id);
        merged.push(local);
        continue;
      }
      if (localJson !== baseline && localJson !== JSON.stringify(item)) {
        // The learner edited this card after the AI snapshot was prepared.
        state.protectedIds.add(item.id);
        merged.push(local);
        continue;
      }
    }
    merged.push(item);
    state.baseline.set(item.id, JSON.stringify(item));
  }

  for (const local of currentLocal) {
    if (incomingIds.has(local.id)) continue;
    if (!state.baseline.has(local.id)) state.protectedIds.add(local.id);
    merged.push(local);
  }
  return merged;
}
