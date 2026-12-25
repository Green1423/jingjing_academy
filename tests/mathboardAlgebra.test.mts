import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Resolve the same TS aliases and extensionless imports as the lazy board modules.
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) return next(new URL('../src/' + id.slice(2) + '.ts', import.meta.url).href, context);
    if (id.startsWith('.') && !id.endsWith('.ts') && (context.parentURL?.includes('/src/utils/mathboard') || context.parentURL?.includes('/src/components/mathboard/'))) {
      return next(id + '.ts', context);
    }
    return next(id, context);
  },
});
const { submitBoardExpression, applyBoardChange, parseMathBoardEquationInput: input2, replaceMathBoardObjectExpression } = await import('../src/utils/mathboard/equationInput.ts');
const { validateMathBoard, serializeMathBoardFence, activePlanarBoard, mergePlanarBoard, createEmptyMathBoard, normalizeMathBoard, collectMathBoardDeleteIds, reconcileAlgebraCircles } = await import('../src/utils/mathboard/spec.ts');
const { mergeAlgebraObjects } = await import('../src/utils/mathboard/algebraInputResult.ts');
const { mathBoardObjectMeta, mathBoardObjectOriginalExpression, mathBoardAlgebraObjects, mathBoardAlgebraText } = await import('../src/utils/mathboard/algebra.ts');
const { compileNumericExpression } = await import('../src/utils/mathboard/expr.ts');
const { algebraDisplayTex } = await import('../src/utils/mathboard/algebraDisplay.ts');
const { compileDomain, splitFunctionDomain, replaceFunctionDomain } = await import('../src/utils/mathboard/functionDomain.ts');
const { submitSceneExpression, applySceneChange, replace3DExpression, parseMathBoard3DAlgebraInput: input3 } = await import('../src/utils/mathboard3d/algebraInput.ts');
const { collectMathBoard3DDeleteIds, createEmptyMathBoard3DScene, normalizeMathBoard3DScene, mathBoard3DAlgebraText } = await import('../src/utils/mathboard3d/scene.ts');
const { resolveMathBoard3DScene, buildMathBoard3DRender } = await import('../src/utils/mathboard3d/render.ts');
const { readMathBoard3DTheme } = await import('../src/utils/mathboard3d/theme.ts');
const { buildMathBoard3DSvgString } = await import('../src/utils/mathboard3d/export.ts');
const { stageManualPages } = await import('../src/utils/stageManual.ts');
const { compileLevelSet, intersectLevelSetLine, traceLevelSet } = await import('../src/utils/mathboard/implicitCurve.ts');
const { compileParametric } = await import('../src/utils/mathboard/parametricCurve.ts');
const { pickParameter, CONSTRUCT_DEFS } = await import('../src/components/mathboard/MathBoardConstructions.ts');
const { appendDefaultMathBoard3DObject } = await import('../src/utils/mathboard3d/scene.ts');
hooks.deregister();

function board(dimension: number) {
  const scene = dimension === 2 ? createEmptyMathBoard() : createEmptyMathBoard3DScene();
  function parse(text: string) { return (dimension === 2 ? input2 : input3)(text, scene); }
  function add(text: string) {
    const result = parse(text);
    assert.ok(result.ok, text + ' ' + result.error);
    const next = mergeAlgebraObjects(scene.objects, result.objects);
    scene.objects = dimension === 2 ? reconcileAlgebraCircles(scene.objects, next) : next;
    return result;
  }
  return { add, parse, scene };
}

for (const dim of [2, 3]) {
  test(dim + 'D vector algebra supports scalar and vector results, no-write queries and errors', () => {
    const { add, parse, scene } = board(dim);
    add(dim === 2 ? 'i=(1,0)' : 'i=(1,0,0)');
    add(dim === 2 ? 'j=(0,1)' : 'j=(0,1,0)');
    add('l=2i+3j');
    assert.equal(add('2(l-i)').message, dim === 2 ? '(2, 6)' : '(2, 6, 0)');
    add(dim === 2 ? 'u=(3,4)' : 'u=(3,4,0)');
    add(dim === 2 ? 'v=(0,1)' : 'v=(0,1,0)');
    const before = JSON.stringify(scene);
    assert.equal(add('dot(u,v)').message, '4');
    assert.equal(add('u·v').message, '4');
    assert.equal(add('norm(u)').message, '5');
    assert.equal(add('norm(unit(u))').message, '1');
    assert.equal(add('angle(u,v)').message, '0.64350111');
    assert.equal(add('proj(u,v)').message, dim === 2 ? '(0, 4)' : '(0, 4, 0)');
    assert.equal(add('u×v').message, dim === 2 ? '3' : '(0, 0, 3)');
    assert.equal(add('norm(2u-v)').message, '9.21954446');
    for (const expr of ['angle(u-u,v)', 'unit(v-v)', 'proj(u,u-u)', 'u/0', 'u+1', 'dot(u)', 'random(u)', 'v/u']) {
      assert.equal(parse(expr).ok, false, expr);
    }
    assert.equal(JSON.stringify(scene), before);
    add('w=(u+v)');
    assert.equal(add('dot(w,v)').message, '5');
    add('k=dot(u,v)+2');
    assert.equal(scene.objects.find(o => o.name === 'k').value, 6);
    add('c=cross(u,v)');
    if (dim === 3) assert.equal(add('norm(c)').message, '3');
    else assert.equal(scene.objects.find(o => o.name === 'c').value, 3);
    add('t=2');
    add('w=t*u');
    add('t=3');
    assert.equal(add('norm(w)').message, '15');
  });
}

for (const dim of [2, 3]) {
  test(dim + 'D persists one verbatim algebra row per definition, including reassignments', () => {
    const { add, parse, scene } = board(dim);
    const vector = dim === 2 ? 'p = (3,  4)' : 'p = (3,  4,0)';
    const equation = dim === 2 ? 'dot((x,y),p)=0' : 'dot((x,y,z),p)=0';
    const fn = dim === 2 ? 'y＝a×x²， x∈(−∞，+∞)' : 'z＝a×x²+y²';
    const first = add(dim === 2 ? 'p=(1,0)' : 'p=(1,0,1)');
    const before = JSON.stringify(scene);
    assert.equal(parse(vector).primaryId, first.primaryId);
    assert.equal(JSON.stringify(scene), before);
    assert.equal(add('  ' + vector + '  ').primaryId, first.primaryId);
    for (const text of [fn, equation, 'b=norm(p)', 'q=unit(p)']) add(text);
    assert.equal(add('norm(p)').objects.length, 0);
    const saved = (dim === 2 ? normalizeMathBoard : normalizeMathBoard3DScene)(JSON.parse(JSON.stringify(scene)));
    const rows = dim === 2 ? mathBoardAlgebraObjects(saved.objects) :
      saved.objects.filter(o => o.kind !== 'slider3d' || o.algebraInput);
    const rowText = dim === 2 ? mathBoardAlgebraText : mathBoard3DAlgebraText;
    assert.deepEqual(rows.map(o => rowText(o, saved)), [vector, fn, equation, 'b=norm(p)', 'q=unit(p)']);
    assert.ok(saved.objects.filter(o => o.name === 'a' || o.helper).every(o => !o.algebraInput));
    assert.equal(rowText({ ...rows[2], hidden: true, color: 'error' }, saved), equation);
    const id = scene.objects.find(o => o.name === 'a').id;
    assert.equal(add('a=2').primaryId, id);
    assert.equal(scene.objects.at(-1).algebraInput, 'a=2');
    assert.equal(scene.objects.filter(o => o.id === id).length, 1);
  });
}

test('editing an implicit equation keeps its id, style and exact input without changing the original', () => {
  const { add, scene } = board(2);
  add('p=(3,4)');
  const target = add('dot((x,y),p)=0').objects[0];
  target.color = 'secondary';
  const other = add('g(x)=x²').objects[0];
  const before = JSON.stringify(scene);
  const next = 'dot((x,y), p) = 4';
  const result = replaceMathBoardObjectExpression(next, scene, target.id);
  assert.ok(result.ok);
  assert.equal(result.objects.length, 1);
  const updated = result.objects[0];
  assert.equal(updated.id, target.id);
  assert.equal(updated.color, target.color);
  assert.equal(mathBoardObjectOriginalExpression(updated, scene), next);
  assert.equal(compileNumericExpression(updated.expr)({x:0}), 1);
  assert.equal(replaceMathBoardObjectExpression('g(x)=x', scene, target.id).ok, false);
  assert.equal(replaceMathBoardObjectExpression('dot((x,y),p)=', scene, target.id).ok, false);
  assert.equal(mathBoardAlgebraText(other, scene), 'g(x)=x²');
  assert.equal(JSON.stringify(scene), before);
});

