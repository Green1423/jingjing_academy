import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { mathBoard3DPinchZoom } from '../src/utils/mathboard3d/pinchZoom.ts';

const MIN = 0.4;
const MAX = 3.5;

test('3D pinch zoom scales from the gesture-start zoom and finger distance', () => {
  assert.equal(mathBoard3DPinchZoom(1.4, 300, 300, MIN, MAX), 1.4);
  assert.ok(Math.abs(mathBoard3DPinchZoom(1.4, 300, 450, MIN, MAX) - 2.1) < 1e-12);
  assert.equal(mathBoard3DPinchZoom(2, 400, 100, MIN, MAX), 0.5);
});

test('3D pinch zoom clamps to the same bounds as wheel/toolbar zoom', () => {
  assert.equal(mathBoard3DPinchZoom(3, 100, 1000, MIN, MAX), MAX);
  assert.equal(mathBoard3DPinchZoom(0.5, 100, 1, MIN, MAX), MIN);
  assert.equal(mathBoard3DPinchZoom(MIN, 100, 0, MIN, MAX), MIN);
  assert.equal(mathBoard3DPinchZoom(MAX, 100, 100000, MIN, MAX), MAX);
});

test('3D pinch zoom safely ignores invalid measurements', () => {
  for (const [start, startDistance, distance] of [
    [1.2, 0, 100], [1.2, -1, 100], [1.2, 100, -1],
    [1.2, 100, Number.NaN], [1.2, 100, Number.POSITIVE_INFINITY], [Number.NaN, 100, 200],
  ]) {
    assert.equal(mathBoard3DPinchZoom(start, startDistance, distance, MIN, MAX), start);
  }
  assert.equal(mathBoard3DPinchZoom(1.2, 100, 200, MAX, MIN), 1.2);
});

test('3D canvas wires two pointers to a draft pinch preview committed once on completion', () => {
  const code = fs.readFileSync(new URL('../src/components/mathboard3d/MathBoard3DCanvas.tsx', import.meta.url), 'utf8');
  assert.match(code, /interface PinchState \{/);
  assert.match(code, /const pointersRef = useRef\(new Map<number, \{ x: number; y: number \}>\(\)\);/);
  assert.match(code, /pinchRef\.current = \{/);
  assert.match(code, /startDistance: Math\.max\(distance, 1\),/);
  assert.match(code, /const next: MathBoard3DView = \{\s+\.\.\.pinch\.startView,\s+zoom: mathBoard3DPinchZoom\(/);
  assert.match(code, /const finishPinch = useCallback\(\(event: ReactPointerEvent<SVGSVGElement>, canceled: boolean\) => \{/);
  assert.match(code, /if \(pinch\.moved && !canceled && finalView\) \{\s+commitScene\(\{ \.\.\.sceneRef\.current, view: finalView \}\);/);
  assert.match(code, /else if \(pinchRef\.current\) finishPinch\(event, false\);/);
  assert.match(code, /else if \(pinchRef\.current\) finishPinch\(event, true\);/);
  // A second pointer must be allowed through while the first orbit is active,
  // and touch/pen contacts reporting button -1 must not be rejected.
  assert.match(code, /const buttonAllowed = event\.button === 0 \|\| \(event\.pointerType !== 'mouse' && event\.button === -1\);/);
  assert.match(code, /if \(!interactive \|\| !buttonAllowed \|\| pinchRef\.current\) return;/);
  assert.match(code, /if \(labelDrag && \(labelDrag\.pointerType !== 'touch' \|\| event\.pointerType !== 'touch'\)\) return;/);
  assert.match(code, /labelGestureRef\.current = null;\s+pointersRef\.current\.delete\(event\.pointerId\);/);
});
