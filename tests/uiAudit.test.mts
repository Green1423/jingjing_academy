import assert from 'node:assert/strict';
import test from 'node:test';
import { stripOptionPrefix } from '../src/utils/examCollection.ts';
import { mathTextSpans } from '../src/utils/mathText.ts';
import { formatShortTime } from '../src/utils/format.ts';
import { sessionPreview } from '../src/utils/sessionPreview.ts';

test('standalone math operators render without interpreting prices or escaped dollars', () => {
  assert.deepEqual(mathTextSpans('$-$ 与 $+$').map(span => span.tex), ['-', '+']);
  assert.deepEqual(mathTextSpans('$10 a month and $20 a year'), []);
  assert.deepEqual(mathTextSpans('\\$-\\$'), []);
});

test('only a matching answer badge removes a choice prefix', () => {
  for (const option of ['A. $-$', 'A、$-$', ' a: $-$', 'A） $-$', 'A] $-$']) {
    assert.equal(stripOptionPrefix(option, 'A'), '$-$');
  }
  for (const option of ['B. $-$', 'A + B', 'ABC', '  $A$']) {
    assert.equal(stripOptionPrefix(option, 'A'), option);
  }
});

test('session previews skip tool output, delegation details, and empty messages', () => {
  const base = { id: 'a', createdAt: '' };
  const hidden = [
    { ...base, role: 'tool' as const, text: '内部操作' },
    { ...base, role: 'assistant' as const, text: 'ID: br-aabbccdd' },
    { ...base, role: 'assistant' as const, text: 'ID: p1-circle' },
    { ...base, role: 'assistant' as const, text: 'l-cc3ffa13' },
    { ...base, role: 'assistant' as const, text: '请告知用户已在后台创建任务' },
    { ...base, role: 'assistant' as const, text: '不应展示', isInternal: true },
    { ...base, role: 'user' as const, text: '  ' },
  ];
  assert.equal(sessionPreview([...hidden, { ...base, role:'assistant', text:'试题编号 exam-bfde9c0e' }]), '');
  assert.equal(sessionPreview(hidden, '画布'), '已创建「画布」学习内容');
  assert.equal(sessionPreview([{ ...base, role: 'user', text: '学习\n  代数\n~~~js\ncode\n~~~' }, ...hidden]), '学习 代数');
});

test('invalid times do not render NaN', () => {
  assert.equal(formatShortTime('not-a-date'), '');
  assert.equal(formatShortTime('2026-12-25T10:03:00'), '12/25 10:03');
});
