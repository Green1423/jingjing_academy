import assert from 'node:assert/strict';
import test from 'node:test';

import { classroomSessionIdOf, stepBranchesFor, stepChatIndex, stepFollowupSurfaceIsEmpty, withoutInheritedStepBranchMessages } from '../src/utils/sessionBranches.ts';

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

test('a bookmarked Step cannot activate follow-up chat after exit or in the mainline hall', () => {
  const during = { stepMode: true, activeStepIndex: 2 };
  assert.equal(stepChatIndex(during), 2);
  assert.equal(stepChatIndex(during, true), 0);
  assert.equal(stepChatIndex({ ...during, stepMode: false }), 0);
  assert.equal(stepChatIndex({ ...during, activeStepIndex: 0 }), 0);
});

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
  assert.deepEqual(stepBranchesFor(doc, 'main', 1), [], 'a teaching task can have an origin Step without being a follow-up');
});

test('legacy polluted Step branch hides inherited classroom messages but keeps its own Q&A', () => {
  const parentMessages = [
    { id: 'm-parent-user', role: 'user', text: '继续下一步。' },
    { id: 'm-parent-ai', role: 'assistant', text: '主线完整讲解' },
  ];
  const branchMessages = [
    // Copies may have regenerated ids; ownership is the Step stamp, not the id.
    { id: 'copied-main-user', role: 'user', text: '继续下一步。' },
    { id: 'copied-main-ai', role: 'assistant', text: '主线完整讲解' },
    { id: 'm-branch-user', role: 'user', text: '为什么这里取负号？', branchLabel: 'Step 1.1' },
    { id: 'm-branch-ai', role: 'assistant', text: '只看这一项。', branchLabel: 'Step 1.1' },
  ];
  const visible = withoutInheritedStepBranchMessages(first as any, branchMessages, parentMessages);
  assert.deepEqual(visible.map((message) => message.id), ['m-branch-user', 'm-branch-ai']);
  // Fresh branches and non-step teaching-task sessions are untouched by identity.
  const empty: typeof parentMessages = [];
  assert.equal(withoutInheritedStepBranchMessages(first as any, empty, parentMessages), empty);
  assert.equal(withoutInheritedStepBranchMessages(lesson as any, parentMessages, parentMessages), parentMessages);
});

test('Step follow-up isolation is fail-closed even when the parent transcript is unavailable', () => {
  const inheritedOnly = [
    { id: 'renumbered-u', role: 'user', text: '继续下一步。' },
    { id: 'renumbered-a', role: 'assistant', text: '主线完整讲解', timeline: [{ type: 'tool', name: 'commit_step' }] },
  ];
  assert.deepEqual(withoutInheritedStepBranchMessages(first as any, inheritedOnly, undefined), []);
  const mixed = [...inheritedOnly, { id: 'own-q', role: 'user', text: '这里为什么等于零？', branchLabel: 'Step 2.1' }];
  assert.deepEqual(withoutInheritedStepBranchMessages(first as any, mixed, null).map((m: any) => m.id), ['own-q']);
});

test('Step mode hides both mainline and teaching-task classroom transcripts until a real follow-up is active', () => {
  assert.equal(stepFollowupSurfaceIsEmpty(main as any, true), true);
  assert.equal(stepFollowupSurfaceIsEmpty(lesson as any, true), true, 'teaching-task is still a classroom in Step mode');
  assert.equal(stepFollowupSurfaceIsEmpty(first as any, true), false, 'only the active Step follow-up shows its own Q&A');
  assert.equal(stepFollowupSurfaceIsEmpty(lesson as any, false), false, 'teaching-task remains a normal classroom outside Step mode');
  assert.equal(stepFollowupSurfaceIsEmpty(main as any, false), false);
});
