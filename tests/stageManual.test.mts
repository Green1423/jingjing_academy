import assert from 'node:assert/strict';
import test from 'node:test';
import { findManualGuides, manualStages, stageManualPages } from '../src/utils/stageManual.ts';

test('all teaching stages have their own manual, including the independent exam bank', () => {
  assert.deepEqual([...manualStages].sort(), ['canvas','exam','flashcard','math','mindmap','note','slide']);
  for (const id of manualStages) {
    const guides = findManualGuides(id, ' ');
    assert.ok(guides.length >= 3);
    assert.ok(guides.every(item => item.stage === id && item.body.trim() && item.title.trim()));
    assert.equal(new Set(guides.map(item => item.title)).size, stageManualPages[id].guides.length);
  }
});

test('search matches other pages, multiple terms, mathematical syntax and shortcuts', () => {
  assert.equal(findManualGuides('slide', '  3d 球面 ')[0].stage, 'math');
  assert.equal(findManualGuides('exam', 'dot(u,v)')[0].stage, 'math');
  assert.equal(findManualGuides('canvas', '定义域 ∞')[0].stage, 'math');
  assert.equal(findManualGuides('mindmap', 'ctrl+s 保存')[0].stage, 'note');
  assert.deepEqual(findManualGuides('math', '___no_such_topic___'), []);
});
