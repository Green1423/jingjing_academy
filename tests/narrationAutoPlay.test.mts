import assert from 'node:assert/strict';
import test from 'node:test';

import { planAutoNarration } from '../src/utils/narrationAutoPlay.ts';

const base = {
  eligible: true,
  shouldSpeak: true,
  shouldAutoAdvance: true,
  shouldPlayFinal: false,
  isSpeaking: false,
  handledCurrent: true,
  completionMatches: true,
  completionOutcome: 'completed' as const,
};

test('a new Step launches exactly one speech run', () => {
  assert.equal(planAutoNarration({ ...base, handledCurrent: false, completionOutcome: null }), 'speak');
});

test('toggling auto-play while clips play waits, never restarts or starts a parallel countdown', () => {
  assert.equal(planAutoNarration({ ...base, isSpeaking: true, completionOutcome: null }), 'wait');
  // A manual click can start TTS before this effect has handled the new Step.
  assert.equal(
    planAutoNarration({ ...base, isSpeaking: true, handledCurrent: false, completionOutcome: null }),
    'wait',
  );
  // Even reading-time fallback for another state must wait for the live audio.
  assert.equal(
    planAutoNarration({ ...base, shouldSpeak: false, isSpeaking: true, completionOutcome: null }),
    'wait',
  );
  assert.equal(
    planAutoNarration({ ...base, shouldAutoAdvance: false, shouldPlayFinal: true, isSpeaking: true }),
    'wait',
  );
});

test('natural playback completion advances only after the breathing pause', () => {
  assert.equal(planAutoNarration(base), 'pause-then-advance');
  assert.equal(
    planAutoNarration({ ...base, shouldAutoAdvance: false, shouldPlayFinal: true }),
    'idle',
  );
});

test('cancelled speech never falls through into estimated auto-advance', () => {
  assert.equal(planAutoNarration({ ...base, completionOutcome: 'cancelled' }), 'idle');
  assert.equal(
    planAutoNarration({ ...base, completionOutcome: 'cancelled', shouldPlayFinal: true, shouldAutoAdvance: false }),
    'idle',
  );
});

test('true synthesis failure falls back to timed pages for normal and final Steps', () => {
  assert.equal(planAutoNarration({ ...base, completionOutcome: 'failed' }), 'timed-advance');
  assert.equal(
    planAutoNarration({ ...base, completionOutcome: 'failed', shouldPlayFinal: true, shouldAutoAdvance: false }),
    'timed-final',
  );
  // Failure never bypasses an off auto-advance switch.
  assert.equal(
    planAutoNarration({ ...base, shouldAutoAdvance: false, completionOutcome: 'failed' }),
    'idle',
  );
});

test('missing or stale completion cannot start a timer while auto-read owns the Step', () => {
  assert.equal(planAutoNarration({ ...base, completionOutcome: null }), 'idle');
  assert.equal(planAutoNarration({ ...base, completionMatches: false }), 'idle');
});

test('voice-off auto-play uses the timed timeline and can still finish final pages', () => {
  assert.equal(
    planAutoNarration({ ...base, shouldSpeak: false, completionMatches: false, completionOutcome: null }),
    'timed-advance',
  );
  assert.equal(
    planAutoNarration({
      ...base,
      shouldSpeak: false,
      shouldAutoAdvance: false,
      shouldPlayFinal: true,
      completionMatches: false,
      completionOutcome: null,
    }),
    'timed-final',
  );
  // A manual playback that just finished also earns the short pause.
  assert.equal(
    planAutoNarration({ ...base, shouldSpeak: false }),
    'pause-then-advance',
  );
});

test('ineligible views and switched-off final auto-play are idle', () => {
  assert.equal(planAutoNarration({ ...base, eligible: false, handledCurrent: false }), 'idle');
  assert.equal(
    planAutoNarration({ ...base, shouldAutoAdvance: false, shouldPlayFinal: false }),
    'idle',
  );
});