test('only auto-created centers are omitted, and circles never adopt private vector endpoints', () => {
  const { add, scene } = board(2);
  const texts = ['p=(1,0)', 'dot((x,y),p)=0', 'x²+y²=9', 'P=(2,3)', '(x-2)^2+(y-3)^2=4'];
  texts.forEach(add);
  const saved = normalizeMathBoard(JSON.parse(JSON.stringify(scene)));
  const rows = mathBoardAlgebraObjects(saved.objects);
  assert.deepEqual(rows.map(o => mathBoardAlgebraText(o, saved)), texts);
  const center = saved.objects.find(o => o.id === rows[2].center);
  assert.ok(center.algebraCenter && !center.helper && !center.hidden);
  assert.equal(rows[4].center, rows[3].id);
  assert.deepEqual(collectMathBoardDeleteIds(saved,[rows[2].id]), new Set([rows[2].id,center.id]));
  assert.deepEqual(collectMathBoardDeleteIds(saved,[rows[4].id]), new Set([rows[4].id]));
  assert.equal(mathBoardObjectOriginalExpression(rows[2], saved), 'x²+y²=9');
  assert.equal(mathBoardObjectOriginalExpression({id:'M',kind:'point',construct:{type:'midpoint',a:'A',b:'B'}}, saved), null);
});

test('moving a center updates the definition, while editing a circle preserves shared points', () => {
  const { add, scene } = board(2);
  const circle = add('x²+y²=9').objects.at(-1);
  const center = scene.objects.find(p => p.id === circle.center);
  const moved = reconcileAlgebraCircles(scene.objects, mergeAlgebraObjects(scene.objects, [{ ...center, x: 2 }]));
  assert.equal(mathBoardAlgebraText(moved.at(-1), { ...scene, objects:moved }), '(x-(2))² + (y-(0))² = (3)²');
  const result = replaceMathBoardObjectExpression('(x-2)^2+y^2=4', scene, circle.id);
  assert.ok(result.ok);
  const changed = mergeAlgebraObjects(scene.objects, result.objects);
  const next = reconcileAlgebraCircles(scene.objects, changed);
  assert.equal(next.some(p => p.id === center.id), false);
  assert.deepEqual(mathBoardAlgebraObjects(next).map(o => o.algebraInput), ['(x-2)^2+y^2=4']);
  const shared = { ...circle, id:'shared', radius: 1, algebraInput: 'x²+y²=1' };
  assert.ok(reconcileAlgebraCircles([...scene.objects,shared], [...changed,shared]).some(p => p.id === center.id));
});

test('2D dot equations expand tuples on either side and preserve parameter names', () => {
  const { add, parse, scene } = board(2);
  assert.match(parse('dot((x,y),p)=0').error, /向量.*p/);
  add('p=(3,4)');
  const line = add('dot((x,y),p)=0');
  assert.equal(line.objects.length, 1);
  assert.equal(line.objects[0].kind, 'function');
  const y = compileNumericExpression(line.objects[0].expr);
  for (const x of [-4, 0, 4]) assert.equal(3*x+4*y({ x }), 0);
  assert.equal(add('dot((1,2),p)').message, '11');
  assert.equal(add('dot((max(1,2),3),p)').message, '18');
  const shifted = add('dot(p,p)=dot(p,(x,y))').objects[0];
  assert.equal(compileNumericExpression(shifted.expr)({ x: 3 }), 4);
  const nested = add('dot((x,y)-(1,2),p)=0').objects[0];
  assert.equal(compileNumericExpression(nested.expr)({ x: 1 }), 2);
  const explicit = add('g(x)=dot((x,1),p)').objects[0];
  assert.equal(compileNumericExpression(explicit.expr)({ x: 2 }), 10);
  add('a=2');
  add('q=(a,1)');
  const dynamic = add('dot((x,y),q)=k');
  assert.deepEqual(dynamic.objects.filter(o=>o.kind==='slider').map(o=>o.name), ['k']);
  const fn = compileNumericExpression(dynamic.objects.at(-1).expr);
  assert.equal(fn({x:2, a:3, k:1}), -5);
  assert.equal(fn({x:2, a:4, k:1}), -7);
  const before = JSON.stringify(scene);
  for (const expr of ['dot((x,y,z),p)=0','dot((x,,y),p)=0','dot((x,y),missing)=0',
    'dot((x,y),(0,0))=0', 'unit((x,y))=0', 'dot((x,y),p)=random(x)']) {
    assert.equal(parse(expr).ok, false, expr);
  }
  assert.equal(JSON.stringify(scene), before);
});

test('a horizontal normal produces a vertical line with private helper points', () => {
  const { add, scene } = board(2);
  add('p=(1,0)');
  const result = add('dot((x,y),p)=0');
  const line = result.objects.find(o => o.id === result.primaryId);
  assert.equal(line.kind, 'line');
  const points = [line.from,line.to].map(id => result.objects.find(o => o.id === id));
  assert.ok(points.every(o => o.helper && o.hidden && o.fixed && Number(o.x) === 0));
  assert.notEqual(Number(points[0].y), Number(points[1].y));
  assert.deepEqual(collectMathBoardDeleteIds(scene,[line.id]), new Set(result.objects.map(o=>o.id)));
  scene.objects.push({ id: 'shared', kind: 'segment', from: line.from, to: scene.objects[0].id });
  assert.deepEqual(collectMathBoardDeleteIds(scene,[line.id]), new Set([line.to, line.id]));
});

test('parameterized dot lines rotate through the vertical orientation without dividing by zero', () => {
  const { add, scene } = board(2);
  add('a=0');
  add('p=(1,a)');
  const { primaryId } = add('dot((x,y),p)=2');
  const { objects } = normalizeMathBoard(JSON.parse(JSON.stringify(scene)));
  const line = objects.find(o => o.id === primaryId);
  assert.equal(line.kind, 'line');
  const ends = [line.from, line.to].map(id => objects.find(o => o.id === id));
  for (const a of [-1, 0, 1]) {
    const coords = ends.map(o => [compileNumericExpression(o.x)({a}), compileNumericExpression(o.y)({a})]);
    assert.notDeepEqual(coords[0], coords[1]);
    for (const [x, y] of coords) assert.equal(x + a*y, 2);
  }
});

test('3D dot equations resolve a plane, explicit heights and nested vector operations', () => {
  const { add, parse, scene } = board(3);
  assert.match(parse('dot((x,y,z),p)=0').error, /向量.*p/);
  add('p=(1,2,3)');
  const plane = add('dot((x,y,z),p)=0');
  assert.equal(plane.objects.length, 1);
  assert.equal(plane.objects[0].kind, 'surface3d');
  add('3=dot(p,(x,y,z))');
  add('z=dot((x,y,1),p)');
  add('dot((x,y,z),cross(p,(0,1,0)))=0');
  assert.equal(add('dot((1,2,3),p)').message, '14');
  const { items, issues } = resolveMathBoard3DScene(normalizeMathBoard3DScene(JSON.parse(JSON.stringify(scene))));
  assert.deepEqual(issues, []);
  const surfaces = items.filter(o => o.obj.kind === 'surface3d');
  assert.deepEqual(surfaces.map(o=>o.geo.kind), ['implicit','implicit','surface','implicit']);
  for (const i of [0,1,3]) {
    const faces = surfaces[i].geo.faces;
    assert.ok(faces.length > 100);
    for (const {x,y,z} of faces.flat()) assert.ok(Math.abs(i === 3 ? -3*x+z : x+2*y+3*z-i*3) < 1e-7);
  }
  assert.equal(parse('dot((x,y),p)=0').ok, false);
  assert.ok(scene.objects.every(o => o.kind !== 'slider3d'));
});

