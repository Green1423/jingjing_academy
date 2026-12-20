import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { planAutoNarration, reconcileAutoReadHandledKey } from '../src/utils/narrationAutoPlay.ts';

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

test('enabling auto-read mid-Step releases only the muted claim and launches the visible narration', () => {
  const stepKey = 'session:1:pending narration';
  // Voice-off render claims the current Step as intentionally silent.
  const mutedKey = reconcileAutoReadHandledKey({ autoReadEnabled: false, wasEnabled: false, handledKey: '', stepKey });
  assert.equal(mutedKey, stepKey);
  // While muted the same claimed Step uses the reading-time branch, never speech.
  assert.equal(
    planAutoNarration({ ...base, shouldSpeak: false, handledCurrent: mutedKey === stepKey, completionOutcome: null, completionMatches: false }),
    'timed-advance',
  );
  // The off→on transition releases that claim; the normal planner then launches speech.
  const enabledKey = reconcileAutoReadHandledKey({ autoReadEnabled: true, wasEnabled: false, handledKey: mutedKey, stepKey });
  assert.equal(enabledKey, '');
  assert.equal(
    planAutoNarration({ ...base, shouldSpeak: true, handledCurrent: enabledKey === stepKey, completionOutcome: null, completionMatches: false }),
    'speak',
  );
  // Once launched, re-renders retain the handled claim (no duplicate speech).
  const afterLaunch = reconcileAutoReadHandledKey({ autoReadEnabled: true, wasEnabled: true, handledKey: stepKey, stepKey });
  assert.equal(afterLaunch, stepKey);
  assert.equal(planAutoNarration({ ...base, handledCurrent: afterLaunch === stepKey, isSpeaking: true }), 'wait');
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

test('disabling auto-voice stops speech but keeps auto-advance on its reading-time path', () => {
  // stopSpeaking records cancelled, but with voice now off the transition must
  // neither advance immediately nor clear the user's auto-advance setting.
  assert.equal(
    planAutoNarration({
      ...base,
      shouldSpeak: false,
      completionOutcome: 'cancelled',
      completionMatches: true,
    }),
    'timed-advance',
  );
  const actions = fs.readFileSync(new URL('../src/store/actions/speechActions.ts', import.meta.url), 'utf8');
  const stop = actions.slice(actions.indexOf('stopSpeaking: () =>'), actions.indexOf('persistNarrationTtsScripts:'));
  assert.ok(!stop.includes('autoAdvanceStep'));
  assert.ok(!stop.includes('setAutoAdvanceStep'));
});

test('ineligible views and switched-off final auto-play are idle', () => {
  assert.equal(planAutoNarration({ ...base, eligible: false, handledCurrent: false }), 'idle');
  assert.equal(
    planAutoNarration({ ...base, shouldAutoAdvance: false, shouldPlayFinal: false }),
    'idle',
  );
});
