import type { StepSnapshot } from '@/types/models';

/**
 * S1/S2... is a read-only projection of committed, file-scoped Step snapshots.
 * Models cannot mint these labels through canvas_upsert_card. A card receives
 * the first committed Step whose snapshot contains it; uncommitted cards have
 * no badge at all.
 */
export function deriveCommittedCardStepBadges(
  steps: ReadonlyArray<Pick<StepSnapshot, 'stepIndex' | 'cards'>> | null | undefined,
): Record<string, number> {
  const badges: Record<string, number> = {};
  const ordered = [...(steps ?? [])]
    .filter((step) => Number.isInteger(step.stepIndex) && step.stepIndex > 0)
    .sort((a, b) => a.stepIndex - b.stepIndex);
  for (const step of ordered) {
    for (const card of step.cards ?? []) {
      if (Number.isInteger(step.stepIndex) && step.stepIndex > 0) {
        if (badges[card.id] === undefined) badges[card.id] = step.stepIndex;
      }
    }
  }
  return badges;
}