test('2D domains follow each viewport, retain finite/open ends and round-trip edits', () => {
  assert.equal(splitFunctionDomain('y＝a×x²， x∈（−∞，+∞）').expression, 'y＝a×x²');
  const { add, parse, scene } = board(2);
  const f = add('f(x)=sin(x), x∈(−∞，+∞)').objects[0];
  assert.equal(mathBoardObjectMeta(f, scene), '定义域：(-∞, +∞)');
  assert.deepEqual(compileDomain(f)({}, { xMin: 90, xMax: 95 }), { lo: 90, hi: 95 });
  const g = add('g(x)=x², [0,+Infinity)').objects[0];
  assert.equal(compileDomain(g)({}, { xMin: -4, xMax: -1 }), null);
  assert.equal(compileDomain(g)({}, { xMin: -4, xMax: 12 }).lo, 0);
  const h = add('h(x)=a*x, x∈(-inf,a)').objects.at(-1);
  const copy = normalizeMathBoard(JSON.parse(JSON.stringify(scene))).objects.find(o => o.id === h.id);
  assert.equal(copy.xMaxOpen, true);
  assert.equal(mathBoardObjectOriginalExpression(copy, scene), 'h(x)=a*x, x∈(-inf,a)');
  assert.equal(mathBoardObjectOriginalExpression({ ...copy, algebraInput: undefined }, scene), 'h(x) = a*x, x∈(-∞, a)');
  const range = compileDomain(copy);
  assert.ok(range({ a: 4 }).hi < 4 && range({ a: 4 }).hi > 3.99);
  const edited = replaceMathBoardObjectExpression('h(x)=cos(x), (-∞,∞)', scene, h.id);
  assert.ok(edited.ok);
  assert.equal(edited.primaryId, h.id);
  assert.equal(edited.objects[0].xMax, undefined);
  for (const bad of ['y=x, [4,2]', 'y=x, [+∞,2]', 'y=x, [1,-inf)', 'y=x, [junk,1]', 'P=(1,2), [0,1]']) {
    assert.equal(parse(bad).ok, false, bad);
  }
  assert.ok(parse('max(x,(1+x))').ok);
  const nested = add('y=max(x,(1+x)), (-∞,min(2,3)]').objects.at(-1);
  assert.equal(nested.xMax, 'min(2,3)');
  assert.equal(compileDomain(nested)({}).hi, 2);
});

test('implicit planes and spheres produce real geometry and survive save, projection and draft rendering', () => {
  const { add, scene } = board(3);
  add('2x+3y+4z=6');
  add('x=1');
  add('x²+y²+z²=r²');
  add('r=3');
  const saved = normalizeMathBoard3DScene(JSON.parse(JSON.stringify(scene)));
  const svg = buildMathBoard3DSvgString(saved);
  assert.doesNotMatch(svg, /NaN|Infinity/);
  for (const obj of saved.objects.filter(o => o.kind === 'surface3d')) {
    assert.ok(svg.split('<polygon data-mb3d-object="' + obj.id + '"').length > 100);
  }
  for (const draft of [true, false]) {
    const { items, issues } = resolveMathBoard3DScene(saved, draft);
    assert.deepEqual(issues, []);
    assert.equal(items.length, 3);
    for (const {geo} of items) assert.ok(geo.faces.length > 30);
    for (const p of items[0].geo.faces.flat()) assert.ok(Math.abs(2*p.x+3*p.y+4*p.z-6) < 1e-8);
    for (const p of items[1].geo.faces.flat()) assert.ok(Math.abs(p.x-1) < 1e-8);
    const sphere = items[2].geo.faces.flat();
    assert.ok(sphere.some(p => p.z > 2.8) && sphere.some(p => p.z < -2.8));
    assert.ok(sphere.every(p => Math.abs(Math.hypot(p.x,p.y,p.z)-3)<0.12));
    const render = buildMathBoard3DRender(saved, { width: 640, height: 400, theme: readMathBoard3DTheme(), draft });
    for (const item of items) assert.ok(render.primitives.some(p => p.type === 'polygon' && p.objectId === item.obj.id));
  }
});

test('3D expressions retain the explicit path and reject invalid syntax, poles and empty meshes report issues', () => {
  const { add, parse, scene } = board(3);
  const first = add('f(x,y)=sqrt(1-x^2-y^2)');
  assert.equal(add('f(x,y)=sin(x)+y').primaryId, first.primaryId);
  add('sin(x)*cos(y)');
  add('z=a*x+y');
  add('x^2+y^2+z^2-1');
  assert.deepEqual(resolveMathBoard3DScene(scene).items.map(i => i.geo.kind), ['surface','surface','surface','implicit']);
  for (const expr of ['x+y=z=2','random(x)=y','x+=y', 'x+y=', 'range(1,5)=z','bad(x)=z', 'z=1/0', 'z=x=1']) {
    assert.equal(parse(expr).ok, false, expr);
  }
  assert.equal(add('max(x,y)=1').objects.at(-1).expr, 'max(x,y)=1');
  add('1/(x-0.15)=0');
  add('x²+y²+z²=-1');
  assert.equal(resolveMathBoard3DScene(scene).issues.length, 2);
});

test('legacy finite functions and explicit surfaces keep their ranges and rendering path', () => {
  const two = normalizeMathBoard({ ...createEmptyMathBoard(), objects: [
    { id: 'f1', kind: 'function', expr: 'x^2', xMin: -2, xMax: 3 },
  ] });
  assert.deepEqual(compileDomain(two.objects[0])({}, { xMin: -20, xMax: 20 }), { lo: -2, hi: 3 });
  const bounds = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  const reversed = { ...two.objects[0], xMin: 3, xMax: -2 };
  assert.deepEqual(compileDomain(reversed, 'render')({}), { lo: -2, hi: 3 });
  assert.equal(compileDomain(reversed)({}), null);
  const three = normalizeMathBoard3DScene({ ...createEmptyMathBoard3DScene(), objects: [
    { id: 's1', kind: 'surface3d', expr: 'x^2-y^2', ...bounds },
    { id: 's2', kind: 'surface3d', expr: 'z = x+y', ...bounds },
    { id: 's3', kind: 'surface3d', expr: 'x+y+z=1', ...bounds, zMin: '-2', zMax: '5' },
  ] });
  assert.equal(mathBoardAlgebraText(two.objects[0], two), 'f(x) = x^2, x∈[-2, 3]');
  assert.deepEqual(three.objects.map(o => mathBoard3DAlgebraText(o, three)), ['z = x^2-y^2', 'z = x+y', 'x+y+z=1']);
  assert.equal(three.objects[1].expr, 'x+y');
  assert.equal(three.objects[0].zMin, undefined);
  assert.equal(three.objects[2].zMin, '-2');
  assert.equal(three.objects[2].zMax, '5');
  assert.deepEqual(normalizeMathBoard3DScene(JSON.parse(JSON.stringify(three))), three);
  assert.deepEqual(resolveMathBoard3DScene(three).items.map(i => i.geo.kind), ['surface','surface','implicit']);
});

test('math manual examples can be entered in reading order on each board', () => {
  const { add: two } = board(2);
  const { add: three, scene } = board(3);
  const both = (expr: string) => { two(expr); three(expr); };
  const [point, functions, surfaces, vector, operations, dotEquations, slider] = stageManualPages.math.guides.map(g => g.examples);
  two(point[0]);
  three(point[1]);
  functions.forEach(two);
  surfaces.forEach(three);
  vector.slice(0, 2).forEach(two);
  vector.slice(2, 4).forEach(three);
  both(vector[4]);
  operations.forEach(both);
  dotEquations.slice(0, 2).forEach(two);
  dotEquations.slice(2).forEach(three);
  both(slider[0]);
  two(slider[1]);
  three(slider[2]);
  assert.deepEqual(resolveMathBoard3DScene(scene).issues, []);
});

for (const dim of [2,3]) {
  test(dim+'D edits propagate across vector, dot equation and scalar dependencies without mutating the source',()=>{
    const {add,scene}=board(dim);
    const id=add(dim===2?'p=(3,4)':'p=(3,4,0)').primaryId;
    const q=add('q=2p').primaryId;
    const value=add('b=norm(q)').primaryId;
    const eq=add(dim===2?'dot((x,y),q)=0':'dot((x,y,z),q)=0').primaryId;
    const apply=dim===2?applyBoardChange:applySceneChange;
    const edit=dim===2?replaceMathBoardObjectExpression:replace3DExpression;
    const saved=JSON.stringify(scene);
    const change=apply(scene,edit(dim===2?'p=(1,0)':'p=(1,0,0)',scene,id));
    assert.ok(change.ok,change.error);
    assert.equal(change.objects.find(o=>o.id===value).value,2);
    assert.equal(change.objects.find(o=>o.id===eq).kind,dim===2?'line':'surface3d');
    assert.equal(change.objects.find(o=>o.id===q).algebraInput,'q=2p');
    const loop=apply(scene,edit('p=q',scene,id));
    assert.match(loop.objects.find(o=>o.id===id).error,/循环/);
    assert.equal(loop.objects.find(o=>o.id===eq).kind,'unresolved');
    const cascade=(dim===2?collectMathBoardDeleteIds:collectMathBoard3DDeleteIds)(scene,[id]);
    assert.ok([id,q,value,eq].every(i=>cascade.has(i)));
    assert.equal(JSON.stringify(scene),saved);
  });
  test(dim+'D scalar diamonds, failed downstream edits and function composition',()=>{
    const {add,scene,parse}=board(dim);
    const apply=dim===2?applyBoardChange:applySceneChange;
    add('a=2'); add('b=a+1'); add('c=1/a');
    const total=add('d=b+c').primaryId;
    assert.equal(apply(scene,parse('a=4')).objects.find(o=>o.id===total).value,5.25);
    assert.equal(apply(scene,parse('a=0')).objects.find(o=>o.id===total).kind,'unresolved');
    assert.match(apply(scene,parse('a=d')).objects.find(o=>o.id===total).error,/循环/);
    add(dim===2?'f(x)=x^2':'f(x,y)=x+y');
    const g=add(dim===2?'g(x)=f(x+1)':'g(x,y)=f(y,x+1)').primaryId;
    const update=apply(scene,parse(dim===2?'f(x)=3*x':'f(x,y)=3*x+y'));
    assert.ok(update.ok,update.error);
    assert.equal(compileNumericExpression(update.objects.find(o=>o.id===g).expr)({x:1,y:2}),dim===2?6:8);
  });
}

