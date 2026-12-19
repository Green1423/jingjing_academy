import assert from 'node:assert/strict';
import test from 'node:test';

import {
  hasEarlyFinalTeachingBranchSteps,
  repairEarlyFinalTeachingBranchSteps,
} from '../src/utils/teachingBranchSteps.ts';

const makeStep = (stepIndex: number, isFinal: boolean) => ({
  stepIndex,
  summary: `第 ${stepIndex} 步`,
  canvasRev: stepIndex,
  cards: [{ id: `card-${stepIndex}`, title: '卡片', markdown: '正文', x: 0, y: 0, width: 390, height: 220 }],
  edges: [],
  focus: {
    targetCardId: `card-${stepIndex}`,
    pose: isFinal ? 'celebrating' : 'explaining',
    bubble: '这一段是真正的教学讲稿。',
    narrationBeats: [],
  },
  isFinal,
  nextSuggestions: isFinal ? ['继续延伸'] : [],
  createdAt: '2026-12-19T14:25:00Z',
});

test('repairs legacy one-Step teaching branch by reopening Next without deleting content', () => {
  const original = [makeStep(1, true)] as any;
  const repaired = repairEarlyFinalTeachingBranchSteps(original) as any;
  assert.equal(repaired.length, 1);
  assert.equal(repaired[0].isFinal, false);
  assert.notEqual(repaired[0], original[0]);
  assert.deepEqual(repaired[0].cards, original[0].cards);
  assert.equal(repaired[0].focus.bubble, original[0].focus.bubble);
  assert.equal(repaired[0].focus.pose, 'explaining');
  assert.deepEqual(repaired[0].nextSuggestions, []);
  // Pure repair never mutates the loaded/persisted snapshot.
  assert.equal(original[0].isFinal, true);
});

test('later final Steps and ordinary one-Step lessons are untouched', () => {
  const twoSteps = [makeStep(1, false), makeStep(2, true)] as any;
  assert.equal(repairEarlyFinalTeachingBranchSteps(twoSteps), twoSteps);
  assert.equal(twoSteps[1].isFinal, true);
});

test('already-continuing or empty teaching branch steps keep identity', () => {
  const firstOpen = [makeStep(1, false)] as any;
  assert.equal(repairEarlyFinalTeachingBranchSteps(firstOpen), firstOpen);
  const empty: any = [];
  assert.equal(repairEarlyFinalTeachingBranchSteps(empty), empty);
  assert.deepEqual(repairEarlyFinalTeachingBranchSteps(null), []);
});

test('migration detector only matches persisted first-Step finals on teaching-task branches', () => {
  const doc = (kind: string, steps: any[]) => ({
    sessions: [{ id: 's', viewState: { branchKind: kind }, stageData: { steps } }],
  }) as any;
  assert.equal(hasEarlyFinalTeachingBranchSteps(doc('teaching-task', [makeStep(1, true)])), true);
  assert.equal(hasEarlyFinalTeachingBranchSteps(doc('teaching-task', [makeStep(1, false)])), false);
  assert.equal(
    hasEarlyFinalTeachingBranchSteps(doc('teaching-task', [makeStep(1, false), makeStep(2, true)])),
    false,
  );
  assert.equal(hasEarlyFinalTeachingBranchSteps(doc('step-followup', [makeStep(1, true)])), false);
  assert.equal(hasEarlyFinalTeachingBranchSteps({ sessions: [] } as any), false);
});
