import assert from 'node:assert/strict';
import test from 'node:test';

import {
  autoLayoutCards,
  estimateCardHeight,
  hasCardOverlaps,
} from '../src/utils/canvasLayout.ts';

const card = (id, extra = {}) => ({
  id,
  kind: 'note',
  title: id,
  markdown: `## ${id}\n\n用于排版验收的知识卡正文。`,
  x: 0,
  y: 0,
  width: 360,
  height: 180,
  ...extra,
});
const edge = (source, target) => ({ id: `${source}->${target}`, source, target });
const center = (c) => ({ x: c.x + c.width / 2, y: c.y + c.height / 2 });

test('diamond DAG ranks by derivation and centers children on parents without overlaps', () => {
  const cards = [card('sink'), card('right'), card('left'), card('root')];
  const edges = [edge('root', 'left'), edge('root', 'right'), edge('left', 'sink'), edge('right', 'sink')];
  const out = autoLayoutCards(cards, edges);
  const by = Object.fromEntries(out.map((c) => [c.id, c]));
  assert.ok(by.root.x < by.left.x && by.root.x < by.right.x);
  assert.equal(by.left.x, by.right.x);
  assert.ok(by.left.x < by.sink.x);
  const rootC = center(by.root);
  const leftC = center(by.left);
  const rightC = center(by.right);
  assert.ok(Math.abs((leftC.y + rightC.y) / 2 - rootC.y) < 3, 'children centered around root');
  assert.ok(Math.abs(leftC.x - rightC.x) < 1e-6);
  assert.ok(by.root.y < Math.max(by.left.y, by.right.y) && by.left.y !== by.right.y, 'siblings stack separately');
  assert.ok(Math.abs(center(by.sink).y - (leftC.y + rightC.y) / 2) < 3, 'merge centered on parents');
  assert.equal(hasCardOverlaps(out, Object.fromEntries(out.map((c) => [c.id, c.height]))), false);
  for (const e of edges) assert.ok(by[e.source].x < by[e.target].x, 'forward edge moves to a later column');
});

test('barycentric ordering removes a crossing present in raw card order', () => {
  // Raw order at rank 1 is D (child of B) then C (child of A): edges cross.
  const cards = [card('A'), card('B'), card('D'), card('C')];
  const edges = [edge('A', 'C'), edge('B', 'D')];
  const out = autoLayoutCards(cards, edges);
  const by = Object.fromEntries(out.map((c) => [c.id, c]));
  assert.equal(by.A.x, by.B.x);
  assert.equal(by.C.x, by.D.x);
  assert.ok(by.C.y < by.D.y, 'A child C should sit above B child D to avoid edge crossing');
  assert.equal(hasCardOverlaps(out), false);
});

test('cycles are broken only for ranking, keeping all cards in readable columns', () => {
  const cards = [card('A'), card('B'), card('C')];
  const edges = [edge('A', 'B'), edge('B', 'C'), edge('C', 'A')];
  const out = autoLayoutCards(cards, edges);
  const by = Object.fromEntries(out.map((c) => [c.id, c]));
  assert.equal(new Set(out.map((c) => c.x)).size, 3, 'cycle members are not dumped into one column');
  assert.deepEqual([by.A.x, by.B.x, by.C.x], [...[by.A.x, by.B.x, by.C.x]].sort((a, b) => a - b));
  assert.equal(hasCardOverlaps(out), false);
});

test('wide branching trees remain overlap-free and every child follows its own parent column', () => {
  const cards = [card('root'), card('a1'), card('b1'), card('c1'), card('a2'), card('b2')];
  const edges = [edge('root', 'a1'), edge('root', 'b1'), edge('root', 'c1'), edge('a1', 'a2'), edge('b1', 'b2')];
  const out = autoLayoutCards(cards, edges);
  const by = Object.fromEntries(out.map((c) => [c.id, c]));
  assert.ok(by.root.x < by.a1.x);
  assert.ok(by.a2.x > by.a1.x && by.b2.x > by.b1.x);
  assert.equal(hasCardOverlaps(out, Object.fromEntries(out.map((c) => [c.id, c.height]))), false);
  assert.ok(by.a1.y < by.b1.y && by.b1.y < by.c1.y);
});

test('disconnected cards keep compact masonry and measured/manual heights are respected', () => {
  const tall = card('tall', { manualHeight: true, height: 620 });
  const cards = [tall, card('b'), card('c'), card('d'), card('e')];
  const out = autoLayoutCards(cards, [], { tall: 620 });
  const by = Object.fromEntries(out.map((c) => [c.id, c]));
  assert.equal(by.tall.height, 620);
  assert.equal(hasCardOverlaps(out), false);
  assert.ok(by.b.x > by.tall.x && by.c.x > by.b.x, 'three-column masonry');
  assert.equal(estimateCardHeight(card('plain')) > 100, true);
});
