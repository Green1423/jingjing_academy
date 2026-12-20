import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('completed Step retains both continue-extension and auto-play off controls', () => {
  const source = fs.readFileSync(
    new URL('../src/components/StepControlBar.tsx', import.meta.url),
    'utf8',
  );
  // Pending narration is an additional indicator, never a replacement branch
  // that hides the continue-extension button in the same slot.
  assert.match(source, /\{lessonNarrationPending && \(\s*<span\s+data-testid="step-narration-pending"/);
  assert.ok(!source.includes('lessonNarrationPending ? ('));
  assert.match(source, /data-testid="step-continue-extension"/);
  // It stays pinned inside the horizontally scrolling timeline so a long Step
  // history can never push it under the adjacent mute/auto-play action buttons.
  assert.match(source, /data-testid="step-continue-extension"[\s\S]{0,700}className=\{`sticky right-0 z-10/);
  // The auto-play toggle is no longer conditionally hidden on completion, so
  // an already-enabled auto-advance can always be stopped on the final page.
  assert.ok(!source.includes('!isCompletedNow && !autoCompleteSteps'));
  const autoPlayGate = source.split('\n').find((line) => line.includes('{stepMode && !isBranchActive'));
  assert.equal(autoPlayGate?.trim(), '{stepMode && !isBranchActive && !autoCompleteSteps && (');
});
