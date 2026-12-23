/**
 * Pure automatic-narration decision table.
 *
 * Auto-play is deliberately driven by the real speech run's completion record:
 * a React effect may be torn down and re-run (toggle, settings, persisted read
 * scripts, a new Step), while audio playback keeps going in the store. A
 * re-entry must never restart that playback or start an estimated countdown
 * alongside it.
 */
export type SpeechOutcome = 'completed' | 'failed' | 'cancelled';

export type AutoNarrationPlan =
  | 'idle'
  | 'speak'
  | 'wait'
  | 'pause-then-advance'
  | 'timed-advance'
  | 'timed-final'
  | 'final-complete';

/**
 * Auto-read defaults to off, so the live controller marks the visible Step as
 * "seen" while muted. If the learner turns auto-read on for that same Step, the
 * off→on transition must release that claim so the planner can choose `speak`.
 * Already-on re-renders (and manual playback in progress) keep their claim.
 */
export function reconcileAutoReadHandledKey(input: {
  autoReadEnabled: boolean;
  wasEnabled: boolean;
  handledKey: string;
  stepKey: string;
}): string {
  if (!input.autoReadEnabled) return input.stepKey;
  return input.wasEnabled ? input.handledKey : '';
}

/**
 * When a learner pauses auto-play mid-Step (cancelling speech) and later clicks
 * the auto-play button to resume, the OFF->ON transition releases the handled
 * claim for that cancelled Step so `planAutoNarration` can resume from the
 * currently visible narration segment instead of stalling at `idle`.
 */
export function reconcileAutoPlayHandledKey(input: {
  autoAdvanceEnabled: boolean;
  wasAutoAdvanceEnabled: boolean;
  shouldSpeak: boolean;
  isSpeaking: boolean;
  handledKey: string;
  stepKey: string;
  completionMatches: boolean;
  completionOutcome: SpeechOutcome | null;
}): string {
  if (
    !input.autoAdvanceEnabled ||
    input.wasAutoAdvanceEnabled ||
    !input.shouldSpeak ||
    input.isSpeaking ||
    input.handledKey !== input.stepKey
  ) {
    return input.handledKey;
  }
  if (!input.completionMatches || input.completionOutcome === 'cancelled') {
    return '';
  }
  return input.handledKey;
}

/**
 * Compute remaining reading-time duration and relative page boundaries starting
 * from `startPageIndex`, so resuming voice-off auto-play continues from the
 * current visible page instead of resetting to page 0.
 */
export function computeRemainingNarrationTimeline(
  pageCosts: number[],
  startPageIndex: number,
  fullTotalMs?: number,
): { startPage: number; remainingMs: number; pageBoundaries: number[] } {
  const safeCosts = pageCosts.map((cost) => Math.max(1, Number.isFinite(cost) ? cost : 1));
  if (safeCosts.length === 0) {
    const fallbackMs = Math.max(0, fullTotalMs ?? 0);
    return { startPage: 0, remainingMs: fallbackMs, pageBoundaries: [] };
  }
  const startPage = Math.min(Math.max(0, Math.floor(startPageIndex)), safeCosts.length - 1);
  const fullCostSum = safeCosts.reduce((sum, cost) => sum + cost, 0) || 1;
  const remainingCosts = safeCosts.slice(startPage);
  const remainingCostSum = remainingCosts.reduce((sum, cost) => sum + cost, 0) || 1;
  const remainingMs =
    fullTotalMs !== undefined && Number.isFinite(fullTotalMs) && fullTotalMs > 0
      ? Math.max(400, Math.round((fullTotalMs * remainingCostSum) / fullCostSum))
      : remainingCostSum;
  const pageBoundaries: number[] = [];
  let cumulative = 0;
  for (const cost of remainingCosts) {
    cumulative += cost;
    pageBoundaries.push((remainingMs * cumulative) / remainingCostSum);
  }
  return { startPage, remainingMs, pageBoundaries };
}

export function planAutoNarration(input: {
  eligible: boolean;
  shouldSpeak: boolean;
  shouldAutoAdvance: boolean;
  shouldPlayFinal: boolean;
  isSpeaking: boolean;
  handledCurrent: boolean;
  completionMatches: boolean;
  completionOutcome: SpeechOutcome | null;
}): AutoNarrationPlan {
  const {
    eligible,
    shouldSpeak,
    shouldAutoAdvance,
    shouldPlayFinal,
    isSpeaking,
    handledCurrent,
    completionMatches,
    completionOutcome,
  } = input;
  if (!eligible) return 'idle';
  // Audio is authoritative even when the setting that launched it has changed.
  if (isSpeaking) return 'wait';
  if (shouldSpeak && !handledCurrent) return 'speak';

  const advanceAllowed = shouldAutoAdvance || shouldPlayFinal;
  if (!advanceAllowed) return 'idle';

  if (shouldSpeak) {
    // Auto-read owns this Step. With no completion record the run was
    // superseded/cancelled or has not written its outcome yet: never time out
    // the screen in parallel with it.
    if (!completionMatches) return 'idle';
    if (completionOutcome === 'cancelled') return 'idle';
    if (completionOutcome === 'failed') {
      return shouldAutoAdvance ? 'timed-advance' : 'timed-final';
    }
    if (completionOutcome !== 'completed') return 'idle';
    return shouldAutoAdvance ? 'pause-then-advance' : shouldPlayFinal ? 'final-complete' : 'idle';
  }

  // Auto-read is off (voice-off auto-play, or a manual read completed earlier).
  // A completed real playback still earns the breathing pause; everything else
  // follows the same reading-time page timeline as before.
  if (completionMatches && completionOutcome === 'completed') {
    return shouldAutoAdvance ? 'pause-then-advance' : shouldPlayFinal ? 'final-complete' : 'idle';
  }
  return shouldAutoAdvance ? 'timed-advance' : 'timed-final';
}
