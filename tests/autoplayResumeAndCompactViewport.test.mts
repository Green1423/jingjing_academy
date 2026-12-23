import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  computeRemainingNarrationTimeline,
  planAutoNarration,
  reconcileAutoPlayHandledKey,
} from '../src/utils/narrationAutoPlay.ts';
import { classifyViewportProfile } from '../src/hooks/useViewportProfile.ts';

const read = (relative: string) => fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');

test('resuming auto-play after pausing cancelled speech releases handled claim once and resumes playback', () => {
  const stepKey = 's1:2:hello';
  // While already enabled or still speaking, never release the claim.
  assert.equal(
    reconcileAutoPlayHandledKey({
      autoAdvanceEnabled: true,
      wasAutoAdvanceEnabled: true,
      shouldSpeak: true,
      isSpeaking: false,
      handledKey: stepKey,
      stepKey,
      completionMatches: true,
      completionOutcome: 'cancelled',
    }),
    stepKey,
  );
  assert.equal(
    reconcileAutoPlayHandledKey({
      autoAdvanceEnabled: true,
      wasAutoAdvanceEnabled: false,
      shouldSpeak: true,
      isSpeaking: true,
      handledKey: stepKey,
      stepKey,
      completionMatches: true,
      completionOutcome: 'cancelled',
    }),
    stepKey,
  );
  // Natural completion stays completed (must not replay).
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
  // OFF -> ON transition after cancelled speech releases the handled claim so planner speaks.
  const released = reconcileAutoPlayHandledKey({
    autoAdvanceEnabled: true,
    wasAutoAdvanceEnabled: false,
    shouldSpeak: true,
    isSpeaking: false,
    handledKey: stepKey,
    stepKey,
    completionMatches: true,
    completionOutcome: 'cancelled',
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
      completionMatches: true,
      completionOutcome: 'cancelled',
    }),
    'speak',
  );
});

test('computeRemainingNarrationTimeline starts at current page and counts only remaining reading duration', () => {
  const costs = [1000, 1000, 1000, 1000];
  const full = computeRemainingNarrationTimeline(costs, 0, 8000);
  assert.equal(full.startPage, 0);
  assert.equal(full.remainingMs, 8000);
  assert.deepEqual(full.pageBoundaries, [2000, 4000, 6000, 8000]);

  const resumed = computeRemainingNarrationTimeline(costs, 2, 8000);
  assert.equal(resumed.startPage, 2);
  assert.equal(resumed.remainingMs, 4000);
  assert.deepEqual(resumed.pageBoundaries, [2000, 4000]);

  // Clamps out-of-range page indices cleanly.
  const clamped = computeRemainingNarrationTimeline(costs, 99, 8000);
  assert.equal(clamped.startPage, 3);
  assert.equal(clamped.remainingMs, 2000);
  assert.deepEqual(clamped.pageBoundaries, [2000]);
});

test('classifyViewportProfile identifies portrait phones and 2.17:1 landscape phones separately from desktop', () => {
  const portrait = classifyViewportProfile(390, 844);
  assert.equal(portrait.isNarrow, true);
  assert.equal(portrait.isLandscapePhone, false);
  assert.equal(portrait.isPhoneLike, true);
  assert.equal(portrait.isCompact, true);

  for (const [w, h] of [
    [868, 400], // exact 2.17:1
    [844, 390], // 2.164:1
    [932, 430], // 2.167:1
    [780, 360], // 2.167:1
  ]) {
    const land = classifyViewportProfile(w, h);
    assert.equal(land.isNarrow, false, `${w}x${h} crosses md: width`);
    assert.equal(land.isLandscapePhone, true, `${w}x${h} must be landscape phone`);
    assert.equal(land.isUltraShort, true, `${w}x${h} must be ultra short`);
    assert.equal(land.isPhoneLike, true, `${w}x${h} must be phone-like`);
    assert.equal(land.isCompact, true, `${w}x${h} must be compact`);
  }

  for (const [w, h] of [
    [1024, 768],
    [1280, 720],
    [1440, 900],
  ]) {
    const desktop = classifyViewportProfile(w, h);
    assert.equal(desktop.isPhoneLike, false, `${w}x${h}`);
    assert.equal(desktop.isCompact, false, `${w}x${h}`);
  }
});

test('autoplay resume wiring and 2.17:1 compact safeguards are present in source', () => {
  const controller = read('src/components/StepAutoController.tsx');
  assert.match(controller, /reconcileAutoPlayHandledKey\(/);
  assert.match(controller, /speakNarration\(narrationBeats, resumePage\)/);
  assert.match(controller, /computeRemainingNarrationTimeline\(/);

  const bar = read('src/components/StepControlBar.tsx');
  assert.match(bar, /setAutoAdvanceStep\(\s*!autoAdvanceStep,\s*autoAdvanceStep \? \{ pauseSpeech: true \} : undefined,/);
  assert.match(bar, /恢复自动播放/);

  const dock = read('src/components/NarrationDock.tsx');
  assert.match(dock, /setNarrationResumeAnchor\(expectedSource, safePageIndex\)/);
  assert.match(dock, /data-testid="narration-collapse-toggle"/);

  const css = read('src/styles/index.css');
  assert.match(css, /\.jj-telemetry-bar \{ display: none !important; \}/);
  assert.match(css, /\.jj-note-toolbar \{[\s\S]*?flex-wrap: wrap;/);
  assert.match(css, /\.jj-idle-whale \{ display: none !important; \}/);
  assert.match(css, /\.jj-mb3d-layout \{[\s\S]*?flex-direction: row !important;/);

  const note = read('src/components/NoteEditorView.tsx');
  assert.match(note, /getViewportProfile\(\)\.isCompact \? 'edit' : 'split'/);
  assert.match(note, /!getViewportProfile\(\)\.isCompact/);
});
