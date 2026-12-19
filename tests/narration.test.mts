import assert from 'node:assert/strict';
import test from 'node:test';

import {
  alignNarrationBeatTargets,
  narrationTargetSignature,
} from '../src/utils/narration.ts';

const beat = (targetCardId: string | null, bubble: string) => ({
  targetCardId,
  pose: 'explaining' as const,
  bubble,
});

test('all-same or missing targets map onto each new card in spoken order', () => {
  const same = ['讲第一张', '讲第二张', '讲第三张'].map((text) => beat('A', text));
  const mapped = alignNarrationBeatTargets(same, ['A', 'B', 'C'], ['A', 'B', 'C', 'old']);
  assert.deepEqual(mapped.map((item) => item.targetCardId), ['A', 'B', 'C']);
  assert.deepEqual(mapped.map((item) => item.bubble), ['讲第一张', '讲第二张', '讲第三张']);
  const missing = alignNarrationBeatTargets([beat(null, '一'), beat('ghost', '二')], ['A', 'B'], ['A', 'B']);
  assert.deepEqual(missing.map((item) => item.targetCardId), ['A', 'B']);
});

test('explicit beats pointing at an older existing card are preserved', () => {
  const aligned = alignNarrationBeatTargets([beat('old', '回顾旧卡')], ['A', 'B'], ['A', 'B', 'old']);
  assert.equal(aligned[0].targetCardId, 'old');
  const noNew = alignNarrationBeatTargets([beat('A', '强调'), beat('A', '再强调')], [], ['A', 'B']);
  assert.deepEqual(noNew.map((item) => item.targetCardId), ['A', 'A']);
});

test('read-script cache identity includes ordered card anchors, not just text', () => {
  const oldStep = [{ targetCardId: 'old-card' }, { targetCardId: 'old-card' }];
  const newStep = [{ targetCardId: 'new-card' }, { targetCardId: 'new-card' }];
  assert.notEqual(narrationTargetSignature(oldStep), narrationTargetSignature(newStep));
  assert.equal(narrationTargetSignature(newStep), narrationTargetSignature(newStep));
});
