import assert from 'node:assert/strict';
import test from 'node:test';

import { classroomSessionIdOf, stepBranchesFor } from '../src/utils/sessionBranches.ts';

const main = { id: 'main', viewState: {} };
const lesson = {
  id: 'lesson',
  viewState: { branchKind: 'teaching-task', branchParentSessionId: 'main', branchParentStepIndex: 1 },
};
const first = {
  id: 'follow-1',
  viewState: { branchKind: 'step-followup', branchParentSessionId: 'lesson', branchParentStepIndex: 2 },
};
const second = {
  id: 'follow-2',
  viewState: { branchKind: 'step-followup', branchParentSessionId: 'lesson', branchParentStepIndex: 2 },
};
const mainlineFollowup = {
  id: 'main-follow',
  viewState: { branchKind: 'step-followup', branchParentSessionId: 'main', branchParentStepIndex: 2 },
};

test('mainline and teaching-task lessons are each their own classroom', () => {
  assert.equal(classroomSessionIdOf(main), 'main');
  assert.equal(classroomSessionIdOf(lesson), 'lesson');
  assert.equal(classroomSessionIdOf(first), 'lesson');
  assert.equal(classroomSessionIdOf(mainlineFollowup), 'main');
  assert.equal(classroomSessionIdOf(null), null);
});

test('several follow-ups can coexist under one lesson Step without mixing mainline branches', () => {
  const doc = { sessions: [main, lesson, first, second, mainlineFollowup] as any };
  assert.equal(classroomSessionIdOf(lesson), 'lesson');
  assert.deepEqual(
    stepBranchesFor(doc, classroomSessionIdOf(lesson), 2).map((branch) => branch.id),
    ['follow-1', 'follow-2'],
  );
  assert.deepEqual(
    stepBranchesFor(doc, classroomSessionIdOf(first), 2).map((branch) => branch.id),
    ['follow-1', 'follow-2'],
  );
  assert.deepEqual(
    stepBranchesFor(doc, classroomSessionIdOf(main), 2).map((branch) => branch.id),
    ['main-follow'],
  );
  assert.deepEqual(stepBranchesFor(doc, 'lesson', 1), []);
});