for (const dim of [2,3]) test(dim+'D persists bad input and repairs the whole chain in place',()=>{
  const {scene}=board(dim);
  function submit(text,id?) {
    const result=(dim===2?submitBoardExpression:submitSceneExpression)(scene,text,id);
    assert.ok(result.ok,result.error);
    scene.objects=result.objects;
    return result.primaryId;
  }
  const input=dim===2?'dot((x,y),p)=0':'dot((x,y,z),p)=0';
  const eq=submit(input);
  const saved=(dim===2?normalizeMathBoard:normalizeMathBoard3DScene)(scene);
  assert.equal(saved.objects[0].kind,'unresolved');
  assert.equal(saved.objects[0].algebraInput,input);
  const def=dim===2?'p=(3,4)':'p=(3,4,0)';
  const id=submit(def);
  const get=key=>scene.objects.find(o=>o.id===key);
  assert.equal(get(eq).kind,dim===2?'function':'surface3d');
  submit('p=(',id);
  assert.equal(get(id).algebraInput,'p=(');
  assert.equal(get(eq).kind,'unresolved');
  submit(def,id);
  assert.equal(get(eq).kind,dim===2?'function':'surface3d');
  assert.equal(get(eq).algebraInput,input);
});

test('complex plane has separate axes, editable arithmetic, queries, dependency recovery and persistence',()=>{
  let root={...createEmptyMathBoard(),mode:'complex',objects:[{id:'P',kind:'point',x:6,y:2}]};
  let scene=activePlanarBoard(root);
  const submit=(text,id?)=>{
    const result=submitBoardExpression(scene,text,id);
    assert.ok(result.ok,result.error);
    if(result.objects.length) scene.objects=result.objects;
    return result;
  };
  const z=submit('z=3+4i').primaryId;
  assert.equal(submit('abs(z)').message,'5');
  const w=submit('w=conj(z)').primaryId;
  const p=submit('p=i*w').primaryId;
  const get=key=>scene.objects.find(o=>o.id===key);
  assert.equal(get(w).y,-4);
  assert.equal(get(p).x,4);
  submit('z=1/0',z);
  assert.ok([z,w,p].every(key=>get(key).kind==='unresolved'));
  submit('z=2-i',z);
  assert.equal(get(p).x,-1);
  assert.equal(get(p).y,2);
  assert.equal(submit('re(z)').message,'2');
  assert.equal(submit('im(z)').message,'-1');
  assert.equal(submit('z*conj(z)').message,'5');
  const bad=submit('t=import(1)').primaryId;
  assert.equal(get(bad).kind,'unresolved');
  const fence=serializeMathBoardFence(mergePlanarBoard(root,scene));
  const copy=normalizeMathBoard(JSON.parse(fence.split('\n').slice(1,-1).join('\n')));
  assert.equal(copy.complexPlane.objects.find(o=>o.id===bad).algebraInput,'t=import(1)');
  assert.equal(copy.objects[0].id,'P');
  assert.equal(activePlanarBoard(copy).objects.find(o=>o.id===z).algebraInput,'z=2-i');
});

for (const dim of [2, 3]) test(dim + 'D incomplete redefinitions retain one named row and recover after reload', () => {
  let {scene} = board(dim);
  function submit(text: string, id?: string) {
    const result = (dim === 2 ? submitBoardExpression : submitSceneExpression)(scene, text, id);
    assert.ok(result.ok, result.error);
    scene.objects = result.objects;
    return result.primaryId;
  }
  const def = dim === 2 ? 'p=(3,4)' : 'p=(3,4,0)';
  const p = submit(def);
  const q = submit('q=2p');
  const a = submit('a=norm(q)');
  assert.equal(submit('p=('), p);
  assert.equal(scene.objects.length, 3);
  assert.ok(scene.objects.every(o=>o.kind==='unresolved'));
  scene = (dim===2 ? normalizeMathBoard : normalizeMathBoard3DScene)(scene);
  assert.equal(submit(def),p);
  assert.equal(scene.objects.find(o=>o.id===a).value,10);
  assert.equal(submit(def.replace('p=', 'u='), p),p);
  assert.equal(scene.objects.find(o=>o.id===q).algebraInput,'q=2u');
  assert.equal(scene.objects.find(o=>o.id===a).value,10);
  const fn = dim===2?'f(x)':'f(x,y)';
  const g = dim===2?'g(x)':'g(x,y)';
  const f = submit(fn+'=2*x');
  const other = submit(g+'='+fn+'+1');
  assert.equal(submit(fn+'='),f);
  assert.equal(scene.objects.find(o=>o.id===other).kind,'unresolved');
  assert.equal(submit(fn+'=4*x'),f);
  assert.equal(compileNumericExpression(scene.objects.find(o=>o.id===other).expr)({x:3,y:0}),13);
  const axis = dim===2?'y':'z';
  const bad = submit(axis+'=(');
  assert.notEqual(submit(axis+'=x'),bad);
  assert.equal(scene.objects.find(o=>o.id===bad).kind,'unresolved');
});

test('complex z is a named number and Cartesian function tools stay editable', () => {
  const spec = {...createEmptyMathBoard(), mode:'complex'};
  function submit(text:string, id?:string) {
    const result = submitBoardExpression(spec,text,id);
    assert.ok(result.ok,result.error);
    spec.objects=result.objects;
    return result.primaryId;
  }
  const z=submit('z=2i');
  const w=submit('w=conj(z)');
  assert.equal(submit('z=1/0'),z);
  assert.equal(spec.objects.length,2);
  assert.ok(spec.objects.every(o=>o.kind==='unresolved'));
  assert.equal(submit('z=4i'),z);
  assert.equal(spec.objects.find(o=>o.id===w).y,-4);
  const f=submit('f(x)=x^2');
  submit('x+1',f);
  assert.equal(spec.objects.find(o=>o.id===f).kind,'function');
});

for (const dim of [2,3]) test(dim+'D missing and broken sources do not create shadow parameters',()=>{
  const {scene}=board(dim);
  const define=(text:string)=>{
    const result=(dim===2?submitBoardExpression:submitSceneExpression)(scene,text);
    assert.ok(result.ok,result.error);
    scene.objects=result.objects;
    return result.primaryId;
  };
  const p=define('p=(');
  const q=define('q=2p');
  assert.equal(scene.objects.length,2);
  assert.equal(scene.objects.find(o=>o.id===q).kind,'unresolved');
  assert.equal(define(dim===2?'p=(1,2)':'p=(1,2,3)'),p);
  assert.equal(scene.objects.find(o=>o.id===q).kind,dim===2?'vector':'vector3d');
  const b=define('b=2a');
  define(dim===2?'a=(1,2)':'a=(1,2,3)');
  assert.equal(scene.objects.find(o=>o.id===b).kind,dim===2?'vector':'vector3d');
  assert.ok(!scene.objects.some(o=>o.kind.startsWith('slider')));
});

for (const dim of [2,3]) test(dim+'D warning recovery preserves display properties and custom ranges',()=>{
  let {scene}=board(dim);
  const submit=(text:string,id?:string)=>{
    const result=(dim===2?submitBoardExpression:submitSceneExpression)(scene,text,id);
    assert.ok(result.ok,result.error);
    scene.objects=result.objects;
    return result.primaryId;
  };
  const fn=dim===2?'f(x)':'f(x,y)';
  const id=submit(fn+'=x^2');
  Object.assign(scene.objects[0], {xMin:-9, xMax:9, dashed:true, strokeWidth:3, color:'muted'});
  submit(fn+'=(',id);
  scene=(dim===2?normalizeMathBoard:normalizeMathBoard3DScene)(scene);
  assert.equal(scene.objects[0].kind,'unresolved');
  submit(fn+'=3*x',id);
  const o=scene.objects[0];
  assert.deepEqual([o.xMin,o.xMax,o.dashed,o.strokeWidth,o.color],[-9,9,true,3,'muted']);
  if(dim===2){
    submit(fn+'=(',id);
    submit(fn+'=x, x∈(-∞,+∞)',id);
    assert.equal(scene.objects[0].xMin,undefined);
    assert.equal(scene.objects[0].xMax,undefined);
  }
});

