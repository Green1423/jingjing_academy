import assert from 'node:assert/strict';
import test from 'node:test';

import {
  effectiveTeachingBranchProduction,
  hasProducedTeachingWork,
  isBranchProducing,
  runningIndicatorKeys,
} from '../src/utils/sessionBranches.ts';

const blankStage = {
  cards: [],
  edges: [],
  inkStrokes: [],
  steps: [],
  notes: [],
  mindmap: { id: 'mm', title: 't', root: { id: 'root', text: 't', note: '核心主题根节点', children: [] } },
  mathBoard: { objects: [] },
  slideDeck: { id: 'sl', title: 't', frames: [{ id: 'f', title: 't', blocks: [{ id: 'b', x: 0, y: 0, width: 1, height: 1, revealOrder: 0, content: { kind: 'text', markdown: '等待 AI 分步生成本页内容' } }] }] },
  flashcardDeck: null,
  stageFiles: [],
};
const msg = (role, text, extra = {}) => ({ id: role + text.length, role, text, createdAt: '', ...extra });
const branch = (production, messages, stageData = blankStage) => ({
  messages,
  stageData,
  viewState: { branchKind: 'teaching-task', branchProduction: production },
});
const workStage = { ...blankStage, cards: [{ id: 'card-1' }], steps: [{ stepIndex: 1 }] };

test('a live classroom prefill overrides the interruption checkpoint only for its own teaching branch', () => {
  const key = 'session:book:lesson';
  const lesson = branch('done', [msg('assistant', '已讲完第一步')], workStage);
  lesson.viewState.branchParentSessionId = 'main';
  const status = prefill => isBranchProducing(lesson, key, {}, prefill)
    ? 'running' : effectiveTeachingBranchProduction(lesson);
  assert.equal(status(key), 'running', 'waiting for first delta');
  lesson.messages.push(msg('assistant', '半段', { id: 'prefill-2-a-assistant', isError: true }));
  assert.equal(status(key), 'running');
  assert.equal(status('session:other:lesson'), 'error');
  assert.equal(status('session:book:other'), 'error');
  assert.equal(status(undefined), 'error', 'cold start');
  assert.equal(isBranchProducing({ viewState: { branchParentSessionId: 'lesson' } }, key, {}, key), false);
  assert.equal(isBranchProducing(lesson, key, { [key]: true }, undefined), true);
  lesson.messages.at(-1).isError = false;
  assert.equal(status(undefined), 'done');
});

test('green dots follow a teaching branch and its prefill up to the visible mainline only', () => {
  const sessions = [
    { id: 'lesson', viewState: { branchParentSessionId: 'main', branchKind: 'teaching-task', branchProduction: 'running' } },
    { id: 'other' }, { id: 'main' },
  ];
  const key = 'session:book:lesson';
  const turns = Object.freeze({ [key]: true, 'session:book:other': false });
  const expected = new Set([key, 'session:book:main']);
  assert.deepEqual(runningIndicatorKeys(sessions, 'book', turns), expected);
  assert.deepEqual(runningIndicatorKeys(sessions, 'book', {}, key), expected);
  assert.deepEqual(runningIndicatorKeys(sessions, 'book', turns, key), expected);
  assert.deepEqual(runningIndicatorKeys(sessions, 'book', {}), new Set(), 'a saved running flag is not a live job');
  assert.deepEqual(runningIndicatorKeys(sessions, 'book', {}, 'session:book:other'), new Set(['session:book:other']));
});

test('nested follow-ups, concurrent work and notebook boundaries keep independent dots', () => {
  const sessions = [
    { id: 'ask', viewState: { branchParentSessionId: 'lesson' } },
    { id: 'main' }, { id: 'lesson', viewState: { branchParentSessionId: 'main' } },
    { id: 'sibling', viewState: { branchParentSessionId: 'main' } },
  ];
  const other = { 'session:book2:lesson': true, 'concierge:book:lesson': true };
  const ask = { 'session:book:ask': true };
  const projected = runningIndicatorKeys(sessions, 'book', { ...ask, ...other }, 'session:book:sibling');
  assert.deepEqual(projected, new Set([...Object.keys(other), ...Object.keys(ask),
    'session:book:main', 'session:book:lesson', 'session:book:sibling']));
  assert.equal(runningIndicatorKeys(sessions, 'book', ask).has('session:book:main'), true);
  assert.deepEqual(runningIndicatorKeys(sessions, 'book', other), new Set(Object.keys(other)));
  const cycle = [{ id: 'lesson', viewState: { branchParentSessionId: 'ask' } }, sessions[0]];
  assert.equal(runningIndicatorKeys(cycle, 'book', ask).size, 2);
});

test('blank templates are not mistaken for produced work', () => {
  assert.equal(hasProducedTeachingWork(blankStage), false);
  assert.equal(hasProducedTeachingWork({ ...blankStage, cards: [{ id: 'one' }] }), true);
  assert.equal(hasProducedTeachingWork({ ...blankStage, steps: [{ stepIndex: 1 }] }), true);
  assert.equal(hasProducedTeachingWork(workStage), true);
});

test('a stale production error heals to done after later successful continuation with real work', () => {
  const b = branch('error', [msg('assistant', '⚠️ 上次工具执行失败'), msg('user', '继续下一步。'), msg('assistant', '第五步讲解完成。')], workStage);
  assert.equal(effectiveTeachingBranchProduction(b), 'done');
});

test('a partial failed first attempt with no artifact stays error', () => {
  const b = branch('error', [msg('assistant', '刚开始就被中止的片段')], blankStage);
  assert.equal(effectiveTeachingBranchProduction(b), 'error');
  const warning = branch('error', [msg('assistant', '⚠️ 连接失败')], workStage);
  assert.equal(effectiveTeachingBranchProduction(warning), 'error');
});

test('a persisted done badge turns to error when the latest assistant turn failed', () => {
  const b = branch('done', [msg('assistant', '旧内容完成'), msg('assistant', '⚠️ 后续生成失败')], workStage);
  assert.equal(effectiveTeachingBranchProduction(b), 'error');
  const flagged = branch('done', [msg('assistant', 'failed', { isError: true })], workStage);
  assert.equal(effectiveTeachingBranchProduction(flagged), 'error');
});

test('queued stays queued and successful done/error states remain stable', () => {
  assert.equal(effectiveTeachingBranchProduction(branch('queued', [])), 'queued');
  assert.equal(effectiveTeachingBranchProduction(branch('done', [msg('assistant', '讲完了')], workStage)), 'done');
  assert.equal(effectiveTeachingBranchProduction(branch('error', [msg('assistant', '⚠️ boom')], workStage)), 'error');
  assert.equal(effectiveTeachingBranchProduction(branch('running', [])), 'error', 'interrupted running turn with no reply cannot spin forever');
  assert.equal(effectiveTeachingBranchProduction(branch('running', [msg('assistant', '已完成输出')], workStage)), 'done', 'stale persisted running reconciles after success');
});
