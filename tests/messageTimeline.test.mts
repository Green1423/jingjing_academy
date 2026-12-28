import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assistantEntries,
  applyToolEvent,
  failAssistantMessage,
  finalizeAssistantPendingTools,
  resetAssistantForRetry,
} from '../src/utils/messageTimeline.ts';

test('timeline fallback preserves legacy prose and reasoning across repeated errors', () => {
  const row = assistant({ timeline: undefined, text: '正文含 ⚠️ 超时 示例' });
  const failed = failAssistantMessage([row], row.id, '超时');
  const again = failAssistantMessage(failed, row.id, '⚠️ 超时');
  assert.deepEqual(again, failed);
  assert.equal(again[0].text, row.text);
  assert.deepEqual(assistantEntries(again[0]), [
    { kind: 'reasoning', text: '已有思路' }, { kind: 'text', text: row.text },
    { kind: 'failure', text: '超时' },
  ]);
  assert.equal(assistantEntries(again[0]), again[0].timeline);
  assert.equal(again[0].isError, true);
  assert.ok(!resetAssistantForRetry(again, row.id)[0].isError);
});

test('old retry system messages disappear without breaking Markdown or hiding other notices and quoted text', () => {
  for (const event of ['上次回复在思考时中断。', '上次回复中断。']) {
    const reminder = event + '请从当前进度继续，避免重复已有正文或已完成的操作。';
    const entries = [
      { kind: 'failure' as const, text: '断线' },
      { kind: 'text' as const, text: '**开' },
      { kind: 'system' as const, text: reminder },
      { kind: 'text' as const, text: '头**' },
      { kind: 'system' as const, text: reminder + '上次未提交的 Step 草稿已丢弃，请重新构建。' },
      { kind: 'system' as const, text: '资料已更新' },
      { kind: 'text' as const, text: reminder },
    ];
    assert.deepEqual(assistantEntries({ timeline: entries, text: '**开头**' + reminder }), [
      entries[0], { kind: 'text', text: '**开头**' }, entries[5], entries[6],
    ]);
    assert.equal(entries[1].text, '**开');
  }
});

test('a reused tool id updates only the current attempt without adding a notice', () => {
  const row = assistant({ timeline: [
    { kind: 'tool', toolCallId: 'same', toolName: 'read', text: '上次结果' },
    { kind: 'failure', text: '上次中断' },
    { kind: 'reasoning', text: '还在思考' },
  ] });
  const start = applyToolEvent([row], row.id, { type: 'tool-started', id: 'same', name: 'read' }, 't-');
  assert.equal(start[0].timeline.at(-1).pending, true);
  const done = applyToolEvent(start, row.id, { type: 'tool-finished', outcome: {
    toolCallId: 'same', toolName: 'read', content: '这次结果', isError: false,
  } }, 't-');
  assert.deepEqual(done[0].timeline.map(entry => entry.text), ['上次结果', '上次中断', '还在思考', '这次结果']);
});

test('parallel calls to the same tool keep their arguments, order and independent results', () => {
  for (const prefix of ['t-', 'cm-t-', 'sys-t-'] as const) {
    const row = assistant({ timeline: [] });
    const name = 'stage_read_exam';
    const send = (rows, ev) => applyToolEvent(rows, row.id, ev, prefix);
    let rows = [row];
    for (const id of ['a', 'b']) rows = send(rows, { type: 'tool-preparing', id, name });
    for (const id of ['a', 'b']) rows = send(rows, {
      type: 'tool-started', id, name, arguments: JSON.stringify({ paperId: id }),
    });
    const finish = id => ({ type: 'tool-finished', outcome: {
      toolCallId: id, toolName: name, content: 'result-' + id, isError: id === 'b',
    } });
    const partial = send(rows, finish('b'));
    assert.deepEqual(partial[0].timeline.map(t => t.pending), [true, false]);
    const done = send(partial, finish('a'));
    assert.deepEqual(done[0].timeline.map(t => [t.toolCallId, JSON.parse(t.arguments).paperId, t.text, t.isError]), [
      ['a', 'a', 'result-a', false], ['b', 'b', 'result-b', true],
    ]);
    const cancelled = finalizeAssistantPendingTools(partial, row.id);
    assert.equal(cancelled[0].timeline[0].arguments, '{"paperId":"a"}');
    assert.equal(cancelled[0].timeline[1].text, 'result-b');
    const another = send(done, { type: 'tool-started', id: 'a', name, arguments: '{}' });
    assert.deepEqual(another[0].timeline.map(t => t.text), ['result-a', 'result-b', '']);
  }
});