for (const dim of [2,3]) test(dim+'D a failed rename cannot hide an existing definition or affect unrelated rows',()=>{
  const {scene}=board(dim);
  const submit=(text:string,id?:string)=>{
    const result=(dim===2?submitBoardExpression:submitSceneExpression)(scene,text,id);
    assert.ok(result.ok,result.error);
    scene.objects=result.objects;
    return result.primaryId;
  };
  const a=submit('a=2');
  const b=submit('b=5');
  const c=submit('c=b+1');
  const d=submit('d=a+1');
  const bad=submit('h=(');
  const get=(key:string)=>scene.objects.find(o=>o.id===key);
  const untouched=get(bad);
  submit('b=3',a);
  assert.equal(get(a).algebraInput,'b=3');
  assert.equal(get(a).kind,'unresolved');
  assert.equal(get(d).kind,'unresolved');
  assert.equal(get(b).value,5);
  assert.equal(get(c).value,6);
  submit('a=8',a);
  assert.equal(get(d).value,9);
  assert.equal(get(bad),untouched);
});

for (const dim of [2,3]) {
  test(dim+'D LaTeX formula, slider rename, failed edit, dependency recovery and cascade', () => {
    const { scene } = board(dim);
    const submit = (text: string, id?: string) => {
      const change = (dim === 2 ? submitBoardExpression : submitSceneExpression)(scene, text, id);
      assert.ok(change.ok, change.error);
      scene.objects = change.objects;
      return change.primaryId;
    };
    const get = id => scene.objects.find(o=>o.id === id);
    const slider = submit('$a_{1}=\\frac{3}{2}$');
    assert.equal(get(slider).value,1.5);
    const dependent = submit('\\(b=\\sqrt{a_{1}^{2}}\\)');
    assert.equal(get(dependent).value,1.5);
    const args = dim===2 ? 'x' : 'x,y';
    const source = '$$f\\left('+args+'\\right)=\\frac{a_{1}x+\\sqrt{1+x^2}}{b}$$';
    const f = submit(source);
    const g = submit('g('+args+')=\\frac{f\\left('+args+'\\right)}{2}');
    const value = () => compileNumericExpression(get(g).expr)({x:0,y:0,a_1:1.5,b:get(dependent).value});
    assert.equal(get(f).algebraInput, source);
    assert.equal(value(), 1/3);
    const saved = (dim===2 ? normalizeMathBoard : normalizeMathBoard3DScene)(scene);
    assert.equal(saved.objects.find(o=>o.id===f).algebraInput, source);
    assert.equal(submit('$a_{1}=2$'),slider);
    assert.equal(value(), 0.25);
    submit('k=4',slider);
    assert.equal(get(f).algebraInput, source.replace('a_{1}x','k\\cdot x'));
    assert.equal(get(dependent).algebraInput,'\\(b=\\sqrt{k^{2}}\\)');
    assert.equal(get(dependent).value,4);
    const bad = 'k=\\frac{3}{';
    submit(bad,slider);
    assert.equal(get(slider).algebraInput,bad);
    for (const id of [slider,dependent,f,g]) assert.equal(get(id).kind,'unresolved');
    submit('k=\\sqrt{9}',slider);
    assert.equal(get(dependent).value,3);
    assert.equal(get(g).kind,dim===2?'function':'surface3d');
    const removed = (dim===2 ? collectMathBoardDeleteIds : collectMathBoard3DDeleteIds)(scene,[slider]);
    assert.deepEqual(removed,new Set([slider,dependent,f,g]));
  });

  test(dim+'D TeX vector operators, tuple equations and unknown commands', () => {
    const {add,parse,scene} = board(dim);
    const coords = dim===2?'3,4':'3,4,0';
    add('\\vec{u}=\\left('+coords+'\\right)');
    add(dim===2?'v=(0,1)':'v=(0,1,0)');
    assert.equal(add('\\vec{u}\\cdot\\vec{v}').message,'4');
    assert.equal(add('\\vec{u}\\times\\vec{v}').message,dim===2?'3':'(0, 0, 3)');
    const eq = '\\operatorname{dot}\\left(('+ (dim===2?'x,y':'x,y,z')+'),\\vec{u}\\right)=0';
    const result = add(eq);
    assert.equal(scene.objects.find(o=>o.id===result.primaryId).algebraInput,eq);
    for (const text of ['\\badmacro{3}','\\sqrt{','\\frac{1}{}','\\operatorname{random}(x)','\\operatorname{zeros}(1000)']) {
      const raw = (dim===2?'y=':'z=') + text;
      assert.equal(parse(raw).ok,false,raw);
      const submitted = (dim===2?submitBoardExpression:submitSceneExpression)(scene,raw);
      assert.equal(submitted.objects.at(-1).kind,'unresolved');
      assert.equal(submitted.objects.at(-1).algebraInput,raw);
    }
  });
}

test('TeX nested roots, function powers, implicit factors, log bases and infinite domains', () => {
  const {add,scene} = board(2);
  const source = '\\[f(x)=\\sqrt{\\frac{1}{1+x^{2}}},\\quad x\\in\\left[0,+\\infty\\right)\\]';
  const id = add(source).primaryId;
  const f = scene.objects.find(o=>o.id===id);
  assert.equal(f.xMin,'0');
  assert.equal(f.xMax,undefined);
  assert.equal(compileNumericExpression(f.expr)({x:2}),Math.sqrt(0.2));
  const edited = replaceFunctionDomain(source,'[-2, +∞)');
  assert.equal(edited,'\\[f(x)=\\sqrt{\\frac{1}{1+x^{2}}},\\quad x\\in [-2, +\\infty)\\]');
  const update = replaceMathBoardObjectExpression(edited,scene,id);
  assert.equal(update.objects[0].xMin,'-2');
  assert.equal(update.objects[0].algebraInput,edited);
  for (const [formula, x, expected] of [
    ['\\sin 2\\pi x', 0.25, 1], ['\\sin^2 x+\\cos^{2}x', 3, 1],
    ['\\log_{10}{x}', 100, 2], ['\\sqrt[3]{x}', -8, -2], ['\\frac12x^2', 4, 8],
    ['\\left|x-3\\right|',1,2], ['\\frac{1}{1+\\frac{1}{x}}',2,2/3],
  ]) {
    const actual = compileNumericExpression(formula)?.({x});
    assert.ok(actual != null && Math.abs(actual-expected)<1e-10,formula+' -> '+actual);
  }
});

test('complex TeX input and edits preserve the original conjugate definition', () => {
  const spec={...createEmptyMathBoard(),mode:'complex'};
  function submit(text,id?) {
    const next=submitBoardExpression(spec,text,id);
    assert.ok(next.ok,next.error);
    spec.objects=next.objects;
    return next.primaryId;
  }
  const z=submit('$z=\\dfrac{1+i}{1-i}$');
  const source='w=\\overline{z}';
  const w=submit(source);
  assert.equal(spec.objects.find(o=>o.id===w).y,-1);
  submit('z=\\sqrt{4}+3\\mathrm{i}',z);
  assert.equal(spec.objects.find(o=>o.id===w).y,-3);
  assert.equal(spec.objects.find(o=>o.id===w).algebraInput,source);
  assert.equal(input2('\\left|w\\right|',spec).message,'3.60555127546');
  assert.equal(input2('$y=\\frac{x}{2}$',spec).objects.at(-1).kind,'function');
});

test('typesetting keeps original function calls, tuple syntax and raw TeX without evaluation', () => {
  assert.match(algebraDisplayTex('y=sqrt(x^2+1)/2'),/\\frac.*\\sqrt.*\^\{2\}/);
  assert.match(algebraDisplayTex('dot((x,y),p)=0'),/\\operatorname\{dot\}\(\(x,y\),p\)=0/);
  assert.match(algebraDisplayTex('w=conj(z)'),/\\operatorname\{conj\}/);
  assert.equal(algebraDisplayTex('$z=\\frac{1+i}{1-i}$'),'z=\\frac{1+i}{1-i}');
  assert.equal(algebraDisplayTex('y=('),null);
  assert.equal(algebraDisplayTex('\\href{file:///}{text}'),null);
  const guide=stageManualPages.math.guides.find(g=>g.title.includes('LaTeX'));
  board(2).add(guide.examples[0]);
  board(3).add(guide.examples[1]);
  assert.ok(input2(guide.examples[2],{...createEmptyMathBoard(),mode:'complex'}).ok);
});

