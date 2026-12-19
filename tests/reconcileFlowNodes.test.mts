import assert from 'node:assert/strict';
import test from 'node:test';

import { reconcileFlowNodes } from '../src/utils/reconcileFlowNodes.ts';

const node = (id, extra = {}) => ({ id, type: 'studyCard', position: { x: 0, y: 0 }, data: { title: id }, ...extra });

test('derived document refreshes retain runtime measured dimensions that make React Flow visible', () => {
  const measured = { width: 390, height: 412 };
  const previous = [node('a', { measured, width: 390, height: 412, data: { title: 'old' } })];
  const derived = [node('a', { data: { title: 'new content during streaming' } })];
  const [merged] = reconcileFlowNodes(previous, derived);
  assert.equal(merged.measured, measured);
  assert.equal(merged.width, 390);
  assert.equal(merged.height, 412);
  assert.equal(merged.data.title, 'new content during streaming');
  assert.equal(merged.measured === undefined, false);
});

test('newly arriving nodes remain unmeasured so React Flow can observe and reveal them', () => {
  const previous = [node('a', { measured: { width: 390, height: 412 } })];
  const derived = [node('a', { measured: { width: 390, height: 412 } }), node('new-card')];
  const merged = reconcileFlowNodes(previous, derived);
  assert.equal(merged.length, 2);
  assert.equal(merged[1].measured, undefined);
  assert.equal(merged[0].measured?.width, 390);
});

test('removed nodes do not leak and runtime measurement never revives them', () => {
  const previous = [node('removed', { measured: { width: 100, height: 100 } }), node('kept', { measured: { width: 200, height: 220 } })];
  const merged = reconcileFlowNodes(previous, [node('kept')]);
  assert.deepEqual(merged.map((n) => n.id), ['kept']);
  assert.equal(merged[0].measured?.height, 220);
});

test('dragging keeps live position while other refreshed nodes take document positions', () => {
  const previous = [node('drag', { position: { x: 90, y: 70 }, dragging: true, measured: { width: 10, height: 20 } }), node('other', { position: { x: 900, y: 900 } })];
  const derived = [node('drag', { position: { x: 1, y: 2 } }), node('other', { position: { x: 30, y: 40 } })];
  const merged = reconcileFlowNodes(previous, derived, 'drag');
  assert.deepEqual(merged[0].position, { x: 90, y: 70 });
  assert.equal(merged[0].dragging, true);
  assert.deepEqual(merged[1].position, { x: 30, y: 40 });
});

test('document-owned selection and data still follow derived updates', () => {
  const previous = [node('a', { selected: true, measured: { width: 390, height: 420 } })];
  const merged = reconcileFlowNodes(previous, [node('a', { selected: false, data: { title: 'updated' } })]);
  assert.equal(merged[0].selected, false);
  assert.equal(merged[0].data.title, 'updated');
  assert.equal(merged[0].measured?.height, 420);
});
