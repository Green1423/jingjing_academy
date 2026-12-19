import assert from 'node:assert/strict';
import test from 'node:test';

import {
  autoCompleteBlock,
  automaticStepBlockMessage,
  automaticTurnBlockMessage,
} from '../src/utils/stepGenerationGate.ts';
import { deriveCommittedCardStepBadges } from '../src/utils/stepBadge.ts';

const followup = { id: 'follow', viewState: { branchKind: 'step-followup', branchParentSessionId: 'main' } };
const production = { id: 'produce', viewState: { branchKind: 'teaching-task', branchParentSessionId: 'main' } };
const main = { id: 'main', viewState: {} };
const ready = { stepMode: true, isGraphStage: true, isCompleted: false, isBusy: false, isWaiting: false };

test('auto-complete is rejected in Step follow-up branches with a follow-up reason', () => {
  const focus = autoCompleteBlock({ ...ready, session: followup });
  assert.equal(focus?.code, 'branch');
  assert.match(focus!.message, /追问分支.*不会自动推进或一键成图/);
  assert.ok(!focus!.message.includes('教学支线'));
});

test('mainline auto-complete keeps real availability reasons instead of a permanent branch toast', () => {
  assert.equal(autoCompleteBlock({ ...ready, session: main }), null);
  assert.equal(autoCompleteBlock({ ...ready, session: main, stepMode: false })?.code, 'not-step');
  assert.equal(autoCompleteBlock({ ...ready, session: main, isGraphStage: false })?.code, 'stage');
  assert.equal(autoCompleteBlock({ ...ready, session: main, isCompleted: true })?.code, 'completed');
  assert.equal(autoCompleteBlock({ ...ready, session: main, isBusy: true })?.code, 'busy');
  assert.equal(autoCompleteBlock({ ...ready, session: main, isWaiting: true })?.code, 'waiting');
});

test('automatic next-step turns are blocked in follow-ups but ordinary branch questions stay allowed', () => {
  assert.ok(automaticTurnBlockMessage({ session: followup, isNextStep: true, requireStepCommit: false }));
  assert.ok(automaticTurnBlockMessage({ session: followup, isNextStep: false, requireStepCommit: true }));
  assert.equal(automaticTurnBlockMessage({ session: followup, isNextStep: false, requireStepCommit: false }), null);
  assert.equal(automaticTurnBlockMessage({ session: main, isNextStep: true, requireStepCommit: true }), null);
});

test('a teaching-task is a real delegated lesson and keeps autoplay, one-click completion and manual Next', () => {
  assert.equal(automaticTurnBlockMessage({ session: production, isNextStep: true, requireStepCommit: true }), null);
  assert.equal(autoCompleteBlock({ ...ready, session: production }), null);
  assert.equal(automaticStepBlockMessage(production, 'advance'), null);
  assert.equal(automaticStepBlockMessage(production, 'complete'), null);
  assert.equal(autoCompleteBlock({ ...ready, session: production, isCompleted: true })?.code, 'completed');
  assert.equal(autoCompleteBlock({ ...ready, session: production, isBusy: true })?.code, 'busy');
});

test('S badges are projected only from committed snapshots in ascending file-step order', () => {
  const steps = [
    { stepIndex: 2, cards: [{ id: 'c2' }, { id: 'c1' }, { id: 'c3' }] },
    { stepIndex: 1, cards: [{ id: 'c1' }] },
    { stepIndex: 3, cards: [{ id: 'c3' }, { id: 'c4' }] },
  ];
  assert.deepEqual(deriveCommittedCardStepBadges(steps), { c1: 1, c2: 2, c3: 2, c4: 3 });
});

test('uncommitted cards and legacy model-authored stepBadge values never acquire an official S badge', () => {
  const cards = [
    { id: 'legacy-s1', stepBadge: 1 },
    { id: 'legacy-s2', stepBadge: 2 },
  ];
  const derived = deriveCommittedCardStepBadges([]);
  for (const card of cards) assert.equal(derived[card.id], undefined);
  assert.deepEqual(deriveCommittedCardStepBadges(undefined), {});
});