for (const dim of [2,3]) test(dim+'D completing a wrapped TeX declaration repairs one warning row', () => {
  const {scene}=board(dim);
  const submit=(text:string)=>{
    const result=(dim===2?submitBoardExpression:submitSceneExpression)(scene,text);
    assert.ok(result.ok,result.error);
    scene.objects=result.objects;
    return scene.objects.find(o=>o.id===result.primaryId);
  };
  for (const lhs of ['a', dim===2?'f\\left(x\\right)':'f\\left(x,y\\right)']) {
    const error=submit('$'+lhs+'=\\frac{1}{$');
    assert.equal(error.kind,'unresolved');
    const fixed=submit('$'+lhs+'=\\frac{1}{2}$');
    assert.equal(fixed.id,error.id);
    assert.notEqual(fixed.kind,'unresolved');
  }
  assert.equal(scene.objects.length,2);
});

test('2D general level sets persist, follow parameters and do not join poles', () => {
  const {add, scene} = board(2);
  const raw = String.raw`\frac{x^2}{a^2} + \frac{y^2}{b^2}=1`;
  const id = add(raw).primaryId;
  const saved = normalizeMathBoard(JSON.parse(JSON.stringify(scene)));
  const obj = saved.objects.find(o => o.id === id);
  assert.equal(mathBoardObjectOriginalExpression(obj,saved),raw);
  const level = compileLevelSet(obj.expr);
  const extent = (a:number) => {
    const f = level({a,b:2});
    const {xs,ys} = traceLevelSet(f,scene.viewport,1000,600);
    for (let i = 0; i < xs.length; i++) if (Number.isFinite(xs[i])) assert.ok(Math.abs(f(xs[i],ys[i])) < 0.01);
    return Math.max(...xs.filter(Number.isFinite));
  };
  assert.ok(Math.abs(extent(1)-1) < 0.01);
  assert.ok(Math.abs(extent(3)-3) < 0.01);
  for (const source of ['x*y=1','y^2=4*x','ImplicitCurve(x^2-y^2-1)','sin(x)+cos(y)=a','(x^2+y^2)^2=a*(x^2-y^2)']) {
    const next = submitBoardExpression(saved,source,id);
    const edited = next.objects.find(o=>o.id===id);
    assert.equal(edited.algebraInput,source);
    assert.ok(traceLevelSet(compileLevelSet(edited.expr)({a:1.5}),scene.viewport,640,480).xs.length>20,source);
  }
  assert.equal(traceLevelSet(compileLevelSet('1/(x-0.123)=0')({}),scene.viewport,640,480).xs.length,0);
  assert.equal(compileLevelSet('random(x)=y'),null);
});

test('limits, definite integrals, prime notation and numerical queries do not mutate the board', () => {
  const {add,parse,scene} = board(2);
  add('f(x)=x^3+2*x');
  const before = JSON.stringify(scene);
  for (const [expr, expected] of [
    ['Limit(sin(x)/x,0)','1'],['LimitAbove(1/x,0)','+∞'],['LimitBelow(1/x,0)','−∞'],
    ['Limit((x^2+x)/x^2,+∞)','1'],["f'(3)",'29'],["f''(2)",'12'],
    ['Integral(f,1,2)','6.75'],['Integral(x^2,1,0)','-0.3333333333'],
    [String.raw`\lim_{x\to0}\frac{\sin x}{x}`,'1'],[String.raw`\lim_{x\to0^+}\frac1x`,'+∞'],
    [String.raw`\int_0^\pi \sin x \,\mathrm{d}x`,'2'], [String.raw`\int_0^\infty e^{-x}\,dx`,'1'],
    [String.raw`\sum_{k=1}^{5} k^2`,'55'],[String.raw`\prod_{k=1}^{5}k`,'120'],
  ]) {
    const result=add(expr);
    assert.equal(result.message,expected,expr);
    assert.deepEqual(result.objects,[]);
  }
  assert.equal(JSON.stringify(scene),before);
  for (const s of ['Limit(1/x,0)','Limit(sin(1/x),0)','Integral(1/x,-1,1)','Integral(1,0,∞)','Derivative(random(x))','Derivative(f,-1)']) {
    assert.equal(parse(s).ok,false,s);
    assert.equal(submitBoardExpression(scene,s).objects.at(-1).kind,'unresolved');
  }
});

test('named integrals, derivatives, tangents and limits track edits and renames', () => {
  const board = createEmptyMathBoard();
  function submit(text:string,id?:string) {
    const result = submitBoardExpression(board,text,id);
    assert.ok(result.ok,result.error);
    board.objects=result.objects;
    const obj=board.objects.find(o=>o.id===result.primaryId);
    assert.notEqual(obj.kind,'unresolved',obj.error);
    return obj.id;
  }
  const get = id => board.objects.find(o=>o.id===id);
  const at = (id,x) => compileNumericExpression(get(id).expr)({x,a:get(a).value});
  const a=submit('a=2'), f=submit('f(x)=a*x^3'), g=submit('g(x)=Derivative(f)'), t=submit('Tangent(f,1)');
  const area=submit('S=Integral(f,0,2)'), height=submit('L=Limit(f,3)'), prime=submit("b=f'(2)");
  const accumulated=submit(String.raw`H(x)=\int_0^x f(t)\,dt`);
  assert.equal(at(g,2),24);
  assert.equal(at(t,2),8);
  assert.ok(Math.abs(at(accumulated,2)-8)<1e-8);
  submit('a=3');
  assert.ok(Math.abs(get(area).value-12)<1e-8);
  submit('p(x)=a*x^2',f);
  assert.equal(get(g).algebraInput,'g(x)=Derivative(p)');
  assert.equal(at(g,2),12);
  assert.equal(get(prime).value,12);
  assert.ok(Math.abs(get(height).value-27)<1e-8);
  assert.ok(Math.abs(get(area).value-8)<1e-8);
  assert.ok(Math.abs(at(accumulated,2)-8)<1e-8);
  assert.ok(collectMathBoardDeleteIds(board,[f]).has(area));
});

test('TeX macros, matrix coordinates, cases, partial derivatives and accumulation surfaces', () => {
  const { add }=board(2);
  const val = (raw,x) => compileNumericExpression(add(raw).objects.at(-1).expr)({x});
  assert.equal(val(String.raw`\newcommand{\sq}[1]{#1^2} y=\sq{x}`,3),9);
  assert.equal(val(String.raw`\frac{d^2}{dx^2}x^3`,2),12);
  const piece = String.raw`y=\begin{cases}-x & x<0 \\ x^2 & x\ge 0\end{cases}`;
  assert.equal(val(piece,-3),3);
  assert.equal(val(piece,3),9);
  assert.equal(algebraDisplayTex(piece),piece);
  assert.equal(val(String.raw`y=\binom{5}{2}+\lfloor x\rfloor`,2.5),12);
  assert.equal(add(String.raw`P=\begin{pmatrix}3\\4\end{pmatrix}`).objects.at(-1).kind,'point');
  const space = board(3);
  space.add('f(x,y)=x^3*y^2');
  for (const [raw,expected] of [['Derivative(f,y)',48],[String.raw`z=\frac{\partial}{\partial x}x^2 y`,12],['z=Integral(x*y,x)',6]]) {
    const expr=space.add(raw).objects.at(-1).expr;
    assert.ok(Math.abs(compileNumericExpression(expr)({x:2,y:3})-expected)<1e-8);
  }
});

test('axis products, parametric curves and derivative pairs leave explicit function names free', () => {
  const {add,scene}=board(2);
  const relation = add('xy=a').objects.at(-1);
  assert.equal(relation.expr,'x*y=a');
  assert.equal(add('y^2=4ax').objects.at(-1).expr,'y^2=4a*x');
  const curve = add('Curve(a*cos(t),sin(t),t,0,2*pi)').objects.at(-1);
  const sample = compileParametric(curve.expr)({a:3});
  assert.equal(sample.x(0),3);
  assert.equal(sample.y(Math.PI/2),1);
  const velocity = add('Derivative(Curve(cos(t),t*sin(t),t,0,2*pi))').objects.at(-1);
  const v=compileParametric(velocity.expr)({});
  assert.equal(v.x(Math.PI/2),-1);
  assert.ok(Math.abs(v.y(Math.PI/2)-1)<1e-8);
  add('f(x)=x');
  assert.equal(scene.objects.filter(o=>o.kind==='function').length,5);
  assert.equal(add(String.raw`\frac{df(x)}{dx}`).objects.at(-1).kind,'function');
  assert.equal(add(String.raw`\sum_{i=1}^5 i`).message,'15');
  assert.equal(add('Integral(1/sqrt(x),0,1)').message,'2');
  assert.equal(add('LimitAbove(log(x),0)').message,'−∞');
});

