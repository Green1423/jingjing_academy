import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { resolveMathBoardDimension } from '../src/utils/mathboard/dimension.ts';

test('Step math board dimension prefers saved explicit 2D/3D even for an empty scene', () => {
  assert.equal(resolveMathBoardDimension({ mode: '3d', scene3d: { objects: [] } }, true), '3d');
  assert.equal(resolveMathBoardDimension({ mode: '2d', scene3d: { objects: [{}] } }, true), '2d');
});

test('legacy Step snapshots without mode infer 3D only from non-empty 3D objects', () => {
  assert.equal(resolveMathBoardDimension({ scene3d: { objects: [{}] } }, true), '3d');
  assert.equal(resolveMathBoardDimension({ scene3d: { objects: [] } }, true), '2d');
  assert.equal(resolveMathBoardDimension({}, true), '2d');
  assert.equal(resolveMathBoardDimension(undefined, true), '2d');
  assert.equal(resolveMathBoardDimension({ mode: '3d', scene3d: { objects: [{}] } }, false), '2d');
});

test('MathBoardView syncs its local surface from each restored Step snapshot instead of only spec.mode', () => {
  const view = fs.readFileSync(new URL('../src/components/MathBoardView.tsx', import.meta.url), 'utf8');
  assert.match(view, /resolveMathBoardDimension\(spec, Boolean\(threeDView\)\)/);
  assert.match(view, /const next: MathBoardDimension = resolveMathBoardDimension\(spec, Boolean\(threeDView\)\);\s+setDimension\(\(cur\) => \(cur === next \? cur : next\)\);\s+\}, \[spec, threeDView\]\);/);
  assert.match(view, /mode: next,\s+\.\.\.\(next === '3d' && !current\.scene3d/);
});

test('viewport-only 2D zoom persists to the active Step snapshot without bumping revision', () => {
  const actions = fs.readFileSync(new URL('../src/store/actions/mathboardActions.ts', import.meta.url), 'utf8');
  const block = actions.slice(actions.indexOf('updateMathBoardViewport:'), actions.indexOf('updateMathBoard3DView:'));
  assert.match(block, /persistMathBoardCamera\(set, state, \{ \.\.\.board, viewport: normalizeMathBoardViewport\(viewport, board\.viewport\) \}\)/);
  const persist = actions.slice(actions.indexOf('function persistMathBoardCamera'), actions.indexOf('export const createMathBoardActions'));
  assert.match(persist, /stepMode \? stepContentTarget\(doc\.steps, \{ stepMode, activeStepIndex \}\) : null/);
  assert.match(persist, /step\.stepIndex === target \? \{ \.\.\.step, mathBoard \} : step,[\s\S]*?syncWorkingStageIntoSession\(\{ \.\.\.doc, mathBoard, steps \}, activeSessionId\);/);
  assert.match(persist, /set\(\{ doc: synced \}\);\s+void api\.saveDocument\(synced\);/);
  assert.doesNotMatch(actions.slice(actions.indexOf('updateMathBoardViewport:'), actions.indexOf('insertMathBoardIntoCurrentSession:')), /revision:/);
});

test('2D native wheel/pinch bbox callbacks recompute shared ruler ticks before persisting viewport', () => {
  const engine = fs.readFileSync(new URL('../src/utils/mathboard/engine.ts', import.meta.url), 'utf8');
  const callback = engine.slice(engine.indexOf('private onBoardBoundingBox(): void {'), engine.indexOf('private handleBoardDown('));
  assert.match(callback, /if \(!sameRanges\(rawViewport, vp\)\) this\.setBoardBoundingBox\(vp\);\s+\/\/ JSXGraph wheel\/pinch zoom changes the board directly\./);
  assert.match(callback, /this\.syncGridTickDistance\(vp\);\s+if \(this\.lastAppliedViewport/);
  const sync = engine.slice(engine.indexOf('private syncGridTickDistance('), engine.indexOf('private applySpecViewport('));
  assert.match(sync, /try \{ this\.board\.update\?\.\(\); \} catch/);
});

test('3D second contact reaches pinch setup before label hit testing and stale wait states self-clear', () => {
  const canvas = fs.readFileSync(new URL('../src/components/mathboard3d/MathBoard3DCanvas.tsx', import.meta.url), 'utf8');
  const down = canvas.slice(canvas.indexOf('const handlePointerDown = useCallback'), canvas.indexOf('const handlePointerMove = useCallback'));
  assert.match(down, /const existingPointer = pointersRef\.current\.entries\(\)\.next\(\)\.value;\s+if \(existingPointer\) \{\s+const \[firstId, firstPoint\] = existingPointer;\s+if \(firstId === event\.pointerId\) return;\s+if \(gestureRef\.current \|\| labelDrag\) \{/);
  assert.match(down, /if \(labelDrag\) \{[^}]*labelGestureRef\.current = null;\s+setLabelPreview\(null\);/);
  assert.ok(down.indexOf('pinchRef.current = {') < down.indexOf('const labelHolder ='));
  assert.match(down, /pointersRef\.current\.clear\(\);\s+\}\s+if \(gestureRef\.current \|\| labelDrag\) return;/);
  assert.match(down, /pointersRef\.current\.set\(event\.pointerId, \{ x: event\.clientX, y: event\.clientY \}\);\s+labelGestureRef\.current = \{/);
  assert.match(down, /pointersRef\.current\.set\(event\.pointerId, \{ x: event\.clientX, y: event\.clientY \}\);\s+gestureRef\.current = \{/);
});
