import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assistantEntries,
  groupAssistantTimeline,
  groupStandaloneToolItems,
  summarizeProcess,
} from '../src/utils/messageTimeline.ts';

test('contiguous reasoning and tool entries merge into one process segment', () => {
  const entries = [
    { kind: 'reasoning' as const, text: '先想一想' },
    { kind: 'tool' as const, toolCallId: 'a', toolName: 'lab_read', text: '{}' },
    { kind: 'reasoning' as const, text: '再确认一下' },
    { kind: 'tool' as const, toolCallId: 'b', toolName: 'lab_patch', text: 'ok' },
  ];
  const segments = groupAssistantTimeline(entries);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].kind, 'process');
  if (segments[0].kind !== 'process') return;
  assert.equal(segments[0].start, 0);
  assert.equal(segments[0].entries.length, 4);
});

test('text, failure and system entries break process runs and keep their original index', () => {
  const entries = [
    { kind: 'reasoning' as const, text: '思考一' },
    { kind: 'text' as const, text: '回答一' },
    { kind: 'tool' as const, toolCallId: 't1', toolName: 'canvas_upsert_card', text: 'ok' },
    { kind: 'failure' as const, text: '中断了' },
    { kind: 'system' as const, text: '系统提示' },
    { kind: 'reasoning' as const, text: '思考二' },
  ];
  const segments = groupAssistantTimeline(entries);
  assert.deepEqual(
    segments.map((segment) => segment.kind === 'process' ? ['process', segment.start, segment.entries.length] : [segment.kind, segment.index]),
    [
      ['process', 0, 1],
      ['text', 1],
      ['process', 2, 1],
      ['failure', 3],
      ['system', 4],
      ['process', 5, 1],
    ],
  );
});

test('process summary counts reasoning characters, tools, failures and pending calls', () => {
  const summary = summarizeProcess([
    { kind: 'reasoning', text: 'abcd' },
    { kind: 'reasoning', text: 'ef' },
    { kind: 'tool', toolCallId: '1', toolName: 'lab_read', text: 'ok' },
    { kind: 'tool', toolCallId: '2', toolName: 'lab_run_tests', text: 'failed', isError: true },
    { kind: 'tool', toolCallId: '3', toolName: 'lab_patch', text: '', pending: true },
  ]);
  assert.equal(summary.reasoningCount, 2);
  assert.equal(summary.reasoningChars, 6);
  assert.equal(summary.toolCount, 3);
  assert.equal(summary.failedCount, 1);
  assert.equal(summary.pendingToolCount, 1);
  assert.equal(summary.pendingToolName, 'lab_patch');
});

test('pending tools are not counted as failures', () => {
  const summary = summarizeProcess([
    { kind: 'tool', toolCallId: '1', toolName: 'lab_read', text: 'old error', isError: true, pending: true },
  ]);
  assert.equal(summary.failedCount, 0);
  assert.equal(summary.pendingToolCount, 1);
});

test('legacy messages without a timeline still produce a foldable process group', () => {
  const entries = assistantEntries({
    text: '最终回答',
    reasoning: '旧版思考',
  });
  const segments = groupAssistantTimeline(entries);
  assert.deepEqual(
    segments.map((segment) => segment.kind === 'process' ? segment.kind : segment.entry.kind),
    ['process', 'text'],
  );
});

test('standalone legacy tool rows are grouped by run and hidden timeline tools are skipped', () => {
  const items = [
    { id: 'u1', role: 'user', text: '问' },
    { id: 't1', role: 'tool', toolName: 'a', text: '1' },
    { id: 't2', role: 'tool', toolName: 'b', text: '2', isError: true },
    { id: 'hidden', role: 'tool', toolName: 'c', text: '3' },
    { id: 'a1', role: 'assistant', text: '答' },
    { id: 't3', role: 'tool', toolName: 'd', text: '4' },
  ];
  const segments = groupStandaloneToolItems(items, new Set(['hidden']));
  assert.deepEqual(
    segments.map((segment) => segment.kind === 'tool-group'
      ? ['tool-group', segment.start, segment.items.map((item) => item.id)]
      : ['item', segment.index, segment.item.id]),
    [
      ['item', 0, 'u1'],
      ['tool-group', 1, ['t1', 't2']],
      ['item', 4, 'a1'],
      ['tool-group', 5, ['t3']],
    ],
  );
});