test('all twelve constructions accept explicit picks and reject duplicate or stale refs', () => {
  const spec=createEmptyMathBoard();
  spec.objects = [
    ...['A','B','C'].map((id,i)=>({kind:'point',id,label:id,x:i,y:i*i})),
    {id:'l',kind:'segment',from:'A',to:'B'}, {id:'c',kind:'circle',center:'A',through:'C'},
    {id:'p',kind:'polygon',vertices:['A','B','C']},
  ];
  const start=id=>({id,ids:[],index:1});
  assert.equal(CONSTRUCT_DEFS.length,12);
  for (const def of CONSTRUCT_DEFS) {
    let state=start(def.id);
    for (const [index,role] of def.roles.entries()) {
      const id=role.accept==='polygon'?'p':role.accept==='point'?'ABC'[index]:role.accept==='line'?'l':index?'c':'l';
      const picked=pickParameter(spec,state,id);
      if(index<def.roles.length-1) {
        assert.ok(picked.next,def.id);
        state=picked.next;
        assert.ok(pickParameter(spec,state,id).error);
      } else {
        assert.ok(picked.object,def.id);
        if(def.id==='intersection') assert.equal(picked.object.construct.index,1);
      }
    }
  }
  const state=pickParameter(spec,start('midpoint'),'A').next;
  assert.ok(pickParameter({...spec,objects:spec.objects.slice(1)},state,'B').error);
  assert.equal(pickParameter(spec,start('midpoint'),'l').object.construct.b,'B');
  assert.equal(spec.objects.length,6);
});

test('3D picked vertices, centers and vector endpoints remain connected after edits', () => {
  const {add,scene}=board(3);
  const a=add('A=(1,2,3)').primaryId,b=add('B=(4,5,6)').primaryId,c=add('C=(1,0,0)').primaryId;
  const create=(kind,ids)=>appendDefaultMathBoard3DObject(scene,kind,ids);
  assert.equal(create('segment3d',[b,a]).object.from,b);
  assert.deepEqual(create('polygon3d',[b,c,a]).object.vertices,[b,c,a]);
  for (const kind of ['cylinder3d','cone3d','sphere3d']) {
    const {next,object}=create(kind,[b]);
    assert.equal(next.objects.length,4);
    assert.equal(object.center,b);
    assert.ok(collectMathBoard3DDeleteIds(next,[b]).has(object.id));
  }
  assert.throws(()=>create('segment3d',[a,a]));
  assert.throws(()=>create('sphere3d',['missing']));
  const {next,object}=create('vector3d',[a,b]);
  assert.equal(object.algebraInput,'v=Vector(A,B)');
  const changed=submitSceneExpression(next,'B=(7,8,9)');
  const vector=changed.objects.find(o=>o.id===object.id);
  assert.equal(compileNumericExpression(vector.x)({}),6);
  assert.ok(collectMathBoard3DDeleteIds(next,[a]).has(vector.id));
});

test('relations preserve existing sliders and functions on the left and follow renames', () => {
  const {add,scene} = board(2);
  const a = add('a=2').primaryId, f = add('f(x)=x^2').primaryId;
  for (const rhs of ['a=x^2-y^2','sin(x)=a*y^2','f(x)=y^2','ax=y^2']) {
    const result = submitBoardExpression(scene,rhs);
    assert.ok(result.ok);
    scene.objects = result.objects;
    assert.equal(scene.objects.at(-1).kind,'function',rhs);
    assert.equal(scene.objects.at(-1).label,undefined);
    assert.equal(scene.objects.find(o=>o.id===a).value,2);
    assert.equal(scene.objects.find(o=>o.id===f).expr,'x^2');
  }
  assert.equal(scene.objects.filter(o=>o.kind==='slider').length,1);
  const renamed = submitBoardExpression(scene,'k=3',a);
  assert.equal(renamed.objects.at(-1).algebraInput,'k*x=y^2');
  assert.ok(renamed.objects.every(o=>o.kind!=='unresolved'));
  assert.equal(renamed.objects.filter(o=>o.kind==='slider').length,1);
  const edited = submitBoardExpression({...scene,objects:renamed.objects},'f(x)=x^3');
  const relation = edited.objects.find(o=>o.algebraInput==='f(x)=y^2');
  assert.equal(compileLevelSet(relation.expr)({})(2,1),7);
});

test('local variables do not depend on the slider of the same name, free bounds still do', () => {
  const {add,scene} = board(2);
  const t = add('t=3').primaryId;
  const integral = add(String.raw`A=\int_0^1 t\,dt`).primaryId;
  const bounded = add('B=Integral(t,t,0,t)').primaryId;
  const curve = add('Curve(cos(t),sin(t),t,0,2*pi)').primaryId;
  const ids = collectMathBoardDeleteIds(scene,[t]);
  assert.ok(ids.has(bounded));
  assert.ok(!ids.has(integral) && !ids.has(curve));
  assert.equal(add('Limit(t,t,2)').message,'2');
  assert.equal(add('Integral(t,0,2)').message,'6');
  assert.equal(add(String.raw`\int_0^3 dx`).message,'3');
  assert.equal(add(String.raw`\int_0^1 t\,dt`).message,'0.5');
});

test('differentials, derivative of an accumulation, TeX shorthand and group fractions', () => {
  const {add,scene} = board(2);
  const f = add('f(x)=x^2').primaryId;
  add('F(x)=Integral(f)');
  assert.equal(add("F'(3)").message,'9');
  assert.equal(add('Differential(f,3,0.1)').message,'0.6');
  let step = pickParameter(scene,{id:'Differential',ids:[],index:0},f).next;
  step = pickParameter(scene,step,null,3).next;
  assert.equal(pickParameter(scene,step,null,0.1).expression,'Differential(f,3,0.1)');
  for (const [expr,expected] of [
    [String.raw`y=\frac d{dx}x^2`,4],
    [String.raw`y=\frac{d}{dx}\int_0^x t^2\,dt`,4],
    ['Derivative(Integral(x^2,1,x^2))',64],
    [String.raw`y={1\over 2}x^2+{5\choose2}`,12],
    [String.raw`\begin{aligned}y&=\frac{x}{2}\end{aligned}`,1],
  ]) {
    const fn=compileNumericExpression(add(expr).objects.at(-1).expr);
    assert.equal(fn({x:2}),expected,expr);
  }
});

test('signless outer powers and absolute values are removed only on zero level sets', () => {
  const scene = createEmptyMathBoard();
  for (const expr of ['(x^2+y^2-a)^2=0','0=abs(x^2+y^2-a)']) {
    const data=traceLevelSet(compileLevelSet(expr)({a:4}),scene.viewport,800,600);
    assert.ok(data.xs.length>50);
    assert.ok(Math.abs(Math.max(...data.xs.filter(Number.isFinite))-2)<0.02);
  }
  assert.equal(compileLevelSet('(x*y)^2=4')({})(-1,2),0);
});

test('two-curve integral preserves order, dependencies, interval and input on the drawing tool', () => {
  const {add, scene} = board(2);
  const f=add('f(x)=x^2').primaryId, g=add('g(x)=2').primaryId;
  const tool = {id:'IntegralBetween',ids:[],index:0};
  let step = pickParameter(scene,tool,f).next;
  assert.ok(pickParameter(scene,step,f).error);
  step=pickParameter(scene,step,g).next;
  step=pickParameter(scene,step,null,-2).next;
  const result = pickParameter(scene,step,null,2);
  assert.equal(result.expression,'IntegralBetween(f,g,-2,2)');
  assert.deepEqual(result.area,{id:f,otherId:g,from:-2,to:2});
  assert.equal(add(result.expression).message,'-2.666666667');
  assert.equal(add('IntegralBetween(g,f,-2,2)').message,'2.666666667');
  assert.equal(add('NIntegral(f,0,3)').message,'9');
  const s=add('S='+result.expression).primaryId;
  for (const id of [f,g]) assert.ok(collectMathBoardDeleteIds(scene,[id]).has(s));
  const updated=submitBoardExpression(scene,'g(x)=1');
  assert.ok(Math.abs(updated.objects.find(o=>o.id===s).value-4/3)<1e-7);
});

test('piecewise conditions are lazy and include the correct boundary on both boards', () => {
  for (const dim of [2,3]) {
    const {add}=board(dim);
    for (const [expr,points] of [
      ['If(x==0,1,sin(x)/x)',[[0,1]]],
      ['If(x<=0,1,2)',[[-1,1],[0,1],[1,2]]],
      ['If(x>=0,x,If(x<-1,0,-x))',[[-2,0],[0,0],[-1,1],[1,1]]],
      ['If(x>0,sqrt(x))',[[-1,null],[0,null],[4,2]]],
      [String.raw`\begin{cases}1&x=0\\\frac{\sin x}{x}&x\ne 0\end{cases}`,[[0,1]]],
    ]) {
      const o = add((dim===2 ? 'y=' : 'z=') + expr).objects.at(-1);
      for (const [x,expected] of points) assert.equal(compileNumericExpression(o.expr)({x}),expected,expr);
    }
  }
});

