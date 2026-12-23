import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  planAutoNarration,
  reconcileAutoPlayHandledKey,
} from '../src/utils/narrationAutoPlay.ts';

const read = (relative: string) => fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');

test('toggling auto-play on with missing/stale speech completion releases handled claim instead of deadlocking at idle', () => {
  const stepKey = 's1:4:例3';
  const released = reconcileAutoPlayHandledKey({
    autoAdvanceEnabled: true,
    wasAutoAdvanceEnabled: false,
    shouldSpeak: true,
    isSpeaking: false,
    handledKey: stepKey,
    stepKey,
    completionMatches: false,
    completionOutcome: null,
  });
  assert.equal(released, '');
  assert.equal(
    planAutoNarration({
      eligible: true,
      shouldSpeak: true,
      shouldAutoAdvance: true,
      shouldPlayFinal: false,
      isSpeaking: false,
      handledCurrent: released === stepKey,
      completionMatches: false,
      completionOutcome: null,
    }),
    'speak',
  );
  // Already-enabled re-renders must still stay claimed to prevent loops.
  assert.equal(
    reconcileAutoPlayHandledKey({
      autoAdvanceEnabled: true,
      wasAutoAdvanceEnabled: true,
      shouldSpeak: true,
      isSpeaking: false,
      handledKey: stepKey,
      stepKey,
      completionMatches: false,
      completionOutcome: null,
    }),
    stepKey,
  );
  // Natural completion must still advance instead of replaying.
  assert.equal(
    reconcileAutoPlayHandledKey({
      autoAdvanceEnabled: true,
      wasAutoAdvanceEnabled: false,
      shouldSpeak: true,
      isSpeaking: false,
      handledKey: stepKey,
      stepKey,
      completionMatches: true,
      completionOutcome: 'completed',
    }),
    stepKey,
  );
});

test('speechActions deduplicates concurrent prepareNarrationBeats and stamps source before awaiting prepare', () => {
  const speech = read('src/store/actions/speechActions.ts');
  assert.match(speech, /let activePrepare: \{ key: string; promise: Promise<NarrationReadState \| null> \} \| null = null;/);
  assert.match(speech, /if \(!regenerate && activePrepare\?\.key === prepareKey\) \{[\s\S]{0,200}?return activePrepare\.promise;/);
  assert.match(speech, /readScriptInflight\.clear\(\);\s+narrationPrepareSeq \+= 1;\s+activePrepare = null;/);
  assert.match(speech, /ttsPlayback: \{ source, segmentIndex: initialSegment, active: true \},/);
  // Prepare and early returns must live inside the unified try...finally so isTtsSpeaking and lastSpeechCompletion never leak.
  const speakStart = speech.indexOf('speakNarration: async (beats, startSegment = 0) => {');
  const outerTry = speech.indexOf('try {', speakStart);
  const prepareCall = speech.indexOf('get().prepareNarrationBeats(normalized)', speakStart);
  assert.ok(speakStart > 0 && outerTry > speakStart && prepareCall > outerTry);

  // Persisting ttsScript metadata onto focusBeats must not tear down an active reading-time countdown.
  const controller = read('src/components/StepAutoController.tsx');
  const effectStart = controller.indexOf('reconcileAutoPlayHandledKey(');
  const depsStart = controller.indexOf('}, [', effectStart);
  const depsEnd = controller.indexOf(']);', depsStart);
  const deps = controller.slice(depsStart, depsEnd);
  assert.doesNotMatch(deps, /\bfocusBeats\b/);
  assert.match(deps, /\bnarrationSource\b/);
});
