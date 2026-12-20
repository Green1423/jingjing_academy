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
  | 'timed-final';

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
    return shouldAutoAdvance ? 'pause-then-advance' : 'idle';
  }

  // Auto-read is off (voice-off auto-play, or a manual read completed earlier).
  // A completed real playback still earns the breathing pause; everything else
  // follows the same reading-time page timeline as before.
  if (completionMatches && completionOutcome === 'completed') {
    return shouldAutoAdvance ? 'pause-then-advance' : 'idle';
  }
  return shouldAutoAdvance ? 'timed-advance' : 'timed-final';
}
