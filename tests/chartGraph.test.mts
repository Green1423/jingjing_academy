import assert from 'node:assert/strict';
import test from 'node:test';
import { buildChartOption } from '../src/utils/diagram/chartOptions.ts';

function series(type, links, variant = 'basic', labels = []) {
  return buildChartOption(
    { type, links, variant, labels, series: [{ data: [4, 8, 2] }] },
    'text', 'border', 'accent', ['A', 'B', 'C'],
  ).series[0];
}

test('graph and sankey preserve first label order and only append new link endpoints', () => {
  const links = [{ source: ' Y ', target: 'X', value: 2 }, { source: 'Z', target: 'Y', value: 3 }];
  for (const type of ['graph', 'sankey']) {
    const result = series(type, links, 'basic', [' X ', 'X', 'S', ' ']);
    assert.deepEqual(result.data.map(n => n.name), ['X', 'S', 'Y', 'Z']);
    assert.equal(result.links[0].source, 'Y');
    if (type === 'graph') assert.deepEqual(result.data.map(n => n.value), [4, 2, 0, 0]);
  }
});

test('sankey levels use longest paths regardless of edge order, isolated nodes and parallel links', () => {
  const links = [['c', 'd'], ['b', 'c'], ['a', 'c'], ['a', 'b'], ['a', 'b']]
    .map(([source, target]) => ({ source, target, value: 1 }));
  const result = series('sankey', links, 'levels', ['e', 'd', 'c', 'b', 'a']);
  assert.deepEqual(result.data.map(n => n.itemStyle.color), ['A', 'A', 'C', 'B', 'A']);
  assert.equal(result.links.length, links.length);
});

test('only sankey rejects cycles, including self loops and disconnected cycles', () => {
  for (const edges of [[['x','x']], [['a','b'], ['x','y'], ['y','x']]]) {
    const links = edges.map(([source, target]) => ({ source, target, value: 1 }));
    assert.throws(() => series('sankey', links), /不能包含循环/);
    assert.doesNotThrow(() => series('graph', links));
  }
  assert.throws(() => series('sankey', [{ source: 'a', target: 'b', value: 0 }]), /大于 0/);
});

test('a long valid sankey chain does not depend on the JS call stack', () => {
  const links = Array.from({ length: 20000 }, (_, i) => ({ source: String(i), target: String(i+1), value: 1 }));
  const result = series('sankey', links, 'levels');
  assert.equal(result.data.length, 20001);
  assert.equal(result.data.at(-1).itemStyle.color, 'C');
});

test('graph maxima work beyond the argument limit for both nodes and edges', () => {
  const labels = Array.from({ length: 150000 }, (_, i) => String(i));
  const links = labels.map((source, i) => ({ source, target: '0', value: i + 1 }));
  const result = series('graph', links, 'directed', labels);
  assert.equal(result.data[1].symbolSize, 32);
  assert.equal(result.links.at(-1).lineStyle.width, 4);
});
