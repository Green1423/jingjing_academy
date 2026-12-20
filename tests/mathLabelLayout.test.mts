import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { placeMathBoardLabels, type LabelRect } from '../src/utils/mathboard/labelLayout.ts';

const overlaps = (a: LabelRect, b: LabelRect) =>
  Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
  Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
const moved = (r: LabelRect, [dx, dy]: [number, number]): LabelRect => ({
  left: r.left + dx, top: r.top + dy, right: r.right + dx, bottom: r.bottom + dy,
});

test('dense AI labels choose nearby distinct positions instead of stacking at native upper-right', () => {
  const labels = ['A', 'B', 'C', 'D', 'E', 'F'].map((id, index) => ({
    id,
    native: { left: 100 + (index % 2) * 4, top: 100 + (index % 3) * 2, right: 164 + (index % 2) * 4, bottom: 118 + (index % 3) * 2 },
  }));
  const manual = { id: 'manual', native: { left: 104, top: 102, right: 160, bottom: 119 }, manual: true };
  const placed = placeMathBoardLabels({ width: 640, height: 420, labels: [...labels, manual] });
  assert.equal(placed.has('manual'), false, 'manual offsets never move');
  const rects = labels.map((label) => moved(label.native, placed.get(label.id) ?? [0, 0]));
  rects.push(manual.native);
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) assert.equal(overlaps(rects[i], rects[j]), false, `${i}/${j} overlap`);
    assert.ok(rects[i].left >= 3 && rects[i].top >= 3 && rects[i].right <= 637 && rects[i].bottom <= 417);
  }
  assert.ok(labels.some((label) => (placed.get(label.id) ?? [0, 0]).some((value) => value !== 0)));
  assert.deepEqual(
    Array.from(placeMathBoardLabels({ width: 640, height: 420, labels: [...labels, manual] })),
    Array.from(placed),
    'same geometry gives deterministic offsets',
  );
});

test('labels at the viewport edge stay visible and avoid point markers', () => {
  const native = { left: 594, top: 306, right: 640, bottom: 324 };
  const offsets = placeMathBoardLabels({
    width: 640,
    height: 360,
    labels: [{ id: 'edge', native }],
    obstacles: [{ left: 580, top: 306, right: 620, bottom: 324 }],
  });
  const movedEdge = moved(native, offsets.get('edge') ?? [0, 0]);
  assert.ok(movedEdge.left >= 3 && movedEdge.right <= 637 && movedEdge.top >= 3 && movedEdge.bottom <= 357);
  assert.equal(overlaps(movedEdge, { left: 580, top: 306, right: 620, bottom: 324 }), false);
});

test('panel-driven parameter updates always trigger a JSXGraph dependent refresh', () => {
  const engine = fs.readFileSync(new URL('../src/utils/mathboard/engine.ts', import.meta.url), 'utf8');
  const setSpec = engine.slice(engine.indexOf('setSpec = (spec: MathBoardSpec)'), engine.indexOf('setSelected = (id: string | null)'));
  assert.ok(setSpec.indexOf('this.syncLiveValues();') > 0);
  const afterSync = setSpec.slice(setSpec.indexOf('this.syncLiveValues();'));
  assert.match(afterSync, /this\.board\?\.update\?\.\(\)/);
  assert.match(engine, /private autoLabelOffsets = new Map<string, \[number, number\]>\(\);/);
});
