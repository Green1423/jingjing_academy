import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { computePannedViewport, scaleViewportAtPoint } from '../src/utils/canvasWheelGesture.ts';
import { isFreeDraggablePoint } from '../src/utils/mathboard/engineHelpers.ts';

const source = (file: string) => fs.readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const engine = source('utils/mathboard/engine.ts');
const canvas = source('components/mathboard3d/MathBoard3DCanvas.tsx');

test('2D reset fits default bounds and keeps the current axis and grid switches', () => {
  const reset = engine.slice(engine.indexOf('zoomReset ='), engine.indexOf('getObjectIdAtClientPoint ='));
  assert.match(reset, /fitViewportToAspect\(\s+\{ \.\.\.createMathBoardViewport\(\), showGrid, showAxes \}/);
  assert.match(reset, /this\.applySpecViewport\(true\);\s+if \(changed\) this\.opts\.onChange/);
});

test('touch translation and pinch keep the same world point under the moving midpoint', () => {
  const v = { xMin:-8, xMax:8, yMin:-4, yMax:4, showGrid:true };
  const limits = { minSpan:0.05, maxSpan:200000 };
  const same = scaleViewportAtPoint(v, 1, .25, .75, limits);
  assert.equal(same, v);
  const translated = computePannedViewport(same, -40, -20, 800, 400);
  assert.equal(translated.xMax - translated.xMin, 16);
  assert.equal(translated.yMax - translated.yMin, 8);
  const zoomed = scaleViewportAtPoint(v, 80 / 160, .25, .75, limits);
  const moved = computePannedViewport(zoomed, -40, -20, 800, 400);
  assert.equal(moved.xMin + (200 + 40) * (moved.xMax - moved.xMin) / 800, -4);
  assert.equal(moved.yMax - (300 + 20) * (moved.yMax - moved.yMin) / 400, -2);
  assert.equal(moved.showGrid, true);
  assert.equal(scaleViewportAtPoint(v, NaN, 0, 0, limits), v);
  assert.equal(scaleViewportAtPoint(v, 0, 0, 0, limits), v);
  assert.equal(scaleViewportAtPoint(v, .00001, .5, .5, limits).yMax, .025);
});

test('free-point construction keeps drag bindings even when initially fixed by a drawing tool', () => {
  const sliders = new Set(['a']);
  const free = { id:'p', kind:'point' as const, x:1, y:2 };
  assert.ok(isFreeDraggablePoint(free, sliders));
  assert.ok(!isFreeDraggablePoint({ ...free, fixed:true }, sliders));
  assert.ok(!isFreeDraggablePoint({ ...free, y:'a+1' }, sliders));
  const build = engine.slice(engine.indexOf('private buildPoint('), engine.indexOf('private buildLinear('));
  assert.match(build, /if \(this\.interactive && isFreeDraggablePoint\(obj, sliderNames\)\) \{/);
  assert.match(build, /this\.pointAttrs\(obj, color, this\.tool === 'select'\)/);
  for (const key of ['down', 'drag', 'up']) assert.ok(build.includes("el.on('" + key + "'"));
});

test('2D pointer pairs cancel drawing and drag, use one pending frame and settle or roll back on release', () => {
  assert.match(engine, /this\.pendingTap = null;\s+this\.cancelPointDrag\(\);[\s\S]*?this\.touchCamera = \{/);
  assert.match(engine, /if \(this\.touchFrame === null\) this\.touchFrame = requestAnimationFrame\(this\.paintTouchCamera\)/);
  assert.match(engine, /if \(canceled\) this\.setBoardBoundingBox\(this\.touchCamera\.viewport\)/);
  assert.match(engine, /tap\?\.pointerId === evt\.pointerId && tap\.tool === this\.tool/);
  for (const key of ['pointerup','pointercancel']) {
    for (const action of ['add','remove']) {
      assert.ok(engine.includes(action + "EventListener('" + key + "', this.finishTouch, true)"));
    }
  }
  assert.match(engine, /cancelAnimationFrame\(this\.touchFrame\)/);
});

test('3D hover cannot register a pointer, and only the visible board consumes shortcuts', () => {
  const move = canvas.slice(canvas.indexOf('const applyPointerMoveSample'), canvas.indexOf('const finishLabelGesture'));
  assert.match(move, /if \(!pointersRef\.current\.has\(pointerId\)\) return false;\s+pointersRef\.current\.set\(pointerId,/);
  for (const key of ['Down','Move','Up','Cancel']) {
    assert.ok(canvas.includes('onPointer' + key + '={interactive ? handlePointer' + key + ' : undefined}'));
  }
  assert.match(canvas, /setPointerCapture\?\.\(event\.pointerId\)/);
  assert.match(source('components/mathboard3d/MathBoard3DView.tsx'), /!rootRef\.current\?\.getClientRects\(\)\.length/);
});

test('3D wheel settles on tap and drops stale samples when a replacement scene takes ownership', () => {
  assert.match(canvas, /addEventListener\('wheel', onWheel, \{ passive: false \}\)/);
  assert.match(canvas, /removeEventListener\('wheel', onWheel\)/);
  assert.match(canvas, /if \(pendingWheelViewRef\.current\) finishWheel\(\);/);
  assert.match(canvas, /sceneRef\.current = scene;[\s\S]*?if \(pendingWheelViewRef\.current\) clearWheelPending\(\);/);
  assert.match(canvas, /const committed: MathBoard3DView = \{ \.\.\.viewNow, \.\.\.pending \}/);
});
