import assert from 'node:assert/strict';
import test from 'node:test';
import { cycleHits, projectLine, projectCurve, readSnapKinds } from '../src/utils/mathboard/snap.ts';

test('clicks cycle through all nearby objects despite small movement and changes to stroke order', () => {
  const first = cycleHits(null, ['a','b','c'], 50, 90);
  const second = cycleHits(first, ['c','b','a'], 54, 88);
  const third = cycleHits(second, ['c','a','b'], 50, 90);
  const fourth = cycleHits(third, ['a','b','c'], 50, 90);
  assert.deepEqual([first,second,third,fourth].map(s => s?.ids[s.index]), ['a','b','c','a']);
  assert.equal(cycleHits(second, [], 54, 88), null);
  assert.equal(cycleHits(second, ['a','c'], 54, 88)?.index, 0);
  assert.equal(cycleHits(second, ['a','d','c'], 54, 88)?.index, 0);
  assert.equal(cycleHits(second, ['a','b','c'], 62, 90)?.index, 0);
});

test('snap preferences restore only known targets and tolerate missing or malformed storage', () => {
  for (const raw of [null, '{', 'null','{"point":true}', '["future"]']) {
    assert.deepEqual(readSnapKinds(raw), ['point','grid']);
  }
  assert.deepEqual(readSnapKinds('["curve","line","future","curve"]'), ['line','curve']);
  assert.deepEqual(readSnapKinds('[]'), []);
});

test('line projections respect endpoints, ray direction and degenerate geometry', () => {
  const a = { x:0, y:1 }, b = { x:2, y:1 };
  const p = { x:3, y:2 }, q = { x:-1, y:0 };
  for (const kind of ['segment','vector'] as const) {
    assert.deepEqual(projectLine(p,a,b,kind), b);
    assert.deepEqual(projectLine(q,a,b,kind), a);
  }
  assert.deepEqual(projectLine(q,a,b,'line'), { x:-1, y:1 });
  assert.deepEqual(projectLine(q,a,b,'ray'), a);
  assert.deepEqual(projectLine(p,a,b,'ray'), { x:3, y:1 });
  assert.equal(projectLine(p,a,a,'segment'), null);
});

test('curve snapping uses visible samples without crossing gaps or reusing stale samples', () => {
  const path = [-2,-1,NaN,1,2].map(x => ({ usrCoords:[1,x,x] }));
  const p = { x:1.4, y:1.6 };
  assert.deepEqual(projectCurve(p,path,5,.2), { x:1.5, y:1.5 });
  assert.equal(projectCurve(p,path,4,.2), null);
  assert.equal(projectCurve(p,path,5,.1), null);
  assert.equal(projectCurve({ x:0, y:0 },path,5,.2), null);
  const sparse = path.slice();
  delete sparse[2];
  assert.equal(projectCurve({ x:0, y:0 },sparse,5,.2), null);
  assert.deepEqual(projectCurve(p,sparse,5,.2), { x:1.5, y:1.5 });
});