test('all three streams replace a replayed tool result in both message projections', () => {
  for (const prefix of ['t-', 'cm-t-', 'sys-t-']) {
    const row = assistant();
    const start = applyToolEvent([row], row.id, { type: 'tool-started', id: 'x', name: 'read' }, prefix);
    const finish = content => ({ type: 'tool-finished', outcome: { toolCallId: 'x', toolName: 'read', content, isError: false } });
    const first = applyToolEvent(start, row.id, finish('first'), prefix);
    const replay = applyToolEvent(first, row.id, finish('last'), prefix);
    assert.equal(replay.length, 2);
    assert.equal(replay[1].id, prefix + 'x');
    assert.equal(replay[1].text, 'last');
    assert.equal(replay[0].timeline.length, 3);
    assert.equal(replay[0].timeline.at(-1).text, 'last');
    assert.equal(first[1].text, 'first');
  }
});

const assistant = (overrides: Record<string, unknown> = {}) => ({
  id: 'cm-a-1',
  role: 'assistant',
  text: '部分回答',
  reasoning: '已有思路',
  timeline: [
    { kind: 'reasoning', text: '已有思路' },
    { kind: 'text', text: '部分回答' },
  ],
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

test('failAssistantMessage settles pending tools and records the failure outside assistant prose', () => {
  const pendingTimeline = [
    { kind: 'reasoning', text: '先查资料' },
    { kind: 'tool', toolCallId: 'call-1', toolName: 'read_file', text: '', pending: true },
  ];
  const failed = assistant({ timeline: pendingTimeline });
  const user = {
    id: 'cm-u-1',
    role: 'user',
    text: '帮我看看',
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const previous = assistant({ id: 'cm-a-0', text: '更早的回答' });
  const input = [user, previous, failed];

  const next = failAssistantMessage(input, 'cm-a-1', '网络连接中断');

  assert.notEqual(next, input);
  assert.equal(next[0], user);
  assert.equal(next[1], previous);
  assert.equal(next[2].text, '部分回答');
  assert.equal(next[2].timeline.length, 3);
  assert.deepEqual(next[2].timeline[1], {
    kind: 'tool',
    toolCallId: 'call-1',
    toolName: 'read_file',
    text: '工具调用因错误中断，未返回结果。',
    pending: false,
    isError: true,
  });
  assert.deepEqual(next[2].timeline[2], { kind: 'failure', text: '网络连接中断' });

  // Pure update: the failed turn and its pending tool entry are not mutated.
  assert.equal(failed.text, '部分回答');
  assert.equal(failed.timeline[1].pending, true);
  assert.equal(failed.timeline.length, 2);
});

test('failAssistantMessage shows a rejection warning even after partial timeline output', () => {
  const failed = assistant();
  const next = failAssistantMessage([failed], 'cm-a-1', '⚠️ 连接被拒绝');
  const target = next[0];

  assert.equal(target.text, '部分回答');
  assert.deepEqual(target.timeline.at(-1), { kind: 'failure', text: '连接被拒绝' });
  assert.equal(target.timeline.filter((entry) => entry.kind === 'text').length, 1);
});

test('failAssistantMessage also works when the failed turn has no timeline yet', () => {
  const failed = assistant({ text: '', reasoning: '', timeline: undefined });
  const next = failAssistantMessage([failed], 'cm-a-1', '请求失败');

  assert.equal(next[0].text, '');
  assert.deepEqual(next[0].timeline, [{ kind: 'failure', text: '请求失败' }]);
  assert.equal('timeline' in failed, true);
  assert.equal(failed.timeline, undefined);
});

test('finalizeAssistantPendingTools settles aborted tools without overwriting partial prose', () => {
  const aborted = assistant({
    timeline: [
      { kind: 'reasoning', text: '已有思路' },
      { kind: 'text', text: '部分回答' },
      { kind: 'tool', toolCallId: 'call-2', toolName: 'shell', text: '', pending: true },
    ],
  });
  const other = assistant({ id: 'cm-a-0' });
  const input = [aborted, other];
  const next = finalizeAssistantPendingTools(input, 'cm-a-1');

  assert.equal(next[1], other);
  assert.equal(next[0].text, '部分回答');
  assert.deepEqual(next[0].timeline.at(-1), {
    kind: 'tool',
    toolCallId: 'call-2',
    toolName: 'shell',
    text: '工具调用已中止，未返回结果。',
    pending: false,
    isError: true,
  });
  assert.equal(next[0].timeline.filter((entry) => entry.kind === 'text').length, 1);
  assert.equal(next[0].timeline.some((entry) => entry.kind === 'text' && entry.text.startsWith('⚠️')), false);
  assert.equal(aborted.timeline.at(-1).pending, true);
});

test('resetAssistantForRetry clears the assistant and removes only its old standalone tool rows', () => {
  const failedTimeline = [
    { kind: 'reasoning', text: '已有思路' },
    { kind: 'tool', toolCallId: 'call-1', toolName: 'read_file', text: '旧结果', pending: false },
    { kind: 'text', text: '⚠️ 连接被拒绝' },
  ];
  const failed = assistant({
    timeline: failedTimeline,
    text: '⚠️ 连接被拒绝',
    thinkingDurationSec: 3,
    launchedStage: 'canvas',
    isLessonCompleted: true,
    nextSuggestions: ['继续'],
  });
  const user = {
    id: 'cm-u-1',
    role: 'user',
    text: '帮我看看',
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const oldStandaloneTool = {
    id: 'cm-t-call-1',
    role: 'tool',
    toolName: 'read_file',
    text: '旧结果',
    createdAt: '2026-01-01T00:00:01.000Z',
  };
  const unrelatedTool = {
    id: 'cm-t-call-earlier',
    role: 'tool',
    toolName: 'read_file',
    text: '上一轮结果',
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const input = [user, failed, oldStandaloneTool, unrelatedTool];

  const next = resetAssistantForRetry(input, 'cm-a-1', 'cm-t-');

  assert.deepEqual(
    next.map((message) => message.id),
    ['cm-u-1', 'cm-a-1', 'cm-t-call-earlier'],
  );
  assert.equal(next[0], user);
  assert.equal(next[2], unrelatedTool);
  assert.equal(next[1].text, '');
  assert.equal(next[1].reasoning, '');
  assert.deepEqual(next[1].timeline, []);
  assert.equal(next[1].thinkingDurationSec, undefined);
  assert.equal(next[1].launchedStage, undefined);
  assert.equal(next[1].isLessonCompleted, undefined);
  assert.equal(next[1].nextSuggestions, undefined);

  // The failed snapshot is untouched, so a retry cannot mutate persisted history.
  assert.equal(failed.text, '⚠️ 连接被拒绝');
  assert.deepEqual(failed.timeline, failedTimeline);
  assert.equal(input.length, 4);
});

test('failed Concierge turns can be settled and then retried without stale tool rows', () => {
  const failed = assistant({
    timeline: [
      { kind: 'reasoning', text: '先查资料' },
      { kind: 'tool', toolCallId: 'call-9', toolName: 'notebook_read', text: '', pending: true },
    ],
  });
  const standalone = {
    id: 'cm-t-call-9',
    role: 'tool',
    toolName: 'notebook_read',
    text: '旧结果',
    createdAt: '2026-01-01T00:00:01.000Z',
  };
  const rejected = failAssistantMessage([failed, standalone], 'cm-a-1', '连接被拒绝');
  assert.deepEqual(rejected[0].timeline.at(-1), { kind: 'failure', text: '连接被拒绝' });
  assert.equal(rejected[0].timeline[1].pending, false);

  const retried = resetAssistantForRetry(rejected, 'cm-a-1', 'cm-t-');
  assert.deepEqual(retried.map((message) => message.id), ['cm-a-1']);
  assert.deepEqual(retried[0].timeline, []);
  assert.equal(retried[0].text, '');
});
