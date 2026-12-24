import assert from 'node:assert/strict';
import test from 'node:test';

import {
  failAssistantMessage,
  resetAssistantForRetry,
} from '../src/utils/messageTimeline.ts';
import {
  planRetryContinuation,
  restoreAssistantForRetryContinuation,
} from '../src/utils/retry.ts';

test('legacy terminal warning becomes a local failure outside the partial prose', () => {
  const failed = {
    id: 'a-1',
    role: 'assistant',
    text: '⚠️ 网络中断',
    reasoning: '已有推理',
    timeline: [
      { kind: 'reasoning' as const, text: '已有推理' },
      { kind: 'text' as const, text: '先看定义，' },
      { kind: 'tool' as const, toolCallId: 'c1', toolName: 'read_file', text: 'ok', isError: false },
      { kind: 'text' as const, text: '再比较两个例子' },
      { kind: 'text' as const, text: '⚠️ 网络中断' },
    ],
  };
  const plan = planRetryContinuation(failed, '网络中断');
  assert.equal(plan.continuation, true);
  assert.equal(plan.hasPartialText, true);
  assert.equal(plan.hasToolProgress, true);
  assert.equal(plan.text, '先看定义，再比较两个例子');
  assert.equal(plan.timeline.some((entry) => entry.kind === 'tool'), true);
  assert.deepEqual(plan.timeline.at(-1), { kind: 'failure', text: '网络中断' });
  assert.equal(failed.timeline.length, 5, 'raw failed message is not mutated');
});

test('a thinking-only failure retains its display history without inventing assistant prose', () => {
  const noPartial = failAssistantMessage(
    [{ id: 'a-1', role: 'assistant', text: '', timeline: [] }],
    'a-1',
    '请求失败',
  )[0];
  assert.equal(planRetryContinuation(noPartial, '请求失败').continuation, false);
  const plan = planRetryContinuation({ id: 'a-1', role: 'assistant', text: '', reasoning: 'only thinking' });
  assert.equal(plan.continuation, false);
  assert.equal(plan.interruptedThinking, true);
  assert.equal(plan.text, '');
  assert.deepEqual(plan.timeline, [{ kind: 'reasoning', text: 'only thinking' }]);
});

test('empty retries keep the latest thinking checkpoint until real prose or a tool supersedes it', () => {
  const failed = {
    id: 'reply', role: 'assistant', text: '',
    timeline: [
      { kind: 'reasoning' as const, text: 'f1-formula y=440 h=200' },
      { kind: 'failure' as const, text: '应用退出' },
      { kind: 'text' as const, text: '  ' },
      { kind: 'failure' as const, text: '连接失败' },
    ],
  };
  assert.equal(planRetryContinuation(failed).interruptedThinking, true);
  for (const output of [
    { kind: 'text' as const, text: '已完成' },
    { kind: 'tool' as const, toolCallId: 'read', toolName: 'stage_read_slides', text: 'ok' },
  ]) {
    const plan = planRetryContinuation({
      ...failed, timeline: [...failed.timeline, output, { kind: 'failure', text: '离线' }],
    });
    assert.equal(plan.interruptedThinking, false);
  }
});

test('tool-only progress can continue without inventing prose', () => {
  const plan = planRetryContinuation(
    {
      id: 'a-1',
      role: 'assistant',
      text: '⚠️ 超时',
      timeline: [
        { kind: 'tool', toolCallId: 'c1', toolName: 'read_file', text: '资料正文', isError: false },
        { kind: 'text', text: '⚠️ 超时' },
      ],
    },
    '超时',
  );
  assert.equal(plan.continuation, true);
  assert.equal(plan.hasToolProgress, true);
  assert.equal(plan.hasPartialText, false);
  assert.equal(plan.text, '');
});

test('legacy failed message without timeline keeps non-warning partial text', () => {
  const plan = planRetryContinuation({ id: 'a-1', role: 'assistant', text: '旧的半截回答' });
  assert.equal(plan.continuation, true);
  assert.equal(plan.text, '旧的半截回答');
  assert.deepEqual(plan.timeline, [{ kind: 'text', text: '旧的半截回答' }]);
  assert.equal(
    planRetryContinuation({ id: 'a-1', role: 'assistant', text: '⚠️ 连接超时' }, '连接超时').continuation,
    false,
  );
});

test('continuation restoration preserves ids, sibling rows, metadata and standalone tools', () => {
  const plan = planRetryContinuation(
    {
      id: 'a-1',
      role: 'assistant',
      text: '⚠️ 错误',
      timeline: [
        { kind: 'text', text: '已输出上半段' },
        { kind: 'text', text: '⚠️ 错误' },
      ],
    },
    '错误',
  );
  const rows = [
    { id: 'u-1', role: 'user', text: '问题', createdAt: 'x' },
    { id: 'a-1', role: 'assistant', text: '⚠️ 错误', timeline: [{ kind: 'text', text: '⚠️ 错误' }], createdAt: 'x', launchedStage: 'canvas' },
    { id: 't-c1', role: 'tool', text: 'ok', createdAt: 'x' },
  ];
  const kept = restoreAssistantForRetryContinuation(rows, 'a-1', plan);
  assert.notEqual(kept, rows);
  assert.deepEqual(kept[0], rows[0]);
  assert.equal(kept[1].id, 'a-1');
  assert.equal(kept[1].text, '已输出上半段');
  assert.equal(kept[1].launchedStage, 'canvas');
  assert.deepEqual(kept[1].timeline, [
    { kind: 'text', text: '已输出上半段' },
    { kind: 'failure', text: '错误' },
  ]);
  assert.deepEqual(kept[2], rows[2]);
});

test('clean failure reset still removes stale tool rows and warning metadata', () => {
  const failed = {
    id: 'a-1',
    role: 'assistant',
    text: '⚠️ 错误',
    timeline: [
      { kind: 'tool' as const, toolCallId: 'c1', toolName: 'read_file', text: '旧工具结果', isError: false },
      { kind: 'text' as const, text: '⚠️ 错误' },
    ],
  };
  const rows = [
    failed,
    { id: 't-c1', role: 'tool', text: '旧工具结果' },
  ];
  const reset = resetAssistantForRetry(rows, 'a-1', 't-');
  assert.equal(reset.length, 1);
  assert.equal(reset[0].text, '');
  assert.deepEqual(reset[0].timeline, []);
});