test('a slider-dependent line can rotate through the vertical and a limit can overflow', () => {
  const {add}=board(2);
  add('a=0');
  const {objects,primaryId}=add('x+a*y=2');
  const line=objects.find(o=>o.id===primaryId);
  assert.equal(line.kind,'line');
  for(const id of [line.from,line.to]) {
    const p=objects.find(o=>o.id===id);
    assert.equal(compileNumericExpression(p.x)({a:0}),2);
  }
  assert.equal(add('Limit(exp(x),+∞)').message,'+∞');
});

test('TeX sums and products stop before an ungrouped term', () => {
  const {add}=board(2);
  assert.equal(add(String.raw`\sum_{i=1}^{3} i+2`).message,'8');
  assert.equal(add(String.raw`\sum_{i=1}^{3} (i+2)`).message,'12');
  assert.equal(add(String.raw`\prod_{i=1}^{4} i-4`).message,'20');
  assert.equal(add(String.raw`\sum_{i=1}^3 i^2+\sum_{j=1}^2 j`).message,'17');
});

test('finite double integrals keep the inner bounds and outer variable separate', () => {
  for (const dim of [2,3]) {
    const {add,scene}=board(dim);
    add('a=3');
    const before=JSON.stringify(scene);
    assert.equal(add(String.raw`\int_{0}^{1}\int_{0}^{1} x y\,dx\,dy`).message,'0.25');
    assert.equal(add(String.raw`\int_0^1\int_0^x a y\,dy\,dx`).message,'0.5');
    assert.equal(add('Integral(Integral(x+y,y,0,x),x,0,1)').message,'0.5');
    assert.equal(add('Integral(Integral(x,x,0,x),x,0,1)').message,'0.1666666667');
    assert.equal(JSON.stringify(scene),before);
  }
});

test('chained intervals and multiple branches keep endpoints and differentiate by branch', () => {
  for (const dim of [2,3]) {
    const {add}=board(dim);
    const eq = dim===2?'y=':'z=';
    for (const [expr,points] of [
      [String.raw`\begin{cases} x^2 & -1\le x<1 \\ 4 & \text{otherwise}\end{cases}`,[[-2,4],[-1,1],[0,0],[1,4]]],
      ['If(x<-1,x^2,-1<=x<=1,1,-x^2+2)',[[-2,4],[-1,1],[0,1],[1,1],[2,-2]]],
      ['If(2>=x>0,sqrt(x),x==0,3)',[[-1,null],[0,3],[1,1],[3,null]]],
      ['Derivative(If(x<0,-x,x^2))',[[-2,-1],[2,4]]],
    ]) {
      const fn = compileNumericExpression(add(eq+expr).objects.at(-1).expr);
      for (const [x,y] of points) assert.equal(fn({x}),y,expr);
    }
  }
});

test('parabolas collapse to an axis at a zero coefficient and recover on either side', () => {
  const {add,scene}=board(2);
  add('a=1');
  for (const [raw,axis] of [['x^2=a*y','xs'],['4ax=y^2','ys']]) {
    const curve=compileLevelSet(add(raw).objects.at(-1).expr);
    for (const a of [1,0,-1]) {
      const path=traceLevelSet(curve({a}),scene.viewport,641,473);
      const samples=path[axis].filter(Number.isFinite);
      assert.ok(samples.length>50,raw+' a='+a);
      if (!a) assert.ok(samples.every(v=>Math.abs(v)<1e-10));
      else assert.ok(Math.min(...samples)<-1 && Math.max(...samples)>1);
    }
  }
  assert.equal(compileLevelSet('x^2=y')({y:0})(-2,4),0);
  assert.ok(!Number.isFinite(compileLevelSet('x^2=a/y')({a:0})(1,0)));
});

test('intersection picks two different functions and preserves both references through save and deletion', () => {
  const {add,scene}=board(2);
  const a=add('f(x)=x').primaryId, b=add('g(x)=-x').primaryId;
  const first=pickParameter(scene,{id:'intersection',ids:[],index:0},a).next;
  assert.ok(pickParameter(scene,first,a).error);
  const {object}=pickParameter(scene,first,b);
  assert.deepEqual(object.construct,{type:'intersection',a,b,index:0});
  scene.objects.push(object);
  const saved=normalizeMathBoard(JSON.parse(JSON.stringify(scene)));
  assert.deepEqual(saved.objects.at(-1).construct,object.construct);
  assert.deepEqual(validateMathBoard(saved).filter(issue => issue.severity==='error'),[]);
  for(const id of [a,b]) assert.deepEqual(collectMathBoardDeleteIds(saved,[id]),new Set([id,object.id]));
});

test('line intersections use the current implicit trace and count shared vertices only once', () => {
  const level = compileLevelSet('x^2/4+y^2=k');
  const viewport = { ...createEmptyMathBoard().viewport, xMin:-4, xMax:4, yMin:-3, yMax:3 };
  for (const [w,h] of [[800,600],[347,754],[754,347],[1024,768],[1440,900]]) {
    for (const k of [1,-1,.5625]) {
      const {xs,ys} = traceLevelSet(level({k}),viewport,w,h);
      const point = (line, i) => intersectLevelSetLine(xs,ys,line,i);
      if (k < 0) { assert.equal(point([0,0,1],0),null); continue; }
      for (const i of [0,1]) {
        const r = (2*i-1)*Math.sqrt(k);
        const [x,y] = point([0,0,-1],i);
        const [u,v] = point([0,1,0],i);
        assert.ok(Math.hypot(x-2*r,y) < .02,JSON.stringify({w,h,x,y,r}));
        assert.ok(Math.hypot(u,v-r) < .02,JSON.stringify({w,h,u,v,r}));
      }
      assert.equal(point([0,0,1],2),null);
      assert.equal(point([3,0,1],0),null);
    }
  }
});

test('implicit intersections respect gaps, reversed segments and rays, and reject degenerate lines', () => {
  const xs = [-2,-2,NaN,2,2,NaN,2,2], ys = [-1,1,NaN,-1,0,NaN,0,1];
  const point = (index, bounds?) => intersectLevelSetLine(xs,ys,[0,0,1],index,bounds);
  assert.deepEqual(point(0),[-2,0]);
  assert.deepEqual(point(1),[2,0]);
  assert.equal(point(2),null);
  assert.equal(intersectLevelSetLine(xs,ys,[0,1,0],0),null);
  assert.equal(intersectLevelSetLine(xs,ys,[0,0,0],0),null);
  assert.equal(intersectLevelSetLine(xs,ys,[NaN,1,0],0),null);
  assert.deepEqual(point(0,{ start:[3,0],end:[0,0],ray:false }),[2,0]);
  assert.equal(point(0,{ start:[-1,0],end:[1,0],ray:false }),null);
  assert.deepEqual(point(0,{ start:[0,0],end:[-1,0],ray:true }),[-2,0]);
  assert.deepEqual(point(0,{ start:[0,0],end:[1,0],ray:true }),[2,0]);
  assert.deepEqual(intersectLevelSetLine(xs,ys,[0,1,-2],0),[-2,-1]);
});

test('generated algebra labels stay out of display and TeX titles stay out of editable function names', async () => {
  const { algebraObjectName } = await import('../src/utils/mathboard/algebra.ts');
  const scene = normalizeMathBoard({ objects: [
    { kind: 'point', id: 'p-01020304', x: 0, y: 0 },
    { kind: 'point', id: 'p-02030405', x: 1, y: 1 },
    { kind: 'segment', id: 's-07863dda', label: 's-07863dda', from: 'p-01020304', to: 'p-02030405' },
    { kind: 'line', id: 'l-cc3ffa13', from: 'p-01020304', to: 'p-02030405' },
    { kind: 'function', id: 'f-abc12345', label: '$y = a \\sin(w x)$', expr: 'a*sin(w*x)' },
  ] });
  assert.equal(algebraObjectName(scene, 'l-cc3ffa13'), '直线 1');
  assert.equal(algebraObjectName(scene, 's-07863dda'), '线段 1');
  const rows = scene.objects.map(o => mathBoardAlgebraText(o, scene));
  assert.doesNotMatch(rows.join('\n'), /[a-z]-[a-f0-9]{6,}/i);
  assert.equal(rows.at(-1), 'y = a \\sin(w x)');
  assert.equal(mathBoardAlgebraText({ ...scene.objects.at(-1), label: '$g(x)$' }, scene), 'g(x) = a*sin(w*x)');
  assert.equal(mathBoardObjectOriginalExpression(scene.objects.at(-1), scene), 'f(x) = a*sin(w*x)');
});
